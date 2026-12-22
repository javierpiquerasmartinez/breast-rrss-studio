import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createTestApp } from './helpers/test-server.js';

describe('Discarded archive & Board filters HTTP API (real Fastify + tempDir)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-filters-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('excludes discarded Pieces by default, lists them in archive queries, and restores to radar or draft', async () => {
    const { app: server } = await createTestApp();
    try {
      const activeRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Ecografía mamaria en mujeres jóvenes',
          format: 'reel_educativo',
          status: 'radar',
        },
      });
      expect(activeRes.statusCode).toBe(201);

      const candidateRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Mito sobre desodorantes y cáncer de mama',
          format: 'mito_vs_realidad',
          status: 'radar',
        },
      });
      expect(candidateRes.statusCode).toBe(201);
      const candidateSlug = candidateRes.json().piece.slug as string;

      // Discard the candidate piece
      const discardRes = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${candidateSlug}`,
        payload: { status: 'discarded' },
      });
      expect(discardRes.statusCode).toBe(200);
      expect(discardRes.json().piece.status).toBe('discarded');

      // Persisted in store
      const persistedRes = await server.inject({
        method: 'GET',
        url: `/api/pieces/${candidateSlug}`,
      });
      expect(persistedRes.statusCode).toBe(200);
      expect(persistedRes.json().piece.status).toBe('discarded');

      // Default GET /api/pieces excludes discarded pieces
      const defaultListRes = await server.inject({
        method: 'GET',
        url: '/api/pieces',
      });
      expect(defaultListRes.statusCode).toBe(200);
      const defaultSlugs = defaultListRes
        .json()
        .pieces.map((p: { slug: string }) => p.slug);
      expect(defaultSlugs).toEqual(['ecografia-mamaria-en-mujeres-jovenes']);

      // Archive query (?status=discarded) returns only discarded pieces
      const archiveRes = await server.inject({
        method: 'GET',
        url: '/api/pieces?status=discarded',
      });
      expect(archiveRes.statusCode).toBe(200);
      expect(archiveRes.json().pieces).toHaveLength(1);
      expect(archiveRes.json().pieces[0].slug).toBe(candidateSlug);
      expect(archiveRes.json().pieces[0].status).toBe('discarded');

      // ?includeDiscarded=true returns both active and discarded pieces
      const allRes = await server.inject({
        method: 'GET',
        url: '/api/pieces?includeDiscarded=true',
      });
      expect(allRes.statusCode).toBe(200);
      expect(allRes.json().pieces).toHaveLength(2);

      // Restore to draft
      const restoreDraftRes = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${candidateSlug}`,
        payload: { status: 'draft' },
      });
      expect(restoreDraftRes.statusCode).toBe(200);
      expect(restoreDraftRes.json().piece.status).toBe('draft');

      // Now appears in default active board again and archive is empty
      const afterRestoreList = await server.inject({
        method: 'GET',
        url: '/api/pieces',
      });
      expect(afterRestoreList.json().pieces).toHaveLength(2);

      const emptyArchive = await server.inject({
        method: 'GET',
        url: '/api/pieces?status=discarded',
      });
      expect(emptyArchive.json().pieces).toHaveLength(0);

      // Discard again and restore back to radar
      await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${candidateSlug}`,
        payload: { status: 'discarded' },
      });
      const restoreRadarRes = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${candidateSlug}`,
        payload: { status: 'radar' },
      });
      expect(restoreRadarRes.statusCode).toBe(200);
      expect(restoreRadarRes.json().piece.status).toBe('radar');
    } finally {
      await server.close();
    }
  });

  it('filters Pieces by text query across title and script content (case and accent insensitive)', async () => {
    const { app: server } = await createTestApp();
    try {
      await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Mamografía 3D o tomosíntesis',
          format: 'reel_educativo',
          status: 'draft',
          script: {
            hook: '¿Por qué a veces pedimos tomosíntesis?',
            body: 'Obtiene cortes milimétricos del tejido mamario.',
            cta: 'Guarda este vídeo.',
            visual_notes: 'Animación de capas en 3D.',
          },
        },
      });

      await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Autoexploración mamaria paso a paso',
          format: 'evergreen',
          status: 'to_record',
          script: {
            hook: 'Conocer tus mamas ayuda a detectar cambios.',
            body: 'No sustituye a la mamografía de cribado.',
            cta: 'Comparte con quien lo necesite.',
            visual_notes: 'Esquema cuadrantes mamarios.',
          },
        },
      });

      await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Biopsia con aguja gruesa',
          format: 'mito_vs_realidad',
          status: 'radar',
          script: {
            hook: 'Se realiza con anestesia local.',
            body: 'El procedimiento dura pocos minutos.',
            cta: 'Pregunta tus dudas.',
            visual_notes: '',
          },
        },
      });

      // Accent-insensitive title match ("mamografia" matches "Mamografía" and body "mamografía")
      const mamografiaRes = await server.inject({
        method: 'GET',
        url: '/api/pieces?q=mamografia',
      });
      expect(mamografiaRes.statusCode).toBe(200);
      const mamografiaSlugs = mamografiaRes
        .json()
        .pieces.map((p: { slug: string }) => p.slug)
        .sort();
      expect(mamografiaSlugs).toEqual([
        'autoexploracion-mamaria-paso-a-paso',
        'mamografia-3d-o-tomosintesis',
      ]);

      // Script body / hook match ("anestesia")
      const anestesiaRes = await server.inject({
        method: 'GET',
        url: '/api/pieces?q=ANESTESIA',
      });
      expect(anestesiaRes.statusCode).toBe(200);
      expect(anestesiaRes.json().pieces.map((p: { slug: string }) => p.slug)).toEqual([
        'biopsia-con-aguja-gruesa',
      ]);

      // Visual notes match ("cuadrantes")
      const visualRes = await server.inject({
        method: 'GET',
        url: '/api/pieces?q=cuadrantes',
      });
      expect(visualRes.statusCode).toBe(200);
      expect(visualRes.json().pieces.map((p: { slug: string }) => p.slug)).toEqual([
        'autoexploracion-mamaria-paso-a-paso',
      ]);
    } finally {
      await server.close();
    }
  });

  it('filters Pieces by format, platformStatus, specific platform, and combined criteria, and rejects invalid query params', async () => {
    const { app: server } = await createTestApp();
    try {
      await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Guía rápida de cribado mamario',
          format: 'reel_educativo',
          status: 'edited',
          platforms: {
            instagram: {
              status: 'scheduled',
              scheduled_at: '2026-12-02T10:00:00.000Z',
              published_at: null,
              copy: '',
              hashtags: [],
            },
            tiktok: {
              status: 'pending',
              scheduled_at: null,
              published_at: null,
              copy: '',
              hashtags: [],
            },
            youtube: {
              status: 'not_applicable',
              scheduled_at: null,
              published_at: null,
              copy: '',
              hashtags: [],
            },
          },
        },
      });

      await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Noticia sobre cribado con inteligencia artificial',
          format: 'noticia_cientifica',
          status: 'published',
          platforms: {
            instagram: {
              status: 'published',
              scheduled_at: '2026-11-28T10:00:00.000Z',
              published_at: '2026-11-28T10:05:00.000Z',
              copy: '',
              hashtags: [],
            },
            tiktok: {
              status: 'scheduled',
              scheduled_at: '2026-12-03T10:00:00.000Z',
              published_at: null,
              copy: '',
              hashtags: [],
            },
            youtube: {
              status: 'pending',
              scheduled_at: null,
              published_at: null,
              copy: '',
              hashtags: [],
            },
          },
        },
      });

      await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Duda frecuente sobre quistes benignos',
          format: 'evergreen',
          status: 'draft',
        },
      });

      // Filter by format
      const formatRes = await server.inject({
        method: 'GET',
        url: '/api/pieces?format=evergreen',
      });
      expect(formatRes.statusCode).toBe(200);
      expect(formatRes.json().pieces.map((p: { slug: string }) => p.slug)).toEqual([
        'duda-frecuente-sobre-quistes-benignos',
      ]);

      // Filter by platformStatus across any platform
      const anyScheduledRes = await server.inject({
        method: 'GET',
        url: '/api/pieces?platformStatus=scheduled',
      });
      expect(anyScheduledRes.statusCode).toBe(200);
      expect(
        anyScheduledRes.json().pieces.map((p: { slug: string }) => p.slug).sort(),
      ).toEqual([
        'guia-rapida-de-cribado-mamario',
        'noticia-sobre-cribado-con-inteligencia-artificial',
      ]);

      // Filter by specific platform + platformStatus
      const igPublishedRes = await server.inject({
        method: 'GET',
        url: '/api/pieces?platform=instagram&platformStatus=published',
      });
      expect(igPublishedRes.statusCode).toBe(200);
      expect(igPublishedRes.json().pieces.map((p: { slug: string }) => p.slug)).toEqual([
        'noticia-sobre-cribado-con-inteligencia-artificial',
      ]);

      const ytNotApplicableRes = await server.inject({
        method: 'GET',
        url: '/api/pieces?platform=youtube&platformStatus=not_applicable',
      });
      expect(ytNotApplicableRes.statusCode).toBe(200);
      expect(
        ytNotApplicableRes.json().pieces.map((p: { slug: string }) => p.slug),
      ).toEqual(['guia-rapida-de-cribado-mamario']);

      // Combined query: q + format + platformStatus
      const combinedRes = await server.inject({
        method: 'GET',
        url: '/api/pieces?q=cribado&format=reel_educativo&platformStatus=scheduled',
      });
      expect(combinedRes.statusCode).toBe(200);
      expect(combinedRes.json().pieces.map((p: { slug: string }) => p.slug)).toEqual([
        'guia-rapida-de-cribado-mamario',
      ]);

      // Rejects invalid query parameters
      const badStatus = await server.inject({
        method: 'GET',
        url: '/api/pieces?status=inventado',
      });
      expect(badStatus.statusCode).toBe(400);

      const badPlatformStatus = await server.inject({
        method: 'GET',
        url: '/api/pieces?platformStatus=inventado',
      });
      expect(badPlatformStatus.statusCode).toBe(400);

      const badPlatform = await server.inject({
        method: 'GET',
        url: '/api/pieces?platform=facebook',
      });
      expect(badPlatform.statusCode).toBe(400);
    } finally {
      await server.close();
    }
  });
});
