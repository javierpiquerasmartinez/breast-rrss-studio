import fs from 'node:fs/promises';
import path from 'node:path';
import type { ContextDocument, ContextDocumentSummary } from '../shared/context.js';
import type {
  CreatePieceInput,
  Piece,
  PieceStatus,
  UpdatePieceInput,
} from '../shared/piece.js';
import { ALLOWED_COVER_EXTENSIONS, ALLOWED_VIDEO_EXTENSIONS } from '../server/media-routes.js';

export interface StudioApiClientOptions {
  apiUrl?: string;
  apiToken?: string;
  fetchImpl?: typeof fetch;
}

function resolveContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.mp4') return 'video/mp4';
  if (ext === '.mov') return 'video/quicktime';
  if (ext === '.webm') return 'video/webm';
  if (ext === '.mkv') return 'video/x-matroska';
  if (ext === '.m4v') return 'video/x-m4v';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.json') return 'application/json';
  return 'application/octet-stream';
}

function encodeDocPath(name: string): string {
  return name
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export class StudioApiClient {
  private readonly baseUrl: string;
  private readonly apiToken: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: StudioApiClientOptions = {}) {
    const rawUrl = options.apiUrl ?? process.env.STUDIO_API_URL?.trim();
    const rawToken = options.apiToken ?? process.env.STUDIO_API_TOKEN?.trim();
    if (!rawUrl) {
      throw new Error(
        'Falta STUDIO_API_URL en tu archivo .env local (ej. https://studio.drataniavalverde.com).',
      );
    }
    if (!rawToken) {
      throw new Error('Falta STUDIO_API_TOKEN en tu archivo .env local.');
    }
    this.baseUrl = rawUrl.replace(/\/+$/, '');
    this.apiToken = rawToken;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async requestJson<T>(
    endpoint: string,
    init: RequestInit = {},
  ): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.apiToken}`);
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const response = await this.fetchImpl(`${this.baseUrl}${endpoint}`, {
      ...init,
      headers,
    });

    const text = await response.text();
    let parsed: Record<string, unknown> = {};
    if (text) {
      try {
        parsed = JSON.parse(text) as Record<string, unknown>;
      } catch {
        parsed = { error: text };
      }
    }

    if (!response.ok) {
      const errorMessage =
        typeof parsed.error === 'string'
          ? parsed.error
          : `Error HTTP ${response.status} en ${endpoint}`;
      throw new Error(errorMessage);
    }

    return parsed as T;
  }

  async listPieces(filters?: { status?: PieceStatus; includeDiscarded?: boolean }): Promise<Piece[]> {
    const params = new URLSearchParams();
    params.set('includeDiscarded', String(filters?.includeDiscarded ?? true));
    if (filters?.status) {
      params.set('status', filters.status);
    }
    const data = await this.requestJson<{ pieces: Piece[] }>(`/api/pieces?${params.toString()}`);
    return data.pieces;
  }

  async getPiece(slug: string): Promise<Piece | null> {
    const headers = new Headers({ Authorization: `Bearer ${this.apiToken}` });
    const response = await this.fetchImpl(
      `${this.baseUrl}/api/pieces/${encodeURIComponent(slug)}`,
      { headers },
    );
    if (response.status === 404) {
      return null;
    }
    const data = (await response.json()) as { piece?: Piece; error?: string };
    if (!response.ok || !data.piece) {
      throw new Error(data.error ?? `No se pudo leer la pieza ${slug}`);
    }
    return data.piece;
  }

  async createPiece(input: CreatePieceInput): Promise<Piece> {
    const data = await this.requestJson<{ piece: Piece }>('/api/pieces', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return data.piece;
  }

  async updatePiece(slug: string, patch: UpdatePieceInput): Promise<Piece> {
    const data = await this.requestJson<{ piece: Piece }>(
      `/api/pieces/${encodeURIComponent(slug)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
    );
    return data.piece;
  }

  async listContext(): Promise<ContextDocumentSummary[]> {
    const data = await this.requestJson<{ documents: ContextDocumentSummary[] }>('/api/context');
    return data.documents;
  }

  async getContext(name: string): Promise<ContextDocument | null> {
    const headers = new Headers({ Authorization: `Bearer ${this.apiToken}` });
    const response = await this.fetchImpl(
      `${this.baseUrl}/api/context/${encodeDocPath(name)}`,
      { headers },
    );
    if (response.status === 404) {
      return null;
    }
    const data = (await response.json()) as { document?: ContextDocument; error?: string };
    if (!response.ok || !data.document) {
      throw new Error(data.error ?? `No se pudo leer el documento ${name}`);
    }
    return data.document;
  }

  async updateContext(
    name: string,
    content: string,
    options?: { upsert?: boolean },
  ): Promise<ContextDocument> {
    const query = options?.upsert ? '?upsert=true' : '';
    const data = await this.requestJson<{ document: ContextDocument }>(
      `/api/context/${encodeDocPath(name)}${query}`,
      {
        method: 'PUT',
        body: JSON.stringify({ content }),
      },
    );
    return data.document;
  }

  async uploadLocalMediaFile(
    slug: string,
    kind: 'raw' | 'edited' | 'cover' | 'thumbnail' | 'thumbnail_config',
    localFilePath: string,
  ): Promise<{ piece: Piece; objectKey: string }> {
    const stat = await fs.stat(localFilePath);
    if (!stat.isFile()) {
      throw new Error(`La ruta indicada no es un archivo regular: ${localFilePath}`);
    }
    if (stat.size === 0) {
      throw new Error('El archivo está vacío.');
    }

    if (kind === 'raw' || kind === 'edited') {
      const ext = path.extname(localFilePath).toLowerCase();
      if (!ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
        throw new Error(
          `Extensión de vídeo no soportada (${ext || 'sin extensión'}). Usa: ${[...ALLOWED_VIDEO_EXTENSIONS].join(', ')}`,
        );
      }
    }

    if (kind === 'cover') {
      const ext = path.extname(localFilePath).toLowerCase();
      if (!ALLOWED_COVER_EXTENSIONS.has(ext)) {
        throw new Error(
          `Extensión de portada no soportada (${ext || 'sin extensión'}). Usa: ${[...ALLOWED_COVER_EXTENSIONS].join(', ')}`,
        );
      }
    }

    const contentType = resolveContentType(localFilePath);
    const presign = await this.requestJson<{
      uploadUrl: string;
      objectKey: string;
      headers: Record<string, string>;
    }>(`/api/pieces/${encodeURIComponent(slug)}/media/${kind}/upload-url`, {
      method: 'POST',
      body: JSON.stringify({
        filename: path.basename(localFilePath),
        contentType,
      }),
    });

    const bytes = await fs.readFile(localFilePath);
    const putResponse = await this.fetchImpl(presign.uploadUrl, {
      method: 'PUT',
      headers: presign.headers ?? { 'Content-Type': contentType },
      body: new Uint8Array(bytes),
    });
    if (!putResponse.ok) {
      throw new Error(`Error al subir ${kind} a Cloudflare R2 (HTTP ${putResponse.status}).`);
    }

    const completed = await this.requestJson<{ piece: Piece; objectKey: string }>(
      `/api/pieces/${encodeURIComponent(slug)}/media/${kind}/complete`,
      {
        method: 'POST',
        body: JSON.stringify({ objectKey: presign.objectKey }),
      },
    );

    return completed;
  }

  async downloadMediaToFile(
    slug: string,
    kind: 'raw' | 'edited' | 'cover' | 'thumbnail' | 'thumbnail_config',
    targetDir: string,
  ): Promise<{ localPath: string; objectKey: string }> {
    const { url, objectKey } = await this.requestJson<{ url: string; objectKey: string }>(
      `/api/pieces/${encodeURIComponent(slug)}/media/${kind}/url`,
    );

    const response = await this.fetchImpl(url);
    if (!response.ok) {
      throw new Error(`No se pudo descargar ${objectKey} desde Cloudflare R2.`);
    }

    const arrayBuffer = await response.arrayBuffer();
    await fs.mkdir(targetDir, { recursive: true });
    const localPath = path.join(targetDir, path.posix.basename(objectKey));
    await fs.writeFile(localPath, Buffer.from(arrayBuffer));
    return { localPath, objectKey };
  }
}
