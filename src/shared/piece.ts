import { z } from 'zod';
import YAML from 'yaml';

export const PRODUCTION_STATUSES = [
  'radar',
  'draft',
  'to_record',
  'to_edit',
  'edited',
  'published',
] as const;

export const ALL_PIECE_STATUSES = [
  ...PRODUCTION_STATUSES,
  'discarded',
] as const;

export const PieceStatusSchema = z.enum(ALL_PIECE_STATUSES);
export type PieceStatus = z.infer<typeof PieceStatusSchema>;

export const PIECE_STATUS_LABELS: Record<PieceStatus, string> = {
  radar: 'Radar',
  draft: 'Borrador',
  to_record: 'Pendiente de grabar',
  to_edit: 'Pendiente de editar',
  edited: 'Editado',
  published: 'Publicado',
  discarded: 'Descartado',
};

export const PlatformStatusSchema = z.enum([
  'not_applicable',
  'pending',
  'scheduled',
  'published',
]);
export type PlatformStatus = z.infer<typeof PlatformStatusSchema>;

export const PLATFORM_STATUS_LABELS: Record<PlatformStatus, string> = {
  not_applicable: 'No aplica',
  pending: 'Pendiente',
  scheduled: 'Agendado',
  published: 'Publicado',
};

export const DEFAULT_PIECE_FORMATS = [
  { value: 'reel_educativo', label: 'Reel educativo' },
  { value: 'mito_vs_realidad', label: 'Mito vs. realidad' },
  { value: 'noticia_cientifica', label: 'Noticia científica' },
  { value: 'caso_clinico', label: 'Caso clínico' },
  { value: 'evergreen', label: 'Tema evergreen' },
] as const;

export const ScientificSourceSchema = z.object({
  title: z.string().min(1),
  url: z.string().min(1),
  date: z.string().optional().default(''),
  summary: z.string().optional().default(''),
});
export type ScientificSource = z.infer<typeof ScientificSourceSchema>;

export const VisualCueModeSchema = z.enum(['overlay', 'fullscreen']);
export type VisualCueMode = z.infer<typeof VisualCueModeSchema>;

export const VISUAL_CUE_MODE_LABELS: Record<VisualCueMode, string> = {
  overlay: 'Superpuesto sobre cámara',
  fullscreen: 'Pantalla completa',
};

export const VisualCueSchema = z.object({
  id: z.string().min(1),
  anchor: z.string().min(1),
  mode: VisualCueModeSchema,
  description: z.string().min(1),
  approved: z.boolean().default(false),
});
export type VisualCue = z.infer<typeof VisualCueSchema>;

export const PLATFORM_KEYS = ['instagram', 'tiktok', 'youtube'] as const;
export type PlatformKey = (typeof PLATFORM_KEYS)[number];

export const PLATFORM_LABELS: Record<PlatformKey, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
};

export const PlatformPublicationSchema = z.object({
  status: PlatformStatusSchema.default('pending'),
  scheduled_at: z.string().nullable().default(null),
  published_at: z.string().nullable().default(null),
  copy: z.string().default(''),
  hashtags: z.array(z.string()).default([]),
});
export type PlatformPublication = z.infer<typeof PlatformPublicationSchema>;

export const PlatformPublicationPatchSchema = z.object({
  status: PlatformStatusSchema.optional(),
  scheduled_at: z.string().nullable().optional(),
  published_at: z.string().nullable().optional(),
  copy: z.string().optional(),
  hashtags: z.array(z.string()).optional(),
});
export type PlatformPublicationPatch = z.infer<typeof PlatformPublicationPatchSchema>;

export const PlatformsPatchSchema = z.object({
  instagram: PlatformPublicationPatchSchema.optional(),
  tiktok: PlatformPublicationPatchSchema.optional(),
  youtube: PlatformPublicationPatchSchema.optional(),
});
export type PlatformsPatch = z.infer<typeof PlatformsPatchSchema>;

const defaultPlatformPublication = (): PlatformPublication => ({
  status: 'pending',
  scheduled_at: null,
  published_at: null,
  copy: '',
  hashtags: [],
});

export const PlatformsSchema = z.object({
  instagram: PlatformPublicationSchema.default(defaultPlatformPublication),
  tiktok: PlatformPublicationSchema.default(defaultPlatformPublication),
  youtube: PlatformPublicationSchema.default(defaultPlatformPublication),
});
export type Platforms = z.infer<typeof PlatformsSchema>;

const defaultPlatforms = (): Platforms => ({
  instagram: defaultPlatformPublication(),
  tiktok: defaultPlatformPublication(),
  youtube: defaultPlatformPublication(),
});

export const MediaPathsSchema = z.object({
  raw: z.string().nullable().default(null),
  edited: z.string().nullable().default(null),
  /** Portada (miniatura) del Reel: imagen JPG/PNG/WebP en `pieces/<slug>/cover.<ext>` (R2). */
  cover: z.string().nullable().default(null),
});
export type MediaPaths = z.infer<typeof MediaPathsSchema>;

const defaultMediaPaths = (): MediaPaths => ({
  raw: null,
  edited: null,
  cover: null,
});

export const ScriptSectionsSchema = z.object({
  hook: z.string().default(''),
  body: z.string().default(''),
  cta: z.string().default(''),
  visual_notes: z.string().default(''),
});
export type ScriptSections = z.infer<typeof ScriptSectionsSchema>;

export const SlugSchema = z
  .string()
  .min(1)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'El slug debe estar en formato kebab-case');

