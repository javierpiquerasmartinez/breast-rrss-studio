import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildServer } from '../src/server/app.js';

describe('Pieces HTTP API (real Fastify + tempDir)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('lists existing Pieces parsed from content/<slug>/piece.md files', async () => {
    const pieceDir = path.join(tempDir, 'content', 'densidad-mamaria');
    await fs.mkdir(pieceDir, { recursive: true });
    await fs.writeFile(
      path.join(pieceDir, 'piece.md'),
      `---
slug: densidad-mamaria
title: ¿Qué significa tener mama densa en una mamografía?
status: draft
format: reel_educativo
style_example: true
created_at: "2026-11-20T09:00:00.000Z"
updated_at: "2026-11-21T10:30:00.000Z"
sources:
  - title: "ACR Appropriateness Criteria: Breast Cancer Screening"
    url: "https://www.acr.org/Clinical-Resources/ACR-Appropriateness-Criteria"
    date: "2025-05-01"
    summary: "Guía de cribado en mujeres con tejido mamario denso."
---

## Gancho

Si en tu informe pone "mama densa", no significa que tengas nada malo.

## Desarrollo

La densidad mamaria describe la proporción de tejido fibroglandular frente a tejido graso.

## Cierre / CTA

Guarda este vídeo para tu próxima revisión.

## Notas visuales

Mostrar comparativa esquemática de densidad A-D en pantalla completa.
`,
      'utf-8',
    );

    const server = await buildServer({ rootDir: tempDir });
    try {
      const response = await server.inject({
        method: 'GET',
        url: '/api/pieces',
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.pieces).toHaveLength(1);
      expect(body.pieces[0]).toMatchObject({
        slug: 'densidad-mamaria',
        title: '¿Qué significa tener mama densa en una mamografía?',
        status: 'draft',
        format: 'reel_educativo',
        style_example: true,
        sources: [
          {
            title: 'ACR Appropriateness Criteria: Breast Cancer Screening',
            url: 'https://www.acr.org/Clinical-Resources/ACR-Appropriateness-Criteria',
            date: '2025-05-01',
            summary: 'Guía de cribado en mujeres con tejido mamario denso.',
          },
        ],
        visual_cues: [],
        platforms: {
          instagram: { status: 'pending', scheduled_at: null, published_at: null, copy: '', hashtags: [] },
          tiktok: { status: 'pending', scheduled_at: null, published_at: null, copy: '', hashtags: [] },
          youtube: { status: 'pending', scheduled_at: null, published_at: null, copy: '', hashtags: [] },
        },
        media: {
          raw: null,
          edited: null,
        },
        script: {
          hook: 'Si en tu informe pone "mama densa", no significa que tengas nada malo.',
          body: 'La densidad mamaria describe la proporción de tejido fibroglandular frente a tejido graso.',
          cta: 'Guarda este vídeo para tu próxima revisión.',
          visual_notes: 'Mostrar comparativa esquemática de densidad A-D en pantalla completa.',
        },
      });
    } finally {
      await server.close();
    }
  });

  it('returns an empty list when content directory does not exist yet', async () => {
    const server = await buildServer({ rootDir: tempDir });
    try {
      const response = await server.inject({ method: 'GET', url: '/api/pieces' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ pieces: [] });
    } finally {
      await server.close();
    }
  });

  it('creates a new Piece on disk with valid YAML frontmatter and deduplicates slugs', async () => {
    const server = await buildServer({ rootDir: tempDir });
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
      expect(firstPiece.format).toBe('evergreen');

      const fileOnDisk = await fs.readFile(
        path.join(tempDir, 'content', firstPiece.slug, 'piece.md'),
        'utf-8',
      );
      expect(fileOnDisk).toContain('slug: cuando-hacerse-la-primera-mamografia');
      expect(fileOnDisk).toContain('status: radar');
      expect(fileOnDisk).toContain('## Gancho');
      expect(fileOnDisk).toContain('## Desarrollo');
      expect(fileOnDisk).toContain('## Cierre / CTA');
      expect(fileOnDisk).toContain('## Notas visuales');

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
    } finally {
      await server.close();
    }
  });

  it('persists status transitions on disk while preserving existing frontmatter and script', async () => {
    const server = await buildServer({ rootDir: tempDir });
    try {
      const createRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Biopsia de mama: duele o no duele',
          format: 'mito_vs_realidad',
          status: 'draft',
          style_example: true,
          sources: [
            {
              title: 'EUSOBI Patient Information on Breast Biopsy',
              url: 'https://www.eusobi.org/patients/',
              date: '2025-02-10',
              summary: 'Información validada para pacientes sobre biopsia con aguja gruesa.',
            },
          ],
          script: {
            hook: 'La palabra biopsia asusta, pero la prueba no es lo que imaginas.',
            body: 'Se realiza con anestesia local y guía ecográfica.',
            cta: 'Comparte este vídeo con alguien que tenga cita pronto.',
            visual_notes: 'Animación breve del procedimiento con anestesia local.',
          },
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json().piece;

      const patchRes = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${created.slug}`,
        payload: { status: 'to_record' },
      });

      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().piece.status).toBe('to_record');

      const rawDisk = await fs.readFile(
        path.join(tempDir, 'content', created.slug, 'piece.md'),
        'utf-8',
      );
      expect(rawDisk).toContain('status: to_record');

      const getRes = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}`,
      });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().piece).toMatchObject({
        slug: created.slug,
        status: 'to_record',
        style_example: true,
        sources: [
          {
            title: 'EUSOBI Patient Information on Breast Biopsy',
            url: 'https://www.eusobi.org/patients/',
          },
        ],
        script: {
          hook: 'La palabra biopsia asusta, pero la prueba no es lo que imaginas.',
          body: 'Se realiza con anestesia local y guía ecográfica.',
        },
      });
    } finally {
      await server.close();
    }
  });

  it('rejects invalid payloads, duplicate explicit slugs, and unknown slugs with proper HTTP status codes', async () => {
    const server = await buildServer({ rootDir: tempDir });
    try {
      const emptyTitle = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: { title: '   ', status: 'radar' },
      });
      expect(emptyTitle.statusCode).toBe(400);

      const invalidStatus = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: { title: 'Test', status: 'inventado' },
      });
      expect(invalidStatus.statusCode).toBe(400);

      const explicitCreate = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: { title: 'Primera', slug: 'mi-pieza', status: 'radar' },
      });
      expect(explicitCreate.statusCode).toBe(201);

      const duplicateExplicit = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: { title: 'Segunda', slug: 'mi-pieza', status: 'radar' },
      });
      expect(duplicateExplicit.statusCode).toBe(409);

      const invalidPatchStatus = await server.inject({
        method: 'PATCH',
        url: '/api/pieces/mi-pieza',
        payload: { status: 'no_existe' },
      });
      expect(invalidPatchStatus.statusCode).toBe(400);

      const missingPiece = await server.inject({
        method: 'PATCH',
        url: '/api/pieces/no-existe',
        payload: { status: 'draft' },
      });
      expect(missingPiece.statusCode).toBe(404);

      const invalidSlugParam = await server.inject({
        method: 'GET',
        url: '/api/pieces/..%2Fsecret',
      });
      expect(invalidSlugParam.statusCode).toBe(400);
    } finally {
      await server.close();
    }
  });

  it('serves the static web application and SPA fallback alongside API routes', async () => {
    const staticDir = path.join(tempDir, 'dist', 'web');
    await fs.mkdir(staticDir, { recursive: true });
    await fs.writeFile(
      path.join(staticDir, 'index.html'),
      '<!doctype html><html><body>Breast RRSS Studio</body></html>',
      'utf-8',
    );

    const server = await buildServer({ rootDir: tempDir, staticDir });
    try {
      const rootRes = await server.inject({ method: 'GET', url: '/' });
      expect(rootRes.statusCode).toBe(200);
      expect(rootRes.body).toContain('Breast RRSS Studio');

      const healthRes = await server.inject({ method: 'GET', url: '/api/health' });
      expect(healthRes.statusCode).toBe(200);
      expect(healthRes.json()).toEqual({ ok: true });

      const unknownApi = await server.inject({ method: 'GET', url: '/api/unknown' });
      expect(unknownApi.statusCode).toBe(404);
    } finally {
      await server.close();
    }
  });

  it('parses the repository sample Pieces in content/ cleanly', async () => {
    const server = await buildServer({ rootDir: process.cwd() });
    try {
      const response = await server.inject({ method: 'GET', url: '/api/pieces' });
      expect(response.statusCode).toBe(200);
      const { pieces } = response.json();
      expect(pieces.length).toBeGreaterThanOrEqual(3);
    } finally {
      await server.close();
    }
  });
});
