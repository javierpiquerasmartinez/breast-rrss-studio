import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance } from 'fastify';
import { SlugSchema } from '../shared/piece.js';
import type { PieceRepository } from './piece-repository.js';

const CONTENT_TYPE_TO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-matroska': '.mkv',
  'video/x-m4v': '.m4v',
};

const EXT_TO_CONTENT_TYPE: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.m4v': 'video/x-m4v',
};

export const ALLOWED_VIDEO_EXTENSIONS = new Set(Object.keys(EXT_TO_CONTENT_TYPE));

type MediaKind = 'raw' | 'edited';

function parseMediaKind(value: string): MediaKind | null {
  if (value === 'raw' || value === 'edited') {
    return value;
  }
  return null;
}

function resolveSafeMediaPath(rootDir: string, slug: string, relativePath: string): string | null {
  if (path.isAbsolute(relativePath)) {
    return null;
  }
  const pieceDir = path.resolve(rootDir, 'content', slug);
  const mediaDir = path.resolve(pieceDir, 'media');
  const resolved = path.resolve(pieceDir, relativePath);
  if (!resolved.startsWith(`${mediaDir}${path.sep}`)) {
    return null;
  }
  return resolved;
}

interface ByteRange {
  start: number;
  end: number;
}

function parseByteRange(rangeHeader: string, fileSize: number): ByteRange | null {
  const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
  if (!match || fileSize <= 0) {
    return null;
  }

  const [, startStr, endStr] = match;
  if (!startStr && !endStr) {
    return null;
  }

  let start: number;
  let end: number;

  if (!startStr) {
    // Suffix byte-range: bytes=-<suffixLength>
    const suffixLength = Number.parseInt(endStr!, 10);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) {
      return null;
    }
    start = Math.max(fileSize - suffixLength, 0);
    end = fileSize - 1;
  } else {
    start = Number.parseInt(startStr, 10);
    end = endStr ? Number.parseInt(endStr, 10) : fileSize - 1;
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize) {
    return null;
  }

  const clampedEnd = Math.min(end, fileSize - 1);
  if (start > clampedEnd) {
    return null;
  }

  return { start, end: clampedEnd };
}

function resolveVideoExtension(
  rawFilenameHeader: string | string[] | undefined,
  contentTypeHeader: string | undefined,
): string {
  const filenameValue = Array.isArray(rawFilenameHeader)
    ? rawFilenameHeader[0]
    : rawFilenameHeader;

  if (filenameValue) {
    let decoded = filenameValue;
    try {
      decoded = decodeURIComponent(filenameValue);
    } catch {
      // Keep raw value if malformed URI sequence
    }
    const ext = path.extname(path.basename(decoded)).toLowerCase();
    if (ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
      return ext;
    }
  }

  const normalizedMime = contentTypeHeader?.split(';')[0]?.trim().toLowerCase() ?? '';
  return CONTENT_TYPE_TO_EXT[normalizedMime] ?? '.mp4';
}

export interface MediaRoutesOptions {
  repository: PieceRepository;
  rootDir: string;
}

