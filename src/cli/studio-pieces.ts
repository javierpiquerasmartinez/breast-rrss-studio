import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CreatePieceInputSchema,
  PieceStatusSchema,
  SlugSchema,
  UpdatePieceInputSchema,
} from '../shared/piece.js';
import { StudioApiClient } from './studio-api-client.js';

export interface CliResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface CliOptions {
  cwd?: string;
  stdin?: string;
  apiUrl?: string;
  apiToken?: string;
  fetchImpl?: typeof fetch;
}

const HELP_TEXT = `Uso: pnpm tsx src/cli/studio-pieces.ts <comando> [argumentos] [opciones]

Comandos de Piezas (contra la API cloud configurada en .env):
  list [--status <estado>] [--style-examples]
  get <slug>
  create [--json <json> | --json-file <ruta> | --stdin] [--title <titulo>] [--format <formato>] [--status <estado>] [--slug <slug>]
  update <slug> [--json <json> | --json-file <ruta> | --stdin] [--status <estado>] [--title <titulo>] [--format <formato>] [--style-example <true|false>]
  discard <slug>
  link-raw-video <slug> <ruta-video>
  link-edited-video <slug> <ruta-video>
  link-cover <slug> <ruta-imagen>

Comandos de Base de Conocimiento:
  context list
  context get <nombre.md>
  context update <nombre.md> (--content <texto> | --file <ruta> | --stdin) [--upsert]

  help
`;

interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | boolean>;
}

const BOOLEAN_FLAGS = new Set(['style-examples', 'stdin', 'upsert', 'help']);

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

async function readJsonPayload(
  flags: Record<string, string | boolean>,
  stdinContent?: string,
): Promise<Record<string, unknown>> {
  const jsonInline = getStringFlag(flags, 'json');
  const jsonFile = getStringFlag(flags, 'json-file');
  const useStdin = flags['stdin'] === true;

  let raw: string | undefined;
  if (jsonInline !== undefined) {
    raw = jsonInline;
  } else if (jsonFile !== undefined) {
    raw = await fs.readFile(jsonFile, 'utf-8');
  } else if (useStdin) {
    raw = stdinContent ?? '';
  }

  if (raw === undefined) {
    return {};
  }

  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('El payload JSON debe ser un objeto');
  }
  return parsed as Record<string, unknown>;
}

