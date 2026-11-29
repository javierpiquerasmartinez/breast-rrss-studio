import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  parsePieceMarkdown,
  serializePieceMarkdown,
  slugifyTitle,
  type CreatePieceInput,
  type Piece,
  type UpdatePieceInput,
} from '../shared/piece.js';

export class PieceNotFoundError extends Error {
  constructor(slug: string) {
    super(`Pieza no encontrada: ${slug}`);
    this.name = 'PieceNotFoundError';
  }
}

export class PieceAlreadyExistsError extends Error {
  constructor(slug: string) {
    super(`Ya existe una pieza con el slug: ${slug}`);
    this.name = 'PieceAlreadyExistsError';
  }
}

export class PieceConflictError extends Error {
  readonly current: Piece;

  constructor(slug: string, current: Piece) {
    super(
      `La pieza "${slug}" fue modificada en disco desde que se cargó. Recarga o sobrescribe explícitamente.`,
    );
    this.name = 'PieceConflictError';
    this.current = current;
  }
}

function computeVersion(rawContent: string): string {
  return crypto.createHash('sha256').update(rawContent).digest('hex').slice(0, 16);
}

export class PieceRepository {
  private readonly contentDir: string;

  constructor(rootDir: string) {
    this.contentDir = path.join(rootDir, 'content');
  }

  private getPiecePath(slug: string): string {
    return path.join(this.contentDir, slug, 'piece.md');
  }

  async listPieces(): Promise<Piece[]> {
    let entries;
    try {
      entries = await fs.readdir(this.contentDir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }

    const pieces: Piece[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const piecePath = path.join(this.contentDir, entry.name, 'piece.md');
      try {
        const raw = await fs.readFile(piecePath, 'utf-8');
        const piece = parsePieceMarkdown(raw);
        pieces.push({ ...piece, version: computeVersion(raw) });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          continue;
        }
        throw error;
      }
    }

    pieces.sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    return pieces;
  }

  async getPiece(slug: string): Promise<Piece | null> {
    const piecePath = this.getPiecePath(slug);
    try {
      const raw = await fs.readFile(piecePath, 'utf-8');
      const piece = parsePieceMarkdown(raw);
      return { ...piece, version: computeVersion(raw) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw error;
    }
  }

  private async resolveUniqueSlug(baseSlug: string): Promise<string> {
    let candidate = baseSlug;
    let suffix = 2;
    while (true) {
      try {
        await fs.access(this.getPiecePath(candidate));
        candidate = `${baseSlug}-${suffix}`;
        suffix += 1;
      } catch {
        return candidate;
      }
    }
  }

  async createPiece(input: CreatePieceInput): Promise<Piece> {
    const now = new Date().toISOString();
    let slug: string;
    if (input.slug) {
      const existing = await this.getPiece(input.slug);
      if (existing) {
        throw new PieceAlreadyExistsError(input.slug);
      }
      slug = input.slug;
    } else {
      slug = await this.resolveUniqueSlug(slugifyTitle(input.title));
    }

    const piece: Piece = parsePieceMarkdown(
      serializePieceMarkdown({
        slug,
        title: input.title,
        status: input.status,
        format: input.format,
        style_example: input.style_example ?? false,
        created_at: now,
        updated_at: now,
        sources: input.sources ?? [],
        visual_cues: input.visual_cues ?? [],
        platforms: {
          instagram: input.platforms?.instagram ?? {
            status: 'pending',
            scheduled_at: null,
            published_at: null,
            copy: '',
            hashtags: [],
          },
          tiktok: input.platforms?.tiktok ?? {
            status: 'pending',
            scheduled_at: null,
            published_at: null,
            copy: '',
            hashtags: [],
          },
          youtube: input.platforms?.youtube ?? {
            status: 'pending',
            scheduled_at: null,
            published_at: null,
            copy: '',
            hashtags: [],
          },
        },
        media: {
          raw: input.media?.raw ?? null,
          edited: input.media?.edited ?? null,
        },
        script: {
          hook: input.script?.hook ?? '',
          body: input.script?.body ?? '',
          cta: input.script?.cta ?? '',
          visual_notes: input.script?.visual_notes ?? '',
        },
      }),
    );

    const serialized = serializePieceMarkdown(piece);
    const pieceDir = path.join(this.contentDir, slug);
    await fs.mkdir(pieceDir, { recursive: true });
    await fs.writeFile(this.getPiecePath(slug), serialized, 'utf-8');

    return { ...piece, version: computeVersion(serialized) };
  }

  async updatePiece(slug: string, patch: UpdatePieceInput): Promise<Piece> {
    const existing = await this.getPiece(slug);
    if (!existing) {
      throw new PieceNotFoundError(slug);
    }

    if (patch.version !== undefined && existing.version !== patch.version) {
      throw new PieceConflictError(slug, existing);
    }

    const updated: Piece = {
      ...existing,
      title: patch.title ?? existing.title,
      format: patch.format ?? existing.format,
      status: patch.status ?? existing.status,
      style_example: patch.style_example ?? existing.style_example,
      sources: patch.sources ?? existing.sources,
      visual_cues: patch.visual_cues ?? existing.visual_cues,
      platforms: patch.platforms
        ? {
            instagram: patch.platforms.instagram ?? existing.platforms.instagram,
            tiktok: patch.platforms.tiktok ?? existing.platforms.tiktok,
            youtube: patch.platforms.youtube ?? existing.platforms.youtube,
          }
        : existing.platforms,
      media: patch.media
        ? {
            raw: patch.media.raw !== undefined ? patch.media.raw : existing.media.raw,
            edited: patch.media.edited !== undefined ? patch.media.edited : existing.media.edited,
          }
        : existing.media,
      script: patch.script
        ? {
            hook: patch.script.hook ?? existing.script.hook,
            body: patch.script.body ?? existing.script.body,
            cta: patch.script.cta ?? existing.script.cta,
            visual_notes: patch.script.visual_notes ?? existing.script.visual_notes,
          }
        : existing.script,
      updated_at: new Date().toISOString(),
    };

    const serialized = serializePieceMarkdown(updated);
    await fs.writeFile(this.getPiecePath(slug), serialized, 'utf-8');

    return { ...updated, version: computeVersion(serialized) };
  }
}
