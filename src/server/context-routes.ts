import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { UpdateContextDocumentInputSchema } from '../shared/context.js';
import {
  ContextDocumentNotFoundError,
  normalizeContextName,
  type ContextStore,
} from './context-repository.js';

export function registerContextRoutes(app: FastifyInstance, contextStore: ContextStore): void {
  app.get('/api/context', async () => {
    const documents = await contextStore.listDocuments();
    return { documents };
  });

  app.get<{ Params: { '*': string } }>('/api/context/*', async (request, reply) => {
    const name = normalizeContextName(request.params['*']);
    if (!name) {
      return reply.status(400).send({ error: 'Ruta de documento no válida' });
    }

    const document = await contextStore.getDocument(name);
    if (!document) {
      return reply
        .status(404)
        .send({ error: 'Documento no encontrado en la Base de Conocimiento' });
    }
    return { document };
  });

  app.put<{ Params: { '*': string }; Querystring: { upsert?: string } }>(
    '/api/context/*',
    async (request, reply) => {
      const name = normalizeContextName(request.params['*']);
      if (!name) {
        return reply.status(400).send({ error: 'Ruta de documento no válida' });
      }

      let content: string;
      try {
        ({ content } = UpdateContextDocumentInputSchema.parse(request.body));
      } catch (error) {
        if (error instanceof ZodError) {
          return reply.status(400).send({
            error: 'Contenido de documento no válido',
            details: error.flatten(),
          });
        }
        throw error;
      }

      const upsert = request.query.upsert === 'true' || request.query.upsert === '1';

      try {
        const document = await contextStore.updateDocument(name, content, { upsert });
        return reply.status(200).send({ document });
      } catch (error) {
        if (error instanceof ContextDocumentNotFoundError) {
          return reply
            .status(404)
            .send({ error: 'Documento no encontrado en la Base de Conocimiento' });
        }
        throw error;
      }
    },
  );
}
