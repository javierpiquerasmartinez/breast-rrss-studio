import { z } from 'zod';
import {
  PieceStatusSchema,
  PlatformStatusSchema,
  type Piece,
  type PieceStatus,
  type PlatformStatus,
} from './piece.js';

export const PLATFORM_KEYS = ['instagram', 'tiktok', 'youtube'] as const;
export const PlatformKeySchema = z.enum(PLATFORM_KEYS);
export type PlatformKey = z.infer<typeof PlatformKeySchema>;

export const PLATFORM_LABELS: Record<PlatformKey, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
};

export const PieceListQuerySchema = z.object({
  includeDiscarded: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
  status: PieceStatusSchema.optional(),
  q: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  format: z
    .string()
    .optional()
    .transform((value) => (value?.trim() ? value.trim() : undefined)),
  platform: PlatformKeySchema.optional(),
  platformStatus: PlatformStatusSchema.optional(),
});

export interface PieceListFilters {
  includeDiscarded?: boolean;
  status?: PieceStatus;
  q?: string;
  format?: string;
  platform?: PlatformKey;
  platformStatus?: PlatformStatus;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function matchesTextQuery(piece: Piece, normalizedQuery: string): boolean {
  const haystackParts = [
    piece.title,
    piece.slug,
    piece.script.hook,
    piece.script.body,
    piece.script.cta,
    piece.script.visual_notes,
    ...piece.sources.flatMap((source) => [source.title, source.summary]),
    ...piece.visual_cues.flatMap((cue) => [cue.anchor, cue.description]),
    piece.platforms.instagram.copy,
    piece.platforms.tiktok.copy,
    piece.platforms.youtube.copy,
  ];
  return haystackParts.some((part) =>
    normalizeSearchText(part).includes(normalizedQuery),
  );
}

function matchesPlatformFilter(
  piece: Piece,
  platform?: PlatformKey,
  platformStatus?: PlatformStatus,
): boolean {
  if (!platformStatus) {
    return true;
  }
  if (platform) {
    return piece.platforms[platform].status === platformStatus;
  }
  return PLATFORM_KEYS.some((key) => piece.platforms[key].status === platformStatus);
}

export function filterPieces(pieces: Piece[], filters: PieceListFilters = {}): Piece[] {
  const normalizedQuery = filters.q?.trim()
    ? normalizeSearchText(filters.q.trim())
    : '';

  return pieces.filter((piece) => {
    if (filters.status) {
      if (piece.status !== filters.status) return false;
    } else if (!filters.includeDiscarded && piece.status === 'discarded') {
      return false;
    }

    if (filters.format && piece.format !== filters.format) {
      return false;
    }

    if (!matchesPlatformFilter(piece, filters.platform, filters.platformStatus)) {
      return false;
    }

    if (normalizedQuery && !matchesTextQuery(piece, normalizedQuery)) {
      return false;
    }

    return true;
  });
}
