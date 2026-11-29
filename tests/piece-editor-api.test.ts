import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildServer } from '../src/server/app.js';

describe('Piece Editor HTTP API (real Fastify + tempDir)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-editor-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('returns 409 Conflict with latest server piece when file on disk changed since version was loaded', async () => {
    const server = await buildServer({ rootDir: tempDir });
    try {
      const createRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Microcalcificaciones en mamografía',
          format: 'reel_educativo',
          status: 'draft',
          script: {
            hook: 'Versión inicial del gancho.',
            body: 'Desarrollo inicial.',
            cta: 'CTA inicial.',
            visual_notes: '',
          },
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json().piece;
      expect(typeof created.version).toBe('string');
      expect(created.version.length).toBeGreaterThan(0);

      // Simulate an external agent modifying piece.md directly on disk
      const piecePath = path.join(tempDir, 'content', created.slug, 'piece.md');
      const rawOnDisk = await fs.readFile(piecePath, 'utf-8');
      const externallyModified = rawOnDisk.replace(
        'Versión inicial del gancho.',
        'Gancho actualizado por agente externo en disco.',
      );
      await fs.writeFile(piecePath, externallyModified, 'utf-8');

      // Attempt to save using the stale version loaded before the external edit
      const conflictRes = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${created.slug}`,
        payload: {
          version: created.version,
          script: {
            hook: 'Gancho editado en la web.',
          },
        },
      });

      expect(conflictRes.statusCode).toBe(409);
      const conflictBody = conflictRes.json();
      expect(conflictBody.code).toBe('CONFLICT');
      expect(conflictBody.current).toMatchObject({
        slug: created.slug,
        script: {
          hook: 'Gancho actualizado por agente externo en disco.',
        },
      });
      expect(conflictBody.current.version).not.toBe(created.version);

      // Confirm disk was NOT overwritten
      const diskAfterConflict = await fs.readFile(piecePath, 'utf-8');
      expect(diskAfterConflict).toContain('Gancho actualizado por agente externo en disco.');
      expect(diskAfterConflict).not.toContain('Gancho editado en la web.');

      // Explicit overwrite using the latest version succeeds
      const forceSaveRes = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${created.slug}`,
        payload: {
          version: conflictBody.current.version,
          script: {
            hook: 'Gancho editado en la web.',
          },
        },
      });

      expect(forceSaveRes.statusCode).toBe(200);
      expect(forceSaveRes.json().piece.script.hook).toBe('Gancho editado en la web.');
      expect(forceSaveRes.json().piece.version).not.toBe(conflictBody.current.version);
    } finally {
      await server.close();
    }
  });

  it('persists and round-trips script blocks, validated visual cues (overlay and fullscreen), scientific sources, and style_example', async () => {
    const server = await buildServer({ rootDir: tempDir });
    try {
      const createRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Ecografía vs mamografía en mamas densas',
          format: 'reel_educativo',
          status: 'draft',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json().piece;

      const patchRes = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${created.slug}`,
        payload: {
          version: created.version,
          style_example: true,
          script: {
            hook: '¿Si tengo mama densa me basta con una ecografía?',
            body: 'La mamografía detecta microcalcificaciones que la ecografía no ve, mientras que la ecografía complementa en tejido denso.',
            cta: 'Guarda este vídeo para comentarlo en tu próxima revisión.',
            visual_notes: 'Mantener ritmo calmado al mencionar las microcalcificaciones.',
          },
          visual_cues: [
            {
              id: 'cue-1',
              anchor: 'microcalcificaciones',
              mode: 'overlay',
              description: 'Rótulo superpuesto: "Microcalcificaciones = solo visibles en mamografía".',
              approved: true,
            },
            {
              id: 'cue-2',
              anchor: 'tejido denso',
              mode: 'fullscreen',
              description: 'Gráfico comparativo a pantalla completa entre mamografía y ecografía en densidad C y D.',
              approved: false,
            },
          ],
          sources: [
            {
              title: 'EUSOBI recommendations on breast cancer screening in women with extremely dense breasts',
              url: 'https://www.eusobi.org/recommendations/',
              date: '2022-03-01',
              summary: 'Evidencia sobre cribado suplementario en mujeres con mama extremadamente densa.',
            },
          ],
        },
      });

      expect(patchRes.statusCode).toBe(200);
      const updated = patchRes.json().piece;
      expect(updated.style_example).toBe(true);
      expect(updated.visual_cues).toEqual([
        {
          id: 'cue-1',
          anchor: 'microcalcificaciones',
          mode: 'overlay',
          description: 'Rótulo superpuesto: "Microcalcificaciones = solo visibles en mamografía".',
          approved: true,
        },
        {
          id: 'cue-2',
          anchor: 'tejido denso',
          mode: 'fullscreen',
          description: 'Gráfico comparativo a pantalla completa entre mamografía y ecografía en densidad C y D.',
          approved: false,
        },
      ]);

      // Verify readable Markdown + YAML frontmatter on disk
      const piecePath = path.join(tempDir, 'content', created.slug, 'piece.md');
      const rawDisk = await fs.readFile(piecePath, 'utf-8');
      expect(rawDisk).toContain('style_example: true');
      expect(rawDisk).toContain('mode: overlay');
      expect(rawDisk).toContain('mode: fullscreen');
      expect(rawDisk).toContain('approved: true');
      expect(rawDisk).toContain('## Gancho\n\n¿Si tengo mama densa me basta con una ecografía?');
      expect(rawDisk).toContain('## Desarrollo\n\nLa mamografía detecta microcalcificaciones');
      expect(rawDisk).toContain('## Cierre / CTA\n\nGuarda este vídeo para comentarlo');
      expect(rawDisk).toContain('## Notas visuales\n\nMantener ritmo calmado');

      // Verify GET round-trip from disk
      const getRes = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}`,
      });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().piece).toMatchObject({
        slug: created.slug,
        style_example: true,
        script: {
          hook: '¿Si tengo mama densa me basta con una ecografía?',
          body: 'La mamografía detecta microcalcificaciones que la ecografía no ve, mientras que la ecografía complementa en tejido denso.',
          cta: 'Guarda este vídeo para comentarlo en tu próxima revisión.',
          visual_notes: 'Mantener ritmo calmado al mencionar las microcalcificaciones.',
        },
        visual_cues: [
          {
            id: 'cue-1',
            anchor: 'microcalcificaciones',
            mode: 'overlay',
            approved: true,
          },
          {
            id: 'cue-2',
            anchor: 'tejido denso',
            mode: 'fullscreen',
            approved: false,
          },
        ],
        sources: [
          {
            title: 'EUSOBI recommendations on breast cancer screening in women with extremely dense breasts',
            url: 'https://www.eusobi.org/recommendations/',
            date: '2022-03-01',
            summary: 'Evidencia sobre cribado suplementario en mujeres con mama extremadamente densa.',
          },
        ],
      });
    } finally {
      await server.close();
    }
  });

  it('defaults visual_cues approved to false when absent on disk and rejects invalid visual cue modes', async () => {
    const pieceDir = path.join(tempDir, 'content', 'legacy-cue-piece');
    await fs.mkdir(pieceDir, { recursive: true });
    await fs.writeFile(
      path.join(pieceDir, 'piece.md'),
      `---
slug: legacy-cue-piece
title: Pieza con indicación sin campo approved
status: draft
format: reel_educativo
style_example: false
created_at: "2026-11-20T09:00:00.000Z"
updated_at: "2026-11-21T10:30:00.000Z"
visual_cues:
  - id: cue-1
    anchor: "categorías A-D"
    mode: fullscreen
    description: "Esquema de categorías A-D."
---

## Gancho

Gancho de prueba.

## Desarrollo

Explicamos las categorías A-D con claridad.

## Cierre / CTA

Comparte este vídeo.

## Notas visuales
`,
      'utf-8',
    );

    const server = await buildServer({ rootDir: tempDir });
    try {
      const getRes = await server.inject({
        method: 'GET',
        url: '/api/pieces/legacy-cue-piece',
      });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().piece.visual_cues).toEqual([
        {
          id: 'cue-1',
          anchor: 'categorías A-D',
          mode: 'fullscreen',
          description: 'Esquema de categorías A-D.',
          approved: false,
        },
      ]);

      const invalidCueRes = await server.inject({
        method: 'PATCH',
        url: '/api/pieces/legacy-cue-piece',
        payload: {
          visual_cues: [
            {
              id: 'cue-1',
              anchor: 'categorías A-D',
              mode: 'picture_in_picture',
              description: 'Modo inválido',
            },
          ],
        },
      });
      expect(invalidCueRes.statusCode).toBe(400);
    } finally {
      await server.close();
    }
  });
});
