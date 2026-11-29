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
  PieceAlreadyExistsError,
  PieceConflictError,
  PieceNotFoundError,
  PieceRepository,
} from './piece-repository.js';
import { registerContentEvents } from './content-watcher.js';
import { registerContextRoutes } from './context-routes.js';
import { registerGuideRoutes } from './guide-routes.js';
import { registerCalendarRoutes } from './calendar-routes.js';
import { registerMediaRoutes } from './media-routes.js';

export interface BuildServerOptions {
  rootDir: string;
  staticDir?: string;
  logger?: boolean;
}

export async function buildServer(options: BuildServerOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });
  const repository = new PieceRepository(options.rootDir);

  app.get('/api/health', async () => {
    return { ok: true };
  });

  await registerContentEvents(app, options.rootDir);
  registerCalendarRoutes(app, repository);

  app.get('/api/pieces', async (request, reply) => {
    const parsedQuery = PieceListQuerySchema.safeParse(request.query);
    if (!parsedQuery.success) {
      return reply.status(400).send({
        error: 'Parámetros de filtro no válidos',
        details: parsedQuery.error.flatten(),
      });
    }
    const allPieces = await repository.listPieces();
    const pieces = filterPieces(allPieces, parsedQuery.data);
    return { pieces };
  });

  app.get<{ Params: { slug: string } }>('/api/pieces/:slug', async (request, reply) => {
    const parsedSlug = SlugSchema.safeParse(request.params.slug);
    if (!parsedSlug.success) {
      return reply.status(400).send({ error: 'Slug de pieza no válido' });
    }
    const piece = await repository.getPiece(parsedSlug.data);
    if (!piece) {
      return reply.status(404).send({ error: 'Pieza no encontrada' });
    }
    return { piece };
  });

  app.post('/api/pieces', async (request, reply) => {
    try {
      const input = CreatePieceInputSchema.parse(request.body);
      const piece = await repository.createPiece(input);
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
      const piece = await repository.updatePiece(parsedSlug.data, patch);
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

  registerContextRoutes(app, options.rootDir);
  registerGuideRoutes(app, options.rootDir);
  await registerMediaRoutes(app, {
    repository,
    rootDir: options.rootDir,
  });

  const staticDir = options.staticDir ?? path.join(options.rootDir, 'dist', 'web');
  if (fs.existsSync(staticDir)) {
    await app.register(fastifyStatic, {
      root: staticDir,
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
