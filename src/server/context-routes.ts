import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import {
  UpdateContextDocumentInputSchema,
  type ContextDocument,
  type ContextDocumentSummary,
} from '../shared/context.js';

const PREFERRED_ORDER = [
  'formatos.md',
  'estilo_y_tono.md',
  'fuentes_cientificas.md',
  'disclaimers.md',
  'ejemplos_aprobados/README.md',
];

function extractTitle(content: string, relativeName: string): string {
  const match = content.match(/^#\s+(.+)$/m);
  const heading = match?.[1]?.trim();
  if (heading && heading.length > 0) {
    return heading;
  }
  const base = path.posix.basename(relativeName, '.md');
  return base.replace(/[_-]+/g, ' ');
}

function compareDocumentNames(a: string, b: string): number {
  const indexA = PREFERRED_ORDER.indexOf(a);
  const indexB = PREFERRED_ORDER.indexOf(b);
  if (indexA !== -1 && indexB !== -1) return indexA - indexB;
  if (indexA !== -1) return -1;
  if (indexB !== -1) return 1;
  return a.localeCompare(b, 'es');
}

function resolveSafeContextPath(
  contextDir: string,
  rawName: string,
): { relativeName: string; absolutePath: string } | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawName);
  } catch {
    return null;
  }

  if (
    !decoded ||
    decoded.includes('\0') ||
    decoded.includes('\\') ||
    decoded.startsWith('/') ||
    !decoded.endsWith('.md')
  ) {
    return null;
  }

  const segments = decoded.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..' || segment.startsWith('.')) {
      return null;
    }
  }

  const relativeName = segments.join('/');
  const resolvedBase = path.resolve(contextDir);
  const resolvedTarget = path.resolve(resolvedBase, ...segments);

  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    return null;
  }

  return { relativeName, absolutePath: resolvedTarget };
}

async function isInsideRealContextDir(contextDir: string, targetPath: string): Promise<boolean> {
  try {
    const [realBase, realTarget] = await Promise.all([
      fs.realpath(contextDir),
      fs.realpath(targetPath),
    ]);
    return realTarget.startsWith(realBase + path.sep);
  } catch {
    return false;
  }
}

async function listMarkdownFiles(
  baseDir: string,
  currentDir: string,
  results: ContextDocumentSummary[],
): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(currentDir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return;
    }
    throw error;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) {
      continue;
    }
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await listMarkdownFiles(baseDir, fullPath, results);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      const [content, stat] = await Promise.all([
        fs.readFile(fullPath, 'utf-8'),
        fs.stat(fullPath),
      ]);
      const relativeName = path.relative(baseDir, fullPath).split(path.sep).join('/');
      results.push({
        name: relativeName,
        title: extractTitle(content, relativeName),
        updated_at: stat.mtime.toISOString(),
        size: stat.size,
      });
    }
  }
}

async function readContextDocument(
  relativeName: string,
  absolutePath: string,
): Promise<ContextDocument> {
  const [content, stat] = await Promise.all([
    fs.readFile(absolutePath, 'utf-8'),
    fs.stat(absolutePath),
  ]);
  return {
    name: relativeName,
    title: extractTitle(content, relativeName),
    updated_at: stat.mtime.toISOString(),
    size: stat.size,
    content,
  };
}

export function registerContextRoutes(app: FastifyInstance, rootDir: string): void {
  const contextDir = path.resolve(rootDir, 'context');

  app.get('/api/context', async () => {
    const documents: ContextDocumentSummary[] = [];
    await listMarkdownFiles(contextDir, contextDir, documents);
    documents.sort((a, b) => compareDocumentNames(a.name, b.name));
    return { documents };
  });

  app.get<{ Params: { '*': string } }>('/api/context/*', async (request, reply) => {
    const resolved = resolveSafeContextPath(contextDir, request.params['*']);
    if (!resolved) {
      return reply.status(400).send({ error: 'Ruta de documento no válida' });
    }

    try {
      const stat = await fs.lstat(resolved.absolutePath);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        if (!(await isInsideRealContextDir(contextDir, resolved.absolutePath))) {
          return reply.status(400).send({ error: 'Ruta de documento no válida' });
        }
        const realStat = await fs.stat(resolved.absolutePath);
        if (!realStat.isFile()) {
          return reply.status(404).send({ error: 'Documento no encontrado en la Base de Conocimiento' });
        }
      }
      const document = await readContextDocument(resolved.relativeName, resolved.absolutePath);
      return { document };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return reply.status(404).send({ error: 'Documento no encontrado en la Base de Conocimiento' });
      }
      throw error;
    }
  });

  app.put<{ Params: { '*': string } }>('/api/context/*', async (request, reply) => {
    const resolved = resolveSafeContextPath(contextDir, request.params['*']);
    if (!resolved) {
      return reply.status(400).send({ error: 'Ruta de documento no válida' });
    }

    let content: string;
    try {
      ({ content } = UpdateContextDocumentInputSchema.parse(request.body));
    } catch (error) {
      if (error instanceof ZodError) {
        return reply.status(400).send({
          error: 'Contenido de documento no válido',
          details: error.flatten(),
        });
      }
      throw error;
    }

    try {
      const stat = await fs.lstat(resolved.absolutePath);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        if (!(await isInsideRealContextDir(contextDir, resolved.absolutePath))) {
          return reply.status(400).send({ error: 'Ruta de documento no válida' });
        }
        const realStat = await fs.stat(resolved.absolutePath);
        if (!realStat.isFile()) {
          return reply.status(404).send({ error: 'Documento no encontrado en la Base de Conocimiento' });
        }
      }

      await fs.writeFile(resolved.absolutePath, content, 'utf-8');
      const document = await readContextDocument(resolved.relativeName, resolved.absolutePath);
      return reply.status(200).send({ document });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return reply.status(404).send({ error: 'Documento no encontrado en la Base de Conocimiento' });
      }
      throw error;
    }
  });
}
