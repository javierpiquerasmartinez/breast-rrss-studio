import type { DragEvent } from 'react';
import {
  DEFAULT_PIECE_FORMATS,
  PIECE_STATUS_LABELS,
  PLATFORM_KEYS,
  PLATFORM_LABELS,
  PLATFORM_STATUS_LABELS,
  PRODUCTION_STATUSES,
  type Piece,
  type PieceStatus,
  type PlatformKey,
  type PlatformPublication,
} from '../../shared/piece.js';

interface KanbanCardProps {
  piece: Piece;
  isUpdating: boolean;
  onStatusChange: (slug: string, nextStatus: PieceStatus) => void;
  onOpenPiece?: (slug: string) => void;
  onDragStart: (event: DragEvent<HTMLElement>, slug: string) => void;
  onDragEnd: () => void;
}

const PLATFORM_SHORT_LABELS: Record<PlatformKey, string> = {
  instagram: 'IG',
  tiktok: 'TT',
  youtube: 'YT',
};

const SHORT_MONTHS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

function getFormatLabel(format: string): string {
  const found = DEFAULT_PIECE_FORMATS.find((item) => item.value === format);
  return found ? found.label : format;
}

function formatShortDate(raw: string | null): string {
  if (!raw) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!match) return '';
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthLabel = SHORT_MONTHS[monthIndex] ?? '';
  return monthLabel ? `${day} ${monthLabel}` : '';
}

function describePlatform(platform: PlatformKey, pub: PlatformPublication): string {
  const name = PLATFORM_LABELS[platform];
  const statusLabel = PLATFORM_STATUS_LABELS[pub.status];
  if (pub.status === 'published' && pub.published_at) {
    return `${name}: ${statusLabel} (${pub.published_at})`;
  }
  if (pub.status === 'scheduled' && pub.scheduled_at) {
    return `${name}: ${statusLabel} (${pub.scheduled_at})`;
  }
  return `${name}: ${statusLabel}`;
}

export function KanbanCard({
  piece,
  isUpdating,
  onStatusChange,
  onOpenPiece,
  onDragStart,
  onDragEnd,
}: KanbanCardProps) {
  const sourceCount = piece.sources.length;

  return (
    <article
      className={`kanban-card${isUpdating ? ' is-updating' : ''}`}
      draggable={!isUpdating}
      onDragStart={(event) => onDragStart(event, piece.slug)}
      onDragEnd={onDragEnd}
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

      {onOpenPiece ? (
        <button
          type="button"
          className="card-title-button"
          onClick={() => onOpenPiece(piece.slug)}
        >
          <h3 className="card-title">{piece.title}</h3>
        </button>
      ) : (
        <h3 className="card-title">{piece.title}</h3>
      )}

      {piece.script.hook && (
        <p className="card-excerpt">{piece.script.hook}</p>
      )}

      {sourceCount > 0 && (
        <div className="card-meta">
          <span className="meta-pill">
            {sourceCount === 1 ? '1 fuente científica' : `${sourceCount} fuentes científicas`}
          </span>
        </div>
      )}

      <div className="card-platforms" aria-label="Estado por plataforma">
        {PLATFORM_KEYS.map((platform) => {
          const pub = piece.platforms[platform];
          const shortDate =
            pub.status === 'scheduled'
              ? formatShortDate(pub.scheduled_at)
              : pub.status === 'published'
                ? formatShortDate(pub.published_at)
                : '';

          return (
            <button
              key={platform}
              type="button"
              className={`platform-pill platform-status-${pub.status}`}
              title={describePlatform(platform, pub)}
              onClick={() => onOpenPiece?.(piece.slug)}
            >
              <span className="platform-pill-code">
                {PLATFORM_SHORT_LABELS[platform]}
              </span>
              {pub.status === 'published' && (
                <span className="platform-pill-detail">
                  ✓{shortDate ? ` ${shortDate}` : ''}
                </span>
              )}
              {pub.status === 'scheduled' && (
                <span className="platform-pill-detail">
                  {shortDate || 'Agend.'}
                </span>
              )}
              {pub.status === 'not_applicable' && (
                <span className="platform-pill-detail">N/A</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="card-footer">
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
