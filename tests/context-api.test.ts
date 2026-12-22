import { describe, expect, it } from 'vitest';
import { createTestApp } from './helpers/test-server.js';

describe('Knowledge Base HTTP API (cloud store)', () => {
  it('lists markdown documents in preferred order and returns empty list when missing', async () => {
    const empty = await createTestApp();
    try {
      const emptyRes = await empty.app.inject({ method: 'GET', url: '/api/context' });
      expect(emptyRes.statusCode).toBe(200);
      expect(emptyRes.json()).toEqual({ documents: [] });
    } finally {
      await empty.app.close();
    }

    const { app } = await createTestApp({
      initialContext: {
        'formatos.md': '# Formatos de vídeo corto\n\nContenido de formatos.\n',
        'ejemplos_aprobados/README.md': '# Ejemplos aprobados\n\nGuía de ejemplos.\n',
      },
    });
    try {
      const listRes = await app.inject({ method: 'GET', url: '/api/context' });
      expect(listRes.statusCode).toBe(200);
      const { documents } = listRes.json();
      expect(documents).toHaveLength(2);
      expect(documents.map((d: { name: string }) => d.name)).toEqual([
        'formatos.md',
        'ejemplos_aprobados/README.md',
      ]);
      expect(documents[0]).toMatchObject({
        name: 'formatos.md',
        title: 'Formatos de vídeo corto',
      });
    } finally {
      await app.close();
    }
  });

  it('reads, updates, and blocks invalid/traversal document paths', async () => {
    const { app } = await createTestApp({
      initialContext: {
        'estilo_y_tono.md': '# Estilo y tono\n\nCercano, riguroso y empático.\n',
      },
    });
    try {
      const readRes = await app.inject({ method: 'GET', url: '/api/context/estilo_y_tono.md' });
      expect(readRes.statusCode).toBe(200);
      expect(readRes.json().document.content).toContain('Cercano');

      const missingRes = await app.inject({ method: 'GET', url: '/api/context/inexistente.md' });
      expect(missingRes.statusCode).toBe(404);

      const traversalRes = await app.inject({ method: 'GET', url: '/api/context/..%2Fsecret.md' });
      expect(traversalRes.statusCode).toBe(400);

      const putRes = await app.inject({
        method: 'PUT',
        url: '/api/context/estilo_y_tono.md',
        payload: { content: '# Estilo y tono\n\nActualizado.' },
      });
      expect(putRes.statusCode).toBe(200);
      expect(putRes.json().document.content).toContain('Actualizado.');
    } finally {
      await app.close();
    }
  });
});
