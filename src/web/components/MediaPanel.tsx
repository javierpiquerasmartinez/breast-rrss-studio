import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { PIECE_STATUS_LABELS, type Piece } from '../../shared/piece.js';
import {
  deletePieceMedia,
  fetchPieceMediaUrl,
  uploadCoverImage,
  uploadRawVideo,
  type PieceMediaKind,
} from '../api.js';

interface MediaPanelProps {
  piece: Piece;
  onPieceUpdated: (piece: Piece) => void;
}

export function MediaPanel({ piece, onPieceUpdated }: MediaPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [deletingKind, setDeletingKind] = useState<PieceMediaKind | null>(null);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [rawUrl, setRawUrl] = useState<string | null>(null);
  const [editedUrl, setEditedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!piece.media.raw) {
      setRawUrl(null);
      return;
    }
    fetchPieceMediaUrl(piece.slug, 'raw')
      .then((url) => {
        if (active) setRawUrl(url);
      })
      .catch(() => {
        if (active) setRawUrl(null);
      });
    return () => {
      active = false;
    };
  }, [piece.slug, piece.media.raw, piece.updated_at]);

  useEffect(() => {
    let active = true;
    if (!piece.media.edited) {
      setEditedUrl(null);
      return;
    }
    fetchPieceMediaUrl(piece.slug, 'edited')
      .then((url) => {
        if (active) setEditedUrl(url);
      })
      .catch(() => {
        if (active) setEditedUrl(null);
      });
    return () => {
      active = false;
    };
  }, [piece.slug, piece.media.edited, piece.updated_at]);

  useEffect(() => {
    let active = true;
    if (!piece.media.cover) {
      setCoverUrl(null);
      return;
    }
    fetchPieceMediaUrl(piece.slug, 'cover')
      .then((url) => {
        if (active) setCoverUrl(url);
      })
      .catch(() => {
        if (active) setCoverUrl(null);
      });
    return () => {
      active = false;
    };
  }, [piece.slug, piece.media.cover, piece.updated_at]);

  async function handleFileUpload(file: File) {
    setError(null);
    setSuccessMessage(null);
    setIsUploading(true);
    try {
      const updated = await uploadRawVideo(piece.slug, file);
      onPieceUpdated(updated);
      setSuccessMessage(
        'Vídeo bruto subido a la nube (Cloudflare R2). La pieza ha pasado automáticamente a Pendiente de editar.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir el vídeo bruto.');
    } finally {
      setIsUploading(false);
    }
  }

  async function handleCoverUpload(file: File) {
    setError(null);
    setSuccessMessage(null);
    setIsUploadingCover(true);
    try {
      const updated = await uploadCoverImage(piece.slug, file);
      onPieceUpdated(updated);
      setSuccessMessage('Portada subida a la nube. El estado de la pieza no cambia.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al subir la portada.');
    } finally {
      setIsUploadingCover(false);
    }
  }

  function handleCoverInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void handleCoverUpload(file);
    }
  }

  async function handleDeleteMedia(kind: PieceMediaKind) {
    setError(null);
    setSuccessMessage(null);
    setDeletingKind(kind);
    try {
      const updated = await deletePieceMedia(piece.slug, kind);
      onPieceUpdated(updated);
      setSuccessMessage(
        kind === 'raw'
          ? 'Vídeo bruto eliminado de Cloudflare R2.'
          : kind === 'edited'
            ? 'Vídeo editado eliminado de Cloudflare R2.'
            : 'Portada eliminada de Cloudflare R2.',
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Error al eliminar el vídeo.',
      );
    } finally {
      setDeletingKind(null);
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void handleFileUpload(file);
    }
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!isUploading) {
      setIsDragging(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (isUploading) return;
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handleFileUpload(file);
    }
  }

  return (
    <section className="media-panel" aria-label="Medios de la pieza">
      <div
        className={`media-dropzone${isDragging ? ' is-dragging' : ''}${isUploading ? ' is-uploading' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="video/*"
          className="sr-only"
          onChange={handleInputChange}
          disabled={isUploading}
        />

        <p className="media-dropzone-title">
          {isUploading
            ? 'Subiendo vídeo bruto a la nube…'
            : piece.media.raw
              ? 'Arrastra un nuevo vídeo bruto para reemplazar el actual'
              : 'Arrastra aquí el vídeo bruto grabado con tu móvil o cámara'}
        </p>
        <p className="media-dropzone-hint">
          Se sube directamente al almacenamiento privado en Cloudflare R2 y pasa la pieza a{' '}
          <strong>Pendiente de editar</strong>.
        </p>

        <button
          type="button"
          className="btn-primary"
          disabled={isUploading}
          onClick={() => fileInputRef.current?.click()}
        >
          {isUploading ? 'Subiendo…' : 'Seleccionar vídeo bruto'}
        </button>
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {successMessage && (
        <p className="media-success" role="status">
          {successMessage}
        </p>
      )}

      <div className="media-player-grid">
        <div className="media-player-card">
          <div className="media-player-header">
            <h3>Vídeo bruto</h3>
            {piece.media.raw && (
              <div className="media-player-header-actions">
                <span className="media-path-badge">{piece.media.raw}</span>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={isUploading || isUploadingCover || deletingKind !== null}
                  onClick={() => void handleDeleteMedia('raw')}
                  aria-label="Eliminar vídeo bruto"
                >
                  {deletingKind === 'raw' ? 'Eliminando…' : 'Eliminar'}
                </button>
              </div>
            )}
          </div>
          {piece.media.raw && rawUrl ? (
            <video
              key={`raw-${piece.media.raw}-${piece.updated_at}`}
              className="media-video"
              controls
              preload="metadata"
              src={rawUrl}
            />
          ) : piece.media.raw ? (
            <div className="media-empty">Cargando enlace seguro de vídeo…</div>
          ) : (
            <div className="media-empty">
              Aún no hay vídeo bruto vinculado a esta pieza.
            </div>
          )}
        </div>

        <div className="media-player-card">
          <div className="media-player-header">
            <h3>Vídeo editado</h3>
            {piece.media.edited && (
              <div className="media-player-header-actions">
                <span className="media-path-badge">{piece.media.edited}</span>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={isUploading || isUploadingCover || deletingKind !== null}
                  onClick={() => void handleDeleteMedia('edited')}
                  aria-label="Eliminar vídeo editado"
                >
                  {deletingKind === 'edited' ? 'Eliminando…' : 'Eliminar'}
                </button>
              </div>
            )}
          </div>
          {piece.media.edited && editedUrl ? (
            <video
              key={`edited-${piece.media.edited}-${piece.updated_at}`}
              className="media-video"
              controls
              preload="metadata"
              src={editedUrl}
            />
          ) : piece.media.edited ? (
            <div className="media-empty">Cargando enlace seguro de vídeo…</div>
          ) : (
            <div className="media-empty">
              Todavía no hay vídeo final editado disponible para previsualizar.
            </div>
          )}
        </div>
        <div className="media-player-card">
          <div className="media-player-header">
            <h3>Portada</h3>
            <div className="media-player-header-actions">
              {piece.media.cover && (
                <span className="media-path-badge">{piece.media.cover}</span>
              )}
              <input
                ref={coverInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={handleCoverInputChange}
                disabled={isUploadingCover}
                aria-label="Archivo de portada"
              />
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={isUploadingCover || deletingKind !== null}
                onClick={() => coverInputRef.current?.click()}
              >
                {isUploadingCover ? 'Subiendo…' : piece.media.cover ? 'Cambiar' : 'Subir portada'}
              </button>
              {piece.media.cover && (
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  disabled={isUploadingCover || deletingKind !== null}
                  onClick={() => void handleDeleteMedia('cover')}
                  aria-label="Eliminar portada"
                >
                  {deletingKind === 'cover' ? 'Eliminando…' : 'Eliminar'}
                </button>
              )}
            </div>
          </div>
          {piece.media.cover && coverUrl ? (
            <img
              key={`cover-${piece.media.cover}-${piece.updated_at}`}
              className="media-cover"
              src={coverUrl}
              alt={`Portada de «${piece.title}»`}
            />
          ) : piece.media.cover ? (
            <div className="media-empty">Cargando portada…</div>
          ) : (
            <div className="media-empty">
              Aún no hay portada. Sube una imagen JPG, PNG o WebP en formato 9:16.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

interface PieceMediaModalProps {
  piece: Piece | null;
  onClose: () => void;
  onPieceUpdated: (piece: Piece) => void;
}

export function PieceMediaModal({ piece, onClose, onPieceUpdated }: PieceMediaModalProps) {
  if (!piece) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="modal-panel media-modal-panel">
        <div className="modal-header">
          <div>
            <h2 id="media-modal-title">{piece.title}</h2>
            <p className="modal-subtitle">
              Estado actual: <strong>{PIECE_STATUS_LABELS[piece.status]}</strong>
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Cerrar panel de medios"
          >
            ✕
          </button>
        </div>

        <MediaPanel piece={piece} onPieceUpdated={onPieceUpdated} />
      </div>
    </div>
  );
}
