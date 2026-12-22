import { useCallback, useEffect, useMemo, useState, type DragEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import type { PieceContentEvent } from '../shared/content-events.js';
import {
  PIECE_STATUS_LABELS,
  PRODUCTION_STATUSES,
  type Piece,
  type PieceStatus,
  type PlatformsPatch,
} from '../shared/piece.js';
import { filterPieces } from '../shared/piece-filters.js';
import {
  createPiece,
  fetchPieces,
  updatePiecePlatforms,
  updatePieceStatus,
} from './api.js';
import {
  BoardFilters,
  EMPTY_BOARD_FILTERS,
  type BoardFilterState,
} from './components/BoardFilters.js';
import { CreatePieceModal } from './components/CreatePieceModal.js';
import { DiscardedArchive } from './components/DiscardedArchive.js';
import { EditorialCalendar } from './components/EditorialCalendar.js';
import { KanbanCard } from './components/KanbanCard.js';
import { useContentEvents } from './hooks/useContentEvents.js';
import { GuideView } from './components/GuideView.js';
import { KnowledgeBaseView } from './components/KnowledgeBaseView.js';
import { PieceEditor } from './components/PieceEditor.js';
import { PiecePlatformsModal } from './components/PlatformsPanel.js';
import { PieceMediaModal } from './components/MediaPanel.js';
import { LoginScreen } from './components/LoginScreen.js';
import { supabase } from './supabase.js';

type ActiveView = 'board' | 'calendar' | 'discarded' | 'knowledge_base' | 'guide';

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [bypassAuthForTestServer, setBypassAuthForTestServer] = useState(false);
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [activeView, setActiveView] = useState<ActiveView>('board');
  const [selectedPlatformsSlug, setSelectedPlatformsSlug] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<BoardFilterState>(EMPTY_BOARD_FILTERS);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isSavingPlatforms, setIsSavingPlatforms] = useState(false);
  const [updatingSlugs, setUpdatingSlugs] = useState<Set<string>>(new Set());
  const [draggedSlug, setDraggedSlug] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<PieceStatus | null>(null);
  const [selectedEditorSlug, setSelectedEditorSlug] = useState<string | null>(null);
  const [mediaPieceSlug, setMediaPieceSlug] = useState<string | null>(null);
  const [latestContentEvent, setLatestContentEvent] = useState<PieceContentEvent | null>(null);

  const loadPieces = useCallback(async () => {
    try {
      const loaded = await fetchPieces({ includeDiscarded: true });
      setPieces(loaded);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al cargar el tablero.');
    }
  }, []);

  useEffect(() => {
    let active = true;
    if (!supabase) {
      fetch('/api/auth/me')
        .then((res) => {
          if (active && res.ok) setBypassAuthForTestServer(true);
        })
        .catch(() => {
          // Leave login screen visible if server requires auth
        })
        .finally(() => {
          if (active) setIsCheckingAuth(false);
        });
      return () => {
        active = false;
      };
    }
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session ?? null);
      })
      .finally(() => {
        if (active) setIsCheckingAuth(false);
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession ?? null);
    });
    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, []);

  const isAuthenticated = Boolean(session) || bypassAuthForTestServer;

  useEffect(() => {
    if (!isAuthenticated) {
      setPieces([]);
      setIsLoading(false);
      return;
    }
    let active = true;
    setIsLoading(true);
    fetchPieces({ includeDiscarded: true })
      .then((loaded) => {
        if (!active) return;
        setPieces(loaded);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Error al cargar el tablero.');
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const activePieces = useMemo(
    () => pieces.filter((piece) => piece.status !== 'discarded'),
    [pieces],
  );

  const discardedPieces = useMemo(
    () => pieces.filter((piece) => piece.status === 'discarded'),
    [pieces],
  );

  const selectedEditorPiece = selectedEditorSlug
    ? pieces.find((piece) => piece.slug === selectedEditorSlug) ?? null
    : null;

  const selectedPlatformsPiece = selectedPlatformsSlug
    ? pieces.find((piece) => piece.slug === selectedPlatformsSlug) ?? null
    : null;

  const handleContentEvent = useCallback(
    (event: PieceContentEvent) => {
      setLatestContentEvent(event);
      void loadPieces();
    },
    [loadPieces],
  );

  const { status: liveStatus } = useContentEvents({
    enabled: Boolean(session),
    onEvent: handleContentEvent,
  });
  const selectedMediaPiece =
    mediaPieceSlug ? pieces.find((piece) => piece.slug === mediaPieceSlug) ?? null : null;

  const availableFormats = useMemo(
    () => Array.from(new Set(activePieces.map((piece) => piece.format))),
    [activePieces],
  );

  const filteredActivePieces = useMemo(
    () =>
      filterPieces(activePieces, {
        q: filters.q || undefined,
        format: filters.format || undefined,
        platform: filters.platform || undefined,
        platformStatus: filters.platformStatus || undefined,
      }),
    [activePieces, filters],
  );

  const hasActiveFilters = Boolean(
    filters.q.trim() || filters.format || filters.platform || filters.platformStatus,
  );

  const handlePieceSaved = useCallback((updated: Piece) => {
    setPieces((current) =>
      current.map((item) => (item.slug === updated.slug ? updated : item)),
    );
  }, []);

  async function handleCreatePiece(input: {
    title: string;
    format: string;
    status: PieceStatus;
  }) {
    setIsCreating(true);
    try {
      const created = await createPiece(input);
      setPieces((current) => [created, ...current]);
      setIsCreateOpen(false);
      setError(null);
    } finally {
      setIsCreating(false);
    }
  }

  async function handleStatusChange(slug: string, nextStatus: PieceStatus) {
    const previousPiece = pieces.find((item) => item.slug === slug);
    if (!previousPiece || previousPiece.status === nextStatus) return;

    setUpdatingSlugs((current) => new Set(current).add(slug));
    setPieces((current) =>
      current.map((item) =>
        item.slug === slug ? { ...item, status: nextStatus } : item,
      ),
    );

    try {
      const updated = await updatePieceStatus(slug, nextStatus);
      setPieces((current) =>
        current.map((item) => (item.slug === slug ? updated : item)),
      );
      setError(null);
    } catch (err) {
      setPieces((current) =>
        current.map((item) => (item.slug === slug ? previousPiece : item)),
      );
      setError(
        err instanceof Error ? err.message : 'No se pudo guardar el cambio de estado.',
      );
    } finally {
      setUpdatingSlugs((current) => {
        const next = new Set(current);
        next.delete(slug);
        return next;
      });
    }
  }

  async function handleUpdatePlatforms(slug: string, platforms: PlatformsPatch) {
    setIsSavingPlatforms(true);
    try {
      const updated = await updatePiecePlatforms(slug, platforms);
      setPieces((current) =>
        current.map((item) => (item.slug === slug ? updated : item)),
      );
      setError(null);
    } finally {
      setIsSavingPlatforms(false);
    }
  }

  function handleDragStart(event: DragEvent<HTMLElement>, slug: string) {
    setDraggedSlug(slug);
    event.dataTransfer.setData('text/plain', slug);
    event.dataTransfer.effectAllowed = 'move';
  }

  function handleDragEnd() {
    setDraggedSlug(null);
    setDragOverStatus(null);
  }

  function handleColumnDragOver(event: DragEvent<HTMLElement>, status: PieceStatus) {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    if (dragOverStatus !== status) {
      setDragOverStatus(status);
    }
  }

  function handleColumnDrop(event: DragEvent<HTMLElement>, status: PieceStatus) {
    event.preventDefault();
    const slug = event.dataTransfer.getData('text/plain') || draggedSlug;
    setDraggedSlug(null);
    setDragOverStatus(null);
    if (slug) {
      void handleStatusChange(slug, status);
    }
  }

  if (isCheckingAuth) {
    return (
      <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>
        <p>Comprobando sesión…</p>
      </main>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <img
            src="/favicon.svg"
            alt=""
            className="brand-logo"
            width={40}
            height={40}
            aria-hidden="true"
          />
          <div>
            <h1>Dra. Tania Valverde</h1>
            <p className="brand-subtitle">
              Estudio editorial · Radiología mamaria
            </p>
          </div>
        </div>

        <nav className="view-tabs" aria-label="Vistas del estudio">
          <button
            type="button"
            className={`view-tab${!selectedEditorPiece && activeView === 'board' ? ' is-active' : ''}`}
            onClick={() => {
              setSelectedEditorSlug(null);
              setActiveView('board');
            }}
            aria-current={!selectedEditorPiece && activeView === 'board' ? 'page' : undefined}
          >
            Tablero
            <span className="tab-count">{activePieces.length}</span>
          </button>
          <button
            type="button"
            className={`view-tab${!selectedEditorPiece && activeView === 'calendar' ? ' is-active' : ''}`}
            onClick={() => {
              setSelectedEditorSlug(null);
              setActiveView('calendar');
            }}
            aria-current={!selectedEditorPiece && activeView === 'calendar' ? 'page' : undefined}
          >
            Calendario Editorial
          </button>
          <button
            type="button"
            className={`view-tab${!selectedEditorPiece && activeView === 'discarded' ? ' is-active' : ''}`}
            onClick={() => {
              setSelectedEditorSlug(null);
              setActiveView('discarded');
            }}
            aria-current={!selectedEditorPiece && activeView === 'discarded' ? 'page' : undefined}
          >
            Descartado
            <span className="tab-count">{discardedPieces.length}</span>
          </button>
          <button
            type="button"
            className={`view-tab${!selectedEditorPiece && activeView === 'knowledge_base' ? ' is-active' : ''}`}
            onClick={() => {
              setSelectedEditorSlug(null);
              setActiveView('knowledge_base');
            }}
            aria-current={!selectedEditorPiece && activeView === 'knowledge_base' ? 'page' : undefined}
          >
            Base de Conocimiento
          </button>
          <button
            type="button"
            className={`view-tab${!selectedEditorPiece && activeView === 'guide' ? ' is-active' : ''}`}
            onClick={() => {
              setSelectedEditorSlug(null);
              setActiveView('guide');
            }}
            aria-current={!selectedEditorPiece && activeView === 'guide' ? 'page' : undefined}
          >
            Guía
          </button>
        </nav>

        <div className="topbar-actions">
          <span
            className={`live-indicator live-${liveStatus}`}
            title="Sincronización automática en tiempo real con la nube (Supabase Realtime)"
          >
            <span className="live-dot" aria-hidden="true" />
            {liveStatus === 'connected'
              ? 'En vivo'
              : liveStatus === 'reconnecting'
                ? 'Reconectando…'
                : 'Conectando…'}
          </span>
          {supabase && session && (
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => void supabase?.auth.signOut()}
              title={session.user.email ?? 'Cerrar sesión'}
            >
              Salir
            </button>
          )}
          <button
            type="button"
            className="btn-primary"
            onClick={() => setIsCreateOpen(true)}
          >
            + Nueva pieza
          </button>
        </div>
      </header>

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="icon-button"
            onClick={() => setError(null)}
            aria-label="Cerrar aviso"
          >
            ✕
          </button>
        </div>
      )}

      <main className={selectedEditorPiece ? 'editor-container' : 'board-container'}>
        {!selectedEditorPiece && activeView === 'knowledge_base' ? (
          <KnowledgeBaseView />
        ) : !selectedEditorPiece && activeView === 'guide' ? (
          <GuideView />
        ) : isLoading ? (
          <div className="loading-state">Cargando tablero editorial…</div>
        ) : selectedEditorPiece ? (
          <PieceEditor
            piece={selectedEditorPiece}
            latestContentEvent={latestContentEvent}
            onClose={() => setSelectedEditorSlug(null)}
            onSaved={handlePieceSaved}
          />
        ) : activeView === 'discarded' ? (
          <DiscardedArchive
            pieces={discardedPieces}
            updatingSlugs={updatingSlugs}
            onRestore={(slug, targetStatus) => void handleStatusChange(slug, targetStatus)}
            onBackToBoard={() => setActiveView('board')}
          />
        ) : activeView === 'calendar' ? (
          <EditorialCalendar
            pieces={activePieces}
            onOpenPiece={(slug) => setSelectedEditorSlug(slug)}
            onUpdatePlatforms={handleUpdatePlatforms}
          />
        ) : (
          <>
            <BoardFilters
              filters={filters}
              availableFormats={availableFormats}
              totalCount={activePieces.length}
              filteredCount={filteredActivePieces.length}
              onChange={setFilters}
              onReset={() => setFilters(EMPTY_BOARD_FILTERS)}
            />

            <section className="kanban-board" aria-label="Tablero Kanban de piezas">
              {PRODUCTION_STATUSES.map((status) => {
                const columnPieces = filteredActivePieces.filter(
                  (piece) => piece.status === status,
                );
                const isDropTarget = dragOverStatus === status;

                return (
                  <div
                    key={status}
                    className={`kanban-column status-${status}${isDropTarget ? ' is-drop-target' : ''}`}
                    onDragOver={(event) => handleColumnDragOver(event, status)}
                    onDragLeave={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        setDragOverStatus((current) => (current === status ? null : current));
                      }
                    }}
                    onDrop={(event) => handleColumnDrop(event, status)}
                  >
                    <div className="column-header">
                      <div className="column-title-group">
                        <span className={`status-dot dot-${status}`} aria-hidden="true" />
                        <h2>{PIECE_STATUS_LABELS[status]}</h2>
                      </div>
                      <span className="column-count">{columnPieces.length}</span>
                    </div>

                    <div className="column-cards">
                      {columnPieces.length === 0 ? (
                        <div className="column-empty">
                          {hasActiveFilters
                            ? 'Sin coincidencias con los filtros'
                            : 'Arrastra una pieza aquí'}
                        </div>
                      ) : (
                        columnPieces.map((piece) => (
                          <KanbanCard
                            key={piece.slug}
                            piece={piece}
                            isUpdating={updatingSlugs.has(piece.slug)}
                            onOpenEditor={(opened) => setSelectedEditorSlug(opened.slug)}
                            onStatusChange={handleStatusChange}
                            onOpenPlatforms={(slug) => setSelectedPlatformsSlug(slug)}
                            onOpenMedia={(target) => setMediaPieceSlug(target.slug)}
                            onDragStart={handleDragStart}
                            onDragEnd={handleDragEnd}
                          />
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          </>
        )}
      </main>

      <CreatePieceModal
        isOpen={isCreateOpen}
        isSubmitting={isCreating}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={handleCreatePiece}
      />

      <PiecePlatformsModal
        piece={selectedPlatformsPiece}
        isSaving={isSavingPlatforms}
        onClose={() => setSelectedPlatformsSlug(null)}
        onSave={handleUpdatePlatforms}
      />

      <PieceMediaModal
        piece={selectedMediaPiece}
        onClose={() => setMediaPieceSlug(null)}
        onPieceUpdated={handlePieceSaved}
      />
    </div>
  );
}
