import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  PLATFORM_KEYS,
  PieceSchema,
  serializePieceMarkdown,
  slugifyTitle,
  type CreatePieceInput,
  type Piece,
  type PieceStatus,
  type PlatformPublication,
  type PlatformPublicationPatch,
  type Platforms,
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
      `La pieza "${slug}" fue modificada desde otro dispositivo o agente. Recarga o sobrescribe explícitamente.`,
    );
    this.name = 'PieceConflictError';
    this.current = current;
  }
}

export interface PieceStore {
  listPieces(): Promise<Piece[]>;
  getPiece(slug: string): Promise<Piece | null>;
  createPiece(input: CreatePieceInput): Promise<Piece>;
  updatePiece(slug: string, patch: UpdatePieceInput): Promise<Piece>;
  upsertPiece?(piece: Piece): Promise<Piece>;
  ping?(): Promise<void>;
}

export function computeVersion(rawContent: string): string {
  return crypto.createHash('sha256').update(rawContent).digest('hex').slice(0, 16);
}

export function computePieceVersion(piece: Omit<Piece, 'version'>): string {
  return computeVersion(serializePieceMarkdown(piece));
}

function mergePlatformPublication(
  existing: PlatformPublication,
  patch: PlatformPublicationPatch | undefined,
  todayDate: string,
): PlatformPublication {
  if (!patch) {
    return existing;
  }
  const nextStatus = patch.status ?? existing.status;
  let nextPublishedAt =
    patch.published_at !== undefined ? patch.published_at : existing.published_at;
  if (nextStatus === 'published' && !nextPublishedAt && patch.published_at === undefined) {
    nextPublishedAt = todayDate;
  }
  return {
    status: nextStatus,
    scheduled_at:
      patch.scheduled_at !== undefined ? patch.scheduled_at : existing.scheduled_at,
    published_at: nextPublishedAt,
    copy: patch.copy ?? existing.copy,
    hashtags: patch.hashtags ?? existing.hashtags,
  };
}

function hasAnyPublishedPlatform(platforms: Platforms): boolean {
  return PLATFORM_KEYS.some((key) => platforms[key].status === 'published');
}

function buildNewPiece(slug: string, input: CreatePieceInput, now: string): Piece {
  const base: Omit<Piece, 'version'> = {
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
      cover: input.media?.cover ?? null,
    },
    script: {
      hook: input.script?.hook ?? '',
      body: input.script?.body ?? '',
      cta: input.script?.cta ?? '',
      visual_notes: input.script?.visual_notes ?? '',
    },
  };
  const validated = PieceSchema.parse(base);
  return { ...validated, version: computePieceVersion(validated) };
}

