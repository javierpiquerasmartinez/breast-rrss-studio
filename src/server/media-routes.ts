import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import type { FastifyInstance } from 'fastify';
import { SlugSchema } from '../shared/piece.js';
import type { PieceRepository } from './piece-repository.js';

const execFileAsync = promisify(execFile);
const BROWSER_SAFE_VIDEO_CODECS = new Set(['h264', 'vp8', 'vp9', 'av1']);
const PROXY_CANDIDATE_EXTENSIONS = new Set(['.mov', '.mkv', '.m4v']);
const inFlightPreviews = new Map<string, Promise<string | null>>();

function getPreviewProxyPath(sourcePath: string): string {
  const parsed = path.parse(sourcePath);
  return path.join(parsed.dir, `${parsed.name}.preview.mp4`);
}

async function needsBrowserPreview(sourcePath: string): Promise<boolean> {
  const ext = path.extname(sourcePath).toLowerCase();
  if (!PROXY_CANDIDATE_EXTENSIONS.has(ext)) {
    return false;
  }
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=codec_name,pix_fmt',
      '-of',
      'json',
      sourcePath,
    ]);
    const parsed = JSON.parse(stdout) as {
      streams?: Array<{ codec_name?: string; pix_fmt?: string }>;
    };
    const stream = parsed.streams?.[0];
    if (!stream?.codec_name) {
      return false;
    }
    const isSafeCodec = BROWSER_SAFE_VIDEO_CODECS.has(stream.codec_name.toLowerCase());
    const is8Bit420 = !stream.pix_fmt || stream.pix_fmt === 'yuv420p';
    return !(isSafeCodec && is8Bit420);
  } catch {
    return false;
  }
}

async function ensureBrowserPlayableVideo(
  sourcePath: string,
  sourceStat: fs.Stats,
): Promise<{ filePath: string; stat: fs.Stats }> {
  const ext = path.extname(sourcePath).toLowerCase();
  if (!PROXY_CANDIDATE_EXTENSIONS.has(ext)) {
    return { filePath: sourcePath, stat: sourceStat };
  }

  const previewPath = getPreviewProxyPath(sourcePath);
  try {
    const previewStat = await fsp.stat(previewPath);
    if (previewStat.isFile() && previewStat.size > 0 && previewStat.mtimeMs >= sourceStat.mtimeMs) {
      return { filePath: previewPath, stat: previewStat };
    }
  } catch {
    // Preview does not exist yet
  }

  let job = inFlightPreviews.get(sourcePath);
  if (!job) {
    job = (async () => {
      const shouldTranscode = await needsBrowserPreview(sourcePath);
      if (!shouldTranscode) {
        return null;
      }
      const tmpPath = `${previewPath}.tmp.mp4`;
      try {
        await execFileAsync('ffmpeg', [
          '-y',
          '-i',
          sourcePath,
          '-c:v',
          'libx264',
          '-pix_fmt',
          'yuv420p',
          '-preset',
          'veryfast',
          '-crf',
          '23',
          '-c:a',
          'aac',
          '-movflags',
          '+faststart',
          tmpPath,
        ]);
        await fsp.rename(tmpPath, previewPath);
        return previewPath;
      } catch {
        await fsp.rm(tmpPath, { force: true }).catch(() => undefined);
        return null;
      }
    })().finally(() => {
      inFlightPreviews.delete(sourcePath);
    });
    inFlightPreviews.set(sourcePath, job);
  }

  const generatedPath = await job;
  if (generatedPath) {
    try {
      const previewStat = await fsp.stat(generatedPath);
      if (previewStat.isFile() && previewStat.size > 0) {
        return { filePath: generatedPath, stat: previewStat };
      }
    } catch {
      // Fallback to source
    }
  }

  return { filePath: sourcePath, stat: sourceStat };
}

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

        const playable = await ensureBrowserPlayableVideo(resolvedPath, stat);
        const servePath = playable.filePath;
        const fileSize = playable.stat.size;
        const ext = path.extname(servePath).toLowerCase();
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
            .send(fs.createReadStream(servePath, { start, end }));
        }

        return reply
          .status(200)
          .header('Accept-Ranges', 'bytes')
          .header('Content-Length', fileSize)
          .type(contentType)
          .send(fs.createReadStream(servePath));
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
        await fsp.rm(getPreviewProxyPath(resolvedPath), { force: true });

        const updated = await repository.updatePiece(slug, {
          media: kind === 'raw' ? { raw: null } : { edited: null },
        });

        return reply.status(200).send({ piece: updated });
      },
    );
  });
}
