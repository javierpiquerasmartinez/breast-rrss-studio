import type { IncomingMessage, ServerResponse } from 'node:http';
import type { FastifyInstance } from 'fastify';
import { buildCloudServerFromEnv } from '../src/server/cloud-env.js';

let cachedAppPromise: Promise<FastifyInstance> | null = null;

async function getApp(): Promise<FastifyInstance> {
  if (!cachedAppPromise) {
    cachedAppPromise = buildCloudServerFromEnv({ logger: false }).then(async (app) => {
      await app.ready();
      return app;
    });
  }
  return cachedAppPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = await getApp();
  app.server.emit('request', req, res);
}
