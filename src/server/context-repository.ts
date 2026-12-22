import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ContextDocument, ContextDocumentSummary } from '../shared/context.js';

const PREFERRED_ORDER = [
  'formatos.md',
  'estilo_y_tono.md',
  'guia_estilos_visual.md',
  'fuentes_cientificas.md',
  'disclaimers.md',
  'ejemplos_aprobados/README.md',
];

export class ContextDocumentNotFoundError extends Error {
  constructor(name: string) {
    super(`Documento no encontrado en la Base de Conocimiento: ${name}`);
    this.name = 'ContextDocumentNotFoundError';
  }
}

export function extractMarkdownTitle(content: string, relativeName: string): string {
  const match = content.match(/^#\s+(.+)$/m);
  const heading = match?.[1]?.trim();
  if (heading && heading.length > 0) {
    return heading;
  }
  const base = path.posix.basename(relativeName, '.md');
  return base.replace(/[_-]+/g, ' ');
}

export function compareContextNames(a: string, b: string): number {
  const indexA = PREFERRED_ORDER.indexOf(a);
  const indexB = PREFERRED_ORDER.indexOf(b);
  if (indexA !== -1 && indexB !== -1) return indexA - indexB;
  if (indexA !== -1) return -1;
  if (indexB !== -1) return 1;
  return a.localeCompare(b, 'es');
}

export function normalizeContextName(rawName: string): string | null {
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

  return segments.join('/');
}

function toContextDocument(name: string, content: string, updatedAt: string): ContextDocument {
  return {
    name,
    title: extractMarkdownTitle(content, name),
    updated_at: updatedAt,
    size: Buffer.byteLength(content, 'utf-8'),
    content,
  };
}

export interface ContextStore {
  listDocuments(): Promise<ContextDocumentSummary[]>;
  getDocument(name: string): Promise<ContextDocument | null>;
  updateDocument(
    name: string,
    content: string,
    options?: { upsert?: boolean },
  ): Promise<ContextDocument>;
}

export class InMemoryContextStore implements ContextStore {
  private readonly docs = new Map<string, { content: string; updated_at: string }>();

  constructor(initialDocs: Record<string, string> = {}) {
    const now = new Date().toISOString();
    for (const [name, content] of Object.entries(initialDocs)) {
      this.docs.set(name, { content, updated_at: now });
    }
  }

  async listDocuments(): Promise<ContextDocumentSummary[]> {
    const list: ContextDocumentSummary[] = [];
    for (const [name, record] of this.docs.entries()) {
      list.push({
        name,
        title: extractMarkdownTitle(record.content, name),
        updated_at: record.updated_at,
        size: Buffer.byteLength(record.content, 'utf-8'),
      });
    }
    list.sort((a, b) => compareContextNames(a.name, b.name));
    return list;
  }

  async getDocument(name: string): Promise<ContextDocument | null> {
    const record = this.docs.get(name);
    if (!record) return null;
    return toContextDocument(name, record.content, record.updated_at);
  }

  async updateDocument(
    name: string,
    content: string,
    options?: { upsert?: boolean },
  ): Promise<ContextDocument> {
    if (!options?.upsert && !this.docs.has(name)) {
      throw new ContextDocumentNotFoundError(name);
    }
    const updated_at = new Date().toISOString();
    this.docs.set(name, { content, updated_at });
    return toContextDocument(name, content, updated_at);
  }
}

interface ContextRow {
  name: string;
  content: string;
  updated_at: string;
}

export class SupabaseContextStore implements ContextStore {
  constructor(private readonly supabase: SupabaseClient) {}

  async listDocuments(): Promise<ContextDocumentSummary[]> {
    const { data, error } = await this.supabase
      .from('context_documents')
      .select('name, content, updated_at');
    if (error) {
      throw new Error(`Error al listar Base de Conocimiento en Supabase: ${error.message}`);
    }
    const list: ContextDocumentSummary[] = ((data ?? []) as ContextRow[]).map((row) => ({
      name: row.name,
      title: extractMarkdownTitle(row.content, row.name),
      updated_at: new Date(row.updated_at).toISOString(),
      size: Buffer.byteLength(row.content, 'utf-8'),
    }));
    list.sort((a, b) => compareContextNames(a.name, b.name));
    return list;
  }

  async getDocument(name: string): Promise<ContextDocument | null> {
    const { data, error } = await this.supabase
      .from('context_documents')
      .select('name, content, updated_at')
      .eq('name', name)
      .maybeSingle();
    if (error) {
      throw new Error(`Error al leer documento "${name}" en Supabase: ${error.message}`);
    }
    if (!data) return null;
    const row = data as ContextRow;
    return toContextDocument(row.name, row.content, new Date(row.updated_at).toISOString());
  }

  async updateDocument(
    name: string,
    content: string,
    options?: { upsert?: boolean },
  ): Promise<ContextDocument> {
    const now = new Date().toISOString();
    if (options?.upsert) {
      const { data, error } = await this.supabase
        .from('context_documents')
        .upsert({ name, content, updated_at: now }, { onConflict: 'name' })
        .select('name, content, updated_at')
        .single();
      if (error) {
        throw new Error(`Error al guardar documento "${name}" en Supabase: ${error.message}`);
      }
      const row = data as ContextRow;
      return toContextDocument(row.name, row.content, new Date(row.updated_at).toISOString());
    }

    const { data, error } = await this.supabase
      .from('context_documents')
      .update({ content, updated_at: now })
      .eq('name', name)
      .select('name, content, updated_at')
      .maybeSingle();
    if (error) {
      throw new Error(`Error al actualizar documento "${name}" en Supabase: ${error.message}`);
    }
    if (!data) {
      throw new ContextDocumentNotFoundError(name);
    }
    const row = data as ContextRow;
    return toContextDocument(row.name, row.content, new Date(row.updated_at).toISOString());
  }
}
