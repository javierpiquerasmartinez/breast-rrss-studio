import type { CalendarEvent } from '../shared/calendar.js';
import type {
  CreatePieceInput,
  Piece,
  PieceStatus,
  PlatformKey,
  PlatformsPatch,
  UpdatePieceInput,
} from '../shared/piece.js';
import type { PieceListFilters } from '../shared/piece-filters.js';
import { authorizedFetch } from './supabase.js';

export class PieceConflictError extends Error {
  readonly current: Piece;

  constructor(message: string, current: Piece) {
    super(message);
    this.name = 'PieceConflictError';
    this.current = current;
  }
}

export async function fetchPieces(filters?: PieceListFilters): Promise<Piece[]> {
  const params = new URLSearchParams();
  if (filters?.includeDiscarded) {
    params.set('includeDiscarded', 'true');
  }
  if (filters?.status) {
    params.set('status', filters.status);
  }
  if (filters?.q?.trim()) {
    params.set('q', filters.q.trim());
  }
  if (filters?.format) {
    params.set('format', filters.format);
  }
  if (filters?.platform) {
    params.set('platform', filters.platform);
  }
  if (filters?.platformStatus) {
    params.set('platformStatus', filters.platformStatus);
  }

  const query = params.toString();
  const response = await authorizedFetch(query ? `/api/pieces?${query}` : '/api/pieces');
  if (!response.ok) {
    throw new Error('No se pudieron cargar las piezas desde el servidor.');
  }
  const data = (await response.json()) as { pieces: Piece[] };
  return data.pieces;
}

export async function fetchPiece(slug: string): Promise<Piece> {
  const response = await authorizedFetch(`/api/pieces/${encodeURIComponent(slug)}`);
  const data = (await response.json()) as { piece?: Piece; error?: string };
  if (!response.ok || !data.piece) {
    throw new Error(data.error ?? 'No se pudo cargar la pieza.');
  }
  return data.piece;
}

export async function createPiece(
  input: Pick<CreatePieceInput, 'title' | 'format' | 'status'>,
): Promise<Piece> {
  const response = await authorizedFetch('/api/pieces', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await response.json()) as { piece?: Piece; error?: string };
  if (!response.ok || !data.piece) {
    throw new Error(data.error ?? 'No se pudo crear la pieza.');
  }
  return data.piece;
}

export async function updatePiece(slug: string, patch: UpdatePieceInput): Promise<Piece> {
  const response = await authorizedFetch(`/api/pieces/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  const data = (await response.json()) as {
    piece?: Piece;
    error?: string;
    code?: string;
    current?: Piece;
  };
  if (response.status === 409 && data.code === 'CONFLICT' && data.current) {
    throw new PieceConflictError(
      data.error ?? 'La pieza fue modificada desde otro dispositivo o agente mientras la editabas.',
      data.current,
    );
  }
  if (!response.ok || !data.piece) {
    throw new Error(data.error ?? 'No se pudo guardar la pieza.');
  }
  return data.piece;
}

export async function updatePieceStatus(slug: string, status: PieceStatus): Promise<Piece> {
  return updatePiece(slug, { status });
}

export async function updatePiecePlatforms(
  slug: string,
  platforms: PlatformsPatch,
): Promise<Piece> {
  return updatePiece(slug, { platforms });
}

export async function fetchCalendarEvents(params?: {
  from?: string;
  to?: string;
  platform?: PlatformKey;
}): Promise<CalendarEvent[]> {
  const search = new URLSearchParams();
  if (params?.from) search.set('from', params.from);
  if (params?.to) search.set('to', params.to);
  if (params?.platform) search.set('platform', params.platform);
  const query = search.toString();
  const response = await authorizedFetch(`/api/calendar${query ? `?${query}` : ''}`);
  if (!response.ok) {
    throw new Error('No se pudo cargar el Calendario Editorial.');
  }
  const data = (await response.json()) as { events: CalendarEvent[] };
  return data.events;
}

export type PieceMediaKind = 'raw' | 'edited' | 'cover';

export async function fetchPieceMediaUrl(
  slug: string,
  kind: PieceMediaKind | 'thumbnail' | 'thumbnail_config',
): Promise<string | null> {
  const response = await authorizedFetch(
    `/api/pieces/${encodeURIComponent(slug)}/media/${kind}/url`,
  );
  if (response.status === 404) {
    return null;
  }
  const data = (await response.json()) as { url?: string; error?: string };
  if (!response.ok || !data.url) {
    throw new Error(data.error ?? 'No se pudo obtener la URL del archivo multimedia.');
  }
  return data.url;
}

export async function uploadRawVideo(slug: string, file: File): Promise<Piece> {
  return uploadPieceMedia(slug, 'raw', file, 'el vídeo bruto');
}

export async function uploadCoverImage(slug: string, file: File): Promise<Piece> {
  return uploadPieceMedia(slug, 'cover', file, 'la portada');
}

async function uploadPieceMedia(
  slug: string,
  kind: 'raw' | 'cover',
  file: File,
  label: string,
): Promise<Piece> {
  const presignRes = await authorizedFetch(
    `/api/pieces/${encodeURIComponent(slug)}/media/${kind}/upload-url`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filename: file.name,
        contentType: file.type || 'application/octet-stream',
      }),
    },
  );
  const presignData = (await presignRes.json()) as {
    uploadUrl?: string;
    objectKey?: string;
    headers?: Record<string, string>;
    error?: string;
  };
  if (!presignRes.ok || !presignData.uploadUrl || !presignData.objectKey) {
    throw new Error(presignData.error ?? `No se pudo preparar la subida (${label}).`);
  }

  const putRes = await fetch(presignData.uploadUrl, {
    method: 'PUT',
    headers: presignData.headers ?? { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  });
  if (!putRes.ok) {
    throw new Error(`Error al subir ${label} a Cloudflare R2.`);
  }

  const completeRes = await authorizedFetch(
    `/api/pieces/${encodeURIComponent(slug)}/media/${kind}/complete`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ objectKey: presignData.objectKey }),
    },
  );
  const completeData = (await completeRes.json()) as { piece?: Piece; error?: string };
  if (!completeRes.ok || !completeData.piece) {
    throw new Error(completeData.error ?? `No se pudo vincular ${label}.`);
  }
  return completeData.piece;
}

export async function deletePieceMedia(
  slug: string,
  kind: PieceMediaKind,
): Promise<Piece> {
  const response = await authorizedFetch(
    `/api/pieces/${encodeURIComponent(slug)}/media/${kind}`,
    {
      method: 'DELETE',
    },
  );
  const data = (await response.json()) as { piece?: Piece; error?: string };
  if (!response.ok || !data.piece) {
    throw new Error(data.error ?? 'No se pudo eliminar el archivo.');
  }
  return data.piece;
}
