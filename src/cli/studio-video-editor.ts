import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SlugSchema } from '../shared/piece.js';
import { PieceRepository } from '../server/piece-repository.js';
import type { CapCutAssembler } from '../video/capcut-adapter.js';
import type { HyperFramesRenderer } from '../video/hyperframes-adapter.js';
import { runVideoEditPipeline } from '../video/video-editor-pipeline.js';
import {
  ASPECT_RATIO_DIMENSIONS,
  buildVideoEditPlan,
  type AspectRatio,
} from '../video/visual-plan.js';

export interface VideoEditorCliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface VideoEditorCliOptions {
  cwd?: string;
  hyperframes?: HyperFramesRenderer;
  capcut?: CapCutAssembler;
}

const HELP_TEXT = `Uso: pnpm tsx src/cli/studio-video-editor.ts <comando> <slug> [opciones]

Comandos:
  plan <slug> [--aspect-ratio 9:16|16:9|1:1] [--fps <num>] [--allow-unapproved] [--root <dir>]
  edit <slug> [--aspect-ratio 9:16|16:9|1:1] [--fps <num>] [--allow-unapproved] [--root <dir>]
  help
`;

interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const BOOLEAN_FLAGS = new Set(['allow-unapproved', 'help']);

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (token.startsWith('--')) {
      const key = token.slice(2);
      if (BOOLEAN_FLAGS.has(key)) {
        flags[key] = true;
      } else {
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) {
          throw new Error(`La opción --${key} requiere un valor`);
        }
        flags[key] = next;
        i += 1;
      }
    } else if (token === '-h') {
      flags['help'] = true;
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}

function getStringFlag(flags: Record<string, string | boolean>, key: string): string | undefined {
  const value = flags[key];
  return typeof value === 'string' ? value : undefined;
}

function parseAspectRatio(raw: string | undefined): AspectRatio | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (raw in ASPECT_RATIO_DIMENSIONS) {
    return raw as AspectRatio;
  }
  throw new Error(
    `Relación de aspecto no soportada: "${raw}". Usa: ${Object.keys(ASPECT_RATIO_DIMENSIONS).join(', ')}`,
  );
}

function parseFps(raw: string | undefined): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`FPS inválido: "${raw}". Debe ser un número positivo.`);
  }
  return value;
}

export async function runStudioVideoEditorCli(
  argv: string[],
  options: VideoEditorCliOptions = {},
): Promise<VideoEditorCliResult> {
  try {
    const { positionals, flags } = parseArgs(argv);
    const command = positionals[0];

    if (!command || command === 'help' || flags['help'] === true) {
      return { exitCode: 0, stdout: HELP_TEXT, stderr: '' };
    }

    const slugArg = positionals[1];
    if (!slugArg) {
      return {
        exitCode: 1,
        stdout: '',
        stderr: 'Debes indicar el slug de la pieza.\n',
      };
    }

    const slug = SlugSchema.parse(slugArg);
    const rootDir = path.resolve(getStringFlag(flags, 'root') ?? options.cwd ?? process.cwd());
    const aspectRatio = parseAspectRatio(getStringFlag(flags, 'aspect-ratio'));
    const fps = parseFps(getStringFlag(flags, 'fps'));
    const allowUnapprovedCues = flags['allow-unapproved'] === true;

    if (command === 'plan') {
      const repository = new PieceRepository(rootDir);
      const piece = await repository.getPiece(slug);
      if (!piece) {
        return { exitCode: 1, stdout: '', stderr: `Pieza no encontrada: ${slug}\n` };
      }
      const plan = buildVideoEditPlan(piece, {
        aspectRatio,
        fps,
        allowUnapprovedCues,
      });
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ plan }, null, 2)}\n`,
        stderr: '',
      };
    }

    if (command === 'edit') {
      const result = await runVideoEditPipeline({
        rootDir,
        slug,
        aspectRatio,
        fps,
        allowUnapprovedCues,
        hyperframes: options.hyperframes,
        capcut: options.capcut,
      });
      return {
        exitCode: 0,
        stdout: `${JSON.stringify(result, null, 2)}\n`,
        stderr: '',
      };
    }

    return {
      exitCode: 1,
      stdout: '',
      stderr: `Comando desconocido: ${command}\n${HELP_TEXT}`,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: 1,
      stdout: '',
      stderr: `${message}\n`,
    };
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const result = await runStudioVideoEditorCli(process.argv.slice(2), {
    cwd: process.cwd(),
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exitCode = result.exitCode;
}
