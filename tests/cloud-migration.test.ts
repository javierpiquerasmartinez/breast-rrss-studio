import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createLocalBackup } from '../scripts/backup-local.js';
import { migrateLocalToCloud } from '../scripts/migrate-to-cloud.js';
import { StudioApiClient } from '../src/cli/studio-api-client.js';
import { buildServer } from '../src/server/app.js';
import { createCloudAuthVerifier } from '../src/server/auth.js';
import { InMemoryContextStore } from '../src/server/context-repository.js';
import { InMemoryMediaStorage } from '../src/server/media-storage.js';
import { InMemoryPieceStore } from '../src/server/piece-repository.js';
import { serializePieceMarkdown } from '../src/shared/piece.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function createFakeMacMiniRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-migrate-'));
  tempDirs.push(dir);

  // Create local context/
  await fs.mkdir(path.join(dir, 'context', 'ejemplos_aprobados'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'context', 'estilo_y_tono.md'),
    '# Estilo y tono\n\nVoz real editada por la doctora en su Mac Mini.\n',
    'utf-8',
  );
  await fs.writeFile(
    path.join(dir, 'context', 'ejemplos_aprobados', 'ejemplo-1.md'),
    '# Ejemplo 1\n\nGuion de ejemplo.\n',
    'utf-8',
  );

  // Create two local pieces (one draft without video, one edited with raw + edited + thumbnail)
  const draftSlug = 'guion-en-progreso';
  await fs.mkdir(path.join(dir, 'content', draftSlug), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'content', draftSlug, 'piece.md'),
    serializePieceMarkdown({
      slug: draftSlug,
      title: 'Guion en progreso',
      status: 'draft',
      format: 'reel_educativo',
      style_example: false,
      created_at: '2026-12-01T10:00:00.000Z',
      updated_at: '2026-12-10T10:00:00.000Z',
      sources: [{ title: 'SEDIM', url: 'https://sedim.es', date: '2026', summary: 'Guía' }],
      visual_cues: [],
      platforms: {
        instagram: { status: 'pending', scheduled_at: null, published_at: null, copy: 'Copy IG', hashtags: [] },
        tiktok: { status: 'pending', scheduled_at: null, published_at: null, copy: '', hashtags: [] },
        youtube: { status: 'pending', scheduled_at: null, published_at: null, copy: '', hashtags: [] },
      },
      media: { raw: null, edited: null, cover: null },
      script: { hook: 'Gancho local', body: 'Desarrollo local', cta: 'CTA', visual_notes: '' },
    }),
    'utf-8',
  );

  const editedSlug = 'pieza-ya-editada';
  await fs.mkdir(path.join(dir, 'content', editedSlug, 'media'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'content', editedSlug, 'piece.md'),
    serializePieceMarkdown({
      slug: editedSlug,
      title: 'Pieza ya editada',
      status: 'edited',
      format: 'evergreen',
      style_example: true,
      created_at: '2026-11-20T10:00:00.000Z',
      updated_at: '2026-12-15T10:00:00.000Z',
      sources: [],
      visual_cues: [],
      platforms: {
        instagram: { status: 'scheduled', scheduled_at: '2026-12-25', published_at: null, copy: '', hashtags: [] },
        tiktok: { status: 'pending', scheduled_at: null, published_at: null, copy: '', hashtags: [] },
        youtube: { status: 'pending', scheduled_at: null, published_at: null, copy: '', hashtags: [] },
      },
      media: { raw: 'media/raw.mov', edited: 'media/edited.mp4', cover: 'media/cover.jpg' },
      script: { hook: 'Gancho editado', body: 'Cuerpo editado', cta: 'Cierre', visual_notes: '' },
    }),
    'utf-8',
  );
  await fs.writeFile(path.join(dir, 'content', editedSlug, 'media', 'raw.mov'), Buffer.from('raw-mov-bytes'));
  await fs.writeFile(path.join(dir, 'content', editedSlug, 'media', 'edited.mp4'), Buffer.from('edited-mp4-bytes'));
  await fs.writeFile(path.join(dir, 'content', editedSlug, 'media', 'cover.jpg'), Buffer.from('jpg-bytes'));
  await fs.writeFile(path.join(dir, 'content', editedSlug, 'media', 'thumbnail.png'), Buffer.from('png-bytes'));

  return dir;
}

