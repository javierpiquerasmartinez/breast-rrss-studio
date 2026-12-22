import type { GuideDocument, GuideDocumentSummary } from '../shared/guide.js';
import { authorizedFetch } from './supabase.js';

export async function fetchGuideDocuments(): Promise<GuideDocumentSummary[]> {
  const response = await authorizedFetch('/api/guide');
  if (!response.ok) {
    throw new Error('No se pudo cargar la lista de documentos de la Guía.');
  }
  const data = (await response.json()) as { documents: GuideDocumentSummary[] };
  return data.documents;
}

export async function fetchGuideDocument(name: string): Promise<GuideDocument> {
  const response = await authorizedFetch(`/api/guide/${encodeURIComponent(name)}`);
  const data = (await response.json()) as { document?: GuideDocument; error?: string };
  if (!response.ok || !data.document) {
    throw new Error(data.error ?? 'No se pudo cargar el documento de la Guía.');
  }
  return data.document;
}
