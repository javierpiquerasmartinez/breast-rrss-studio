import type { Piece, VisualCue, VisualCueMode } from '../shared/piece.js';

export type AspectRatio = '9:16' | '16:9' | '1:1';

export const ASPECT_RATIO_DIMENSIONS: Record<AspectRatio, { width: number; height: number }> = {
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
  '1:1': { width: 1080, height: 1080 },
};

export type SpokenScriptSection = 'hook' | 'body' | 'cta';

export interface SubtitleSegment {
  id: string;
  section: SpokenScriptSection;
  text: string;
  startSec: number;
  endSec: number;
  durationSec: number;
}

export type CueTrack = 'overlay_graphics' | 'fullscreen_inserts';

export interface PlannedVisualCue {
  id: string;
  index: number;
  anchor: string;
  mode: VisualCueMode;
  description: string;
  approved: boolean;
  section: SpokenScriptSection | 'unmatched';
  startSec: number;
  durationSec: number;
  endSec: number;
  track: CueTrack;
  outputFilename: string;
}

export interface VideoEditPlan {
  slug: string;
  title: string;
  format: string;
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  fps: number;
  rawVideoRelativePath: string;
  subtitles: SubtitleSegment[];
  cues: PlannedVisualCue[];
  overlayCues: PlannedVisualCue[];
  fullscreenCues: PlannedVisualCue[];
  skippedUnapprovedCueIds: string[];
  estimatedDurationSec: number;
}

export interface BuildVideoEditPlanOptions {
  aspectRatio?: AspectRatio;
  fps?: number;
  allowUnapprovedCues?: boolean;
}

export class MissingRawVideoError extends Error {
  readonly slug: string;

  constructor(slug: string, detail?: string) {
    super(
      detail
        ? `La pieza "${slug}" no tiene un vídeo bruto válido: ${detail}`
        : `La pieza "${slug}" no tiene un vídeo bruto vinculado (media.raw).`,
    );
    this.name = 'MissingRawVideoError';
    this.slug = slug;
  }
}

export class InvalidPieceStatusForEditError extends Error {
  readonly slug: string;
  readonly status: string;

  constructor(slug: string, status: string) {
    super(
      `La pieza "${slug}" está en estado "${status}" y no puede entrar en postproducción.`,
    );
    this.name = 'InvalidPieceStatusForEditError';
    this.slug = slug;
    this.status = status;
  }
}

const DEFAULT_FPS = 30;
const WORDS_PER_SECOND = 2.6;
const MIN_SEGMENT_DURATION_SEC = 1.5;
const DEFAULT_OVERLAY_DURATION_SEC = 3.5;
const DEFAULT_FULLSCREEN_DURATION_SEC = 3.0;

function roundSec(value: number): number {
  return Math.round(value * 100) / 100;
}

function sanitizeCueId(id: string): string {
  const cleaned = id
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'cue';
}

function splitSectionIntoChunks(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [];
  }

  const lines = normalized
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  const chunks: string[] = [];
  for (const line of lines) {
    const sentences = line
      .split(/(?<=[.!?…])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    chunks.push(...sentences);
  }
  return chunks;
}

function estimateChunkDurationSec(text: string): number {
  const words = text.split(/\s+/).filter((w) => w.length > 0).length;
  return roundSec(Math.max(MIN_SEGMENT_DURATION_SEC, words / WORDS_PER_SECOND));
}

function buildSubtitleSegments(piece: Piece): SubtitleSegment[] {
  const sections: SpokenScriptSection[] = ['hook', 'body', 'cta'];
  const segments: SubtitleSegment[] = [];
  let cursorSec = 0;
  let counter = 1;

  for (const section of sections) {
    const chunks = splitSectionIntoChunks(piece.script[section]);
    for (const chunk of chunks) {
      const durationSec = estimateChunkDurationSec(chunk);
      const startSec = roundSec(cursorSec);
      const endSec = roundSec(cursorSec + durationSec);
      segments.push({
        id: `sub-${String(counter).padStart(3, '0')}`,
        section,
        text: chunk,
        startSec,
        endSec,
        durationSec,
      });
      cursorSec = endSec;
      counter += 1;
    }
  }

  return segments;
}