describe('Local Backup and Idempotent Cloud Migration (Seam 4)', () => {
  it('creates a complete local backup of content/ and context/ with manifest', async () => {
    const repoDir = await createFakeMacMiniRepo();
    const backup = await createLocalBackup({ rootDir: repoDir });

    expect(backup.piecesCount).toBe(2);
    expect(backup.contextCount).toBe(2);
    expect(backup.mediaCount).toBe(4);

    const backedUpScript = await fs.readFile(
      path.join(backup.backupDir, 'content', 'guion-en-progreso', 'piece.md'),
      'utf-8',
    );
    expect(backedUpScript).toContain('Gancho local');
  });

  it('migrates Pieces, Base de Conocimiento, and portable media idempotently without regressing status', async () => {
    const repoDir = await createFakeMacMiniRepo();
    const pieceStore = new InMemoryPieceStore();
    const contextStore = new InMemoryContextStore();
    const mediaStorage = new InMemoryMediaStorage();
    const apiToken = 'migrate-token';

    const app = await buildServer({
      pieceStore,
      contextStore,
      mediaStorage,
      authVerifier: createCloudAuthVerifier({ apiToken }),
      docsDir: path.resolve(process.cwd(), 'docs'),
    });

    const fetchImpl: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith('https://r2.test/presigned-put/')) {
        const objectKey = decodeURIComponent(url.slice('https://r2.test/presigned-put/'.length));
        const bodyBytes =
          init?.body instanceof Uint8Array ? Buffer.from(init.body) : Buffer.from(String(init?.body ?? ''));
        mediaStorage.putObject(objectKey, bodyBytes, 'application/octet-stream');
        return new Response('', { status: 200 });
      }
      const parsed = new URL(url);
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((v, k) => {
        headers[k] = v;
      });
      const res = await app.inject({
        method: (init?.method ?? 'GET') as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        url: `${parsed.pathname}${parsed.search}`,
        headers,
        payload: typeof init?.body === 'string' ? init.body : undefined,
      });
      return new Response(res.body, {
        status: res.statusCode,
        headers: res.headers as Record<string, string>,
      });
    };

    const client = new StudioApiClient({
      apiUrl: 'https://studio.test',
      apiToken,
      fetchImpl,
    });

    // First run
    const report1 = await migrateLocalToCloud({ rootDir: repoDir, client });
    expect(report1.contextUploaded).toBe(2);
    expect(report1.piecesCreated).toBe(2);
    expect(report1.piecesUpdated).toBe(0);
    expect(report1.mediaUploaded).toBe(4);
    expect(report1.errors).toEqual([]);

    const editedPiece = await pieceStore.getPiece('pieza-ya-editada');
    expect(editedPiece?.status).toBe('edited'); // Did NOT regress to to_edit!
    expect(editedPiece?.media.raw).toBe('pieces/pieza-ya-editada/raw.mov');
    expect(editedPiece?.media.edited).toBe('pieces/pieza-ya-editada/edited.mp4');
    expect(editedPiece?.media.cover).toBe('pieces/pieza-ya-editada/cover.jpg');
    expect(await mediaStorage.objectExists('pieces/pieza-ya-editada/thumbnail.png')).toBe(true);
    // Migrates oldest first so the board keeps the local most-recent-first order
    expect((await pieceStore.listPieces()).map((piece) => piece.slug)).toEqual([
      'pieza-ya-editada',
      'guion-en-progreso',
    ]);

    const ctxDoc = await contextStore.getDocument('estilo_y_tono.md');
    expect(ctxDoc?.content).toContain('Voz real editada por la doctora');

    // Second run is idempotent (updates without duplicating)
    const report2 = await migrateLocalToCloud({ rootDir: repoDir, client });
    expect(report2.piecesCreated).toBe(0);
    expect(report2.piecesUpdated).toBe(2);
    expect((await pieceStore.listPieces()).length).toBe(2);

    await app.close();
  });
});