export function applyPiecePatch(existing: Piece, patch: UpdatePieceInput, now: string): Piece {
  const todayDate = now.slice(0, 10);

  const nextPlatforms: Platforms = patch.platforms
    ? {
        instagram: mergePlatformPublication(
          existing.platforms.instagram,
          patch.platforms.instagram,
          todayDate,
        ),
        tiktok: mergePlatformPublication(
          existing.platforms.tiktok,
          patch.platforms.tiktok,
          todayDate,
        ),
        youtube: mergePlatformPublication(
          existing.platforms.youtube,
          patch.platforms.youtube,
          todayDate,
        ),
      }
    : existing.platforms;

  let nextStatus: PieceStatus = patch.status ?? existing.status;
  if (patch.platforms && hasAnyPublishedPlatform(nextPlatforms) && nextStatus !== 'discarded') {
    nextStatus = 'published';
  }

  const nextBase: Omit<Piece, 'version'> = {
    slug: existing.slug,
    title: patch.title ?? existing.title,
    format: patch.format ?? existing.format,
    status: nextStatus,
    style_example: patch.style_example ?? existing.style_example,
    created_at: existing.created_at,
    updated_at: now,
    sources: patch.sources ?? existing.sources,
    visual_cues: patch.visual_cues ?? existing.visual_cues,
    platforms: nextPlatforms,
    media: patch.media
      ? {
          raw: patch.media.raw !== undefined ? patch.media.raw : existing.media.raw,
          edited: patch.media.edited !== undefined ? patch.media.edited : existing.media.edited,
          cover: patch.media.cover !== undefined ? patch.media.cover : existing.media.cover,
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
  };

  const validated = PieceSchema.parse(nextBase);
  return { ...validated, version: computePieceVersion(validated) };
}

export class InMemoryPieceStore implements PieceStore {
  private readonly pieces = new Map<string, Piece>();

  constructor(initialPieces: Piece[] = []) {
    for (const piece of initialPieces) {
      const version = piece.version ?? computePieceVersion(piece);
      this.pieces.set(piece.slug, structuredClone({ ...piece, version }));
    }
  }

  async listPieces(): Promise<Piece[]> {
    return [...this.pieces.values()]
      .map((piece) => structuredClone(piece))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  async getPiece(slug: string): Promise<Piece | null> {
    const found = this.pieces.get(slug);
    return found ? structuredClone(found) : null;
  }

  private resolveUniqueSlug(baseSlug: string): string {
    let candidate = baseSlug;
    let suffix = 2;
    while (this.pieces.has(candidate)) {
      candidate = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    return candidate;
  }

  async createPiece(input: CreatePieceInput): Promise<Piece> {
    const now = new Date().toISOString();
    let slug: string;
    if (input.slug) {
      if (this.pieces.has(input.slug)) {
        throw new PieceAlreadyExistsError(input.slug);
      }
      slug = input.slug;
    } else {
      slug = this.resolveUniqueSlug(slugifyTitle(input.title));
    }

    const created = buildNewPiece(slug, input, now);
    this.pieces.set(slug, structuredClone(created));
    return structuredClone(created);
  }

  async updatePiece(slug: string, patch: UpdatePieceInput): Promise<Piece> {
    const existing = this.pieces.get(slug);
    if (!existing) {
      throw new PieceNotFoundError(slug);
    }
    if (patch.version !== undefined && existing.version !== patch.version) {
      throw new PieceConflictError(slug, structuredClone(existing));
    }

    const updated = applyPiecePatch(existing, patch, new Date().toISOString());
    this.pieces.set(slug, structuredClone(updated));
    return structuredClone(updated);
  }

  async upsertPiece(piece: Piece): Promise<Piece> {
    const version = piece.version ?? computePieceVersion(piece);
    const saved = structuredClone({ ...piece, version });
    this.pieces.set(piece.slug, saved);
    return structuredClone(saved);
  }

  async ping(): Promise<void> {
    // No-op in memory
  }
}

interface PieceRow {
  slug: string;
  title: string;
  status: string;
  format: string;
  style_example: boolean;
  created_at: string;
  updated_at: string;
  sources: unknown;
  visual_cues: unknown;
  platforms: unknown;
  media: unknown;
  script: unknown;
  version: string;
}

function rowToPiece(row: PieceRow): Piece {
  return PieceSchema.parse({
    slug: row.slug,
    title: row.title,
    status: row.status,
    format: row.format,
    style_example: row.style_example,
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
    sources: row.sources,
    visual_cues: row.visual_cues,
    platforms: row.platforms,
    media: row.media,
    script: row.script,
    version: row.version,
  });
}

function pieceToRow(piece: Piece): PieceRow {
  return {
    slug: piece.slug,
    title: piece.title,
    status: piece.status,
    format: piece.format,
    style_example: piece.style_example,
    created_at: piece.created_at,
    updated_at: piece.updated_at,
    sources: piece.sources,
    visual_cues: piece.visual_cues,
    platforms: piece.platforms,
    media: piece.media,
    script: piece.script,
    version: piece.version ?? computePieceVersion(piece),
  };
}

export class SupabasePieceStore implements PieceStore {
  constructor(private readonly supabase: SupabaseClient) {}

  async listPieces(): Promise<Piece[]> {
    const { data, error } = await this.supabase
      .from('pieces')
      .select('*')
      .order('updated_at', { ascending: false });
    if (error) {
      throw new Error(`Error al listar piezas en Supabase: ${error.message}`);
    }
    return ((data ?? []) as PieceRow[]).map(rowToPiece);
  }

  async getPiece(slug: string): Promise<Piece | null> {
    const { data, error } = await this.supabase
      .from('pieces')
      .select('*')
      .eq('slug', slug)
      .maybeSingle();
    if (error) {
      throw new Error(`Error al leer pieza "${slug}" en Supabase: ${error.message}`);
    }
    return data ? rowToPiece(data as PieceRow) : null;
  }

  private async resolveUniqueSlug(baseSlug: string): Promise<string> {
    const { data, error } = await this.supabase
      .from('pieces')
      .select('slug')
      .like('slug', `${baseSlug}%`);
    if (error) {
      throw new Error(`Error al resolver slug único en Supabase: ${error.message}`);
    }
    const existingSlugs = new Set((data ?? []).map((row) => (row as { slug: string }).slug));
    let candidate = baseSlug;
    let suffix = 2;
    while (existingSlugs.has(candidate)) {
      candidate = `${baseSlug}-${suffix}`;
      suffix += 1;
    }
    return candidate;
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

    const created = buildNewPiece(slug, input, now);
    const { data, error } = await this.supabase
      .from('pieces')
      .insert(pieceToRow(created))
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new PieceAlreadyExistsError(slug);
      }
      throw new Error(`Error al crear pieza en Supabase: ${error.message}`);
    }
    return rowToPiece(data as PieceRow);
  }

  async updatePiece(slug: string, patch: UpdatePieceInput): Promise<Piece> {
    const existing = await this.getPiece(slug);
    if (!existing) {
      throw new PieceNotFoundError(slug);
    }
    if (patch.version !== undefined && existing.version !== patch.version) {
      throw new PieceConflictError(slug, existing);
    }

    const updated = applyPiecePatch(existing, patch, new Date().toISOString());
    let query = this.supabase
      .from('pieces')
      .update(pieceToRow(updated))
      .eq('slug', slug);

    if (patch.version !== undefined) {
      query = query.eq('version', patch.version);
    }

    const { data, error } = await query.select('*').maybeSingle();
    if (error) {
      throw new Error(`Error al actualizar pieza "${slug}" en Supabase: ${error.message}`);
    }
    if (!data) {
      const latest = await this.getPiece(slug);
      if (!latest) {
        throw new PieceNotFoundError(slug);
      }
      throw new PieceConflictError(slug, latest);
    }
    return rowToPiece(data as PieceRow);
  }

  async upsertPiece(piece: Piece): Promise<Piece> {
    const row = pieceToRow(piece);
    const { data, error } = await this.supabase
      .from('pieces')
      .upsert(row, { onConflict: 'slug' })
      .select('*')
      .single();
    if (error) {
      throw new Error(`Error al guardar pieza "${piece.slug}" en Supabase: ${error.message}`);
    }
    return rowToPiece(data as PieceRow);
  }

  async ping(): Promise<void> {
    const { error } = await this.supabase.from('pieces').select('slug').limit(1);
    if (error) {
      throw new Error(`Keepalive falló contra Supabase: ${error.message}`);
    }
  }
}