function normalizeForMatch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function defaultDurationForMode(mode: VisualCueMode): number {
  return mode === 'fullscreen'
    ? DEFAULT_FULLSCREEN_DURATION_SEC
    : DEFAULT_OVERLAY_DURATION_SEC;
}

function trackForMode(mode: VisualCueMode): CueTrack {
  return mode === 'fullscreen' ? 'fullscreen_inserts' : 'overlay_graphics';
}

interface PositionedCue {
  cue: VisualCue;
  originalIndex: number;
  section: SpokenScriptSection | 'unmatched';
  startSec: number;
  durationSec: number;
}

export function buildVideoEditPlan(
  piece: Piece,
  options: BuildVideoEditPlanOptions = {},
): VideoEditPlan {
  if (piece.status === 'discarded') {
    throw new InvalidPieceStatusForEditError(piece.slug, piece.status);
  }

  const rawPath = piece.media.raw?.trim();
  if (!rawPath) {
    throw new MissingRawVideoError(piece.slug);
  }

  const aspectRatio: AspectRatio = options.aspectRatio ?? '9:16';
  const { width, height } = ASPECT_RATIO_DIMENSIONS[aspectRatio];
  const fps = options.fps ?? DEFAULT_FPS;
  const allowUnapprovedCues = options.allowUnapprovedCues ?? false;

  const subtitles = buildSubtitleSegments(piece);
  const subtitlesEndSec = subtitles.at(-1)?.endSec ?? 0;

  const skippedUnapprovedCueIds: string[] = [];
  const activeCues: Array<{ cue: VisualCue; originalIndex: number }> = [];

  piece.visual_cues.forEach((cue, originalIndex) => {
    if (cue.approved || allowUnapprovedCues) {
      activeCues.push({ cue, originalIndex });
    } else {
      skippedUnapprovedCueIds.push(cue.id);
    }
  });

  let unmatchedCursorSec = subtitlesEndSec;
  const positioned: PositionedCue[] = activeCues.map(({ cue, originalIndex }) => {
    const normalizedAnchor = normalizeForMatch(cue.anchor);
    const matchedSegment = subtitles.find((seg) =>
      normalizeForMatch(seg.text).includes(normalizedAnchor),
    );
    const durationSec = defaultDurationForMode(cue.mode);

    if (matchedSegment) {
      return {
        cue,
        originalIndex,
        section: matchedSegment.section,
        startSec: matchedSegment.startSec,
        durationSec,
      };
    }

    const startSec = roundSec(unmatchedCursorSec);
    unmatchedCursorSec = roundSec(unmatchedCursorSec + durationSec);
    return {
      cue,
      originalIndex,
      section: 'unmatched',
      startSec,
      durationSec,
    };
  });

  positioned.sort((a, b) => {
    if (a.startSec !== b.startSec) {
      return a.startSec - b.startSec;
    }
    return a.originalIndex - b.originalIndex;
  });

  const cues: PlannedVisualCue[] = positioned.map((entry, idx) => {
    const orderPrefix = String(idx + 1).padStart(2, '0');
    const ext = entry.cue.mode === 'overlay' ? 'mov' : 'mp4';
    const outputFilename = `${orderPrefix}-${sanitizeCueId(entry.cue.id)}-${entry.cue.mode}.${ext}`;
    return {
      id: entry.cue.id,
      index: idx,
      anchor: entry.cue.anchor,
      mode: entry.cue.mode,
      description: entry.cue.description,
      approved: entry.cue.approved,
      section: entry.section,
      startSec: entry.startSec,
      durationSec: entry.durationSec,
      endSec: roundSec(entry.startSec + entry.durationSec),
      track: trackForMode(entry.cue.mode),
      outputFilename,
    };
  });

  const overlayCues = cues.filter((c) => c.mode === 'overlay');
  const fullscreenCues = cues.filter((c) => c.mode === 'fullscreen');
  const maxCueEndSec = cues.reduce((max, c) => Math.max(max, c.endSec), 0);
  const estimatedDurationSec = roundSec(Math.max(subtitlesEndSec, maxCueEndSec));

  return {
    slug: piece.slug,
    title: piece.title,
    format: piece.format,
    aspectRatio,
    width,
    height,
    fps,
    rawVideoRelativePath: rawPath,
    subtitles,
    cues,
    overlayCues,
    fullscreenCues,
    skippedUnapprovedCueIds,
    estimatedDurationSec,
  };
}
