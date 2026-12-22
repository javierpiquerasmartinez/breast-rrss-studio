import fs from 'node:fs';
import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { ZodError } from 'zod';
import {
  CreatePieceInputSchema,
  SlugSchema,
  UpdatePieceInputSchema,
} from '../shared/piece.js';
import { filterPieces, PieceListQuerySchema } from '../shared/piece-filters.js';
import {
  extractBearerToken,
  timingSafeTokenEqual,
  type AuthIdentity,
  type AuthVerifier,
} from './auth.js';
import { registerCalendarRoutes } from './calendar-routes.js';
import type { ContextStore } from './context-repository.js';
import { registerContextRoutes } from './context-routes.js';
import { registerGuideRoutes } from './guide-routes.js';
import { registerMediaRoutes } from './media-routes.js';
import type { MediaStorage } from './media-storage.js';
import {
  PieceAlreadyExistsError,
  PieceConflictError,
  PieceNotFoundError,
  type PieceStore,
} from './piece-repository.js';

declare module 'fastify' {
  interface FastifyRequest {
    authIdentity?: AuthIdentity;
  }
}

export interface BuildServerOptions {
  pieceStore: PieceStore;
  contextStore: ContextStore;
  mediaStorage: MediaStorage;
  authVerifier: AuthVerifier;
  docsDir: string;
  cronSecret?: string;
  staticDir?: string;
  logger?: boolean;
}

export async function buildServer(options: BuildServerOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });
  const { pieceStore, contextStore, mediaStorage, authVerifier, cronSecret } = options;

  app.get('/api/health', async () => {
    return { ok: true };
  });

  app.get('/api/cron/keepalive', async (request, reply) => {
    if (cronSecret) {
      const provided = extractBearerToken(request.headers.authorization);
      if (!provided || !timingSafeTokenEqual(provided, cronSecret)) {
        return reply.status(401).send({ error: 'No autorizado para ejecutar keepalive' });
      }
    }
    await pieceStore.ping?.();
    return { ok: true, timestamp: new Date().toISOString() };
  });

  app.addHook('onRequest', async (request, reply) => {
    const urlPath = request.url.split('?')[0] ?? '';
    if (!urlPath.startsWith('/api/')) {
      return;
    }
    if (urlPath === '/api/health' || urlPath === '/api/cron/keepalive') {
      return;
    }

    const identity = await authVerifier.verify(request.headers.authorization);
    if (!identity) {
      return reply.status(401).send({ error: 'No autorizado. Inicia sesión o configura tu token.' });
    }
    request.authIdentity = identity;
  });

  app.get('/api/auth/me', async (request) => {
    return { identity: request.authIdentity };
  });

  registerCalendarRoutes(app, pieceStore);

  app.get('/api/pieces', async (request, reply) => {
    const parsedQuery = PieceListQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.status(400).send({
        error: 'Parámetros de filtro no válidos',
        details: parsedQuery.error.flatten(),
      });
    }
    const allPieces = await pieceStore.listPieces();
    const pieces = filterPieces(allPieces, parsedQuery.data);
    return { pieces };
  });

  app.get<{ Params: { slug: string } }>('/api/pieces/:slug', async (request, reply) => {
    const parsedSlug = SlugSchema.safeParse(request.params.slug);
    if (!parsedSlug.success) {
      return reply.status(400).send({ error: 'Slug de pieza no válido' });
    }
    const piece = await pieceStore.getPiece(parsedSlug.data);
    if (!piece) {
      return reply.status(404).send({ error: 'Pieza no encontrada' });
    }
    return { piece };
  });

  app.post('/api/pieces', async (request, reply) => {
    try {
      const input = CreatePieceInputSchema.parse(request.body);
      const piece = await pieceStore.createPiece(input);
      return reply.status(201).send({ piece });
    } catch (error) {
      if (error instanceof ZodError) {
        return reply.status(400).send({
          error: 'Datos de pieza no válidos',
          details: error.flatten(),
        });
      }
      if (error instanceof PieceAlreadyExistsError) {
        return reply.status(409).send({ error: error.message });
      }
      throw error;
    }
  });

  app.patch<{ Params: { slug: string } }>('/api/pieces/:slug', async (request, reply) => {
    const parsedSlug = SlugSchema.safeParse(request.params.slug);
    if (!parsedSlug.success) {
      return reply.status(400).send({ error: 'Slug de pieza no válido' });
    }
    try {
      const patch = UpdatePieceInputSchema.parse(request.body);
      const piece = await pieceStore.updatePiece(parsedSlug.data, patch);
      return reply.status(200).send({ piece });
    } catch (error) {
      if (error instanceof ZodError) {
        return reply.status(400).send({
          error: 'Actualización de pieza no válida',
          details: error.flatten(),
        });
      }
      if (error instanceof PieceNotFoundError) {
        return reply.status(404).send({ error: error.message });
      }
      if (error instanceof PieceConflictError) {
        return reply.status(409).send({
          error: error.message,
          code: 'CONFLICT',
          current: error.current,
        });
      }
      throw error;
    }
  });

  registerContextRoutes(app, contextStore);
  registerGuideRoutes(app, path.dirname(options.docsDir));
  await registerMediaRoutes(app, {
    repository: pieceStore,
    mediaStorage,
  });

  if (options.staticDir && fs.existsSync(options.staticDir)) {
    await app.register(fastifyStatic, {
      root: options.staticDir,
      prefix: '/',
    });

    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.status(404).send({ error: 'Ruta de API no encontrada' });
      }
      return reply.sendFile('index.html');
    });
  }

  return app;
}