export async function registerMediaRoutes(
  app: FastifyInstance,
  options: MediaRoutesOptions,
): Promise<void> {
  const { repository, rootDir } = options;

  await app.register(async function mediaRoutesPlugin(scope) {
    scope.addContentTypeParser(/^video\/.+$/, (_request, payload, done) => {
      done(null, payload);
    });
    scope.addContentTypeParser('application/octet-stream', (_request, payload, done) => {
      done(null, payload);
    });

    scope.post<{ Params: { slug: string } }>(
      '/api/pieces/:slug/media/raw',
      async (request, reply) => {
        const parsedSlug = SlugSchema.safeParse(request.params.slug);
        if (!parsedSlug.success) {
          return reply.status(400).send({ error: 'Slug de pieza no válido' });
        }

        const slug = parsedSlug.data;
        const existing = await repository.getPiece(slug);
        if (!existing) {
          return reply.status(404).send({ error: 'Pieza no encontrada' });
        }

        const bodyStream = request.body as Readable | undefined;
        if (!bodyStream || typeof bodyStream.pipe !== 'function') {
          return reply.status(400).send({ error: 'Debes adjuntar un archivo de vídeo válido' });
        }

        const ext = resolveVideoExtension(
          request.headers['x-filename'],
          request.headers['content-type'],
        );
        const filename = `raw${ext}`;
        const mediaDir = path.join(rootDir, 'content', slug, 'media');
        await fsp.mkdir(mediaDir, { recursive: true });

        const targetPath = path.join(mediaDir, filename);
        await pipeline(bodyStream, fs.createWriteStream(targetPath));

        const stat = await fsp.stat(targetPath);
        if (stat.size === 0) {
          await fsp.rm(targetPath, { force: true });
          return reply.status(400).send({ error: 'El archivo de vídeo está vacío' });
        }

        const relativeMediaPath = `media/${filename}`;
        const updated = await repository.updatePiece(slug, {
          status: 'to_edit',
          media: { raw: relativeMediaPath },
        });

        return reply.status(200).send({ piece: updated });
      },
    );

    scope.get<{ Params: { slug: string; kind: string } }>(
      '/api/pieces/:slug/media/:kind',
      async (request, reply) => {
        const parsedSlug = SlugSchema.safeParse(request.params.slug);
        if (!parsedSlug.success) {
          return reply.status(400).send({ error: 'Slug de pieza no válido' });
        }

        const kind = parseMediaKind(request.params.kind);
        if (!kind) {
          return reply.status(400).send({ error: 'Tipo de medio no válido (usa raw o edited)' });
        }

        const slug = parsedSlug.data;
        const piece = await repository.getPiece(slug);
        if (!piece) {
          return reply.status(404).send({ error: 'Pieza no encontrada' });
        }

        const relativePath = piece.media[kind];
        if (!relativePath) {
          return reply.status(404).send({ error: 'No hay archivo de vídeo vinculado' });
        }

        const resolvedPath = resolveSafeMediaPath(rootDir, slug, relativePath);
        if (!resolvedPath) {
          return reply.status(400).send({ error: 'Ruta de medio no válida' });
        }

        let stat;
        try {
          stat = await fsp.stat(resolvedPath);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
            return reply.status(404).send({ error: 'Archivo de vídeo no encontrado en disco' });
          }
          throw error;
        }

        if (!stat.isFile()) {
          return reply.status(404).send({ error: 'Archivo de vídeo no encontrado en disco' });
        }

        const fileSize = stat.size;
        const ext = path.extname(resolvedPath).toLowerCase();
        const contentType = EXT_TO_CONTENT_TYPE[ext] ?? 'application/octet-stream';
        const rangeHeader = request.headers.range;

        if (rangeHeader) {
          const parsedRange = parseByteRange(rangeHeader, fileSize);
          if (!parsedRange) {
            return reply
              .status(416)
              .header('Accept-Ranges', 'bytes')
              .header('Content-Range', `bytes */${fileSize}`)
              .send({ error: 'Rango de bytes no satisfacible' });
          }

          const { start, end } = parsedRange;
          const chunkSize = end - start + 1;

          return reply
            .status(206)
            .header('Accept-Ranges', 'bytes')
            .header('Content-Range', `bytes ${start}-${end}/${fileSize}`)
            .header('Content-Length', chunkSize)
            .type(contentType)
            .send(fs.createReadStream(resolvedPath, { start, end }));
        }

        return reply
          .status(200)
          .header('Accept-Ranges', 'bytes')
          .header('Content-Length', fileSize)
          .type(contentType)
          .send(fs.createReadStream(resolvedPath));
      },
    );

    scope.delete<{ Params: { slug: string; kind: string } }>(
      '/api/pieces/:slug/media/:kind',
      async (request, reply) => {
        const parsedSlug = SlugSchema.safeParse(request.params.slug);
        if (!parsedSlug.success) {
          return reply.status(400).send({ error: 'Slug de pieza no válido' });
        }

        const kind = parseMediaKind(request.params.kind);
        if (!kind) {
          return reply.status(400).send({ error: 'Tipo de medio no válido (usa raw o edited)' });
        }

        const slug = parsedSlug.data;
        const piece = await repository.getPiece(slug);
        if (!piece) {
          return reply.status(404).send({ error: 'Pieza no encontrada' });
        }

        const relativePath = piece.media[kind];
        if (!relativePath) {
          return reply.status(404).send({ error: 'No hay archivo de vídeo vinculado' });
        }

        const resolvedPath = resolveSafeMediaPath(rootDir, slug, relativePath);
        if (!resolvedPath) {
          return reply.status(400).send({ error: 'Ruta de medio no válida' });
        }

        await fsp.rm(resolvedPath, { force: true });

        const updated = await repository.updatePiece(slug, {
          media: kind === 'raw' ? { raw: null } : { edited: null },
        });

        return reply.status(200).send({ piece: updated });
      },
    );
  });
}
