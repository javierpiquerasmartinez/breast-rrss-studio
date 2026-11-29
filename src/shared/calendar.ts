import { z } from 'zod';
import {
  PLATFORM_KEYS,
  type Piece,
  type PieceStatus,
  type PlatformKey,
} from './piece.js';

export const PlatformKeySchema = z.enum(PLATFORM_KEYS);

const DateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD');

export const CalendarQuerySchema = z.object({
  from: DateOnlySchema.optional(),
  to: DateOnlySchema.optional(),
  platform: PlatformKeySchema.optional(),
});
export type CalendarQuery = z.infer<typeof CalendarQuerySchema>;

export interface CalendarEvent {
  id: string;
  slug: string;
  title: string;
  pieceStatus: PieceStatus;
  format: string;
  platform: PlatformKey;
  platformStatus: 'scheduled' | 'published';
  date: string;
  scheduled_at: string | null;
  published_at: string | null;
  copy: string;
  hashtags: string[];
}

export function normalizeCalendarDate(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(trimmed);
  return match ? match[1]! : null;
}

export function projectCalendarEvents(
  pieces: Piece[],
  query: CalendarQuery = {},
): CalendarEvent[] {
  const events: CalendarEvent[] = [];

  for (const piece of pieces) {
    if (piece.status === 'discarded') {
      continue;
    }

    for (const platform of PLATFORM_KEYS) {
      if (query.platform && query.platform !== platform) {
        continue;
      }

      const pub = piece.platforms[platform];
      if (pub.status !== 'scheduled' && pub.status !== 'published') {
        continue;
      }

      const rawDate =
        pub.status === 'published'
          ? pub.published_at ?? pub.scheduled_at
          : pub.scheduled_at;
      const date = normalizeCalendarDate(rawDate);
      if (!date) {
        continue;
      }

      if (query.from && date < query.from) {
        continue;
      }
      if (query.to && date > query.to) {
        continue;
      }

      events.push({
        id: `${piece.slug}:${platform}`,
        slug: piece.slug,
        title: piece.title,
        pieceStatus: piece.status,
        format: piece.format,
        platform,
        platformStatus: pub.status,
        date,
        scheduled_at: pub.scheduled_at,
        published_at: pub.published_at,
        copy: pub.copy,
        hashtags: pub.hashtags,
      });
    }
  }

  events.sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    const bySlug = a.slug.localeCompare(b.slug);
    if (bySlug !== 0) return bySlug;
    return a.platform.localeCompare(b.platform);
  });

  return events;
}