export const PieceFrontmatterSchema = z.object({
  slug: SlugSchema,
  title: z.string().trim().min(1, 'El título es obligatorio'),
  status: PieceStatusSchema.default('radar'),
  format: z.string().trim().min(1).default('reel_educativo'),
  style_example: z.boolean().default(false),
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
  sources: z.array(ScientificSourceSchema).default([]),
  visual_cues: z.array(VisualCueSchema).default([]),
  platforms: PlatformsSchema.default(defaultPlatforms),
  media: MediaPathsSchema.default(defaultMediaPaths),
});
export type PieceFrontmatter = z.infer<typeof PieceFrontmatterSchema>;

export const PieceSchema = PieceFrontmatterSchema.extend({
  script: ScriptSectionsSchema.default({
    hook: '',
    body: '',
    cta: '',
    visual_notes: '',
  }),
  version: z.string().optional(),
});
export type Piece = z.infer<typeof PieceSchema>;

export const CreatePieceInputSchema = z.object({
  title: z.string().trim().min(1, 'El título es obligatorio'),
  slug: SlugSchema.optional(),
  format: z.string().trim().min(1).default('reel_educativo'),
  status: PieceStatusSchema.default('radar'),
  style_example: z.boolean().optional(),
  sources: z.array(ScientificSourceSchema).optional(),
  visual_cues: z.array(VisualCueSchema).optional(),
  platforms: PlatformsSchema.partial().optional(),
  media: MediaPathsSchema.partial().optional(),
  script: ScriptSectionsSchema.partial().optional(),
});
export type CreatePieceInput = z.infer<typeof CreatePieceInputSchema>;

export const UpdatePieceInputSchema = z.object({
  title: z.string().trim().min(1).optional(),
  format: z.string().trim().min(1).optional(),
  status: PieceStatusSchema.optional(),
  style_example: z.boolean().optional(),
  sources: z.array(ScientificSourceSchema).optional(),
  visual_cues: z.array(VisualCueSchema).optional(),
  platforms: PlatformsPatchSchema.optional(),
  media: MediaPathsSchema.partial().optional(),
  script: ScriptSectionsSchema.partial().optional(),
  version: z.string().optional(),
});
export type UpdatePieceInput = z.infer<typeof UpdatePieceInputSchema>;

export function slugifyTitle(title: string): string {
  const normalized = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return normalized || 'pieza';
}

const SECTION_HEADINGS: Array<{ key: keyof ScriptSections; heading: string; aliases: string[] }> = [
  { key: 'hook', heading: 'Gancho', aliases: ['gancho', 'hook'] },
  { key: 'body', heading: 'Desarrollo', aliases: ['desarrollo', 'body'] },
  { key: 'cta', heading: 'Cierre / CTA', aliases: ['cierre / cta', 'cierre/cta', 'cierre', 'cta'] },
  { key: 'visual_notes', heading: 'Notas visuales', aliases: ['notas visuales', 'visual notes'] },
];

function parseScriptBody(markdownBody: string): ScriptSections {
  const sections: ScriptSections = {
    hook: '',
    body: '',
    cta: '',
    visual_notes: '',
  };

  const lines = markdownBody.replace(/\r\n/g, '\n').split('\n');
  let currentKey: keyof ScriptSections | null = null;
  const buffers: Record<keyof ScriptSections, string[]> = {
    hook: [],
    body: [],
    cta: [],
    visual_notes: [],
  };

  for (const line of lines) {
    const headingMatch = /^##\s+(.+?)\s*$/.exec(line);
    if (headingMatch) {
      const headingText = headingMatch[1]!.toLowerCase();
      const matched = SECTION_HEADINGS.find((entry) =>
        entry.aliases.includes(headingText),
      );
      currentKey = matched ? matched.key : null;
      continue;
    }
    if (currentKey) {
      buffers[currentKey].push(line);
    }
  }

  for (const { key } of SECTION_HEADINGS) {
    sections[key] = buffers[key].join('\n').trim();
  }

  return sections;
}

export function parsePieceMarkdown(rawMarkdown: string): Piece {
  const normalized = rawMarkdown.replace(/\r\n/g, '\n');
  const match = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(normalized);
  if (!match) {
    throw new Error('El archivo piece.md no contiene un frontmatter YAML válido');
  }

  const frontmatterRaw = YAML.parse(match[1] ?? '');
  const frontmatter = PieceFrontmatterSchema.parse(frontmatterRaw);
  const script = parseScriptBody(match[2] ?? '');

  return PieceSchema.parse({
    ...frontmatter,
    script,
  });
}

export function serializePieceMarkdown(piece: Piece): string {
  const validated = PieceSchema.parse(piece);
  const frontmatterObj: PieceFrontmatter = {
    slug: validated.slug,
    title: validated.title,
    status: validated.status,
    format: validated.format,
    style_example: validated.style_example,
    created_at: validated.created_at,
    updated_at: validated.updated_at,
    sources: validated.sources,
    visual_cues: validated.visual_cues,
    platforms: validated.platforms,
    media: validated.media,
  };

  const yamlText = YAML.stringify(frontmatterObj, {
    lineWidth: 0,
  }).trimEnd();

  const bodyBlocks = SECTION_HEADINGS.map(({ key, heading }) => {
    const content = validated.script[key].trim();
    return content ? `## ${heading}\n\n${content}` : `## ${heading}\n`;
  }).join('\n\n');

  return `---\n${yamlText}\n---\n\n${bodyBlocks}\n`;
}
