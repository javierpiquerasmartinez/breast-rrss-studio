import type { DragEvent } from 'react';
import {
  DEFAULT_PIECE_FORMATS,
  PIECE_STATUS_LABELS,
  PRODUCTION_STATUSES,
  type Piece,
  type PieceStatus,
} from '../../shared/piece.js';

interface KanbanCardProps {
  piece: Piece;
  isUpdating: boolean;
  onOpen?: (piece: Piece) => void;
  onStatusChange: (slug: string, nextStatus: PieceStatus) => void;
  onDragStart: (event: DragEvent<HTMLElement>, slug: string) => void;
  onDragEnd: () => void;
}

function getFormatLabel(format: string): string {
  const found = DEFAULT_PIECE_FORMATS.find((item) => item.value === format);
  return found ? found.label : format;
}

export function KanbanCard({
  piece,
  isUpdating,
  onOpen,
  onStatusChange,
  onDragStart,
  onDragEnd,
}: KanbanCardProps) {
  const sourceCount = piece.sources.length;
  const cueCount = piece.visual_cues.length;

  return (
    <article
      className={`kanban-card${isUpdating ? ' is-updating' : ''}${onOpen ? ' is-clickable' : ''}`}
      draggable={!isUpdating}
      onDragStart={(event) => onDragStart(event, piece.slug)}
      onDragEnd={onDragEnd}
      onClick={() => onOpen?.(piece)}
      aria-label={`Pieza: ${piece.title}`}
    >
      <div className="card-badges">
        <span className="format-badge">{getFormatLabel(piece.format)}</span>
        {piece.style_example && (
          <span className="style-badge" title="Referencia de tono y estilo">
            Estilo
          </span>
        )}
      </div>

      <h3 className="card-title">{piece.title}</h3>

      {piece.script.hook && (
        <p className="card-excerpt">{piece.script.hook}</p>
      )}

      {(sourceCount > 0 || cueCount > 0) && (
        <div className="card-meta">
          {sourceCount > 0 && (
            <span className="meta-pill">
              {sourceCount === 1 ? '1 fuente científica' : `${sourceCount} fuentes científicas`}
            </span>
          )}
          {cueCount > 0 && (
            <span className="meta-pill meta-pill-cue">
              {cueCount === 1 ? '1 ind. visual' : `${cueCount} ind. visuales`}
            </span>
          )}
        </div>
      )}

      <div className="card-footer" onClick={(event) => event.stopPropagation()}>
        <label className="sr-only" htmlFor={`status-${piece.slug}`}>
          Cambiar estado de {piece.title}
        </label>
        <select
          id={`status-${piece.slug}`}
          className="status-select"
          value={piece.status}
          disabled={isUpdating}
          onChange={(event) =>
            onStatusChange(piece.slug, event.target.value as PieceStatus)
          }
        >
          {PRODUCTION_STATUSES.map((status) => (
            <option key={status} value={status}>
              {PIECE_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </div>
    </article>
  );
}
