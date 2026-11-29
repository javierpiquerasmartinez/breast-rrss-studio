import { useEffect, useState, type DragEvent } from 'react';
import {
  PIECE_STATUS_LABELS,
  PRODUCTION_STATUSES,
  type Piece,
  type PieceStatus,
  type PlatformsPatch,
} from '../shared/piece.js';
import {
  createPiece,
  fetchPieces,
  updatePiecePlatforms,
  updatePieceStatus,
} from './api.js';
import { CreatePieceModal } from './components/CreatePieceModal.js';
import { EditorialCalendar } from './components/EditorialCalendar.js';
import { KanbanCard } from './components/KanbanCard.js';
import { PiecePlatformsModal } from './components/PlatformsPanel.js';
import { PieceMediaModal } from './components/MediaPanel.js';

type ActiveView = 'board' | 'calendar';

export function App() {
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [activeView, setActiveView] = useState<ActiveView>('board');
  const [selectedPieceSlug, setSelectedPieceSlug] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isSavingPlatforms, setIsSavingPlatforms] = useState(false);
  const [updatingSlugs, setUpdatingSlugs] = useState<Set<string>>(new Set());
  const [draggedSlug, setDraggedSlug] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<PieceStatus | null>(null);
  const [mediaPieceSlug, setMediaPieceSlug] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchPieces()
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
  }, []);

  const activePieces = pieces.filter((piece) => piece.status !== 'discarded');
  const selectedPiece = selectedPieceSlug
    ? pieces.find((piece) => piece.slug === selectedPieceSlug) ?? null
    : null;
  const selectedMediaPiece =
    mediaPieceSlug ? pieces.find((piece) => piece.slug === mediaPieceSlug) ?? null : null;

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

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            BR
          </span>
          <div>
            <h1>Breast RRSS Studio</h1>
            <p className="brand-subtitle">
              Espacio editorial local-first · Radiología mamaria
            </p>
          </div>
        </div>

        <nav className="topbar-nav" aria-label="Vistas principales">
          <button
            type="button"
            className={`nav-tab${activeView === 'board' ? ' is-active' : ''}`}
            onClick={() => setActiveView('board')}
          >
            Tablero Kanban
          </button>
          <button
            type="button"
            className={`nav-tab${activeView === 'calendar' ? ' is-active' : ''}`}
            onClick={() => setActiveView('calendar')}
          >
            Calendario Editorial
          </button>
        </nav>

        <div className="topbar-actions">
          <span className="piece-counter">
            {activePieces.length}{' '}
            {activePieces.length === 1 ? 'pieza activa' : 'piezas activas'}
          </span>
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

      <main className="board-container">
        {isLoading ? (
          <div className="loading-state">Cargando tablero editorial…</div>
        ) : activeView === 'calendar' ? (
          <EditorialCalendar
            pieces={activePieces}
            onOpenPiece={(slug) => setSelectedPieceSlug(slug)}
            onUpdatePlatforms={handleUpdatePlatforms}
          />
        ) : (
          <section className="kanban-board" aria-label="Tablero Kanban de piezas">
            {PRODUCTION_STATUSES.map((status) => {
              const columnPieces = activePieces.filter(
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
                        Arrastra una pieza aquí
                      </div>
                    ) : (
                      columnPieces.map((piece) => (
                        <KanbanCard
                          key={piece.slug}
                          piece={piece}
                          isUpdating={updatingSlugs.has(piece.slug)}
                          onStatusChange={handleStatusChange}
                          onOpenPiece={(slug) => setSelectedPieceSlug(slug)}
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
        )}
      </main>

      <CreatePieceModal
        isOpen={isCreateOpen}
        isSubmitting={isCreating}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={handleCreatePiece}
      />

      <PiecePlatformsModal
        piece={selectedPiece}
        isSaving={isSavingPlatforms}
        onClose={() => setSelectedPieceSlug(null)}
        onSave={handleUpdatePlatforms}
      />

      <PieceMediaModal
        piece={selectedMediaPiece}
        onClose={() => setMediaPieceSlug(null)}
        onPieceUpdated={(updated) =>
          setPieces((current) =>
            current.map((item) => (item.slug === updated.slug ? updated : item)),
          )
        }
      />
    </div>
  );
}
