import type { CreatePieceInput, Piece, PieceStatus } from '../shared/piece.js';
import type { PieceListFilters } from '../shared/piece-filters.js';

export async function fetchPieces(filters?: PieceListFilters): Promise<Piece[]> {
  const params = new URLSearchParams();
  if (filters?.includeDiscarded) {
    params.set('includeDiscarded', 'true');
  }
  if (filters?.status) {
    params.set('status', filters.status);
  }
  if (filters?.q?.trim()) {
    params.set('q', filters.q.trim());
  }
  if (filters?.format) {
    params.set('format', filters.format);
  }
  if (filters?.platform) {
    params.set('platform', filters.platform);
  }
  if (filters?.platformStatus) {
    params.set('platformStatus', filters.platformStatus);
  }

  const query = params.toString();
  const response = await fetch(query ? `/api/pieces?${query}` : '/api/pieces');
  if (!response.ok) {
    throw new Error('No se pudieron cargar las piezas desde el servidor.');
  }
  const data = (await response.json()) as { pieces: Piece[] };
  return data.pieces;
}

export async function createPiece(
  input: Pick<CreatePieceInput, 'title' | 'format' | 'status'>,
): Promise<Piece> {
  const response = await fetch('/api/pieces', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = (await response.json()) as { piece?: Piece; error?: string };
  if (!response.ok || !data.piece) {
    throw new Error(data.error ?? 'No se pudo crear la pieza.');
  }
  return data.piece;
}

export async function updatePieceStatus(slug: string, status: PieceStatus): Promise<Piece> {
  const response = await fetch(`/api/pieces/${encodeURIComponent(slug)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  const data = (await response.json()) as { piece?: Piece; error?: string };
  if (!response.ok || !data.piece) {
    throw new Error(data.error ?? 'No se pudo actualizar el estado de la pieza.');
  }
  return data.piece;
}

export function getPieceMediaUrl(
  slug: string,
  kind: 'raw' | 'edited',
  cacheKey?: string,
): string {
  const base = `/api/pieces/${encodeURIComponent(slug)}/media/${kind}`;
  return cacheKey ? `${base}?v=${encodeURIComponent(cacheKey)}` : base;
}

export async function uploadRawVideo(slug: string, file: File): Promise<Piece> {
  const response = await fetch(`/api/pieces/${encodeURIComponent(slug)}/media/raw`, {
    method: 'POST',
    headers: {
      'Content-Type': file.type || 'application/octet-stream',
      'X-Filename': encodeURIComponent(file.name),
    },
    body: file,
  });
  const data = (await response.json()) as { piece?: Piece; error?: string };
  if (!response.ok || !data.piece) {
    throw new Error(data.error ?? 'No se pudo subir el vídeo bruto.');
  }
  return data.piece;
}
