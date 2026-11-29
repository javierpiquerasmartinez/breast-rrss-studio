import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildServer } from '../src/server/app.js';

describe('Media HTTP API (real Fastify + tempDir)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-media-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('uploads raw video to content/<slug>/media/, updates Piece.media.raw, and transitions status to to_edit', async () => {
    const server = await buildServer({ rootDir: tempDir });
    try {
      const createRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Autoexploración mamaria paso a paso',
          format: 'reel_educativo',
          status: 'to_record',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json().piece;
      expect(created.status).toBe('to_record');
      expect(created.media.raw).toBeNull();

      const fakeVideoBytes = Buffer.from('00000018ftypmp42-fake-raw-video-payload-1234567890');
      const uploadRes = await server.inject({
        method: 'POST',
        url: `/api/pieces/${created.slug}/media/raw`,
        headers: {
          'content-type': 'video/mp4',
          'x-filename': encodeURIComponent('toma cámara 1.mp4'),
        },
        payload: fakeVideoBytes,
      });

      expect(uploadRes.statusCode).toBe(200);
      const updated = uploadRes.json().piece;
      expect(updated.status).toBe('to_edit');
      expect(updated.media.raw).toBe('media/raw.mp4');
      expect(updated.media.edited).toBeNull();

      // Verify file persisted on disk in content/<slug>/media/
      const savedPath = path.join(tempDir, 'content', created.slug, 'media', 'raw.mp4');
      const savedBytes = await fs.readFile(savedPath);
      expect(savedBytes.equals(fakeVideoBytes)).toBe(true);

      // Verify piece.md on disk reflects status: to_edit and media.raw
      const pieceMd = await fs.readFile(
        path.join(tempDir, 'content', created.slug, 'piece.md'),
        'utf-8',
      );
      expect(pieceMd).toContain('status: to_edit');
      expect(pieceMd).toContain('raw: media/raw.mp4');
    } finally {
      await server.close();
    }
  });

  it('serves raw and edited videos with HTTP Range (206 Partial Content) and full 200 OK responses', async () => {
    const server = await buildServer({ rootDir: tempDir });
    try {
      const createRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Resonancia de mama con contraste',
          format: 'reel_educativo',
          status: 'to_record',
        },
      });
      const created = createRes.json().piece;

      const rawBytes = Buffer.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'); // 36 bytes
      const uploadRes = await server.inject({
        method: 'POST',
        url: `/api/pieces/${created.slug}/media/raw`,
        headers: {
          'content-type': 'video/quicktime',
          'x-filename': 'grabacion-movil.mov',
        },
        payload: rawBytes,
      });
      expect(uploadRes.statusCode).toBe(200);
      expect(uploadRes.json().piece.media.raw).toBe('media/raw.mov');

      // 1. Full GET without Range header -> 200 OK with Accept-Ranges
      const fullRes = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}/media/raw`,
      });
      expect(fullRes.statusCode).toBe(200);
      expect(fullRes.headers['accept-ranges']).toBe('bytes');
      expect(fullRes.headers['content-type']).toBe('video/quicktime');
      expect(fullRes.headers['content-length']).toBe(String(rawBytes.length));
      expect(fullRes.rawPayload.equals(rawBytes)).toBe(true);

      // 2. Bounded Range request -> 206 Partial Content
      const rangeRes = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}/media/raw`,
        headers: { range: 'bytes=0-9' },
      });
      expect(rangeRes.statusCode).toBe(206);
      expect(rangeRes.headers['accept-ranges']).toBe('bytes');
      expect(rangeRes.headers['content-type']).toBe('video/quicktime');
      expect(rangeRes.headers['content-range']).toBe('bytes 0-9/36');
      expect(rangeRes.headers['content-length']).toBe('10');
      expect(rangeRes.rawPayload.toString('utf-8')).toBe('ABCDEFGHIJ');

      // 3. Open-ended Range request -> 206 Partial Content to EOF
      const openRangeRes = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}/media/raw`,
        headers: { range: 'bytes=26-' },
      });
      expect(openRangeRes.statusCode).toBe(206);
      expect(openRangeRes.headers['content-range']).toBe('bytes 26-35/36');
      expect(openRangeRes.headers['content-length']).toBe('10');
      expect(openRangeRes.rawPayload.toString('utf-8')).toBe('0123456789');

      // 4. Out-of-bounds Range -> 416 Range Not Satisfiable
      const invalidRangeRes = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}/media/raw`,
        headers: { range: 'bytes=100-200' },
      });
      expect(invalidRangeRes.statusCode).toBe(416);
      expect(invalidRangeRes.headers['content-range']).toBe('bytes */36');

      // 5. Edited video placed in content/<slug>/media/ and referenced in metadata
      const editedBytes = Buffer.from('edited-final-video-content-000111222');
      await fs.writeFile(
        path.join(tempDir, 'content', created.slug, 'media', 'final.mp4'),
        editedBytes,
      );
      const patchRes = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${created.slug}`,
        payload: { status: 'edited', media: { edited: 'media/final.mp4' } },
      });
      expect(patchRes.statusCode).toBe(200);

      const editedRangeRes = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}/media/edited`,
        headers: { range: 'bytes=7-11' },
      });
      expect(editedRangeRes.statusCode).toBe(206);
      expect(editedRangeRes.headers['content-type']).toBe('video/mp4');
      expect(editedRangeRes.headers['content-range']).toBe(`bytes 7-11/${editedBytes.length}`);
      expect(editedRangeRes.headers['content-length']).toBe('5');
      expect(editedRangeRes.rawPayload.toString('utf-8')).toBe('final');
    } finally {
      await server.close();
    }
  });

  it('blocks path traversal attempts and validates slugs, media kinds, empty uploads, and missing media', async () => {
    const server = await buildServer({ rootDir: tempDir });
    try {
      const createRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Prueba de seguridad de medios',
          format: 'reel_educativo',
          status: 'draft',
        },
      });
      const created = createRes.json().piece;

      // Empty upload -> 400
      const emptyUpload = await server.inject({
        method: 'POST',
        url: `/api/pieces/${created.slug}/media/raw`,
        headers: { 'content-type': 'video/mp4' },
        payload: Buffer.alloc(0),
      });
      expect(emptyUpload.statusCode).toBe(400);

      // Missing media -> 404
      const missingRaw = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}/media/raw`,
      });
      expect(missingRaw.statusCode).toBe(404);

      // Invalid kind -> 400
      const invalidKind = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}/media/thumbnail`,
      });
      expect(invalidKind.statusCode).toBe(400);

      // Unknown piece -> 404
      const unknownPieceUpload = await server.inject({
        method: 'POST',
        url: '/api/pieces/no-existe/media/raw',
        headers: { 'content-type': 'video/mp4' },
        payload: Buffer.from('video-bytes'),
      });
      expect(unknownPieceUpload.statusCode).toBe(404);

      // Path traversal via slug -> 400
      const slugTraversal = await server.inject({
        method: 'GET',
        url: '/api/pieces/..%2F..%2Fetc/media/raw',
      });
      expect(slugTraversal.statusCode).toBe(400);

      // Path traversal via piece.media.raw pointing outside content/<slug>/media/
      const patchTraversal = await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${created.slug}`,
        payload: { media: { raw: '../piece.md' } },
      });
      expect(patchTraversal.statusCode).toBe(200);

      const readTraversal = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}/media/raw`,
      });
      expect(readTraversal.statusCode).toBe(400);

      // Absolute path traversal via piece.media.edited
      await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${created.slug}`,
        payload: { media: { edited: '/etc/passwd' } },
      });
      const absTraversal = await server.inject({
        method: 'GET',
        url: `/api/pieces/${created.slug}/media/edited`,
      });
      expect(absTraversal.statusCode).toBe(400);

      // Filename header with path traversal still writes safely inside content/<slug>/media/
      const safeUpload = await server.inject({
        method: 'POST',
        url: `/api/pieces/${created.slug}/media/raw`,
        headers: {
          'content-type': 'video/mp4',
          'x-filename': '../../../evil.webm',
        },
        payload: Buffer.from('safe-webm-data'),
      });
      expect(safeUpload.statusCode).toBe(200);
      expect(safeUpload.json().piece.media.raw).toBe('media/raw.webm');
    } finally {
      await server.close();
    }
  });

  it('deletes a local raw or edited video via DELETE /api/pieces/:slug/media/:kind, removes the file, and clears piece.md', async () => {
    const server = await buildServer({ rootDir: tempDir });
    try {
      const createRes = await server.inject({
        method: 'POST',
        url: '/api/pieces',
        payload: {
          title: 'Eliminación segura de vídeo local',
          format: 'reel_educativo',
          status: 'to_record',
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json().piece;

      const uploadRes = await server.inject({
        method: 'POST',
        url: `/api/pieces/${created.slug}/media/raw`,
        headers: {
          'content-type': 'video/mp4',
          'x-filename': 'bruto.mp4',
        },
        payload: Buffer.from('fake-raw-video-to-delete'),
      });
      expect(uploadRes.statusCode).toBe(200);
      expect(uploadRes.json().piece.media.raw).toBe('media/raw.mp4');

      const savedPath = path.join(tempDir, 'content', created.slug, 'media', 'raw.mp4');
      await expect(fs.access(savedPath)).resolves.toBeUndefined();

      const deleteRes = await server.inject({
        method: 'DELETE',
        url: `/api/pieces/${created.slug}/media/raw`,
      });
      expect(deleteRes.statusCode).toBe(200);
      expect(deleteRes.json().piece.media.raw).toBeNull();

      await expect(fs.access(savedPath)).rejects.toThrow();

      const pieceMd = await fs.readFile(
        path.join(tempDir, 'content', created.slug, 'piece.md'),
        'utf-8',
      );
      expect(pieceMd).toContain('raw: null');

      // Deleting again when no media is linked returns 404
      const secondDelete = await server.inject({
        method: 'DELETE',
        url: `/api/pieces/${created.slug}/media/raw`,
      });
      expect(secondDelete.statusCode).toBe(404);

      // Path traversal via piece.media.raw is blocked on DELETE too
      await server.inject({
        method: 'PATCH',
        url: `/api/pieces/${created.slug}`,
        payload: { media: { raw: '../piece.md' } },
      });
      const traversalDelete = await server.inject({
        method: 'DELETE',
        url: `/api/pieces/${created.slug}/media/raw`,
      });
      expect(traversalDelete.statusCode).toBe(400);
      await expect(
        fs.access(path.join(tempDir, 'content', created.slug, 'piece.md')),
      ).resolves.toBeUndefined();
    } finally {
      await server.close();
    }
  });

  it('excludes content/*/media/ from git via .gitignore', async () => {
    const gitignore = await fs.readFile(path.join(process.cwd(), '.gitignore'), 'utf-8');
    expect(gitignore).toContain('content/*/media/');
  });
});
