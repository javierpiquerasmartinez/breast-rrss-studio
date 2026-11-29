import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  DEFAULT_PIECE_FORMATS,
  PIECE_STATUS_LABELS,
  PRODUCTION_STATUSES,
  type PieceStatus,
} from '../../shared/piece.js';

interface CreatePieceModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (data: { title: string; format: string; status: PieceStatus }) => Promise<void>;
}

export function CreatePieceModal({
  isOpen,
  isSubmitting,
  onClose,
  onSubmit,
}: CreatePieceModalProps) {
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState<string>(DEFAULT_PIECE_FORMATS[0].value);
  const [status, setStatus] = useState<PieceStatus>('radar');
  const [error, setError] = useState<string | null>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setTitle('');
      setFormat(DEFAULT_PIECE_FORMATS[0].value);
      setStatus('radar');
      setError(null);
      requestAnimationFrame(() => titleInputRef.current?.focus());
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Introduce un título para la pieza.');
      return;
    }
    setError(null);
    try {
      await onSubmit({ title: trimmed, format, status });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la pieza.');
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-piece-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div className="modal-panel">
        <div className="modal-header">
          <div>
            <h2 id="create-piece-title">Nueva pieza</h2>
            <p className="modal-subtitle">
              Se guardará como archivo Markdown en disco listo para guionizar.
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Cerrar ventana"
          >
            ✕
          </button>
        </div>

        <form className="modal-form" onSubmit={handleSubmit}>
          <div className="form-field">
            <label htmlFor="piece-title-input">Título de la pieza</label>
            <input
              ref={titleInputRef}
              id="piece-title-input"
              type="text"
              placeholder="Ej. ¿La ecografía sustituye a la mamografía?"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={isSubmitting}
              required
            />
          </div>

          <div className="form-row">
            <div className="form-field">
              <label htmlFor="piece-format-select">Formato editorial</label>
              <select
                id="piece-format-select"
                value={format}
                onChange={(event) => setFormat(event.target.value)}
                disabled={isSubmitting}
              >
                {DEFAULT_PIECE_FORMATS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-field">
              <label htmlFor="piece-status-select">Estado inicial</label>
              <select
                id="piece-status-select"
                value={status}
                onChange={(event) => setStatus(event.target.value as PieceStatus)}
                disabled={isSubmitting}
              >
                {PRODUCTION_STATUSES.map((colStatus) => (
                  <option key={colStatus} value={colStatus}>
                    {PIECE_STATUS_LABELS[colStatus]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {error && <p className="form-error">{error}</p>}

          <div className="modal-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={onClose}
              disabled={isSubmitting}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn-primary"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Creando…' : 'Crear pieza'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
