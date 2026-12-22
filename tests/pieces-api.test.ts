import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createTestApp } from './helpers/test-server.js';

describe('Pieces HTTP API (cloud store)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('returns an empty list when store has no pieces yet', async () => {
    const { app: server } = await createTestApp();
    try {
      const response = await server.inject({ method: 'GET', url: '/api/pieces' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ pieces: [] });
    } finally {
      await server.close();
    }
  });

  it('creates new Pieces, deduplicates slugs, and persists status changes', async () => {
    const { app: server } = await createTestApp();
    try {
      const firstRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: '¿Cuándo hacerse la primera mamografía?',
          format: 'evergreen',
          status: 'radar',
        },
      });

      expect(firstRes.statusCode).toBe(201);
      const firstPiece = firstRes.json().piece;
      expect(firstPiece.slug).toBe('cuando-hacerse-la-primera-mamografia');
      expect(firstPiece.status).toBe('radar');

      const secondRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: '¿Cuándo hacerse la primera mamografía?',
          format: 'evergreen',
          status: 'draft',
        },
      });
      expect(secondRes.statusCode).toBe(201);
      expect(secondRes.json().piece.slug).toBe('cuando-hacerse-la-primera-mamografia-2');

      const patchRes = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${firstPiece.slug}`,
        payload: { status: 'to_record' },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().piece.status).toBe('to_record');

      const listRes = await server.inject({ method: 'GET', url: '/api/pieces' });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().pieces).toHaveLength(2);
    } finally {
      await server.close();
    }
  });

  it('serves static SPA assets when staticDir is provided', async () => {
    const staticDir = path.join(tempDir, 'web');
    await fs.mkdir(staticDir, { recursive: true });
    await fs.writeFile(path.join(staticDir, 'index.html'), '<!doctype html><html><body>Studio</body></html>', 'utf-8');

    const { app: server } = await createTestApp({ staticDir });
    try {
      const res = await server.inject({ method: 'GET', url: '/' });
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('Studio');
    } finally {
      await server.close();
    }
  });
});
