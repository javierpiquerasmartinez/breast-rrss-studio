import { DEFAULT_PIECE_FORMATS, type Piece } from '../../shared/piece.js';

interface DiscardedArchiveProps {
  pieces: Piece[];
  updatingSlugs: Set<string>;
  onRestore: (slug: string, targetStatus: 'radar' | 'draft') => void;
  onBackToBoard: () => void;
}

function getFormatLabel(format: string): string {
  const found = DEFAULT_PIECE_FORMATS.find((item) => item.value === format);
  return found ? found.label : format;
}

function formatDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function DiscardedArchive({
  pieces,
  updatingSlugs,
  onRestore,
  onBackToBoard,
}: DiscardedArchiveProps) {
  return (
    <section className="archive-container" aria-label="Archivo de piezas descartadas">
      <div className="archive-header">
        <div>
          <h2>Archivo de Descartado</h2>
          <p className="archive-subtitle">
            Memoria negativa de temas rechazados para evitar repetir propuestas. Puedes
            restaurar cualquier pieza a Radar o Borrador en cualquier momento.
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={onBackToBoard}>
          ← Volver al tablero
        </button>
      </div>

      {pieces.length === 0 ? (
        <div className="archive-empty">
          <h3>No hay piezas descartadas</h3>
          <p>
            Cuando descartes una pieza desde el tablero, aparecerá aquí conservando su
            trazabilidad y fuentes científicas.
          </p>
        </div>
      ) : (
        <div className="archive-list">
          {pieces.map((piece) => {
            const isUpdating = updatingSlugs.has(piece.slug);
            return (
              <article
                key={piece.slug}
                className={`archive-card${isUpdating ? ' is-updating' : ''}`}
              >
                <div className="archive-card-body">
                  <div className="card-badges">
                    <span className="format-badge">{getFormatLabel(piece.format)}</span>
                    <span className="discarded-badge">Descartado</span>
                    <span className="archive-date">
                      Actualizado: {formatDate(piece.updated_at)}
                    </span>
                  </div>

                  <h3 className="archive-card-title">{piece.title}</h3>

                  {piece.script.hook && (
                    <p className="archive-card-excerpt">{piece.script.hook}</p>
                  )}

                  {piece.sources.length > 0 && (
                    <div className="card-meta">
                      <span className="meta-pill">
                        {piece.sources.length === 1
                          ? '1 fuente científica'
                          : `${piece.sources.length} fuentes científicas`}
                      </span>
                    </div>
                  )}
                </div>

                <div className="archive-actions">
                  <button
                    type="button"
                    className="btn-secondary btn-compact"
                    disabled={isUpdating}
                    onClick={() => onRestore(piece.slug, 'radar')}
                  >
                    Restaurar a Radar
                  </button>
                  <button
                    type="button"
                    className="btn-primary btn-compact"
                    disabled={isUpdating}
                    onClick={() => onRestore(piece.slug, 'draft')}
                  >
                    Restaurar a Borrador
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
