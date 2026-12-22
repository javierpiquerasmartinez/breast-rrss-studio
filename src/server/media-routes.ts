import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { z, ZodError } from 'zod';
import { SlugSchema } from '../shared/piece.js';
import type { MediaStorage } from './media-storage.js';
import type { PieceStore } from './piece-repository.js';

const CONTENT_TYPE_TO_VIDEO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'video/x-matroska': '.mkv',
  'video/x-m4v': '.m4v',
};

const VIDEO_EXT_TO_CONTENT_TYPE: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.m4v': 'video/x-m4v',
};

export const ALLOWED_VIDEO_EXTENSIONS = new Set(Object.keys(VIDEO_EXT_TO_CONTENT_TYPE));

const IMAGE_CONTENT_TYPE_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const IMAGE_EXT_TO_CONTENT_TYPE: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

/** Extensiones admitidas para la Portada de una Pieza. */
export const ALLOWED_COVER_EXTENSIONS = new Set(Object.keys(IMAGE_EXT_TO_CONTENT_TYPE));

type MediaKind = 'raw' | 'edited' | 'cover' | 'thumbnail' | 'thumbnail_config';

function parseMediaKind(value: string): MediaKind | null {
  if (
    value === 'raw' ||
    value === 'edited' ||
    value === 'cover' ||
    value === 'thumbnail' ||
    value === 'thumbnail_config'
  ) {
    return value;
  }
  return null;
}

const UploadUrlBodySchema = z.object({
  filename: z.string().optional(),
  contentType: z.string().optional(),
});

const CompleteUploadBodySchema = z.object({
  objectKey: z.string().min(1),
});

function resolveVideoSpec(filename?: string, rawContentType?: string): {
  ext: string;
  contentType: string;
} {
  if (filename) {
    const ext = path.extname(path.basename(filename)).toLowerCase();
    if (ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
      return {
        ext,
        contentType: VIDEO_EXT_TO_CONTENT_TYPE[ext] ?? 'video/mp4',
      };
    }
  }
  const normalizedMime = rawContentType?.split(';')[0]?.trim().toLowerCase() ?? '';
  const ext = CONTENT_TYPE_TO_VIDEO_EXT[normalizedMime] ?? '.mp4';
  return {
    ext,
    contentType: VIDEO_EXT_TO_CONTENT_TYPE[ext] ?? 'video/mp4',
  };
}

/** Devuelve la extensión normalizada (.jpeg -> .jpg) o null si el formato no está soportado. */
function resolveCoverExtension(filename?: string, rawContentType?: string): string | null {
  if (filename) {
    const ext = path.extname(path.basename(filename)).toLowerCase();
    if (ALLOWED_COVER_EXTENSIONS.has(ext)) {
      return ext === '.jpeg' ? '.jpg' : ext;
    }
  }
  const normalizedMime = rawContentType?.split(';')[0]?.trim().toLowerCase() ?? '';
  return IMAGE_CONTENT_TYPE_TO_EXT[normalizedMime] ?? null;
}

function buildObjectKeyAndContentType(
  slug: string,
  kind: MediaKind,
  filename?: string,
  rawContentType?: string,
): { objectKey: string; contentType: string } | null {
  if (kind === 'raw' || kind === 'edited') {
    const { ext, contentType } = resolveVideoSpec(filename, rawContentType);
    return {
      objectKey: `pieces/${slug}/${kind}${ext}`,
      contentType,
    };
  }
  if (kind === 'cover') {
    const ext = resolveCoverExtension(filename, rawContentType);
    if (!ext) return null;
    return {
      objectKey: `pieces/${slug}/cover${ext}`,
      contentType: IMAGE_EXT_TO_CONTENT_TYPE[ext] ?? 'image/jpeg',
    };
  }
  if (kind === 'thumbnail') {
    return {
      objectKey: `pieces/${slug}/thumbnail.png`,
      contentType: rawContentType?.split(';')[0]?.trim() || 'image/png',
    };
  }
  return {
    objectKey: `pieces/${slug}/thumbnail-config.json`,
    contentType: 'application/json',
  };
}

function isObjectKeyAllowedForPiece(slug: string, kind: MediaKind, objectKey: string): boolean {
  const prefix = `pieces/${slug}/`;
  if (!objectKey.startsWith(prefix) || objectKey.includes('..')) {
    return false;
  }
  const file = objectKey.slice(prefix.length);
  if (kind === 'raw') return /^raw\.[a-z0-9]+$/i.test(file);
  if (kind === 'edited') return /^edited\.[a-z0-9]+$/i.test(file);
  if (kind === 'cover') return /^cover\.(jpg|png|webp)$/.test(file);
  if (kind === 'thumbnail') return file === 'thumbnail.png';
  return file === 'thumbnail-config.json';
}

