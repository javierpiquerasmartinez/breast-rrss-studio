import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runStudioPiecesCli } from '../src/cli/studio-pieces.js';
import { parsePieceMarkdown, PieceSchema } from '../src/shared/piece.js';

const execFileAsync = promisify(execFile);

describe('studio-pieces CLI', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-cli-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('creates a valid radar piece on disk, gets it by slug, and lists pieces with filters', async () => {
    const createPayload = {
      title: 'Nuevo ensayo sobre tomosíntesis en mama densa',
      format: 'noticia_cientifica',
      status: 'radar',
      sources: [
        {
          title: 'Digital Breast Tomosynthesis in Dense Breasts (Radiology 2026)',
          url: 'https://pubmed.ncbi.nlm.nih.gov/12345678/',
          date: '2026-02-10',
          summary: 'Ensayo clínico aleatorizado multicéntrico con mejora en tasa de detección.',
        },
      ],
    };

    const createRes = await runStudioPiecesCli([
      'create',
      '--root',
      tempDir,
      '--json',
      JSON.stringify(createPayload),
    ]);

    expect(createRes.exitCode).toBe(0);
    const created = JSON.parse(createRes.stdout) as { piece: { slug: string; status: string } };
    expect(created.piece.slug).toBe('nuevo-ensayo-sobre-tomosintesis-en-mama-densa');
    expect(created.piece.status).toBe('radar');

    // Verify file written to disk parses cleanly with shared PieceSchema
    const diskPath = path.join(tempDir, 'content', created.piece.slug, 'piece.md');
    const rawMarkdown = await fs.readFile(diskPath, 'utf-8');
    const parsedFromDisk = PieceSchema.parse(parsePieceMarkdown(rawMarkdown));
    expect(parsedFromDisk.title).toBe(createPayload.title);
    expect(parsedFromDisk.sources).toHaveLength(1);

    // Create a second piece marked as style_example in draft status
    const createExampleRes = await runStudioPiecesCli([
      'create',
      '--root',
      tempDir,
      '--json',
      JSON.stringify({
        title: 'Ejemplo de voz sobre BI-RADS 3',
        format: 'reel_educativo',
        status: 'draft',
        style_example: true,
      }),
    ]);
    expect(createExampleRes.exitCode).toBe(0);

    // Get by slug
    const getRes = await runStudioPiecesCli(['get', created.piece.slug, '--root', tempDir]);
    expect(getRes.exitCode).toBe(0);
    const fetched = JSON.parse(getRes.stdout) as { piece: { slug: string; title: string } };
    expect(fetched.piece.title).toBe(createPayload.title);

    // List all
    const listAllRes = await runStudioPiecesCli(['list', '--root', tempDir]);
    expect(listAllRes.exitCode).toBe(0);
    const allPieces = JSON.parse(listAllRes.stdout) as { pieces: Array<{ slug: string }> };
    expect(allPieces.pieces).toHaveLength(2);

    // List filtered by status=radar
    const listRadarRes = await runStudioPiecesCli([
      'list',
      '--root',
      tempDir,
      '--status',
      'radar',
    ]);
    expect(listRadarRes.exitCode).toBe(0);
    const radarPieces = JSON.parse(listRadarRes.stdout) as { pieces: Array<{ slug: string }> };
    expect(radarPieces.pieces).toHaveLength(1);
    expect(radarPieces.pieces[0]?.slug).toBe(created.piece.slug);

    // List filtered by --style-examples
    const listExamplesRes = await runStudioPiecesCli([
      'list',
      '--root',
      tempDir,
      '--style-examples',
    ]);
    expect(listExamplesRes.exitCode).toBe(0);
    const examplePieces = JSON.parse(listExamplesRes.stdout) as {
      pieces: Array<{ slug: string; style_example: boolean }>;
    };
    expect(examplePieces.pieces).toHaveLength(1);
    expect(examplePieces.pieces[0]?.style_example).toBe(true);
  });

  it('updates a radar piece into a complete draft with visual cues and platform copies, and can discard a piece', async () => {
    const createRes = await runStudioPiecesCli([
      'create',
      '--root',
      tempDir,
      '--title',
      '¿Duele la biopsia con aguja gruesa?',
      '--format',
      'evergreen',
      '--status',
      'radar',
    ]);
    expect(createRes.exitCode).toBe(0);
    const { piece: created } = JSON.parse(createRes.stdout) as { piece: { slug: string } };

    const draftUpdate = {
      status: 'draft',
      script: {
        hook: 'Si te han pedido una biopsia de mama con aguja gruesa, te cuento exactamente qué vas a notar.',
        body: 'Lo primero que hacemos es poner anestesia local en la zona. Notarás presión y un pequeño clic, no dolor agudo.',
        cta: 'Guarda este vídeo si tienes cita pronto y consúltanos cualquier duda en consulta.',
        visual_notes: 'Rótulo breve con pasos y pausa de 2 segundos en el esquema.',
      },
      visual_cues: [
        {
          id: 'cue-1',
          anchor: 'anestesia local en la zona',
          mode: 'overlay',
          description: 'Etiqueta superpuesta: "Anestesia local · 15-20 min"',
          approved: false,
        },
        {
          id: 'cue-2',
          anchor: 'pequeño clic',
          mode: 'fullscreen',
          description: 'Esquema limpio de biopsia guiada por ecografía (3 s).',
          approved: false,
        },
      ],
      platforms: {
        instagram: {
          copy: 'Qué esperar en una biopsia con aguja gruesa.\n\nContenido informativo y divulgativo. No sustituye una consulta médica.',
          hashtags: ['#radiologiademama', '#saludmamaria'],
        },
        tiktok: {
          copy: '¿Duele la biopsia de mama? Te lo explico paso a paso. Contenido divulgativo.',
          hashtags: ['#mamografia', '#biopsia'],
        },
        youtube: {
          copy: 'Biopsia de mama con aguja gruesa: qué se siente y cuánto dura. Contenido informativo.',
          hashtags: ['#saludmamaria'],
        },
      },
    };

    const updateRes = await runStudioPiecesCli([
      'update',
      created.slug,
      '--root',
      tempDir,
      '--json',
      JSON.stringify(draftUpdate),
    ]);
    expect(updateRes.exitCode).toBe(0);

    const diskPath = path.join(tempDir, 'content', created.slug, 'piece.md');
    const parsedFromDisk = PieceSchema.parse(
      parsePieceMarkdown(await fs.readFile(diskPath, 'utf-8')),
    );
    expect(parsedFromDisk.status).toBe('draft');
    expect(parsedFromDisk.script.hook).toBe(draftUpdate.script.hook);
    expect(parsedFromDisk.visual_cues).toHaveLength(2);
    expect(parsedFromDisk.visual_cues[0]?.mode).toBe('overlay');
    expect(parsedFromDisk.visual_cues[1]?.mode).toBe('fullscreen');
    expect(parsedFromDisk.platforms.instagram.hashtags).toEqual([
      '#radiologiademama',
      '#saludmamaria',
    ]);

    // Discard piece
    const discardRes = await runStudioPiecesCli(['discard', created.slug, '--root', tempDir]);
    expect(discardRes.exitCode).toBe(0);
    const discarded = PieceSchema.parse(parsePieceMarkdown(await fs.readFile(diskPath, 'utf-8')));
    expect(discarded.status).toBe('discarded');
  });

  it('links a raw video by copying it into content/<slug>/media/ and automatically transitions status to to_edit', async () => {
    const createRes = await runStudioPiecesCli([
      'create',
      '--root',
      tempDir,
      '--title',
      'Cómo prepararte para tu primera mamografía',
      '--status',
      'to_record',
    ]);
    expect(createRes.exitCode).toBe(0);
    const { piece: created } = JSON.parse(createRes.stdout) as { piece: { slug: string } };

    // Create a fake raw video outside content/
    const sourceVideoPath = path.join(tempDir, 'grabacion-iphone.MOV');
    const videoBytes = Buffer.from('fake-quicktime-video-content-0123456789');
    await fs.writeFile(sourceVideoPath, videoBytes);

    const linkRes = await runStudioPiecesCli([
      'link-raw-video',
      created.slug,
      sourceVideoPath,
      '--root',
      tempDir,
    ]);
    expect(linkRes.exitCode).toBe(0);

    const linkOutput = JSON.parse(linkRes.stdout) as {
      piece: { status: string; media: { raw: string | null } };
      copiedTo: string;
    };
    expect(linkOutput.piece.status).toBe('to_edit');
    expect(linkOutput.piece.media.raw).toBe('media/raw.mov');

    // Verify copied video exists and matches bytes
    const copiedPath = path.join(tempDir, 'content', created.slug, 'media', 'raw.mov');
    expect(linkOutput.copiedTo).toBe(copiedPath);
    const copiedBytes = await fs.readFile(copiedPath);
    expect(copiedBytes.equals(videoBytes)).toBe(true);

    // Verify piece.md on disk is valid against shared schema
    const diskPath = path.join(tempDir, 'content', created.slug, 'piece.md');
    const parsedFromDisk = PieceSchema.parse(
      parsePieceMarkdown(await fs.readFile(diskPath, 'utf-8')),
    );
    expect(parsedFromDisk.status).toBe('to_edit');
    expect(parsedFromDisk.media.raw).toBe('media/raw.mov');

    // Reject unsupported extension
    const badExtPath = path.join(tempDir, 'notas.txt');
    await fs.writeFile(badExtPath, 'not a video');
    const badExtRes = await runStudioPiecesCli([
      'link-raw-video',
      created.slug,
      badExtPath,
      '--root',
      tempDir,
    ]);
    expect(badExtRes.exitCode).toBe(1);
    expect(badExtRes.stderr).toContain('Extensión');

    // Reject empty video file
    const emptyVideoPath = path.join(tempDir, 'empty.mp4');
    await fs.writeFile(emptyVideoPath, '');
    const emptyRes = await runStudioPiecesCli([
      'link-raw-video',
      created.slug,
      emptyVideoPath,
      '--root',
      tempDir,
    ]);
    expect(emptyRes.exitCode).toBe(1);
    expect(emptyRes.stderr).toContain('vacío');
  });

  it('rejects invalid schema inputs and executes cleanly as a standalone tsx CLI command', async () => {
    const invalidStatusRes = await runStudioPiecesCli([
      'create',
      '--root',
      tempDir,
      '--title',
      'Tema inválido',
      '--status',
      'estado_inexistente',
    ]);
    expect(invalidStatusRes.exitCode).toBe(1);

    const tsxBin = path.resolve(process.cwd(), 'node_modules', '.bin', 'tsx');
    const cliEntry = path.resolve(process.cwd(), 'src', 'cli', 'studio-pieces.ts');

    const { stdout } = await execFileAsync(tsxBin, [
      cliEntry,
      'create',
      '--root',
      tempDir,
      '--title',
      'Ecografía complementaria en mama densa',
      '--status',
      'radar',
    ]);

    const created = JSON.parse(stdout) as { piece: { slug: string; status: string } };
    expect(created.piece.slug).toBe('ecografia-complementaria-en-mama-densa');
    expect(created.piece.status).toBe('radar');

    const diskRaw = await fs.readFile(
      path.join(tempDir, 'content', created.piece.slug, 'piece.md'),
      'utf-8',
    );
    expect(() => PieceSchema.parse(parsePieceMarkdown(diskRaw))).not.toThrow();
  });
});
