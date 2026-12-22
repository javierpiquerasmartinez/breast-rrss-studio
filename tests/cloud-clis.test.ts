import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runStudioPiecesCli } from '../src/cli/studio-pieces.js';
import { runStudioVideoEditorCli, type VideoEditorCliOptions } from '../src/cli/studio-video-editor.js';
import { buildServer } from '../src/server/app.js';
import { createCloudAuthVerifier } from '../src/server/auth.js';
import { InMemoryContextStore } from '../src/server/context-repository.js';
import { InMemoryMediaStorage } from '../src/server/media-storage.js';
import { InMemoryPieceStore } from '../src/server/piece-repository.js';

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function createTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-cli-test-'));
  tempDirs.push(dir);
  return dir;
}

async function createTestApiHarness() {
  const pieceStore = new InMemoryPieceStore();
  const contextStore = new InMemoryContextStore({
    'estilo_y_tono.md': '# Estilo y tono\n\nTono clínico cercano.',
    'formatos.md': '# Formatos\n\nReels 9:16.',
  });
  const mediaStorage = new InMemoryMediaStorage();
  const apiToken = 'cli-secret-token';

  const app = await buildServer({
    pieceStore,
    contextStore,
    mediaStorage,
    authVerifier: createCloudAuthVerifier({ apiToken }),
    docsDir: path.resolve(process.cwd(), 'docs'),
  });

  const baseUrl = 'https://studio.test';

  const customFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

    // Intercept simulated R2 presigned PUT/GET URLs
    if (url.startsWith('https://r2.test/presigned-put/')) {
      const objectKey = decodeURIComponent(url.slice('https://r2.test/presigned-put/'.length));
      const bodyBytes =
        init?.body instanceof Uint8Array
          ? Buffer.from(init.body)
          : Buffer.from(String(init?.body ?? ''));
      const headers = new Headers(init?.headers);
      mediaStorage.putObject(objectKey, bodyBytes, headers.get('content-type') ?? 'application/octet-stream');
      return new Response('', { status: 200 });
    }

    if (url.startsWith('https://r2.test/presigned-get/')) {
      const objectKey = decodeURIComponent(url.slice('https://r2.test/presigned-get/'.length));
      const stored = mediaStorage.getObject(objectKey);
      if (!stored) {
        return new Response('Not Found', { status: 404 });
      }
      return new Response(new Uint8Array(stored.data), {
        status: 200,
        headers: { 'content-type': stored.contentType },
      });
    }

    // Route API calls to in-process Fastify instance
    const parsedUrl = new URL(url);
    const reqHeaders: Record<string, string> = {};
    new Headers(init?.headers).forEach((value, key) => {
      reqHeaders[key] = value;
    });

    const injected = await app.inject({
      method: (init?.method ?? 'GET') as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      url: `${parsedUrl.pathname}${parsedUrl.search}`,
      headers: reqHeaders,
      payload: typeof init?.body === 'string' ? init.body : undefined,
    });

    return new Response(injected.body, {
      status: injected.statusCode,
      headers: injected.headers as Record<string, string>,
    });
  };

  return {
    app,
    baseUrl,
    apiToken,
    pieceStore,
    contextStore,
    mediaStorage,
    fetchImpl: customFetch,
  };
}

