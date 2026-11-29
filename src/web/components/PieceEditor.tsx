import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { PieceContentEvent } from '../../shared/content-events.js';
import {
  ALL_PIECE_STATUSES,
  DEFAULT_PIECE_FORMATS,
  PIECE_STATUS_LABELS,
  VISUAL_CUE_MODE_LABELS,
  type Piece,
  type PieceStatus,
  type PlatformsPatch,
  type ScientificSource,
  type ScriptSections,
  type VisualCue,
  type VisualCueMode,
} from '../../shared/piece.js';
import {
  fetchPiece,
  PieceConflictError,
  updatePiece,
  updatePiecePlatforms,
} from '../api.js';
import { useExternalPieceSync } from '../hooks/useContentEvents.js';
import { ExternalChangeBanner } from './ExternalChangeBanner.js';
import { MediaPanel } from './MediaPanel.js';
import { PlatformsPanel } from './PlatformsPanel.js';

interface PieceEditorProps {
  piece: Piece;
  latestContentEvent?: PieceContentEvent | null;
  onClose: () => void;
  onSaved: (updated: Piece) => void;
}

type EditorMode = 'edit' | 'read' | 'media' | 'platforms';

interface DraftState {
  title: string;
  format: string;
  status: PieceStatus;
  style_example: boolean;
  script: ScriptSections;
  visual_cues: VisualCue[];
  sources: ScientificSource[];
}

function toDraftState(piece: Piece): DraftState {
  return {
    title: piece.title,
    format: piece.format,
    status: piece.status,
    style_example: piece.style_example,
    script: {
      hook: piece.script.hook,
      body: piece.script.body,
      cta: piece.script.cta,
      visual_notes: piece.script.visual_notes,
    },
    visual_cues: piece.visual_cues.map((cue) => ({ ...cue })),
    sources: piece.sources.map((source) => ({ ...source })),
  };
}

function nextCueId(cues: VisualCue[]): string {
  let maxNum = 0;
  for (const cue of cues) {
    const match = /^cue-(\d+)$/.exec(cue.id);
    if (match) {
      maxNum = Math.max(maxNum, Number(match[1]));
    }
  }
  return `cue-${maxNum + 1}`;
}

function findAnchoredCues(text: string, cues: VisualCue[]): VisualCue[] {
  if (!text.trim()) return [];
  const lower = text.toLowerCase();
  return cues.filter((cue) => {
    const anchor = cue.anchor.trim();
    return anchor.length > 0 && lower.includes(anchor.toLowerCase());
  });
}

function renderAnnotatedText(text: string, cues: VisualCue[]): ReactNode {
  if (!text.trim()) {
    return <p className="reading-empty">Sin contenido todavía.</p>;
  }

  const matchedCues = findAnchoredCues(text, cues);
  if (matchedCues.length === 0) {
    return text.split('\n').map((paragraph, idx) =>
      paragraph.trim() ? (
        <p key={idx} className="reading-paragraph">
          {paragraph}
        </p>
      ) : null,
    );
  }

  return text.split('\n').map((paragraph, pIdx) => {
    if (!paragraph.trim()) return null;

    const lowerPara = paragraph.toLowerCase();
    const matches: Array<{ start: number; end: number; cue: VisualCue }> = [];

    for (const cue of matchedCues) {
      const anchor = cue.anchor.trim();
      const idx = lowerPara.indexOf(anchor.toLowerCase());
      if (idx !== -1) {
        matches.push({ start: idx, end: idx + anchor.length, cue });
      }
    }

    matches.sort((a, b) => a.start - b.start);

    // Avoid overlapping highlight ranges
    const nonOverlapping: Array<{ start: number; end: number; cue: VisualCue }> = [];
    let cursor = 0;
    for (const match of matches) {
      if (match.start >= cursor) {
        nonOverlapping.push(match);
        cursor = match.end;
      }
    }

    if (nonOverlapping.length === 0) {
      return (
        <p key={pIdx} className="reading-paragraph">
          {paragraph}
        </p>
      );
    }

    const parts: ReactNode[] = [];
    let pos = 0;
    for (const match of nonOverlapping) {
      if (match.start > pos) {
        parts.push(paragraph.slice(pos, match.start));
      }
      parts.push(
        <mark
          key={`${pIdx}-${match.cue.id}-${match.start}`}
          className={`reading-anchor anchor-${match.cue.mode}`}
        >
          {paragraph.slice(match.start, match.end)}
          <span className={`reading-cue-tag mode-${match.cue.mode}`}>
            {match.cue.mode === 'fullscreen' ? 'Pantalla completa' : 'Superpuesto'}
          </span>
        </mark>,
      );
      pos = match.end;
    }
    if (pos < paragraph.length) {
      parts.push(paragraph.slice(pos));
    }

    return (
      <div key={pIdx} className="reading-paragraph-block">
        <p className="reading-paragraph">{parts}</p>
        <div className="reading-inline-cues">
          {nonOverlapping.map(({ cue }) => (
            <div key={cue.id} className={`reading-cue-callout mode-${cue.mode}`}>
              <span className={`cue-mode-pill mode-${cue.mode}`}>
                {VISUAL_CUE_MODE_LABELS[cue.mode]}
              </span>
              <span className="reading-cue-desc">{cue.description}</span>
              {cue.approved && <span className="cue-approved-pill">Validada</span>}
            </div>
          ))}
        </div>
      </div>
    );
  });
}

