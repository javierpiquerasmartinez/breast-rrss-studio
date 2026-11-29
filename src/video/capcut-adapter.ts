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
    this.command = options.command ?? process.env['CAPCUT_KIT_BIN'] ?? 'pnpm';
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

    const args =
      this.command === 'pnpm'
        ? [
            'run',
            'assemble',
            '--',
            '--manifest',
            request.manifestPath,
            '--project-dir',
            request.manifest.output.projectDir,
            '--output',
            request.manifest.output.editedVideoPath,
          ]
        : [
            '--manifest',
            request.manifestPath,
            '--project-dir',
            request.manifest.output.projectDir,
            '--output',
            request.manifest.output.editedVideoPath,
          ];

    await this.execFileFn(this.command, args, {
      cwd: resolvedKitDir,
      env: {
        ...process.env,
        CAPCUT_KIT_DIR: resolvedKitDir,
      },
    });

    await fs.access(request.manifest.output.editedVideoPath);

    return {
      manifestPath: request.manifestPath,
      projectDir: request.manifest.output.projectDir,
      editedVideoPath: request.manifest.output.editedVideoPath,
      editedVideoRelativePath: request.manifest.output.editedVideoRelativePath,
    };
  }
}