export async function runStudioPiecesCli(
  argv: string[],
  options: CliOptions = {},
): Promise<CliResult> {
  try {
    const { positionals, flags } = parseArgs(argv);
    const command = positionals[0];

    if (!command || command === 'help' || flags['help'] === true) {
      return { exitCode: 0, stdout: HELP_TEXT, stderr: '' };
    }

    const client = new StudioApiClient({
      apiUrl: getStringFlag(flags, 'api-url') ?? options.apiUrl,
      apiToken: getStringFlag(flags, 'api-token') ?? options.apiToken,
      fetchImpl: options.fetchImpl,
    });

    if (command === 'context') {
      const subcommand = positionals[1];
      if (subcommand === 'list') {
        const documents = await client.listContext();
        return {
          exitCode: 0,
          stdout: `${JSON.stringify({ documents }, null, 2)}\n`,
          stderr: '',
        };
      }
      if (subcommand === 'get') {
        const name = positionals[2];
        if (!name) {
          return { exitCode: 1, stdout: '', stderr: 'Debes indicar el nombre del documento.\n' };
        }
        const document = await client.getContext(name);
        if (!document) {
          return { exitCode: 1, stdout: '', stderr: `Documento no encontrado: ${name}\n` };
        }
        return {
          exitCode: 0,
          stdout: `${JSON.stringify({ document }, null, 2)}\n`,
          stderr: '',
        };
      }
      if (subcommand === 'update') {
        const name = positionals[2];
        if (!name) {
          return { exitCode: 1, stdout: '', stderr: 'Debes indicar el nombre del documento.\n' };
        }
        let content = getStringFlag(flags, 'content');
        const fileFlag = getStringFlag(flags, 'file');
        if (content === undefined && fileFlag) {
          content = await fs.readFile(path.resolve(options.cwd ?? process.cwd(), fileFlag), 'utf-8');
        } else if (content === undefined && flags['stdin'] === true) {
          content = options.stdin ?? '';
        }
        if (content === undefined) {
          return {
            exitCode: 1,
            stdout: '',
            stderr: 'Debes indicar --content, --file o --stdin.\n',
          };
        }
        const document = await client.updateContext(name, content, {
          upsert: flags['upsert'] === true,
        });
        return {
          exitCode: 0,
          stdout: `${JSON.stringify({ document }, null, 2)}\n`,
          stderr: '',
        };
      }
      return {
        exitCode: 1,
        stdout: '',
        stderr: `Subcomando de context desconocido: ${subcommand ?? '(vacío)'}\n${HELP_TEXT}`,
      };
    }

    if (command === 'list') {
      const statusFlag = getStringFlag(flags, 'status');
      const validStatus = statusFlag !== undefined ? PieceStatusSchema.parse(statusFlag) : undefined;
      let pieces = await client.listPieces({ status: validStatus, includeDiscarded: true });
      if (flags['style-examples'] === true) {
        pieces = pieces.filter((piece) => piece.style_example);
      }
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ pieces }, null, 2)}\n`,
        stderr: '',
      };
    }

    if (command === 'get') {
      const slugArg = positionals[1];
      if (!slugArg) {
        return { exitCode: 1, stdout: '', stderr: 'Debes indicar el slug de la pieza.\n' };
      }
      const slug = SlugSchema.parse(slugArg);
      const piece = await client.getPiece(slug);
      if (!piece) {
        return { exitCode: 1, stdout: '', stderr: `Pieza no encontrada: ${slug}\n` };
      }
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ piece }, null, 2)}\n`,
        stderr: '',
      };
    }

    if (command === 'create') {
      const payload = await readJsonPayload(flags, options.stdin);
      const titleFlag = getStringFlag(flags, 'title');
      const formatFlag = getStringFlag(flags, 'format');
      const statusFlag = getStringFlag(flags, 'status');
      const slugFlag = getStringFlag(flags, 'slug');

      if (titleFlag !== undefined) payload['title'] = titleFlag;
      if (formatFlag !== undefined) payload['format'] = formatFlag;
      if (statusFlag !== undefined) payload['status'] = statusFlag;
      if (slugFlag !== undefined) payload['slug'] = slugFlag;

      const parsedInput = CreatePieceInputSchema.parse(payload);
      const piece = await client.createPiece(parsedInput);
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ piece }, null, 2)}\n`,
        stderr: '',
      };
    }

    if (command === 'update') {
      const slugArg = positionals[1];
      if (!slugArg) {
        return { exitCode: 1, stdout: '', stderr: 'Debes indicar el slug de la pieza.\n' };
      }
      const slug = SlugSchema.parse(slugArg);
      const payload = await readJsonPayload(flags, options.stdin);
      const titleFlag = getStringFlag(flags, 'title');
      const formatFlag = getStringFlag(flags, 'format');
      const statusFlag = getStringFlag(flags, 'status');
      const styleExampleFlag = getStringFlag(flags, 'style-example');

      if (titleFlag !== undefined) payload['title'] = titleFlag;
      if (formatFlag !== undefined) payload['format'] = formatFlag;
      if (statusFlag !== undefined) payload['status'] = statusFlag;
      if (styleExampleFlag !== undefined) {
        if (styleExampleFlag !== 'true' && styleExampleFlag !== 'false') {
          throw new Error('La opción --style-example debe ser "true" o "false"');
        }
        payload['style_example'] = styleExampleFlag === 'true';
      }

      const parsedPatch = UpdatePieceInputSchema.parse(payload);
      const piece = await client.updatePiece(slug, parsedPatch);
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ piece }, null, 2)}\n`,
        stderr: '',
      };
    }

    if (command === 'discard') {
      const slugArg = positionals[1];
      if (!slugArg) {
        return { exitCode: 1, stdout: '', stderr: 'Debes indicar el slug de la pieza.\n' };
      }
      const slug = SlugSchema.parse(slugArg);
      const piece = await client.updatePiece(slug, { status: 'discarded' });
      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ piece }, null, 2)}\n`,
        stderr: '',
      };
    }

    if (command === 'link-raw-video') {
      const slugArg = positionals[1];
      const sourceArg = positionals[2];
      if (!slugArg || !sourceArg) {
        return {
          exitCode: 1,
          stdout: '',
          stderr: 'Uso: link-raw-video <slug> <ruta-video>\n',
        };
      }
      const slug = SlugSchema.parse(slugArg);
      const resolvedSource = path.resolve(options.cwd ?? process.cwd(), sourceArg);
      const { piece, objectKey } = await client.uploadLocalMediaFile(slug, 'raw', resolvedSource);

      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ piece, uploadedKey: objectKey }, null, 2)}\n`,
        stderr: '',
      };
    }

    if (command === 'link-edited-video') {
      const slugArg = positionals[1];
      const sourceArg = positionals[2];
      if (!slugArg || !sourceArg) {
        return { exitCode: 1, stdout: '', stderr: 'Uso: link-edited-video <slug> <ruta-video>\n' };
      }
      const slug = SlugSchema.parse(slugArg);
      const resolvedSource = path.resolve(options.cwd ?? process.cwd(), sourceArg);
      const { objectKey } = await client.uploadLocalMediaFile(slug, 'edited', resolvedSource);
      const piece = await client.updatePiece(slug, { status: 'edited' });

      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ piece, uploadedKey: objectKey }, null, 2)}\n`,
        stderr: '',
      };
    }

    if (command === 'link-cover') {
      const slugArg = positionals[1];
      const sourceArg = positionals[2];
      if (!slugArg || !sourceArg) {
        return { exitCode: 1, stdout: '', stderr: 'Uso: link-cover <slug> <ruta-imagen>\n' };
      }
      const slug = SlugSchema.parse(slugArg);
      const resolvedSource = path.resolve(options.cwd ?? process.cwd(), sourceArg);
      const { piece, objectKey } = await client.uploadLocalMediaFile(slug, 'cover', resolvedSource);

      return {
        exitCode: 0,
        stdout: `${JSON.stringify({ piece, uploadedKey: objectKey }, null, 2)}\n`,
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

async function readProcessStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const argv = process.argv.slice(2);
  const stdin = argv.includes('--stdin') ? await readProcessStdin() : undefined;
  const result = await runStudioPiecesCli(argv, { cwd: process.cwd(), stdin });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  process.exitCode = result.exitCode;
}
