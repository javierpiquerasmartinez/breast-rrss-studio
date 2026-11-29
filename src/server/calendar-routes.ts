import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { CalendarQuerySchema, projectCalendarEvents } from '../shared/calendar.js';
import type { PieceRepository } from './piece-repository.js';

export function registerCalendarRoutes(
  app: FastifyInstance,
  repository: PieceRepository,
): void {
  app.get('/api/calendar', async (request, reply) => {
    try {
      const query = CalendarQuerySchema.parse(request.query ?? {});
      const pieces = await repository.listPieces();
      const events = projectCalendarEvents(pieces, query);
      return reply.status(200).send({ events });
    } catch (error) {
      if (error instanceof ZodError) {
        return reply.status(400).send({
          error: 'Parámetros de calendario no válidos',
          details: error.flatten(),
        });
      }
      throw error;
    }
  });
}
