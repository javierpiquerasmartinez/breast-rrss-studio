import type { CreatePieceInput, Piece, PieceStatus } from '../shared/piece.js';

export async function fetchPieces(): Promise<Piece[]> {
  const response = await fetch('/api/pieces');
  if (!response.ok) {
    throw new Error('No se pudieron cargar las piezas desde el servidor.');
  }
  const data = (await response.json()) as { pieces: Piece[] };
  return data.pieces;
}

export async function createPiece(input: Pick<CreatePieceInput, 'title' | 'format' | 'status'>): Promise<Piece> {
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
