import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { StudioApiClient } from '../src/cli/studio-api-client.js';
import { ALLOWED_COVER_EXTENSIONS, ALLOWED_VIDEO_EXTENSIONS } from '../src/server/media-routes.js';
import { parsePieceMarkdown, type Piece } from '../src/shared/piece.js';

export interface MigrationReport {
  contextUploaded: number;
  piecesCreated: number;
  piecesUpdated: number;
  mediaUploaded: number;
  errors: string[];
}

async function listMarkdownRelativePaths(baseDir: string, currentDir = baseDir): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(currentDir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }

  const results: string[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...(await listMarkdownRelativePaths(baseDir, fullPath)));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      results.push(path.relative(baseDir, fullPath).split(path.sep).join('/'));
    }
  }
  return results;
}

async function findPortableMediaFiles(mediaDir: string): Promise<
  Array<{ kind: 'raw' | 'edited' | 'cover' | 'thumbnail' | 'thumbnail_config'; filePath: string }>
> {
  let entries;
  try {
    entries = await fs.readdir(mediaDir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }

  const found: Array<{
    kind: 'raw' | 'edited' | 'cover' | 'thumbnail' | 'thumbnail_config';
    filePath: string;
  }> = [];

  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    const ext = path.extname(entry.name).toLowerCase();
    const base = path.basename(entry.name, ext).toLowerCase();
    const filePath = path.join(mediaDir, entry.name);

    if (base === 'raw' && ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
      found.push({ kind: 'raw', filePath });
    } else if (base === 'edited' && ALLOWED_VIDEO_EXTENSIONS.has(ext)) {
      found.push({ kind: 'edited', filePath });
    } else if (base === 'cover' && ALLOWED_COVER_EXTENSIONS.has(ext)) {
      found.push({ kind: 'cover', filePath });
    } else if (entry.name.toLowerCase() === 'thumbnail.png') {
      found.push({ kind: 'thumbnail', filePath });
    } else if (entry.name.toLowerCase() === 'thumbnail-config.json') {
      found.push({ kind: 'thumbnail_config', filePath });
    }
  }

  return found;
}

export async function migrateLocalToCloud(options: {
  rootDir: string;
  client: StudioApiClient;
  dryRun?: boolean;
}): Promise<MigrationReport> {
  const rootDir = path.resolve(options.rootDir);
  const { client, dryRun = false } = options;
  const report: MigrationReport = {
    contextUploaded: 0,
    piecesCreated: 0,
    piecesUpdated: 0,
    mediaUploaded: 0,
    errors: [],
  };

  // 1. Migrate Base de Conocimiento (context/**/*.md)
  const contextDir = path.join(rootDir, 'context');
  const contextFiles = await listMarkdownRelativePaths(contextDir);
  for (const relativeName of contextFiles) {
    try {
      const content = await fs.readFile(path.join(contextDir, relativeName), 'utf-8');
      if (!dryRun) {
        await client.updateContext(relativeName, content, { upsert: true });
      }
      report.contextUploaded += 1;
    } catch (error) {
      report.errors.push(
        `context/${relativeName}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  // 2. Migrate Piezas (content/<slug>/piece.md) and portable media
  const contentDir = path.join(rootDir, 'content');
  let slugEntries;
  try {
    slugEntries = await fs.readdir(contentDir, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return report;
    }
    throw error;
  }

  // La API asigna `updated_at` al guardar: se migra de la Pieza más antigua a la más
  // reciente para que el tablero conserve el orden que tenía en local.
  const localPieces: Array<{ name: string; slugDir: string; piece: Piece }> = [];
  for (const entry of slugEntries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const slugDir = path.join(contentDir, entry.name);
    try {
      const rawMarkdown = await fs.readFile(path.join(slugDir, 'piece.md'), 'utf-8');
      localPieces.push({ name: entry.name, slugDir, piece: parsePieceMarkdown(rawMarkdown) });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      report.errors.push(
        `piece ${entry.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  localPieces.sort((a, b) => Date.parse(a.piece.updated_at) - Date.parse(b.piece.updated_at));

  for (const { name, slugDir, piece } of localPieces) {
    try {
      const existing = dryRun ? null : await client.getPiece(piece.slug);

      if (!existing) {
        if (!dryRun) {
          await client.createPiece({
            slug: piece.slug,
            title: piece.title,
            format: piece.format,
            status: piece.status,
            style_example: piece.style_example,
            sources: piece.sources,
            visual_cues: piece.visual_cues,
            platforms: piece.platforms,
            media: { raw: null, edited: null, cover: null },
            script: piece.script,
          });
        }
        report.piecesCreated += 1;
      } else {
        if (!dryRun) {
          await client.updatePiece(piece.slug, {
            title: piece.title,
            format: piece.format,
            status: piece.status,
            style_example: piece.style_example,
            sources: piece.sources,
            visual_cues: piece.visual_cues,
            platforms: piece.platforms,
            script: piece.script,
          });
        }
        report.piecesUpdated += 1;
      }

      const portableMedia = await findPortableMediaFiles(path.join(slugDir, 'media'));
      for (const mediaItem of portableMedia) {
        try {
          if (!dryRun) {
            await client.uploadLocalMediaFile(piece.slug, mediaItem.kind, mediaItem.filePath);
          }
          report.mediaUploaded += 1;
        } catch (error) {
          report.errors.push(
            `media ${piece.slug}/${path.basename(mediaItem.filePath)}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }

      // Restore original Piece status if uploading raw auto-transitioned an already edited/published/discarded piece
      if (
        !dryRun &&
        portableMedia.some((m) => m.kind === 'raw') &&
        piece.status !== 'to_edit'
      ) {
        await client.updatePiece(piece.slug, { status: piece.status });
      }
    } catch (error) {
      report.errors.push(
        `piece ${name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return report;
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const dryRun = process.argv.includes('--dry-run');
  const client = new StudioApiClient();
  const report = await migrateLocalToCloud({
    rootDir: process.cwd(),
    client,
    dryRun,
  });

  console.log(dryRun ? '🔎 Simulación (--dry-run) de migración:' : '✅ Migración a la nube completada:');
  console.log(`   Base de Conocimiento subida: ${report.contextUploaded}`);
  console.log(`   Piezas creadas:              ${report.piecesCreated}`);
  console.log(`   Piezas actualizadas:         ${report.piecesUpdated}`);
  console.log(`   Archivos multimedia R2:      ${report.mediaUploaded}`);
  if (report.errors.length > 0) {
    console.error(`⚠️ Errores (${report.errors.length}):`);
    for (const err of report.errors) {
      console.error(`   - ${err}`);
    }
    process.exitCode = 1;
  }
}
