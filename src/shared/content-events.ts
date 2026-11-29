export type PieceContentEventType =
  | 'piece:created'
  | 'piece:updated'
  | 'piece:deleted';

export type ContentEventType = 'connected' | PieceContentEventType;

export interface ConnectedContentEvent {
  type: 'connected';
  timestamp: string;
}

export interface PieceContentEvent {
  type: PieceContentEventType;
  slug: string;
  version?: string;
  timestamp: string;
}

export type ContentEvent = ConnectedContentEvent | PieceContentEvent;