export function PieceEditor({
  piece,
  latestContentEvent = null,
  onClose,
  onSaved,
}: PieceEditorProps) {
  const [draft, setDraft] = useState<DraftState>(() => toDraftState(piece));
  const [loadedVersion, setLoadedVersion] = useState<string | undefined>(piece.version);
  const [mode, setMode] = useState<EditorMode>('edit');
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingPlatforms, setIsSavingPlatforms] = useState(false);
  const [isReloadingExternal, setIsReloadingExternal] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [conflictPiece, setConflictPiece] = useState<Piece | null>(null);

  const isDirtyRef = useRef(false);
  isDirtyRef.current = isDirty;

  const hookRef = useRef<HTMLTextAreaElement | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const ctaRef = useRef<HTMLTextAreaElement | null>(null);

  const reloadPieceFromDisk = useCallback(
    async (slug: string) => {
      setIsReloadingExternal(true);
      try {
        const fresh = await fetchPiece(slug);
        setDraft(toDraftState(fresh));
        setLoadedVersion(fresh.version);
        setIsDirty(false);
        setConflictPiece(null);
        setSaveError(null);
        setSaveSuccess(false);
        onSaved(fresh);
      } catch (err) {
        setSaveError(
          err instanceof Error
            ? err.message
            : 'No se pudo recargar la pieza desde disco.',
        );
      } finally {
        setIsReloadingExternal(false);
      }
    },
    [onSaved],
  );

  const {
    externalChange,
    handleContentEvent,
    reloadFromDisk,
    keepLocalChanges,
  } = useExternalPieceSync({
    slug: piece.slug,
    currentVersion: loadedVersion,
    hasUnsavedChanges: isDirty,
    onAutoReload: reloadPieceFromDisk,
    onDeleted: () => {
      onClose();
    },
  });

  const lastHandledEventRef = useRef<PieceContentEvent | null>(latestContentEvent);
  useEffect(() => {
    if (!latestContentEvent || latestContentEvent === lastHandledEventRef.current) {
      return;
    }
    lastHandledEventRef.current = latestContentEvent;
    handleContentEvent(latestContentEvent);
  }, [latestContentEvent, handleContentEvent]);

  // Sync latest piece from disk when opening editor
  useEffect(() => {
    let active = true;
    fetchPiece(piece.slug)
      .then((fresh) => {
        if (!active || isDirtyRef.current) return;
        setDraft(toDraftState(fresh));
        setLoadedVersion(fresh.version);
      })
      .catch(() => {
        // Keep initial piece data if background refresh fails
      });
    return () => {
      active = false;
    };
  }, [piece.slug]);

  function handleMediaUpdated(updated: Piece) {
    setLoadedVersion(updated.version);
    if (!isDirtyRef.current) {
      setDraft(toDraftState(updated));
    }
    onSaved(updated);
  }

  async function handleSavePlatforms(platforms: PlatformsPatch) {
    setIsSavingPlatforms(true);
    try {
      const updated = await updatePiecePlatforms(piece.slug, platforms);
      setLoadedVersion(updated.version);
      if (!isDirtyRef.current) {
        setDraft(toDraftState(updated));
      }
      onSaved(updated);
    } finally {
      setIsSavingPlatforms(false);
    }
  }

  const spokenTextCombined = useMemo(
    () => `${draft.script.hook}\n${draft.script.body}\n${draft.script.cta}`.toLowerCase(),
    [draft.script.hook, draft.script.body, draft.script.cta],
  );

  const approvedCuesCount = draft.visual_cues.filter((cue) => cue.approved).length;

  function updateDraft(updater: (prev: DraftState) => DraftState) {
    setDraft(updater);
    setIsDirty(true);
    setSaveSuccess(false);
    setSaveError(null);
  }

  function handleScriptChange(field: keyof ScriptSections, value: string) {
    updateDraft((prev) => ({
      ...prev,
      script: {
        ...prev.script,
        [field]: value,
      },
    }));
  }

  function handleAddVisualCue(prefillAnchor = '') {
    updateDraft((prev) => ({
      ...prev,
      visual_cues: [
        ...prev.visual_cues,
        {
          id: nextCueId(prev.visual_cues),
          anchor: prefillAnchor,
          mode: 'overlay',
          description: '',
          approved: false,
        },
      ],
    }));
  }

  function handleAnchorFromTextarea(ref: React.RefObject<HTMLTextAreaElement | null>) {
    const el = ref.current;
    let selected = '';
    if (el && el.selectionStart !== el.selectionEnd) {
      selected = el.value.slice(el.selectionStart, el.selectionEnd).trim();
    }
    handleAddVisualCue(selected);
  }

  function handleUpdateVisualCue(index: number, patch: Partial<VisualCue>) {
    updateDraft((prev) => ({
      ...prev,
      visual_cues: prev.visual_cues.map((cue, idx) =>
        idx === index ? { ...cue, ...patch } : cue,
      ),
    }));
  }

  function handleRemoveVisualCue(index: number) {
    updateDraft((prev) => ({
      ...prev,
      visual_cues: prev.visual_cues.filter((_, idx) => idx !== index),
    }));
  }

  function handleAddSource() {
    updateDraft((prev) => ({
      ...prev,
      sources: [
        ...prev.sources,
        {
          title: '',
          url: '',
          date: '',
          summary: '',
        },
      ],
    }));
  }

  function handleUpdateSource(index: number, patch: Partial<ScientificSource>) {
    updateDraft((prev) => ({
      ...prev,
      sources: prev.sources.map((source, idx) =>
        idx === index ? { ...source, ...patch } : source,
      ),
    }));
  }

  function handleRemoveSource(index: number) {
    updateDraft((prev) => ({
      ...prev,
      sources: prev.sources.filter((_, idx) => idx !== index),
    }));
  }

  function validateDraft(): string | null {
    if (!draft.title.trim()) {
      return 'El título de la pieza es obligatorio.';
    }
    for (let i = 0; i < draft.visual_cues.length; i += 1) {
      const cue = draft.visual_cues[i]!;
      if (!cue.anchor.trim() || !cue.description.trim()) {
        return `La indicación visual #${i + 1} debe incluir fragmento anclado y descripción.`;
      }
    }
    for (let i = 0; i < draft.sources.length; i += 1) {
      const source = draft.sources[i]!;
      if (!source.title.trim() || !source.url.trim()) {
        return `La fuente científica #${i + 1} debe incluir título y enlace.`;
      }
    }
    return null;
  }

  async function saveWithVersion(versionToSend: string | undefined) {
    const validationError = validateDraft();
    if (validationError) {
      setSaveError(validationError);
      return;
    }

    setIsSaving(true);
    setSaveError(null);
    setSaveSuccess(false);

    try {
      const updated = await updatePiece(piece.slug, {
        version: versionToSend,
        title: draft.title.trim(),
        format: draft.format,
        status: draft.status,
        style_example: draft.style_example,
        script: draft.script,
        visual_cues: draft.visual_cues.map((cue) => ({
          ...cue,
          anchor: cue.anchor.trim(),
          description: cue.description.trim(),
        })),
        sources: draft.sources.map((source) => ({
          title: source.title.trim(),
          url: source.url.trim(),
          date: source.date.trim(),
          summary: source.summary.trim(),
        })),
      });

      setDraft(toDraftState(updated));
      setLoadedVersion(updated.version);
      setIsDirty(false);
      setConflictPiece(null);
      setSaveSuccess(true);
      onSaved(updated);
    } catch (err) {
      if (err instanceof PieceConflictError) {
        setConflictPiece(err.current);
      } else {
        setSaveError(
          err instanceof Error ? err.message : 'No se pudieron guardar los cambios.',
        );
      }
    } finally {
      setIsSaving(false);
    }
  }

  function handleReloadFromDisk() {
    if (!conflictPiece) return;
    setDraft(toDraftState(conflictPiece));
    setLoadedVersion(conflictPiece.version);
    setIsDirty(false);
    setConflictPiece(null);
    setSaveError(null);
    setSaveSuccess(false);
    onSaved(conflictPiece);
  }

  function handleForceSave() {
    if (!conflictPiece) return;
    void saveWithVersion(conflictPiece.version);
  }

  function handleBack() {
    if (isDirty) {
      const confirmed = window.confirm(
        'Tienes cambios sin guardar en esta pieza. ¿Quieres volver al tablero descartando los cambios locales?',
      );
      if (!confirmed) return;
    }
    onClose();
  }

  const unanchoredCues = useMemo(
    () =>
      draft.visual_cues.filter(
        (cue) =>
          cue.anchor.trim().length > 0 &&
          !spokenTextCombined.includes(cue.anchor.trim().toLowerCase()),
      ),
    [draft.visual_cues, spokenTextCombined],
  );

  return (
    <section className="piece-editor" aria-label={`Editor de pieza: ${draft.title}`}>
      <div className="editor-toolbar">
        <div className="editor-toolbar-left">
          <button type="button" className="btn-secondary" onClick={handleBack}>
            ← Volver al tablero
          </button>
          <span className="editor-slug-pill">{piece.slug}</span>
          {isDirty && <span className="dirty-indicator">Cambios sin guardar</span>}
          {saveSuccess && !isDirty && (
            <span className="saved-indicator">Guardado en piece.md</span>
          )}
        </div>

        <div className="editor-toolbar-right">
          <div className="mode-toggle" role="tablist" aria-label="Secciones de la pieza">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'edit'}
              className={`mode-toggle-btn${mode === 'edit' ? ' is-active' : ''}`}
              onClick={() => setMode('edit')}
            >
              Editar guion
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'read'}
              className={`mode-toggle-btn${mode === 'read' ? ' is-active' : ''}`}
              onClick={() => setMode('read')}
            >
              Vista de lectura
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'media'}
              className={`mode-toggle-btn${mode === 'media' ? ' is-active' : ''}`}
              onClick={() => setMode('media')}
            >
              Vídeo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'platforms'}
              className={`mode-toggle-btn${mode === 'platforms' ? ' is-active' : ''}`}
              onClick={() => setMode('platforms')}
            >
              Plataformas
            </button>
          </div>

          {(mode === 'edit' || mode === 'read') && (
            <button
              type="button"
              className="btn-primary"
              disabled={isSaving}
              onClick={() => void saveWithVersion(loadedVersion)}
            >
              {isSaving ? 'Guardando…' : 'Guardar cambios'}
            </button>
          )}
        </div>
      </div>

      {externalChange && (
        <ExternalChangeBanner
          event={externalChange}
          onReload={reloadFromDisk}
          onKeepLocal={keepLocalChanges}
          isReloading={isReloadingExternal}
        />
      )}

      {conflictPiece && (
        <div className="conflict-banner" role="alert">
          <div className="conflict-banner-text">
            <strong>Conflicto de versión detectado (409)</strong>
            <p>
              Esta pieza fue modificada en disco mientras la editabas (por ejemplo, desde
              un agente externo). Elige si quieres recargar la versión actual del archivo o
              sobrescribirla con tus cambios locales.
            </p>
          </div>
          <div className="conflict-banner-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={isSaving}
              onClick={handleReloadFromDisk}
            >
              Recargar desde disco
            </button>
            <button
              type="button"
              className="btn-danger"
              disabled={isSaving}
              onClick={handleForceSave}
            >
              Sobrescribir con mis cambios
            </button>
          </div>
        </div>
      )}

      {saveError && (
        <div className="error-banner editor-error-banner" role="alert">
          <span>{saveError}</span>
          <button
            type="button"
            className="icon-button"
            onClick={() => setSaveError(null)}
            aria-label="Cerrar error"
          >
            ✕
          </button>
        </div>
      )}

      {mode === 'media' ? (
        <div className="editor-card editor-embedded-panel">
          <div className="embedded-panel-header">
            <h2>{draft.title}</h2>
            <span className={`piece-status-chip status-chip-${piece.status}`}>
              {PIECE_STATUS_LABELS[piece.status]}
            </span>
          </div>
          <MediaPanel piece={piece} onPieceUpdated={handleMediaUpdated} />
        </div>
      ) : mode === 'platforms' ? (
        <div className="editor-card editor-embedded-panel">
          <div className="embedded-panel-header">
            <h2>{draft.title}</h2>
            <span className={`piece-status-chip status-chip-${piece.status}`}>
              {PIECE_STATUS_LABELS[piece.status]}
            </span>
          </div>
          <PlatformsPanel
            piece={piece}
            isSaving={isSavingPlatforms}
            onSave={handleSavePlatforms}
          />
        </div>
      ) : mode === 'read' ? (
        <article className="reading-view" aria-label="Vista de lectura limpia del guion">
          <header className="reading-header">
            <div className="reading-badges">
              <span className="format-badge">
                {DEFAULT_PIECE_FORMATS.find((f) => f.value === draft.format)?.label ??
                  draft.format}
              </span>
              <span className="reading-status-badge">
                {PIECE_STATUS_LABELS[draft.status]}
              </span>
              {draft.style_example && (
                <span className="style-badge">Ejemplo de estilo</span>
              )}
            </div>
            <h2 className="reading-title">{draft.title}</h2>
          </header>

          <section className="reading-section">
            <h3>Gancho</h3>
            {renderAnnotatedText(draft.script.hook, draft.visual_cues)}
          </section>

          <section className="reading-section">
            <h3>Desarrollo</h3>
            {renderAnnotatedText(draft.script.body, draft.visual_cues)}
          </section>

          <section className="reading-section">
            <h3>Cierre / CTA</h3>
            {renderAnnotatedText(draft.script.cta, draft.visual_cues)}
          </section>

          {draft.script.visual_notes.trim() && (
            <section className="reading-section reading-notes-box">
              <h3>Notas visuales</h3>
              <p className="reading-notes-text">{draft.script.visual_notes}</p>
            </section>
          )}

          {unanchoredCues.length > 0 && (
            <section className="reading-section">
              <h3>Otras indicaciones visuales</h3>
              <div className="reading-inline-cues">
                {unanchoredCues.map((cue) => (
                  <div key={cue.id} className={`reading-cue-callout mode-${cue.mode}`}>
                    <span className={`cue-mode-pill mode-${cue.mode}`}>
                      {VISUAL_CUE_MODE_LABELS[cue.mode]}
                    </span>
                    <span className="reading-cue-desc">
                      <strong>«{cue.anchor}»</strong> — {cue.description}
                    </span>
                    {cue.approved && <span className="cue-approved-pill">Validada</span>}
                  </div>
                ))}
              </div>
            </section>
          )}

          {draft.sources.length > 0 && (
            <section className="reading-section reading-sources">
              <h3>Fuentes científicas validadas</h3>
              <ul className="reading-sources-list">
                {draft.sources.map((source, idx) => (
                  <li key={`${source.url}-${idx}`}>
                    <div className="reading-source-head">
                      <strong>{source.title}</strong>
                      {source.date && <span className="source-date">{source.date}</span>}
                    </div>
                    {source.summary && <p>{source.summary}</p>}
                    {source.url && (
                      <a href={source.url} target="_blank" rel="noreferrer">
                        {source.url}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </article>
      ) : (
        <div className="editor-layout">
          <div className="editor-main">
            <div className="editor-card">
              <div className="form-field">
                <label htmlFor="editor-piece-title">Título de la pieza</label>
                <input
                  id="editor-piece-title"
                  type="text"
                  className="editor-title-input"
                  value={draft.title}
                  onChange={(event) =>
                    updateDraft((prev) => ({ ...prev, title: event.target.value }))
                  }
                />
              </div>

              <div className="editor-meta-grid">
                <div className="form-field">
                  <label htmlFor="editor-piece-status">Estado</label>
                  <select
                    id="editor-piece-status"
                    value={draft.status}
                    onChange={(event) =>
                      updateDraft((prev) => ({
                        ...prev,
                        status: event.target.value as PieceStatus,
                      }))
                    }
                  >
                    {ALL_PIECE_STATUSES.map((statusOption) => (
                      <option key={statusOption} value={statusOption}>
                        {PIECE_STATUS_LABELS[statusOption]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-field">
                  <label htmlFor="editor-piece-format">Formato editorial</label>
                  <select
                    id="editor-piece-format"
                    value={draft.format}
                    onChange={(event) =>
                      updateDraft((prev) => ({ ...prev, format: event.target.value }))
                    }
                  >
                    {DEFAULT_PIECE_FORMATS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="style-example-toggle" htmlFor="editor-style-example">
                  <input
                    id="editor-style-example"
                    type="checkbox"
                    checked={draft.style_example}
                    onChange={(event) =>
                      updateDraft((prev) => ({
                        ...prev,
                        style_example: event.target.checked,
                      }))
                    }
                  />
                  <div>
                    <span className="style-example-title">Ejemplo de estilo</span>
                    <span className="style-example-hint">
                      El agente redactor la usará como referencia de tu voz
                    </span>
                  </div>
                </label>
              </div>
            </div>

            <div className="editor-card script-blocks-card">
              <div className="section-card-header">
                <h2>Guion</h2>
                <span className="section-hint">
                  Selecciona texto en cualquier bloque hablado y pulsa «+ Anclar indicación»
                </span>
              </div>

              <div className="script-block">
                <div className="script-block-header">
                  <label htmlFor="script-hook">Gancho</label>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => handleAnchorFromTextarea(hookRef)}
                  >
                    + Anclar indicación
                  </button>
                </div>
                <textarea
                  ref={hookRef}
                  id="script-hook"
                  rows={3}
                  placeholder="Frase inicial para captar atención en los primeros 3 segundos…"
                  value={draft.script.hook}
                  onChange={(event) => handleScriptChange('hook', event.target.value)}
                />
                {findAnchoredCues(draft.script.hook, draft.visual_cues).length > 0 && (
                  <div className="anchored-cues-strip">
                    {findAnchoredCues(draft.script.hook, draft.visual_cues).map((cue) => (
                      <span key={cue.id} className={`anchored-cue-chip mode-${cue.mode}`}>
                        <strong>{cue.mode === 'fullscreen' ? 'Pantalla completa' : 'Superpuesto'}</strong>
                        {' · '}«{cue.anchor}»{cue.approved ? ' ✓' : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="script-block">
                <div className="script-block-header">
                  <label htmlFor="script-body">Desarrollo</label>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => handleAnchorFromTextarea(bodyRef)}
                  >
                    + Anclar indicación
                  </button>
                </div>
                <textarea
                  ref={bodyRef}
                  id="script-body"
                  rows={7}
                  placeholder="Explicación médica clara, rigurosa y empática…"
                  value={draft.script.body}
                  onChange={(event) => handleScriptChange('body', event.target.value)}
                />
                {findAnchoredCues(draft.script.body, draft.visual_cues).length > 0 && (
                  <div className="anchored-cues-strip">
                    {findAnchoredCues(draft.script.body, draft.visual_cues).map((cue) => (
                      <span key={cue.id} className={`anchored-cue-chip mode-${cue.mode}`}>
                        <strong>{cue.mode === 'fullscreen' ? 'Pantalla completa' : 'Superpuesto'}</strong>
                        {' · '}«{cue.anchor}»{cue.approved ? ' ✓' : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="script-block">
                <div className="script-block-header">
                  <label htmlFor="script-cta">Cierre / CTA</label>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => handleAnchorFromTextarea(ctaRef)}
                  >
                    + Anclar indicación
                  </button>
                </div>
                <textarea
                  ref={ctaRef}
                  id="script-cta"
                  rows={3}
                  placeholder="Llamada a la acción o mensaje final para pacientes…"
                  value={draft.script.cta}
                  onChange={(event) => handleScriptChange('cta', event.target.value)}
                />
                {findAnchoredCues(draft.script.cta, draft.visual_cues).length > 0 && (
                  <div className="anchored-cues-strip">
                    {findAnchoredCues(draft.script.cta, draft.visual_cues).map((cue) => (
                      <span key={cue.id} className={`anchored-cue-chip mode-${cue.mode}`}>
                        <strong>{cue.mode === 'fullscreen' ? 'Pantalla completa' : 'Superpuesto'}</strong>
                        {' · '}«{cue.anchor}»{cue.approved ? ' ✓' : ''}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="script-block">
                <div className="script-block-header">
                  <label htmlFor="script-visual-notes">Notas visuales</label>
                </div>
                <textarea
                  id="script-visual-notes"
                  rows={3}
                  placeholder="Pausas recomendadas, encuadre, ritmo o notas generales de apoyo visual…"
                  value={draft.script.visual_notes}
                  onChange={(event) =>
                    handleScriptChange('visual_notes', event.target.value)
                  }
                />
              </div>
            </div>
          </div>

          <aside className="editor-sidebar">
            <div className="editor-card">
              <div className="section-card-header">
                <div>
                  <h2>Indicaciones Visuales</h2>
                  <p className="section-subcount">
                    {draft.visual_cues.length === 0
                      ? 'Sin indicaciones todavía'
                      : `${approvedCuesCount}/${draft.visual_cues.length} validadas`}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => handleAddVisualCue()}
                >
                  + Añadir
                </button>
              </div>

              {draft.visual_cues.length === 0 ? (
                <p className="sidebar-empty">
                  Añade indicaciones visuales para definir qué gráficos superpuestos o a
                  pantalla completa acompañarán al guion.
                </p>
              ) : (
                <div className="cue-list">
                  {draft.visual_cues.map((cue, index) => {
                    const isAnchoredInScript =
                      cue.anchor.trim().length > 0 &&
                      spokenTextCombined.includes(cue.anchor.trim().toLowerCase());

                    return (
                      <div key={cue.id} className={`cue-card mode-${cue.mode}`}>
                        <div className="cue-card-top">
                          <span className={`cue-mode-pill mode-${cue.mode}`}>
                            {VISUAL_CUE_MODE_LABELS[cue.mode]}
                          </span>
                          <button
                            type="button"
                            className="icon-button"
                            onClick={() => handleRemoveVisualCue(index)}
                            aria-label={`Eliminar indicación visual ${index + 1}`}
                          >
                            ✕
                          </button>
                        </div>

                        <div className="form-field">
                          <label htmlFor={`cue-mode-${cue.id}`}>Tipo de recurso</label>
                          <select
                            id={`cue-mode-${cue.id}`}
                            value={cue.mode}
                            onChange={(event) =>
                              handleUpdateVisualCue(index, {
                                mode: event.target.value as VisualCueMode,
                              })
                            }
                          >
                            <option value="overlay">Superpuesto sobre cámara</option>
                            <option value="fullscreen">Gráfico a pantalla completa</option>
                          </select>
                        </div>

                        <div className="form-field">
                          <div className="anchor-label-row">
                            <label htmlFor={`cue-anchor-${cue.id}`}>
                              Fragmento anclado
                            </label>
                            {cue.anchor.trim() && (
                              <span
                                className={
                                  isAnchoredInScript
                                    ? 'anchor-status is-matched'
                                    : 'anchor-status is-unmatched'
                                }
                              >
                                {isAnchoredInScript
                                  ? 'Enlazado al guion'
                                  : 'No coincide en el guion'}
                              </span>
                            )}
                          </div>
                          <input
                            id={`cue-anchor-${cue.id}`}
                            type="text"
                            placeholder="Ej: categorías A, B, C y D"
                            value={cue.anchor}
                            onChange={(event) =>
                              handleUpdateVisualCue(index, { anchor: event.target.value })
                            }
                          />
                        </div>

                        <div className="form-field">
                          <label htmlFor={`cue-desc-${cue.id}`}>Descripción visual</label>
                          <textarea
                            id={`cue-desc-${cue.id}`}
                            rows={3}
                            placeholder="Describe el rótulo, esquema o animación…"
                            value={cue.description}
                            onChange={(event) =>
                              handleUpdateVisualCue(index, {
                                description: event.target.value,
                              })
                            }
                          />
                        </div>

                        <label className="cue-approve-toggle">
                          <input
                            type="checkbox"
                            checked={cue.approved}
                            onChange={(event) =>
                              handleUpdateVisualCue(index, {
                                approved: event.target.checked,
                              })
                            }
                          />
                          <span>Indicación validada</span>
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="editor-card">
              <div className="section-card-header">
                <div>
                  <h2>Fuentes científicas</h2>
                  <p className="section-subcount">
                    {draft.sources.length === 1
                      ? '1 fuente validada'
                      : `${draft.sources.length} fuentes validadas`}
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={handleAddSource}
                >
                  + Añadir
                </button>
              </div>

              {draft.sources.length === 0 ? (
                <p className="sidebar-empty">
                  Registra las guías clínicas o estudios científicos que respaldan este
                  guion.
                </p>
              ) : (
                <div className="source-list">
                  {draft.sources.map((source, index) => {
                    const hasHttpUrl = /^https?:\/\//i.test(source.url.trim());
                    return (
                      <div key={index} className="source-card">
                        <div className="source-card-top">
                          <span className="source-index">Fuente #{index + 1}</span>
                          <div className="source-card-actions">
                            {hasHttpUrl && (
                              <a
                                href={source.url.trim()}
                                target="_blank"
                                rel="noreferrer"
                                className="btn-link"
                              >
                                Abrir ↗
                              </a>
                            )}
                            <button
                              type="button"
                              className="icon-button"
                              onClick={() => handleRemoveSource(index)}
                              aria-label={`Eliminar fuente científica ${index + 1}`}
                            >
                              ✕
                            </button>
                          </div>
                        </div>

                        <div className="form-field">
                          <label htmlFor={`source-title-${index}`}>Título</label>
                          <textarea
                            id={`source-title-${index}`}
                            rows={2}
                            placeholder="Ej: EUSOBI recommendations on breast screening"
                            value={source.title}
                            onChange={(event) =>
                              handleUpdateSource(index, { title: event.target.value })
                            }
                          />
                        </div>

                        <div className="source-meta-row">
                          <div className="form-field">
                            <label htmlFor={`source-date-${index}`}>Fecha</label>
                            <input
                              id={`source-date-${index}`}
                              type="date"
                              value={source.date}
                              onChange={(event) =>
                                handleUpdateSource(index, { date: event.target.value })
                              }
                            />
                          </div>
                          <div className="form-field">
                            <label htmlFor={`source-url-${index}`}>Enlace</label>
                            <input
                              id={`source-url-${index}`}
                              type="url"
                              placeholder="https://..."
                              value={source.url}
                              onChange={(event) =>
                                handleUpdateSource(index, { url: event.target.value })
                              }
                            />
                          </div>
                        </div>

                        <div className="form-field">
                          <label htmlFor={`source-summary-${index}`}>
                            Resumen de evidencia
                          </label>
                          <textarea
                            id={`source-summary-${index}`}
                            rows={2}
                            placeholder="Conclusión clave para validar el rigor médico…"
                            value={source.summary}
                            onChange={(event) =>
                              handleUpdateSource(index, { summary: event.target.value })
                            }
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </section>
  );
}
