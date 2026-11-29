import fs from 'node:fs/promises';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { GuideDocument, GuideDocumentSummary } from '../shared/guide.js';

const PREFERRED_ORDER = [
  'architecture.md',
  'agents-and-skills.md',
  'creator-playbook.md',
];

function extractTitle(content: string, name: string): string {
  const match = content.match(/^#\s+(.+)$/m);
  const heading = match?.[1]?.trim();
  if (heading && heading.length > 0) {
    return heading;
  }
  const base = path.posix.basename(name, '.md');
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

function resolveSafeGuidePath(
  docsDir: string,
  rawName: string,
): { name: string; absolutePath: string } | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawName);
  } catch {
    return null;
  }

  if (
    !decoded ||
    decoded.includes('\0') ||
    decoded.includes('/') ||
    decoded.includes('\\') ||
    decoded === '.' ||
    decoded === '..' ||
    decoded.startsWith('.') ||
    !decoded.endsWith('.md')
  ) {
    return null;
  }

  const resolvedBase = path.resolve(docsDir);
  const resolvedTarget = path.resolve(resolvedBase, decoded);

  if (path.dirname(resolvedTarget) !== resolvedBase) {
    return null;
  }

  return { name: decoded, absolutePath: resolvedTarget };
}

async function isInsideRealDocsDir(docsDir: string, targetPath: string): Promise<boolean> {
  try {
    const [realBase, realTarget] = await Promise.all([
      fs.realpath(docsDir),
      fs.realpath(targetPath),
    ]);
    return path.dirname(realTarget) === realBase;
  } catch {
    return false;
  }
}

async function listTopLevelGuideDocs(docsDir: string): Promise<GuideDocumentSummary[]> {
  let entries;
  try {
    entries = await fs.readdir(docsDir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw error;
  }

  const results: GuideDocumentSummary[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || !entry.isFile() || !entry.name.endsWith('.md')) {
      continue;
    }
    const fullPath = path.join(docsDir, entry.name);
    const [content, stat] = await Promise.all([
      fs.readFile(fullPath, 'utf-8'),
      fs.stat(fullPath),
    ]);
    results.push({
      name: entry.name,
      title: extractTitle(content, entry.name),
      updated_at: stat.mtime.toISOString(),
      size: stat.size,
    });
  }

  results.sort((a, b) => compareDocumentNames(a.name, b.name));
  return results;
}

async function readGuideDocument(name: string, absolutePath: string): Promise<GuideDocument> {
  const [content, stat] = await Promise.all([
    fs.readFile(absolutePath, 'utf-8'),
    fs.stat(absolutePath),
  ]);
  return {
    name,
    title: extractTitle(content, name),
    updated_at: stat.mtime.toISOString(),
    size: stat.size,
    content,
  };
}

export function registerGuideRoutes(app: FastifyInstance, rootDir: string): void {
  const docsDir = path.resolve(rootDir, 'docs');

  app.get('/api/guide', async () => {
    const documents = await listTopLevelGuideDocs(docsDir);
    return { documents };
  });

  app.get<{ Params: { name: string } }>('/api/guide/:name', async (request, reply) => {
    const resolved = resolveSafeGuidePath(docsDir, request.params.name);
    if (!resolved) {
      return reply.status(400).send({ error: 'Nombre de documento de guía no válido' });
    }

    try {
      const stat = await fs.lstat(resolved.absolutePath);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        if (!(await isInsideRealDocsDir(docsDir, resolved.absolutePath))) {
          return reply.status(400).send({ error: 'Nombre de documento de guía no válido' });
        }
        const realStat = await fs.stat(resolved.absolutePath);
        if (!realStat.isFile()) {
          return reply.status(404).send({ error: 'Documento no encontrado en la Guía' });
        }
      }
      const document = await readGuideDocument(resolved.name, resolved.absolutePath);
      return { document };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return reply.status(404).send({ error: 'Documento no encontrado en la Guía' });
      }
      throw error;
    }
  });
}
