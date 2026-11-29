import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { VisualCueMode } from '../shared/piece.js';
import type { ExecFileFn } from './hyperframes-adapter.js';
import type { AspectRatio, CueTrack, SubtitleSegment } from './visual-plan.js';

const execFileAsync = promisify(execFile);

export interface CapCutGraphicEntry {
  cueId: string;
  mode: VisualCueMode;
  track: CueTrack;
  startSec: number;
  durationSec: number;
  endSec: number;
  clipPath: string;
  relativeClipPath: string;
  anchor: string;
  description: string;
}

export interface CapCutAssemblyManifest {
  schemaVersion: '1.0';
  slug: string;
  title: string;
  canvas: {
    aspectRatio: AspectRatio;
    width: number;
    height: number;
    fps: number;
  };
  rawVideoPath: string;
  subtitles: SubtitleSegment[];
  graphics: CapCutGraphicEntry[];
  output: {
    projectDir: string;
    editedVideoPath: string;
    editedVideoRelativePath: string;
  };
}

export interface CapCutAssemblyRequest {
  slug: string;
  pieceDir: string;
  mediaDir: string;
  manifestPath: string;
  manifest: CapCutAssemblyManifest;
}

export interface CapCutAssemblyResult {
  manifestPath: string;
  projectDir: string;
  editedVideoPath: string;
  editedVideoRelativePath: string;
}

export interface CapCutAssembler {
  assemble(request: CapCutAssemblyRequest): Promise<CapCutAssemblyResult>;
}

export interface CapCutKitAssemblerOptions {
  capcutKitDir?: string;
  command?: string;
  execFileFn?: ExecFileFn;
}

export class CapCutKitConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CapCutKitConfigError';
  }
}

export class CapCutKitAssembler implements CapCutAssembler {
  private readonly capcutKitDir: string | undefined;
  private readonly command: string;
  private readonly execFileFn: ExecFileFn;

  constructor(options: CapCutKitAssemblerOptions = {}) {
    this.capcutKitDir = options.capcutKitDir ?? process.env['CAPCUT_KIT_DIR'];
    this.command = options.command ?? process.env['CAPCUT_KIT_BIN'] ?? 'uv';
    this.execFileFn =
      options.execFileFn ??
      (async (file, args, execOpts) => {
        const result = await execFileAsync(file, args, execOpts);
        return {
          stdout: String(result.stdout ?? ''),
          stderr: String(result.stderr ?? ''),
        };
      });
  }

  async assemble(request: CapCutAssemblyRequest): Promise<CapCutAssemblyResult> {
    if (!this.capcutKitDir) {
      throw new CapCutKitConfigError(
        'CAPCUT_KIT_DIR no está configurado. Define la variable de entorno CAPCUT_KIT_DIR apuntando a tu instalación local de capcut-kit.',
      );
    }

    const resolvedKitDir = path.resolve(this.capcutKitDir);
    await fs.mkdir(request.mediaDir, { recursive: true });
    await fs.mkdir(request.manifest.output.projectDir, { recursive: true });
    await fs.writeFile(
      request.manifestPath,
      `${JSON.stringify(request.manifest, null, 2)}\n`,
      'utf-8',
    );

    // Stage capcut-bridge.py INPUT-CONTRACT.md files under <parent-of-CAPCUT_KIT_DIR>/projects/<slug>/
    // (capcut-bridge.py computes repo = Path(__file__).resolve().parent.parent)
    const jobDir = path.join(path.dirname(resolvedKitDir), 'projects', request.slug);
    const rawDir = path.join(jobDir, 'raw');
    const transcriptDir = path.join(jobDir, 'transcript');
    const assetsDir = path.join(jobDir, 'assets');
    await fs.mkdir(rawDir, { recursive: true });
    await fs.mkdir(transcriptDir, { recursive: true });
    await fs.mkdir(assetsDir, { recursive: true });

    const rawFilename = path.basename(request.manifest.rawVideoPath);
    await fs.copyFile(request.manifest.rawVideoPath, path.join(rawDir, rawFilename));

    const maxSubtitleEnd = request.manifest.subtitles.at(-1)?.endSec ?? 60;
    const maxGraphicEnd = request.manifest.graphics.reduce(
      (max, g) => Math.max(max, g.endSec),
      0,
    );
    const estimatedEnd = Math.max(maxSubtitleEnd, maxGraphicEnd, 1);

    const cutsPayload = {
      clip: rawFilename,
      fps: request.manifest.canvas.fps,
      segments: [
        {
          clip: rawFilename,
          start: 0,
          end: estimatedEnd,
          note: request.manifest.title,
        },
      ],
    };
    await fs.writeFile(
      path.join(transcriptDir, 'cuts.json'),
      `${JSON.stringify(cutsPayload, null, 2)}\n`,
      'utf-8',
    );

    const graphicsEntries: Array<{ id: string; file: string; start: number }> = [];
    for (const graphic of request.manifest.graphics) {
      const clipFilename = path.basename(graphic.clipPath);
      await fs.copyFile(graphic.clipPath, path.join(assetsDir, clipFilename));
      graphicsEntries.push({
        id: graphic.cueId,
        file: clipFilename,
        start: graphic.startSec,
      });
    }

    await fs.writeFile(
      path.join(jobDir, 'graphics-plan.json'),
      `${JSON.stringify({ graphics: graphicsEntries }, null, 2)}\n`,
      'utf-8',
    );

    const bridgePrefix = this.command === 'uv' ? ['run', 'capcut-bridge.py'] : [];
    const execEnv = {
      ...process.env,
      CAPCUT_KIT_DIR: resolvedKitDir,
    };

    await this.execFileFn(
      this.command,
      [...bridgePrefix, 'replay', request.slug, '--name', request.slug],
      { cwd: resolvedKitDir, env: execEnv },
    );

    if (graphicsEntries.length > 0) {
      await this.execFileFn(
        this.command,
        [...bridgePrefix, 'graphics', request.slug, request.slug],
        { cwd: resolvedKitDir, env: execEnv },
      );
    }

    return {
      manifestPath: request.manifestPath,
      projectDir: jobDir,
      editedVideoPath: request.manifest.output.editedVideoPath,
      editedVideoRelativePath: request.manifest.output.editedVideoRelativePath,
    };
  }
}
