import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runStudioVideoEditorCli } from '../src/cli/studio-video-editor.js';
import { PieceRepository } from '../src/server/piece-repository.js';
import {
  CapCutKitAssembler,
  CapCutKitConfigError,
  type CapCutAssembler,
  type CapCutAssemblyRequest,
  type CapCutAssemblyResult,
} from '../src/video/capcut-adapter.js';
import {
  CliHyperFramesRenderer,
  type HyperFramesRenderer,
  type HyperFramesRenderRequest,
  type HyperFramesRenderResult,
} from '../src/video/hyperframes-adapter.js';
import { runVideoEditPipeline } from '../src/video/video-editor-pipeline.js';
import {
  buildVideoEditPlan,
  MissingRawVideoError,
} from '../src/video/visual-plan.js';

describe('Video editor pipeline (Fase 3)', () => {
  let tempDir: string;
  let repository: PieceRepository;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-video-'));
    repository = new PieceRepository(tempDir);
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('builds a deterministic 9:16 VideoEditPlan filtering approved cues and distinguishing overlay vs fullscreen', async () => {
    const piece = await repository.createPiece({
      slug: 'densidad-mamaria-bi-rads',
      title: 'Qué significa tener mama densa en tu mamografía',
      format: 'reel_educativo',
      status: 'to_edit',
      media: { raw: 'media/raw.mp4', edited: null },
      script: {
        hook: 'Si en tu informe pone mama densa, esto es lo que significa realmente.',
        body: 'La densidad mamaria se clasifica en cuatro categorías de la A a la D. En las categorías C y D el tejido fibroglandular puede ocultar pequeñas lesiones.',
        cta: 'Guarda este vídeo para tu próxima revisión y consulta siempre con tu radióloga.',
        visual_notes: 'Pausa breve de 2 segundos antes del diagrama de categorías A-D.',
      },
      visual_cues: [
        {
          id: 'cue-2',
          anchor: 'cuatro categorías de la A a la D',
          mode: 'fullscreen',
          description: 'Diagrama comparativo de densidad mamaria ACR A, B, C y D.',
          approved: true,
        },
        {
          id: 'cue-1',
          anchor: 'pone mama densa',
          mode: 'overlay',
          description: 'Rótulo superior: Mama densa ≠ enfermedad.',
          approved: true,
        },
        {
          id: 'cue-draft',
          anchor: 'próxima revisión',
          mode: 'overlay',
          description: 'Recordatorio pendiente de aprobar.',
          approved: false,
        },
      ],
    });

    const plan = buildVideoEditPlan(piece);

    expect(plan.slug).toBe('densidad-mamaria-bi-rads');
    expect(plan.aspectRatio).toBe('9:16');
    expect(plan.width).toBe(1080);
    expect(plan.height).toBe(1920);
    expect(plan.fps).toBe(30);
    expect(plan.rawVideoRelativePath).toBe('media/raw.mp4');

    // Subtitle segments extracted in order from hook -> body -> cta
    expect(plan.subtitles.length).toBeGreaterThanOrEqual(3);
    expect(plan.subtitles[0]?.section).toBe('hook');
    expect(plan.subtitles.some((s) => s.section === 'body')).toBe(true);
    expect(plan.subtitles.at(-1)?.section).toBe('cta');

    // Only approved cues included, ordered by timeline appearance (cue-1 in hook before cue-2 in body)
    expect(plan.cues.map((c) => c.id)).toEqual(['cue-1', 'cue-2']);
    expect(plan.skippedUnapprovedCueIds).toEqual(['cue-draft']);

    expect(plan.overlayCues).toHaveLength(1);
    expect(plan.overlayCues[0]).toMatchObject({
      id: 'cue-1',
      mode: 'overlay',
      track: 'overlay_graphics',
      section: 'hook',
      outputFilename: '01-cue-1-overlay.mov',
    });

    expect(plan.fullscreenCues).toHaveLength(1);
    expect(plan.fullscreenCues[0]).toMatchObject({
      id: 'cue-2',
      mode: 'fullscreen',
      track: 'fullscreen_inserts',
      section: 'body',
      outputFilename: '02-cue-2-fullscreen.mp4',
    });
    expect(plan.fullscreenCues[0]!.startSec).toBeGreaterThan(plan.overlayCues[0]!.startSec);
  });

  it('rejects planning when the piece has no raw video linked', async () => {
    const piece = await repository.createPiece({
      slug: 'sin-video-bruto',
      title: 'Pieza sin vídeo bruto',
      format: 'reel_educativo',
      status: 'to_edit',
      media: { raw: null, edited: null },
    });

    expect(() => buildVideoEditPlan(piece)).toThrow(MissingRawVideoError);
  });

  it('orchestrates HyperFrames + capcut-kit, writes artifacts inside content/<slug>/media/, links media.edited and transitions to edited', async () => {
    const slug = 'ecografia-vs-mamografia';
    await repository.createPiece({
      slug,
      title: 'Ecografía o mamografía: por qué no se sustituyen',
      format: 'mito_vs_realidad',
      status: 'to_edit',
      media: { raw: 'media/raw.mp4', edited: null },
      script: {
        hook: 'La ecografía no sustituye a la mamografía en el cribado.',
        body: 'Cada prueba ve cosas distintas. La mamografía detecta microcalcificaciones muy precoces y la ecografía complementa en mamas densas.',
        cta: 'Comparte este vídeo con alguien que tenga dudas antes de su revisión.',
        visual_notes: 'Usar esquema comparativo limpio de dos columnas.',
      },
      visual_cues: [
        {
          id: 'cue-hook',
          anchor: 'no sustituye a la mamografía',
          mode: 'overlay',
          description: 'Rótulo: Son complementarias, no sustitutivas.',
          approved: true,
        },
        {
          id: 'cue-table',
          anchor: 'detecta microcalcificaciones',
          mode: 'fullscreen',
          description: 'Tabla comparativa 9:16: Mamografía vs. Ecografía mamaria.',
          approved: true,
        },
        {
          id: 'cue-unapproved',
          anchor: 'revisión',
          mode: 'overlay',
          description: 'Borrador no aprobado.',
          approved: false,
        },
      ],
    });

    const pieceDir = path.join(tempDir, 'content', slug);
    const mediaDir = path.join(pieceDir, 'media');
    await fs.mkdir(mediaDir, { recursive: true });
    await fs.writeFile(path.join(mediaDir, 'raw.mp4'), Buffer.from('fake-raw-mp4-bytes'));

    const hyperframesCalls: HyperFramesRenderRequest[] = [];
    const hyperframesDouble: HyperFramesRenderer = {
      async renderCue(request: HyperFramesRenderRequest): Promise<HyperFramesRenderResult> {
        hyperframesCalls.push(request);
        await fs.mkdir(request.graphicsDir, { recursive: true });
        await fs.writeFile(request.specPath, `<html><body>${request.cue.description}</body></html>`, 'utf-8');
        await fs.writeFile(request.outputPath, Buffer.from(`mp4:${request.cue.id}`));
        return {
          cueId: request.cue.id,
          mode: request.cue.mode,
          specPath: request.specPath,
          outputPath: request.outputPath,
          relativeOutputPath: `media/graphics/${request.cue.outputFilename}`,
          durationSec: request.cue.durationSec,
        };
      },
    };

    const capcutCalls: CapCutAssemblyRequest[] = [];
    const capcutDouble: CapCutAssembler = {
      async assemble(request: CapCutAssemblyRequest): Promise<CapCutAssemblyResult> {
        capcutCalls.push(request);
        await fs.mkdir(request.manifest.output.projectDir, { recursive: true });
        await fs.writeFile(
          path.join(request.manifest.output.projectDir, 'draft_content.json'),
          JSON.stringify({ slug: request.slug, tracks: request.manifest.graphics.length }),
          'utf-8',
        );
        await fs.writeFile(
          request.manifest.output.editedVideoPath,
          Buffer.from('fake-edited-mp4-bytes'),
        );
        return {
          manifestPath: request.manifestPath,
          projectDir: request.manifest.output.projectDir,
          editedVideoPath: request.manifest.output.editedVideoPath,
          editedVideoRelativePath: request.manifest.output.editedVideoRelativePath,
        };
      },
    };

    const result = await runVideoEditPipeline({
      rootDir: tempDir,
      slug,
      hyperframes: hyperframesDouble,
      capcut: capcutDouble,
    });

    // HyperFrames called only for the 2 approved cues inside content/<slug>/media/graphics/
    expect(hyperframesCalls).toHaveLength(2);
    expect(hyperframesCalls.map((c) => c.cue.id)).toEqual(['cue-hook', 'cue-table']);
    for (const call of hyperframesCalls) {
      expect(call.width).toBe(1080);
      expect(call.height).toBe(1920);
      expect(call.graphicsDir).toBe(path.join(mediaDir, 'graphics'));
      expect(call.outputPath.startsWith(path.join(mediaDir, 'graphics'))).toBe(true);
    }

    // CapCut manifest written to content/<slug>/media/capcut-project.json
    expect(capcutCalls).toHaveLength(1);
    const manifestPath = path.join(mediaDir, 'capcut-project.json');
    const savedManifest = JSON.parse(await fs.readFile(manifestPath, 'utf-8')) as {
      canvas: { aspectRatio: string; width: number; height: number };
      graphics: Array<{ cueId: string; mode: string; track: string; relativeClipPath: string }>;
      subtitles: Array<{ text: string }>;
      rawVideoPath: string;
    };
    expect(savedManifest.canvas).toMatchObject({ aspectRatio: '9:16', width: 1080, height: 1920 });
    expect(savedManifest.rawVideoPath).toBe(path.join(mediaDir, 'raw.mp4'));
    expect(savedManifest.subtitles.length).toBeGreaterThanOrEqual(3);
    expect(savedManifest.graphics).toEqual([
      expect.objectContaining({
        cueId: 'cue-hook',
        mode: 'overlay',
        track: 'overlay_graphics',
        relativeClipPath: 'media/graphics/01-cue-hook-overlay.mov',
      }),
      expect.objectContaining({
        cueId: 'cue-table',
        mode: 'fullscreen',
        track: 'fullscreen_inserts',
        relativeClipPath: 'media/graphics/02-cue-table-fullscreen.mp4',
      }),
    ]);

    // Piece persisted on disk with media.edited linked and status transitioned to edited
    expect(result.piece.status).toBe('edited');
    expect(result.piece.media.edited).toBe('media/edited.mp4');

    const persisted = await repository.getPiece(slug);
    expect(persisted?.status).toBe('edited');
    expect(persisted?.media.raw).toBe('media/raw.mp4');
    expect(persisted?.media.edited).toBe('media/edited.mp4');
  });

  it('rejects pipeline execution when media.raw file does not exist on disk', async () => {
    const slug = 'archivo-bruto-inexistente';
    await repository.createPiece({
      slug,
      title: 'Pieza con ruta raw inexistente',
      format: 'reel_educativo',
      status: 'to_edit',
      media: { raw: 'media/raw.mp4', edited: null },
    });

    const unusedHyperframes: HyperFramesRenderer = {
      async renderCue() {
        throw new Error('Should not be invoked');
      },
    };
    const unusedCapCut: CapCutAssembler = {
      async assemble() {
        throw new Error('Should not be invoked');
      },
    };

    await expect(
      runVideoEditPipeline({
        rootDir: tempDir,
        slug,
        hyperframes: unusedHyperframes,
        capcut: unusedCapCut,
      }),
    ).rejects.toThrow(MissingRawVideoError);
  });

  it('includes unapproved cues when allowUnapprovedCues is enabled', async () => {
    const slug = 'permitir-no-aprobados';
    await repository.createPiece({
      slug,
      title: 'Pieza con cue sin aprobar',
      format: 'reel_educativo',
      status: 'to_edit',
      media: { raw: 'media/raw.mp4', edited: null },
      script: {
        hook: 'Primera frase del gancho.',
        body: 'Cuerpo principal.',
        cta: 'Cierre.',
        visual_notes: '',
      },
      visual_cues: [
        {
          id: 'cue-draft',
          anchor: 'Primera frase',
          mode: 'overlay',
          description: 'Rótulo en pruebas.',
          approved: false,
        },
      ],
    });

    const mediaDir = path.join(tempDir, 'content', slug, 'media');
    await fs.mkdir(mediaDir, { recursive: true });
    await fs.writeFile(path.join(mediaDir, 'raw.mp4'), Buffer.from('raw'));

    const renderedCueIds: string[] = [];
    const result = await runVideoEditPipeline({
      rootDir: tempDir,
      slug,
      allowUnapprovedCues: true,
      hyperframes: {
        async renderCue(req) {
          renderedCueIds.push(req.cue.id);
          await fs.mkdir(req.graphicsDir, { recursive: true });
          await fs.writeFile(req.outputPath, Buffer.from('mp4'));
          return {
            cueId: req.cue.id,
            mode: req.cue.mode,
            specPath: req.specPath,
            outputPath: req.outputPath,
            relativeOutputPath: `media/graphics/${req.cue.outputFilename}`,
            durationSec: req.cue.durationSec,
          };
        },
      },
      capcut: {
        async assemble(req) {
          await fs.mkdir(req.manifest.output.projectDir, { recursive: true });
          await fs.writeFile(req.manifest.output.editedVideoPath, Buffer.from('edited'));
          return {
            manifestPath: req.manifestPath,
            projectDir: req.manifest.output.projectDir,
            editedVideoPath: req.manifest.output.editedVideoPath,
            editedVideoRelativePath: req.manifest.output.editedVideoRelativePath,
          };
        },
      },
    });

    expect(renderedCueIds).toEqual(['cue-draft']);
    expect(result.plan.skippedUnapprovedCueIds).toEqual([]);
    expect(result.piece.status).toBe('edited');
  });

  it('CliHyperFramesRenderer writes HTML composition specs and renders .mov (alpha) for overlays and .mp4 for fullscreen, and CapCutKitAssembler stages capcut-bridge.py contract', async () => {
    const slug = 'adapter-hyperframes';
    await repository.createPiece({
      slug,
      title: 'Prueba de adaptador HyperFrames',
      format: 'reel_educativo',
      status: 'to_edit',
      media: { raw: 'media/raw.mp4', edited: null },
      script: {
        hook: 'Primer bloque con rótulo.',
        body: 'Segundo bloque con diagrama completo.',
        cta: 'Cierre.',
        visual_notes: '',
      },
      visual_cues: [
        {
          id: 'c1',
          anchor: 'rótulo',
          mode: 'overlay',
          description: 'Dato clave superpuesto',
          approved: true,
        },
        {
          id: 'c2',
          anchor: 'diagrama completo',
          mode: 'fullscreen',
          description: 'Esquema anatómico 9:16',
          approved: true,
        },
      ],
    });

    const mediaDir = path.join(tempDir, 'content', slug, 'media');
    await fs.mkdir(mediaDir, { recursive: true });
    await fs.writeFile(path.join(mediaDir, 'raw.mp4'), Buffer.from('raw'));

    const invocations: Array<{ file: string; args: string[] }> = [];
    const hyperframes = new CliHyperFramesRenderer({
      command: 'hyperframes-test-bin',
      execFileFn: async (file, args) => {
        invocations.push({ file, args });
        const outIdx = args.indexOf('--output');
        const outPath = args[outIdx + 1]!;
        await fs.writeFile(outPath, Buffer.from('rendered-video'));
        return { stdout: 'ok', stderr: '' };
      },
    });

    const capcutInvocations: Array<{ file: string; args: string[]; cwd?: string }> = [];
    const fakeKitDir = path.join(tempDir, 'fake-capcut-kit');
    await fs.mkdir(fakeKitDir, { recursive: true });
    const capcut = new CapCutKitAssembler({
      capcutKitDir: fakeKitDir,
      command: 'uv',
      execFileFn: async (file, args, opts) => {
        capcutInvocations.push({ file, args, cwd: opts?.cwd });
        return { stdout: 'assembled', stderr: '' };
      },
    });

    const result = await runVideoEditPipeline({
      rootDir: tempDir,
      slug,
      hyperframes,
      capcut,
    });

    expect(invocations).toHaveLength(2);
    expect(invocations[0]!.file).toBe('hyperframes-test-bin');
    expect(invocations[0]!.args).toContain('--composition');
    expect(invocations[0]!.args[invocations[0]!.args.indexOf('--format') + 1]).toBe('mov');
    expect(invocations[0]!.args[invocations[0]!.args.indexOf('--output') + 1]).toMatch(/\.mov$/);
    expect(invocations[1]!.args[invocations[1]!.args.indexOf('--format') + 1]).toBe('mp4');
    expect(invocations[1]!.args[invocations[1]!.args.indexOf('--output') + 1]).toMatch(/\.mp4$/);

    // Verify HTML spec written on disk contains cue description & metadata
    const overlayHtml = await fs.readFile(result.renderedGraphics[0]!.specPath, 'utf-8');
    expect(overlayHtml).toContain('Dato clave superpuesto');
    expect(overlayHtml).toContain('data-mode="overlay"');

    const fullscreenHtml = await fs.readFile(result.renderedGraphics[1]!.specPath, 'utf-8');
    expect(fullscreenHtml).toContain('Esquema anatómico 9:16');
    expect(fullscreenHtml).toContain('data-mode="fullscreen"');

    // Verify CapCutKitAssembler staged INPUT-CONTRACT.md files and ran replay + graphics
    const jobDir = path.join(path.dirname(fakeKitDir), 'projects', slug);
    const cuts = JSON.parse(
      await fs.readFile(path.join(jobDir, 'transcript', 'cuts.json'), 'utf-8'),
    );
    expect(cuts.clip).toBe('raw.mp4');
    expect(cuts.segments).toHaveLength(1);

    const graphicsPlan = JSON.parse(
      await fs.readFile(path.join(jobDir, 'graphics-plan.json'), 'utf-8'),
    );
    expect(graphicsPlan.graphics).toHaveLength(2);
    expect(graphicsPlan.graphics[0].file).toMatch(/\.mov$/);

    expect(capcutInvocations).toHaveLength(2);
    expect(capcutInvocations[0]!.cwd).toBe(path.resolve(fakeKitDir));
    expect(capcutInvocations[0]!.args).toEqual([
      'run',
      'capcut-bridge.py',
      'replay',
      slug,
      '--name',
      slug,
    ]);
    expect(capcutInvocations[1]!.args).toEqual([
      'run',
      'capcut-bridge.py',
      'graphics',
      slug,
      slug,
    ]);
    expect(result.piece.status).toBe('edited');
  });

  it('CapCutKitAssembler throws a clear configuration error when CAPCUT_KIT_DIR is missing', async () => {
    const previous = process.env['CAPCUT_KIT_DIR'];
    delete process.env['CAPCUT_KIT_DIR'];
    try {
      const assembler = new CapCutKitAssembler();
      await expect(
        assembler.assemble({
          slug: 'demo',
          pieceDir: path.join(tempDir, 'content', 'demo'),
          mediaDir: path.join(tempDir, 'content', 'demo', 'media'),
          manifestPath: path.join(tempDir, 'content', 'demo', 'media', 'capcut-project.json'),
          manifest: {
            schemaVersion: '1.0',
            slug: 'demo',
            title: 'Demo',
            canvas: { aspectRatio: '9:16', width: 1080, height: 1920, fps: 30 },
            rawVideoPath: path.join(tempDir, 'content', 'demo', 'media', 'raw.mp4'),
            subtitles: [],
            graphics: [],
            output: {
              projectDir: path.join(tempDir, 'content', 'demo', 'media', 'capcut-project'),
              editedVideoPath: path.join(tempDir, 'content', 'demo', 'media', 'edited.mp4'),
              editedVideoRelativePath: 'media/edited.mp4',
            },
          },
        }),
      ).rejects.toThrow(CapCutKitConfigError);
    } finally {
      if (previous !== undefined) {
        process.env['CAPCUT_KIT_DIR'] = previous;
      }
    }
  });

  it('studio-video-editor CLI supports plan and edit commands', async () => {
    const slug = 'cli-editor-demo';
    await repository.createPiece({
      slug,
      title: 'Demo CLI editor',
      format: 'reel_educativo',
      status: 'to_edit',
      media: { raw: 'media/raw.mp4', edited: null },
      script: {
        hook: 'Gancho de prueba.',
        body: 'Desarrollo con dato clínico.',
        cta: 'Cierre.',
        visual_notes: '',
      },
      visual_cues: [
        {
          id: 'cue-1',
          anchor: 'dato clínico',
          mode: 'overlay',
          description: 'Tarjeta con porcentaje.',
          approved: true,
        },
      ],
    });

    const mediaDir = path.join(tempDir, 'content', slug, 'media');
    await fs.mkdir(mediaDir, { recursive: true });
    await fs.writeFile(path.join(mediaDir, 'raw.mp4'), Buffer.from('raw'));

    const planRes = await runStudioVideoEditorCli(['plan', slug, '--root', tempDir]);
    expect(planRes.exitCode).toBe(0);
    const parsedPlan = JSON.parse(planRes.stdout) as { plan: { cues: Array<{ id: string }> } };
    expect(parsedPlan.plan.cues.map((c) => c.id)).toEqual(['cue-1']);

    const editRes = await runStudioVideoEditorCli(['edit', slug, '--root', tempDir], {
      hyperframes: {
        async renderCue(req) {
          await fs.mkdir(req.graphicsDir, { recursive: true });
          await fs.writeFile(req.outputPath, Buffer.from('mp4'));
          return {
            cueId: req.cue.id,
            mode: req.cue.mode,
            specPath: req.specPath,
            outputPath: req.outputPath,
            relativeOutputPath: `media/graphics/${req.cue.outputFilename}`,
            durationSec: req.cue.durationSec,
          };
        },
      },
      capcut: {
        async assemble(req) {
          await fs.mkdir(req.manifest.output.projectDir, { recursive: true });
          await fs.writeFile(req.manifest.output.editedVideoPath, Buffer.from('edited'));
          return {
            manifestPath: req.manifestPath,
            projectDir: req.manifest.output.projectDir,
            editedVideoPath: req.manifest.output.editedVideoPath,
            editedVideoRelativePath: req.manifest.output.editedVideoRelativePath,
          };
        },
      },
    });

    expect(editRes.exitCode).toBe(0);
    const parsedEdit = JSON.parse(editRes.stdout) as {
      piece: { status: string; media: { edited: string } };
    };
    expect(parsedEdit.piece.status).toBe('edited');
    expect(parsedEdit.piece.media.edited).toBe('media/edited.mp4');
  });
});
