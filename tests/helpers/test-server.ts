import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../../src/server/app.js';
import { allowAllAuthVerifier } from '../../src/server/auth.js';
import { InMemoryContextStore } from '../../src/server/context-repository.js';
import { InMemoryMediaStorage } from '../../src/server/media-storage.js';
import { InMemoryPieceStore } from '../../src/server/piece-repository.js';
import type { Piece } from '../../src/shared/piece.js';

export async function createTestApp(options?: {
  initialPieces?: Piece[];
  initialContext?: Record<string, string>;
  docsDir?: string;
  staticDir?: string;
}): Promise<{
  app: FastifyInstance;
  pieceStore: InMemoryPieceStore;
  contextStore: InMemoryContextStore;
  mediaStorage: InMemoryMediaStorage;
}> {
  const pieceStore = new InMemoryPieceStore(options?.initialPieces);
  const contextStore = new InMemoryContextStore(options?.initialContext);
  const mediaStorage = new InMemoryMediaStorage();
  const app = await buildServer({
    pieceStore,
    contextStore,
    mediaStorage,
    authVerifier: allowAllAuthVerifier,
    docsDir: options?.docsDir ?? path.resolve(process.cwd(), 'docs'),
    staticDir: options?.staticDir,
  });
  return { app, pieceStore, contextStore, mediaStorage };
}