describe('Remote Agent CLIs (Seam 3)', () => {
  it('manages Pieces, Base de Conocimiento, and link-raw-video via remote API + R2', async () => {
    const harness = await createTestApiHarness();
    const tmpDir = await createTempDir();
    const cliEnv = {
      apiUrl: harness.baseUrl,
      apiToken: harness.apiToken,
      fetchImpl: harness.fetchImpl,
      cwd: tmpDir,
    };

    // 1. Create a Piece
    const createRes = await runStudioPiecesCli(
      ['create', '--title', 'Crioablación en mama', '--format', 'noticia_cientifica', '--status', 'radar'],
      cliEnv,
    );
    expect(createRes.exitCode).toBe(0);
    const created = JSON.parse(createRes.stdout).piece;
    expect(created.slug).toBe('crioablacion-en-mama');

    // 2. List & update Base de Conocimiento remotely
    const ctxList = await runStudioPiecesCli(['context', 'list'], cliEnv);
    expect(ctxList.exitCode).toBe(0);
    expect(JSON.parse(ctxList.stdout).documents.map((d: { name: string }) => d.name)).toContain(
      'estilo_y_tono.md',
    );

    const ctxUpdate = await runStudioPiecesCli(
      ['context', 'update', 'estilo_y_tono.md', '--content', '# Estilo y tono\n\nNuevo tono cloud.'],
      cliEnv,
    );
    expect(ctxUpdate.exitCode).toBe(0);
    expect(JSON.parse(ctxUpdate.stdout).document.content).toContain('Nuevo tono cloud.');

    const ctxGet = await runStudioPiecesCli(['context', 'get', 'estilo_y_tono.md'], cliEnv);
    expect(ctxGet.exitCode).toBe(0);
    expect(JSON.parse(ctxGet.stdout).document.content).toContain('Nuevo tono cloud.');

    // 3. link-raw-video uploads local file to R2 and moves piece to to_edit
    const localVideo = path.join(tmpDir, 'toma-raw.mp4');
    await fs.writeFile(localVideo, Buffer.from('fake-mp4-data'));

    const linkRes = await runStudioPiecesCli(
      ['link-raw-video', created.slug, localVideo],
      cliEnv,
    );
    expect(linkRes.exitCode).toBe(0);
    const linked = JSON.parse(linkRes.stdout).piece;
    expect(linked.status).toBe('to_edit');
    expect(linked.media.raw).toBe('pieces/crioablacion-en-mama/raw.mp4');
    expect(await harness.mediaStorage.objectExists('pieces/crioablacion-en-mama/raw.mp4')).toBe(true);

    // 4. link-edited-video uploads the final cut to R2 and moves piece to edited
    const editedRes = await runStudioPiecesCli(
      ['link-edited-video', created.slug, localVideo],
      cliEnv,
    );
    expect(editedRes.exitCode).toBe(0);
    const edited = JSON.parse(editedRes.stdout).piece;
    expect(edited.status).toBe('edited');
    expect(edited.media.edited).toBe('pieces/crioablacion-en-mama/edited.mp4');

    // 5. link-cover uploads the Portada without changing status and rejects other formats
    const localCover = path.join(tmpDir, 'portada.jpeg');
    await fs.writeFile(localCover, Buffer.from('fake-jpeg'));
    const coverRes = await runStudioPiecesCli(['link-cover', created.slug, localCover], cliEnv);
    expect(coverRes.exitCode).toBe(0);
    const withCover = JSON.parse(coverRes.stdout).piece;
    expect(withCover.status).toBe('edited');
    expect(withCover.media.cover).toBe('pieces/crioablacion-en-mama/cover.jpg');

    const badCover = await runStudioPiecesCli(['link-cover', created.slug, localVideo], cliEnv);
    expect(badCover.exitCode).toBe(1);
    expect(badCover.stderr).toContain('Extensión de portada');

    await harness.app.close();
  });

  it('runs studio-video-editor plan and edit remotely (downloads raw from R2 and uploads edited.mp4)', async () => {
    const harness = await createTestApiHarness();
    const tmpDir = await createTempDir();

    const piece = await harness.pieceStore.createPiece({
      slug: 'video-demo',
      title: 'Vídeo demo',
      format: 'reel_educativo',
      status: 'to_edit',
      media: { raw: 'pieces/video-demo/raw.mp4', edited: null, cover: null },
      visual_cues: [
        {
          id: 'cue-1',
          anchor: 'Dato clave',
          mode: 'overlay',
          description: 'Gráfico de porcentaje',
          approved: true,
        },
      ],
      script: {
        hook: 'Dato clave sobre cribado.',
        body: 'Explicación médica.',
        cta: 'Comparte este vídeo.',
        visual_notes: '',
      },
    });
    harness.mediaStorage.putObject('pieces/video-demo/raw.mp4', Buffer.from('raw-video-bytes'), 'video/mp4');

    const cliOpts: VideoEditorCliOptions = {
      cwd: tmpDir,
      apiUrl: harness.baseUrl,
      apiToken: harness.apiToken,
      fetchImpl: harness.fetchImpl,
      hyperframes: {
        renderCue: async ({ outputPath, specPath, cue }) => {
          await fs.mkdir(path.dirname(outputPath), { recursive: true });
          await fs.writeFile(specPath, '<html></html>', 'utf-8');
          await fs.writeFile(outputPath, Buffer.from('graphic-bytes'));
          return {
            cueId: cue.id,
            mode: cue.mode,
            durationSec: cue.durationSec,
            specPath,
            outputPath,
            relativeOutputPath: `media/graphics/${cue.outputFilename}`,
          };
        },
      },
      capcut: {
        assemble: async ({ manifest }) => {
          await fs.mkdir(manifest.output.projectDir, { recursive: true });
          await fs.mkdir(path.dirname(manifest.output.editedVideoPath), { recursive: true });
          await fs.writeFile(manifest.output.editedVideoPath, Buffer.from('edited-final-mp4'));
          return {
            projectDir: manifest.output.projectDir,
            editedVideoPath: manifest.output.editedVideoPath,
            editedVideoRelativePath: manifest.output.editedVideoRelativePath,
            manifestPath: path.join(manifest.output.projectDir, 'draft_content.json'),
          };
        },
      },
    };

    const planRes = await runStudioVideoEditorCli(['plan', piece.slug], cliOpts);
    expect(planRes.exitCode).toBe(0);
    expect(JSON.parse(planRes.stdout).plan.slug).toBe('video-demo');

    const editRes = await runStudioVideoEditorCli(['edit', piece.slug], cliOpts);
    expect(editRes.exitCode).toBe(0);
    const updated = await harness.pieceStore.getPiece('video-demo');
    expect(updated?.status).toBe('edited');
    expect(updated?.media.edited).toBe('pieces/video-demo/edited.mp4');
    expect(await harness.mediaStorage.objectExists('pieces/video-demo/edited.mp4')).toBe(true);

    await harness.app.close();
  });
});
