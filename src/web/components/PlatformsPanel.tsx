import { useEffect, useState, type FormEvent } from 'react';
import {
  PIECE_STATUS_LABELS,
  PLATFORM_KEYS,
  PLATFORM_LABELS,
  PLATFORM_STATUS_LABELS,
  type Piece,
  type PlatformKey,
  type PlatformPublication,
  type PlatformStatus,
  type Platforms,
  type PlatformsPatch,
} from '../../shared/piece.js';

const PLATFORM_STATUS_OPTIONS: PlatformStatus[] = [
  'not_applicable',
  'pending',
  'scheduled',
  'published',
];

function todayDateString(): string {
  return new Date().toISOString().slice(0, 10);
}

function parseHashtagsInput(raw: string): string[] {
  return raw
    .split(/[\s,]+/)
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`));
}

interface PlatformsPanelProps {
  piece: Piece;
  isSaving: boolean;
  onSave: (platforms: PlatformsPatch) => Promise<void>;
}

export function PlatformsPanel({ piece, isSaving, onSave }: PlatformsPanelProps) {
  const [draft, setDraft] = useState<Platforms>(piece.platforms);
  const [hashtagDrafts, setHashtagDrafts] = useState<Record<PlatformKey, string>>({
    instagram: piece.platforms.instagram.hashtags.join(' '),
    tiktok: piece.platforms.tiktok.hashtags.join(' '),
    youtube: piece.platforms.youtube.hashtags.join(' '),
  });
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(piece.platforms);
    setHashtagDrafts({
      instagram: piece.platforms.instagram.hashtags.join(' '),
      tiktok: piece.platforms.tiktok.hashtags.join(' '),
      youtube: piece.platforms.youtube.hashtags.join(' '),
    });
    setFeedback(null);
    setError(null);
  }, [piece]);

  const willAutoPublish =
    piece.status !== 'published' &&
    piece.status !== 'discarded' &&
    PLATFORM_KEYS.some((key) => draft[key].status === 'published');

  function updatePlatformField<K extends keyof PlatformPublication>(
    platform: PlatformKey,
    field: K,
    value: PlatformPublication[K],
  ) {
    setFeedback(null);
    setDraft((current) => {
      const nextPub: PlatformPublication = {
        ...current[platform],
        [field]: value,
      };
      if (field === 'status' && value === 'published' && !nextPub.published_at) {
        nextPub.published_at = todayDateString();
      }
      return {
        ...current,
        [platform]: nextPub,
      };
    });
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);

    const payload: PlatformsPatch = {
      instagram: {
        ...draft.instagram,
        hashtags: parseHashtagsInput(hashtagDrafts.instagram),
      },
      tiktok: {
        ...draft.tiktok,
        hashtags: parseHashtagsInput(hashtagDrafts.tiktok),
      },
      youtube: {
        ...draft.youtube,
        hashtags: parseHashtagsInput(hashtagDrafts.youtube),
      },
    };

    try {
      await onSave(payload);
      setFeedback('Publicación por plataforma guardada.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo guardar la publicación por plataforma.',
      );
    }
  }

  return (
    <form className="platforms-panel" onSubmit={handleSubmit}>
      {willAutoPublish && (
        <div className="platforms-callout" role="status">
          Al guardar con al menos una plataforma marcada como{' '}
          <strong>Publicado</strong>, esta pieza pasará automáticamente al estado{' '}
          <strong>Publicado</strong> manteniendo visibles las demás plataformas.
        </div>
      )}

      <div className="platforms-grid">
        {PLATFORM_KEYS.map((platform) => {
          const pub = draft[platform];
          const isDisabled = pub.status === 'not_applicable';

          return (
            <section
              key={platform}
              className={`platform-card platform-card-${platform} platform-state-${pub.status}`}
              aria-label={`Publicación en ${PLATFORM_LABELS[platform]}`}
            >
              <div className="platform-card-header">
                <div className="platform-title-group">
                  <span className={`platform-dot platform-dot-${platform}`} aria-hidden="true" />
                  <h3>{PLATFORM_LABELS[platform]}</h3>
                </div>
                <select
                  aria-label={`Estado en ${PLATFORM_LABELS[platform]}`}
                  className="platform-status-select"
                  value={pub.status}
                  disabled={isSaving}
                  onChange={(event) =>
                    updatePlatformField(
                      platform,
                      'status',
                      event.target.value as PlatformStatus,
                    )
                  }
                >
                  {PLATFORM_STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {PLATFORM_STATUS_LABELS[status]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="platform-dates-row">
                <div className="form-field">
                  <label htmlFor={`scheduled-${piece.slug}-${platform}`}>
                    Fecha objetivo
                  </label>
                  <input
                    id={`scheduled-${piece.slug}-${platform}`}
                    type="date"
                    value={pub.scheduled_at ?? ''}
                    disabled={isSaving || isDisabled}
                    onChange={(event) => {
                      const nextVal = event.target.value || null;
                      updatePlatformField(platform, 'scheduled_at', nextVal);
                      if (nextVal && pub.status === 'pending') {
                        updatePlatformField(platform, 'status', 'scheduled');
                      }
                    }}
                  />
                </div>

                <div className="form-field">
                  <label htmlFor={`published-${piece.slug}-${platform}`}>
                    Fecha publicación
                  </label>
                  <input
                    id={`published-${piece.slug}-${platform}`}
                    type="date"
                    value={pub.published_at ?? ''}
                    disabled={isSaving || isDisabled}
                    onChange={(event) =>
                      updatePlatformField(
                        platform,
                        'published_at',
                        event.target.value || null,
                      )
                    }
                  />
                </div>
              </div>

              <div className="form-field">
                <label htmlFor={`copy-${piece.slug}-${platform}`}>
                  Copy adaptado
                </label>
                <textarea
                  id={`copy-${piece.slug}-${platform}`}
                  rows={3}
                  placeholder={`Descripción para ${PLATFORM_LABELS[platform]}…`}
                  value={pub.copy}
                  disabled={isSaving || isDisabled}
                  onChange={(event) =>
                    updatePlatformField(platform, 'copy', event.target.value)
                  }
                />
              </div>

              <div className="form-field">
                <label htmlFor={`hashtags-${piece.slug}-${platform}`}>
                  Hashtags
                </label>
                <input
                  id={`hashtags-${piece.slug}-${platform}`}
                  type="text"
                  placeholder="#saludmamaria #mamografia #radiologia"
                  value={hashtagDrafts[platform]}
                  disabled={isSaving || isDisabled}
                  onChange={(event) => {
                    setFeedback(null);
                    setHashtagDrafts((current) => ({
                      ...current,
                      [platform]: event.target.value,
                    }));
                  }}
                />
              </div>
            </section>
          );
        })}
      </div>

      {error && <p className="form-error">{error}</p>}
      {feedback && <p className="form-success">{feedback}</p>}

      <div className="platforms-actions">
        <button type="submit" className="btn-primary" disabled={isSaving}>
          {isSaving ? 'Guardando…' : 'Guardar plataformas'}
        </button>
      </div>
    </form>
  );
}

interface PiecePlatformsModalProps {
  piece: Piece | null;
  isSaving: boolean;
  onClose: () => void;
  onSave: (slug: string, platforms: PlatformsPatch) => Promise<void>;
}

export function PiecePlatformsModal({
  piece,
  isSaving,
  onClose,
  onSave,
}: PiecePlatformsModalProps) {
  if (!piece) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="piece-platforms-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isSaving) {
          onClose();
        }
      }}
    >
      <div className="modal-panel modal-panel-wide">
        <div className="modal-header">
          <div>
            <div className="modal-title-row">
              <h2 id="piece-platforms-modal-title">{piece.title}</h2>
              <span className={`piece-status-chip status-chip-${piece.status}`}>
                {PIECE_STATUS_LABELS[piece.status]}
              </span>
            </div>
            <p className="modal-subtitle">
              Publicación por plataforma · Instagram, TikTok y YouTube
            </p>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Cerrar panel de pieza"
            disabled={isSaving}
          >
            ✕
          </button>
        </div>

        <PlatformsPanel
          piece={piece}
          isSaving={isSaving}
          onSave={(platforms) => onSave(piece.slug, platforms)}
        />
      </div>
    </div>
  );
}
