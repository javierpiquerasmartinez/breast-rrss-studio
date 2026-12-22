import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface LocalBackupResult {
  backupDir: string;
  piecesCount: number;
  contextCount: number;
  mediaCount: number;
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}

async function countFilesMatching(
  dir: string,
  predicate: (relativePath: string) => boolean,
  baseDir = dir,
): Promise<number> {
  if (!(await pathExists(dir))) return 0;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  let count = 0;
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      count += await countFilesMatching(full, predicate, baseDir);
    } else if (entry.isFile()) {
      const rel = path.relative(baseDir, full).split(path.sep).join('/');
      if (predicate(rel)) count += 1;
    }
  }
  return count;
}

function formatTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    '-',
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join('');
}

export async function createLocalBackup(options: {
  rootDir: string;
  outputDir?: string;
}): Promise<LocalBackupResult> {
  const rootDir = path.resolve(options.rootDir);
  const backupsRoot = options.outputDir
    ? path.resolve(options.outputDir)
    : path.join(rootDir, 'backups');
  const backupDir = path.join(backupsRoot, `local-backup-${formatTimestamp(new Date())}`);
  await fs.mkdir(backupDir, { recursive: true });

  const contentSrc = path.join(rootDir, 'content');
  const contextSrc = path.join(rootDir, 'context');

  if (await pathExists(contentSrc)) {
    await fs.cp(contentSrc, path.join(backupDir, 'content'), { recursive: true });
  }
  if (await pathExists(contextSrc)) {
    await fs.cp(contextSrc, path.join(backupDir, 'context'), { recursive: true });
  }

  const piecesCount = await countFilesMatching(path.join(backupDir, 'content'), (rel) =>
    rel.endsWith('/piece.md'),
  );
  const contextCount = await countFilesMatching(path.join(backupDir, 'context'), (rel) =>
    rel.endsWith('.md'),
  );
  const mediaCount = await countFilesMatching(path.join(backupDir, 'content'), (rel) =>
    /\/media\/(raw\.|edited\.|cover\.|thumbnail\.png|thumbnail-config\.json)/.test(rel),
  );

  const manifest = {
    createdAt: new Date().toISOString(),
    sourceRoot: rootDir,
    backupDir,
    piecesCount,
    contextCount,
    mediaCount,
  };
  await fs.writeFile(
    path.join(backupDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf-8',
  );

  return { backupDir, piecesCount, contextCount, mediaCount };
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const result = await createLocalBackup({ rootDir: process.cwd() });
  console.log('✅ Backup local completado sin modificar Git:');
  console.log(`   Carpeta:              ${result.backupDir}`);
  console.log(`   Piezas respaldadas:   ${result.piecesCount}`);
  console.log(`   Docs conocimiento:    ${result.contextCount}`);
  console.log(`   Archivos multimedia:  ${result.mediaCount}`);
}
