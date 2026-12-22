import { describe, expect, it } from 'vitest';
import { buildServer } from '../src/server/app.js';
import { createCloudAuthVerifier } from '../src/server/auth.js';
import { InMemoryContextStore } from '../src/server/context-repository.js';
import { InMemoryMediaStorage } from '../src/server/media-storage.js';
import { InMemoryPieceStore } from '../src/server/piece-repository.js';

function createTestServer(options?: { cronSecret?: string }) {
  const pieceStore = new InMemoryPieceStore();
  const contextStore = new InMemoryContextStore({
    'estilo_y_tono.md': '# Estilo y tono\n\nRigor médico cercano.',
    'formatos.md': '# Formatos\n\nReels 9:16.',
  });
  const mediaStorage = new InMemoryMediaStorage();
  const authVerifier = createCloudAuthVerifier({
    apiToken: 'test-studio-token',
    verifySupabaseJwt: async (token) => {
      if (token === 'valid-supabase-jwt') {
        return { userId: 'user-1', email: 'doctora@example.com' };
      }
      return null;
    },
  });

  return {
    pieceStore,
    contextStore,
    mediaStorage,
    build: () =>
      buildServer({
        pieceStore,
        contextStore,
        mediaStorage,
        authVerifier,
        docsDir: process.cwd() + '/docs',
        cronSecret: options?.cronSecret,
      }),
  };
}

describe('Cloud HTTP API and Auth (Seam 1)', () => {
  it('allows /api/health without authentication and rejects protected routes with 401', async () => {
    const { build } = createTestServer();
    const app = await build();

    const healthRes = await app.inject({ method: 'GET', url: '/api/health' });
    expect(healthRes.statusCode).toBe(200);
    expect(healthRes.json()).toEqual({ ok: true });

    const piecesRes = await app.inject({ method: 'GET', url: '/api/pieces' });
    expect(piecesRes.statusCode).toBe(401);

    const contextRes = await app.inject({ method: 'GET', url: '/api/context' });
    expect(contextRes.statusCode).toBe(401);

    await app.close();
  });

  it('authenticates requests with STUDIO_API_TOKEN or Supabase JWT', async () => {
    const { build } = createTestServer();
    const app = await build();

    const cliMe = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: 'Bearer test-studio-token' },
    });
    expect(cliMe.statusCode).toBe(200);
    expect(cliMe.json()).toEqual({ identity: { kind: 'api_token' } });

    const webMe = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: 'Bearer valid-supabase-jwt' },
    });
    expect(webMe.statusCode).toBe(200);
    expect(webMe.json()).toEqual({
      identity: { kind: 'user', userId: 'user-1', email: 'doctora@example.com' },
    });

    const invalid = await app.inject({
      method: 'GET',
      url: '/api/auth/me',
      headers: { authorization: 'Bearer wrong-token' },
    });
    expect(invalid.statusCode).toBe(401);

    await app.close();
  });

  it('creates, updates with optimistic concurrency (409), and auto-transitions to published', async () => {
    const { build } = createTestServer();
    const app = await build();
    const headers = { authorization: 'Bearer valid-supabase-jwt' };

    const createdRes = await app.inject({
      method: 'POST',
      url: '/api/pieces',
      headers,
      payload: {
        title: 'BI-RADS 3 explicado',
        format: 'reel_educativo',
        status: 'radar',
      },
    });
    expect(createdRes.statusCode).toBe(201);
    const created = createdRes.json().piece;
    expect(created.slug).toBe('bi-rads-3-explicado');
    expect(created.version).toBeTruthy();

    // Update with current version succeeds
    const updatedRes = await app.inject({
      method: 'PATCH',
      url: `/api/pieces/${created.slug}`,
      headers,
      payload: {
        version: created.version,
        status: 'draft',
        script: { hook: '¿Qué significa BI-RADS 3?', body: 'Cuerpo', cta: 'Guárdalo', visual_notes: '' },
      },
    });
    expect(updatedRes.statusCode).toBe(200);
    const updated = updatedRes.json().piece;
    expect(updated.version).not.toBe(created.version);

    // Stale version fails with 409 Conflict
    const conflictRes = await app.inject({
      method: 'PATCH',
      url: `/api/pieces/${created.slug}`,
      headers,
      payload: {
        version: created.version,
        title: 'Título obsoleto',
      },
    });
    expect(conflictRes.statusCode).toBe(409);
    expect(conflictRes.json().code).toBe('CONFLICT');
    expect(conflictRes.json().current.version).toBe(updated.version);

    // Publishing any platform transitions Piece to published
    const pubRes = await app.inject({
      method: 'PATCH',
      url: `/api/pieces/${created.slug}`,
      headers,
      payload: {
        platforms: { instagram: { status: 'published' } },
      },
    });
    expect(pubRes.statusCode).toBe(200);
    expect(pubRes.json().piece.status).toBe('published');
    expect(pubRes.json().piece.platforms.instagram.published_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    await app.close();
  });

  it('lists, reads, updates, and upserts Base de Conocimiento documents', async () => {
    const { build } = createTestServer();
    const app = await build();
    const headers = { authorization: 'Bearer test-studio-token' };

    const listRes = await app.inject({ method: 'GET', url: '/api/context', headers });
    expect(listRes.statusCode).toBe(200);
    const names = listRes.json().documents.map((d: { name: string }) => d.name);
    expect(names).toEqual(['formatos.md', 'estilo_y_tono.md']);

    const putRes = await app.inject({
      method: 'PUT',
      url: '/api/context/estilo_y_tono.md',
      headers,
      payload: { content: '# Estilo y tono\n\nActualizado en la nube.' },
    });
    expect(putRes.statusCode).toBe(200);
    expect(putRes.json().document.content).toContain('Actualizado en la nube.');

    const upsertRes = await app.inject({
      method: 'PUT',
      url: '/api/context/ejemplos_aprobados/ejemplo-1.md?upsert=true',
      headers,
      payload: { content: '# Ejemplo 1\n\nGuion aprobado.' },
    });
    expect(upsertRes.statusCode).toBe(200);
    expect(upsertRes.json().document.name).toBe('ejemplos_aprobados/ejemplo-1.md');

    await app.close();
  });

  it('exposes /api/cron/keepalive protected by CRON_SECRET when configured', async () => {
    const { build } = createTestServer({ cronSecret: 'cron-secret-123' });
    const app = await build();

    const denied = await app.inject({ method: 'GET', url: '/api/cron/keepalive' });
    expect(denied.statusCode).toBe(401);

    const allowed = await app.inject({
      method: 'GET',
      url: '/api/cron/keepalive',
      headers: { authorization: 'Bearer cron-secret-123' },
    });
    expect(allowed.statusCode).toBe(200);
    expect(allowed.json().ok).toBe(true);

    await app.close();
  });
});
