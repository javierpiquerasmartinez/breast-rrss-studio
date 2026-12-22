import type { ContextDocument, ContextDocumentSummary } from '../shared/context.js';
import { authorizedFetch } from './supabase.js';

function encodeDocumentPath(name: string): string {
  return name
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export async function fetchContextDocuments(): Promise<ContextDocumentSummary[]> {
  const response = await authorizedFetch('/api/context');
  if (!response.ok) {
    throw new Error('No se pudo cargar la lista de documentos de la Base de Conocimiento.');
  }
  const data = (await response.json()) as { documents: ContextDocumentSummary[] };
  return data.documents;
}

export async function fetchContextDocument(name: string): Promise<ContextDocument> {
  const response = await authorizedFetch(`/api/context/${encodeDocumentPath(name)}`);
  const data = (await response.json()) as { document?: ContextDocument; error?: string };
  if (!response.ok || !data.document) {
    throw new Error(data.error ?? 'No se pudo cargar el documento seleccionado.');
  }
  return data.document;
}

export async function saveContextDocument(
  name: string,
  content: string,
): Promise<ContextDocument> {
  const response = await authorizedFetch(`/api/context/${encodeDocumentPath(name)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  });
  const data = (await response.json()) as { document?: ContextDocument; error?: string };
  if (!response.ok || !data.document) {
    throw new Error(data.error ?? 'No se pudieron guardar los cambios en la nube.');
  }
  return data.document;
}
