import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createTestApp } from './helpers/test-server.js';

describe('Platforms & Editorial Calendar HTTP API (real Fastify + tempDir)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-cal-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('updates each platform independently and preserves omitted fields in YAML frontmatter', async () => {
    const { app: server } = await createTestApp();
    try {
      const createRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Microcalcificaciones en mamografía: qué son',
          format: 'reel_educativo',
          status: 'edited',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const { slug } = createRes.json().piece;

      // Configure Instagram copy/hashtags + scheduled, TikTok not_applicable
      const firstPatch = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${slug}`,
        payload: {
          platforms: {
            instagram: {
              status: 'scheduled',
              scheduled_at: '2026-12-03',
              copy: 'Las microcalcificaciones son hallazgos muy frecuentes y la mayoría son benignas.',
              hashtags: ['#mamografia', '#radiologiamamaria'],
            },
            tiktok: {
              status: 'not_applicable',
            },
          },
        },
      });

      expect(firstPatch.statusCode).toBe(200);
      expect(firstPatch.json().piece.status).toBe('edited');
      expect(firstPatch.json().piece.platforms).toEqual({
        instagram: {
          status: 'scheduled',
          scheduled_at: '2026-12-03',
          published_at: null,
          copy: 'Las microcalcificaciones son hallazgos muy frecuentes y la mayoría son benignas.',
          hashtags: ['#mamografia', '#radiologiamamaria'],
        },
        tiktok: {
          status: 'not_applicable',
          scheduled_at: null,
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
      });

      // Reschedule Instagram date ONLY — must preserve copy and hashtags!
      const secondPatch = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${slug}`,
        payload: {
          platforms: {
            instagram: {
              scheduled_at: '2026-12-06',
            },
          },
        },
      });

      expect(secondPatch.statusCode).toBe(200);
      expect(secondPatch.json().piece.platforms.instagram).toEqual({
        status: 'scheduled',
        scheduled_at: '2026-12-06',
        published_at: null,
        copy: 'Las microcalcificaciones son hallazgos muy frecuentes y la mayoría son benignas.',
        hashtags: ['#mamografia', '#radiologiamamaria'],
      });

      // Verify persisted state via GET
      const getRes = await server.inject({ method: 'GET', url: `/api/pieces/${slug}` });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().piece.platforms.instagram.scheduled_at).toBe('2026-12-06');
      expect(getRes.json().piece.platforms.instagram.hashtags).toContain('#radiologiamamaria');
      expect(getRes.json().piece.platforms.tiktok.status).toBe('not_applicable');
    } finally {
      await server.close();
    }
  });

  it('automatically transitions Piece status to published when at least one platform is marked published while preserving remaining platforms', async () => {
    const { app: server } = await createTestApp();
    try {
      const createRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Ecografía vs. mamografía: cuándo se usa cada una',
          format: 'reel_educativo',
          status: 'edited',
          platforms: {
            instagram: {
              status: 'scheduled',
              scheduled_at: '2026-12-01',
              published_at: null,
              copy: 'Copy IG',
              hashtags: ['#ecografia'],
            },
            tiktok: {
              status: 'scheduled',
              scheduled_at: '2026-12-04',
              published_at: null,
              copy: 'Copy TT',
              hashtags: ['#tiktoksalud'],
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
      expect(createRes.statusCode).toBe(201);
      const { slug } = createRes.json().piece;
      expect(createRes.json().piece.status).toBe('edited');

      // Mark only Instagram as published (without providing published_at -> should auto-fill YYYY-MM-DD)
      const publishRes = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${slug}`,
        payload: {
          platforms: {
            instagram: {
              status: 'published',
            },
          },
        },
      });

      expect(publishRes.statusCode).toBe(200);
      const publishedPiece = publishRes.json().piece;
      expect(publishedPiece.status).toBe('published');
      expect(publishedPiece.platforms.instagram.status).toBe('published');
      expect(publishedPiece.platforms.instagram.published_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      // Remaining platforms keep their scheduled/pending state and dates intact
      expect(publishedPiece.platforms.tiktok).toEqual({
        status: 'scheduled',
        scheduled_at: '2026-12-04',
        published_at: null,
        copy: 'Copy TT',
        hashtags: ['#tiktoksalud'],
      });
      expect(publishedPiece.platforms.youtube.status).toBe('pending');

      // Verify persisted state via GET
      const getRes = await server.inject({ method: 'GET', url: `/api/pieces/${slug}` });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().piece.status).toBe('published');
      expect(getRes.json().piece.platforms.tiktok.scheduled_at).toBe('2026-12-04');
    } finally {
      await server.close();
    }
  });

  it('projects scheduled and published platform events via GET /api/calendar with filtering and excludes discarded/pending/not_applicable', async () => {
    const { app: server } = await createTestApp();
    try {
      // Piece 1: partially published (IG published on Dec 01, TT scheduled Dec 05, YT pending)
      await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Autoexploración mamaria: mitos y realidad',
          slug: 'autoexploracion-mitos',
          format: 'mito_vs_realidad',
          status: 'published',
          platforms: {
            instagram: {
              status: 'published',
              scheduled_at: '2026-12-01',
              published_at: '2026-12-01',
              copy: 'Copy IG autoexploración',
              hashtags: ['#saludmamaria'],
            },
            tiktok: {
              status: 'scheduled',
              scheduled_at: '2026-12-05',
              published_at: null,
              copy: 'Copy TT autoexploración',
              hashtags: ['#mitos'],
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

      // Piece 2: edited (YT scheduled Dec 03, IG not_applicable, TT pending)
      await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'BI-RADS 3 explicado en 60 segundos',
          slug: 'birads-3-explicado',
          format: 'reel_educativo',
          status: 'edited',
          platforms: {
            instagram: {
              status: 'not_applicable',
              scheduled_at: null,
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
              status: 'scheduled',
              scheduled_at: '2026-12-03',
              published_at: null,
              copy: 'Short sobre BI-RADS 3',
              hashtags: ['#birads'],
            },
          },
        },
      });

      // Piece 3: discarded with a scheduled date -> must NOT appear in calendar
      await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Tema descartado',
          slug: 'tema-descartado',
          format: 'evergreen',
          status: 'discarded',
          platforms: {
            instagram: {
              status: 'scheduled',
              scheduled_at: '2026-12-02',
              published_at: null,
              copy: '',
              hashtags: [],
            },
          },
        },
      });

      // Unfiltered GET /api/calendar
      const allRes = await server.inject({
        method: 'GET',
        url: '/api/calendar',
      });
      expect(allRes.statusCode).toBe(200);
      const { events } = allRes.json();
      expect(events).toHaveLength(3);
      expect(events.map((e: { id: string; date: string; platformStatus: string }) => ({
        id: e.id,
        date: e.date,
        platformStatus: e.platformStatus,
      }))).toEqual([
        { id: 'autoexploracion-mitos:instagram', date: '2026-12-01', platformStatus: 'published' },
        { id: 'birads-3-explicado:youtube', date: '2026-12-03', platformStatus: 'scheduled' },
        { id: 'autoexploracion-mitos:tiktok', date: '2026-12-05', platformStatus: 'scheduled' },
      ]);

      // Date range filter
      const rangeRes = await server.inject({
        method: 'GET',
        url: '/api/calendar?from=2026-12-02&to=2026-12-04',
      });
      expect(rangeRes.statusCode).toBe(200);
      expect(rangeRes.json().events).toHaveLength(1);
      expect(rangeRes.json().events[0]).toMatchObject({
        slug: 'birads-3-explicado',
        platform: 'youtube',
        date: '2026-12-03',
      });

      // Platform filter
      const platformRes = await server.inject({
        method: 'GET',
        url: '/api/calendar?platform=tiktok',
      });
      expect(platformRes.statusCode).toBe(200);
      expect(platformRes.json().events).toHaveLength(1);
      expect(platformRes.json().events[0]).toMatchObject({
        slug: 'autoexploracion-mitos',
        platform: 'tiktok',
        date: '2026-12-05',
      });

      // Invalid platform filter -> 400
      const invalidPlatform = await server.inject({
        method: 'GET',
        url: '/api/calendar?platform=linkedin',
      });
      expect(invalidPlatform.statusCode).toBe(400);

      // Reschedule via PATCH and verify calendar reflects new date
      const rescheduleRes = await server.inject({
        method: 'PATCH',
        url: '/api/pieces/autoexploracion-mitos',
        payload: {
          platforms: {
            tiktok: {
              scheduled_at: '2026-12-08',
            },
          },
        },
      });
      expect(rescheduleRes.statusCode).toBe(200);

      const afterReschedule = await server.inject({
        method: 'GET',
        url: '/api/calendar?platform=tiktok',
      });
      expect(afterReschedule.statusCode).toBe(200);
      expect(afterReschedule.json().events[0].date).toBe('2026-12-08');
    } finally {
      await server.close();
    }
  });
});