export interface MediaRoutesOptions {
  repository: PieceStore;
  mediaStorage: MediaStorage;
}

export async function registerMediaRoutes(
  app: FastifyInstance,
  options: MediaRoutesOptions,
): Promise<void> {
  const { repository, mediaStorage } = options;

  app.post<{ Params: { slug: string; kind: string } }>(
    '/api/pieces/:slug/media/:kind/upload-url',
    async (request, reply) => {
      const parsedSlug = SlugSchema.safeParse(request.params.slug);
      if (!parsedSlug.success) {
        return reply.status(400).send({ error: 'Slug de pieza no válido' });
      }
      const kind = parseMediaKind(request.params.kind);
      if (!kind) {
        return reply
          .status(400)
          .send({ error: 'Tipo de medio no válido (usa raw, edited, cover, thumbnail o thumbnail_config)' });
      }

      const slug = parsedSlug.data;
      const piece = await repository.getPiece(slug);
      if (!piece) {
        return reply.status(404).send({ error: 'Pieza no encontrada' });
      }

      let body: z.infer<typeof UploadUrlBodySchema>;
      try {
        body = UploadUrlBodySchema.parse(request.body ?? {});
      } catch (error) {
        if (error instanceof ZodError) {
          return reply.status(400).send({
            error: 'Parámetros de subida no válidos',
            details: error.flatten(),
          });
        }
        throw error;
      }

      const target = buildObjectKeyAndContentType(slug, kind, body.filename, body.contentType);
      if (!target) {
        return reply
          .status(415)
          .send({ error: 'Formato de portada no soportado (usa JPG, PNG o WebP)' });
      }
      const { objectKey, contentType } = target;
      const presigned = await mediaStorage.createPresignedUploadUrl(objectKey, contentType);

      return reply.status(200).send({
        uploadUrl: presigned.uploadUrl,
        method: presigned.method,
        headers: presigned.headers,
        objectKey,
        contentType,
      });
    },
  );

  app.post<{ Params: { slug: string; kind: string } }>(
    '/api/pieces/:slug/media/:kind/complete',
    async (request, reply) => {
      const parsedSlug = SlugSchema.safeParse(request.params.slug);
      if (!parsedSlug.success) {
        return reply.status(400).send({ error: 'Slug de pieza no válido' });
      }
      const kind = parseMediaKind(request.params.kind);
      if (!kind) {
        return reply
          .status(400)
          .send({ error: 'Tipo de medio no válido (usa raw, edited, cover, thumbnail o thumbnail_config)' });
      }

      const slug = parsedSlug.data;
      const piece = await repository.getPiece(slug);
      if (!piece) {
        return reply.status(404).send({ error: 'Pieza no encontrada' });
      }

      let body: z.infer<typeof CompleteUploadBodySchema>;
      try {
        body = CompleteUploadBodySchema.parse(request.body);
      } catch (error) {
        if (error instanceof ZodError) {
          return reply.status(400).send({
            error: 'Debes indicar un objectKey válido',
            details: error.flatten(),
          });
        }
        throw error;
      }

      if (!isObjectKeyAllowedForPiece(slug, kind, body.objectKey)) {
        return reply.status(400).send({ error: 'objectKey no corresponde a esta pieza o tipo de medio' });
      }

      if (!(await mediaStorage.objectExists(body.objectKey))) {
        return reply
          .status(400)
          .send({ error: 'El archivo aún no existe en Cloudflare R2. Completa la subida PUT antes de confirmar.' });
      }

      if (kind === 'raw') {
        const updated = await repository.updatePiece(slug, {
          status: 'to_edit',
          media: { raw: body.objectKey },
        });
        return reply.status(200).send({ piece: updated, objectKey: body.objectKey });
      }

      if (kind === 'edited') {
        const updated = await repository.updatePiece(slug, {
          media: { edited: body.objectKey },
        });
        return reply.status(200).send({ piece: updated, objectKey: body.objectKey });
      }

      if (kind === 'cover') {
        // La Portada no cambia el estado editorial de la Pieza.
        const updated = await repository.updatePiece(slug, {
          media: { cover: body.objectKey },
        });
        const previous = piece.media.cover;
        if (
          previous &&
          previous !== body.objectKey &&
          isObjectKeyAllowedForPiece(slug, 'cover', previous)
        ) {
          await mediaStorage.deleteObject(previous);
        }
        return reply.status(200).send({ piece: updated, objectKey: body.objectKey });
      }

      return reply.status(200).send({ piece, objectKey: body.objectKey });
    },
  );

  app.get<{ Params: { slug: string; kind: string } }>(
    '/api/pieces/:slug/media/:kind/url',
    async (request, reply) => {
      const parsedSlug = SlugSchema.safeParse(request.params.slug);
      if (!parsedSlug.success) {
        return reply.status(400).send({ error: 'Slug de pieza no válido' });
      }
      const kind = parseMediaKind(request.params.kind);
      if (!kind) {
        return reply
          .status(400)
          .send({ error: 'Tipo de medio no válido (usa raw, edited, cover, thumbnail o thumbnail_config)' });
      }

      const slug = parsedSlug.data;
      const piece = await repository.getPiece(slug);
      if (!piece) {
        return reply.status(404).send({ error: 'Pieza no encontrada' });
      }

      let objectKey: string | null = null;
      if (kind === 'raw' || kind === 'edited' || kind === 'cover') {
        objectKey = piece.media[kind];
      } else if (kind === 'thumbnail') {
        const key = `pieces/${slug}/thumbnail.png`;
        if (await mediaStorage.objectExists(key)) {
          objectKey = key;
        }
      } else {
        const key = `pieces/${slug}/thumbnail-config.json`;
        if (await mediaStorage.objectExists(key)) {
          objectKey = key;
        }
      }

      if (!objectKey) {
        return reply.status(404).send({ error: 'No hay archivo multimedia vinculado' });
      }

      const url = await mediaStorage.createPresignedDownloadUrl(objectKey);
      return reply.status(200).send({ url, objectKey });
    },
  );

  app.get<{ Params: { slug: string; kind: string } }>(
    '/api/pieces/:slug/media/:kind',
    async (request, reply) => {
      const parsedSlug = SlugSchema.safeParse(request.params.slug);
      if (!parsedSlug.success) {
        return reply.status(400).send({ error: 'Slug de pieza no válido' });
      }
      const kind = parseMediaKind(request.params.kind);
      if (!kind || (kind !== 'raw' && kind !== 'edited' && kind !== 'cover')) {
        return reply.status(400).send({ error: 'Tipo de medio no válido (usa raw, edited o cover)' });
      }

      const slug = parsedSlug.data;
      const piece = await repository.getPiece(slug);
      if (!piece) {
        return reply.status(404).send({ error: 'Pieza no encontrada' });
      }

      const objectKey = piece.media[kind];
      if (!objectKey) {
        return reply.status(404).send({
          error: kind === 'cover' ? 'No hay portada vinculada' : 'No hay archivo de vídeo vinculado',
        });
      }

      const url = await mediaStorage.createPresignedDownloadUrl(objectKey);
      return reply.redirect(url, 302);
    },
  );

  app.delete<{ Params: { slug: string; kind: string } }>(
    '/api/pieces/:slug/media/:kind',
    async (request, reply) => {
      const parsedSlug = SlugSchema.safeParse(request.params.slug);
      if (!parsedSlug.success) {
        return reply.status(400).send({ error: 'Slug de pieza no válido' });
      }
      const kind = parseMediaKind(request.params.kind);
      if (!kind) {
        return reply
          .status(400)
          .send({ error: 'Tipo de medio no válido (usa raw, edited, cover, thumbnail o thumbnail_config)' });
      }

      const slug = parsedSlug.data;
      const piece = await repository.getPiece(slug);
      if (!piece) {
        return reply.status(404).send({ error: 'Pieza no encontrada' });
      }

      if (kind === 'thumbnail' || kind === 'thumbnail_config') {
        const objectKey =
          kind === 'thumbnail'
            ? `pieces/${slug}/thumbnail.png`
            : `pieces/${slug}/thumbnail-config.json`;
        if (!(await mediaStorage.objectExists(objectKey))) {
          return reply.status(404).send({ error: 'No hay archivo multimedia vinculado' });
        }
        await mediaStorage.deleteObject(objectKey);
        return reply.status(200).send({ piece });
      }

      const objectKey = piece.media[kind];
      if (!objectKey) {
        return reply.status(404).send({
          error: kind === 'cover' ? 'No hay portada vinculada' : 'No hay archivo de vídeo vinculado',
        });
      }

      await mediaStorage.deleteObject(objectKey);

      const updated = await repository.updatePiece(slug, {
        media: { [kind]: null },
      });

      return reply.status(200).send({ piece: updated });
    },
  );
}
