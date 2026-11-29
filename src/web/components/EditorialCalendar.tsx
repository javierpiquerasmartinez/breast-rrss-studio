import { useEffect, useMemo, useState, type DragEvent } from 'react';
import type { CalendarEvent } from '../../shared/calendar.js';
import {
  PIECE_STATUS_LABELS,
  PLATFORM_KEYS,
  PLATFORM_LABELS,
  PLATFORM_STATUS_LABELS,
  type Piece,
  type PlatformKey,
  type PlatformsPatch,
} from '../../shared/piece.js';
import { fetchCalendarEvents } from '../api.js';

type CalendarViewMode = 'month' | 'week';

const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

function toDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getMonday(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function buildCalendarDays(anchor: Date, mode: CalendarViewMode): Date[] {
  if (mode === 'week') {
    const start = getMonday(anchor);
    return Array.from({ length: 7 }, (_, index) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      return d;
    });
  }

  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const lastOfMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const gridStart = getMonday(firstOfMonth);
  const days: Date[] = [];

  const cursor = new Date(gridStart);
  while (cursor <= lastOfMonth || days.length % 7 !== 0) {
    days.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

function formatRangeHeading(anchor: Date, mode: CalendarViewMode, days: Date[]): string {
  if (mode === 'month') {
    return `${MONTH_NAMES[anchor.getMonth()]} ${anchor.getFullYear()}`;
  }
  const first = days[0];
  const last = days[days.length - 1];
  if (!first || !last) return '';
  if (first.getMonth() === last.getMonth()) {
    return `${first.getDate()}–${last.getDate()} ${MONTH_NAMES[first.getMonth()]} ${first.getFullYear()}`;
  }
  return `${first.getDate()} ${MONTH_NAMES[first.getMonth()]?.slice(0, 3)} – ${last.getDate()} ${MONTH_NAMES[last.getMonth()]?.slice(0, 3)} ${last.getFullYear()}`;
}

interface EditorialCalendarProps {
  pieces: Piece[];
  onOpenPiece: (slug: string) => void;
  onUpdatePlatforms: (slug: string, platforms: PlatformsPatch) => Promise<void>;
}

export function EditorialCalendar({
  pieces,
  onOpenPiece,
  onUpdatePlatforms,
}: EditorialCalendarProps) {
  const [viewMode, setViewMode] = useState<CalendarViewMode>('month');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [platformFilter, setPlatformFilter] = useState<PlatformKey | 'all'>('all');
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [quickDateByKey, setQuickDateByKey] = useState<Record<string, string>>({});
  const [schedulingKey, setSchedulingKey] = useState<string | null>(null);

  const days = useMemo(
    () => buildCalendarDays(anchorDate, viewMode),
    [anchorDate, viewMode],
  );
  const rangeFrom = days[0] ? toDateKey(days[0]) : undefined;
  const rangeTo = days[days.length - 1] ? toDateKey(days[days.length - 1]!) : undefined;
  const todayKey = toDateKey(new Date());

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    fetchCalendarEvents({
      from: rangeFrom,
      to: rangeTo,
      platform: platformFilter === 'all' ? undefined : platformFilter,
    })
      .then((loaded) => {
        if (!active) return;
        setEvents(loaded);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar el Calendario Editorial.',
        );
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [rangeFrom, rangeTo, platformFilter, pieces]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      const list = map.get(event.date) ?? [];
      list.push(event);
      map.set(event.date, list);
    }
    return map;
  }, [events]);

  const schedulablePieces = useMemo(() => {
    return pieces
      .filter((piece) => piece.status === 'edited' || piece.status === 'published')
      .map((piece) => ({
        piece,
        pendingPlatforms: PLATFORM_KEYS.filter(
          (key) => piece.platforms[key].status === 'pending',
        ),
      }))
      .filter((item) => item.pendingPlatforms.length > 0);
  }, [pieces]);

  function handleNavigate(direction: -1 | 1) {
    setAnchorDate((current) => {
      if (viewMode === 'month') {
        return new Date(current.getFullYear(), current.getMonth() + direction, 1);
      }
      return new Date(
        current.getFullYear(),
        current.getMonth(),
        current.getDate() + direction * 7,
      );
    });
  }

  function handleEventDragStart(event: DragEvent<HTMLButtonElement>, calEvent: CalendarEvent) {
    if (calEvent.platformStatus !== 'scheduled') return;
    event.dataTransfer.setData(
      'application/json',
      JSON.stringify({ slug: calEvent.slug, platform: calEvent.platform }),
    );
    event.dataTransfer.effectAllowed = 'move';
  }

  async function handleDayDrop(event: DragEvent<HTMLDivElement>, dateKey: string) {
    event.preventDefault();
    setDragOverDate(null);
    const raw = event.dataTransfer.getData('application/json');
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as { slug?: string; platform?: PlatformKey };
      if (!parsed.slug || !parsed.platform) return;
      await onUpdatePlatforms(parsed.slug, {
        [parsed.platform]: {
          status: 'scheduled',
          scheduled_at: dateKey,
        },
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo reprogramar la fecha.',
      );
    }
  }

  async function handleQuickSchedule(slug: string, platform: PlatformKey) {
    const compositeKey = `${slug}:${platform}`;
    const chosenDate = quickDateByKey[compositeKey] || todayKey;
    setSchedulingKey(compositeKey);
    try {
      await onUpdatePlatforms(slug, {
        [platform]: {
          status: 'scheduled',
          scheduled_at: chosenDate,
        },
      });
      setError(null);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'No se pudo agendar la publicación.',
      );
    } finally {
      setSchedulingKey(null);
    }
  }

  return (
    <section className="calendar-layout" aria-label="Calendario Editorial">
      <div className="calendar-main">
        <div className="calendar-toolbar">
          <div className="calendar-nav-group">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => handleNavigate(-1)}
            >
              ← Anterior
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setAnchorDate(new Date())}
            >
              Hoy
            </button>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => handleNavigate(1)}
            >
              Siguiente →
            </button>
            <h2 className="calendar-heading">
              {formatRangeHeading(anchorDate, viewMode, days)}
            </h2>
          </div>

          <div className="calendar-controls">
            <div className="segmented-control" role="group" aria-label="Filtrar por plataforma">
              <button
                type="button"
                className={platformFilter === 'all' ? 'is-active' : ''}
                onClick={() => setPlatformFilter('all')}
              >
                Todas
              </button>
              {PLATFORM_KEYS.map((key) => (
                <button
                  key={key}
                  type="button"
                  className={platformFilter === key ? 'is-active' : ''}
                  onClick={() => setPlatformFilter(key)}
                >
                  {PLATFORM_LABELS[key]}
                </button>
              ))}
            </div>

            <div className="segmented-control" role="group" aria-label="Vista de calendario">
              <button
                type="button"
                className={viewMode === 'month' ? 'is-active' : ''}
                onClick={() => setViewMode('month')}
              >
                Mes
              </button>
              <button
                type="button"
                className={viewMode === 'week' ? 'is-active' : ''}
                onClick={() => setViewMode('week')}
              >
                Semana
              </button>
            </div>
          </div>
        </div>

        {error && (
          <div className="error-banner calendar-error" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div className="calendar-grid-wrapper">
          <div className="calendar-weekdays">
            {WEEKDAY_LABELS.map((day) => (
              <div key={day} className="calendar-weekday">
                {day}
              </div>
            ))}
          </div>

          <div
            className={`calendar-grid calendar-grid-${viewMode}`}
            aria-busy={isLoading}
          >
            {days.map((day) => {
              const dateKey = toDateKey(day);
              const isCurrentMonth = day.getMonth() === anchorDate.getMonth();
              const isToday = dateKey === todayKey;
              const dayEvents = eventsByDate.get(dateKey) ?? [];
              const isDropTarget = dragOverDate === dateKey;

              return (
                <div
                  key={dateKey}
                  className={`calendar-cell${!isCurrentMonth && viewMode === 'month' ? ' is-outside-month' : ''}${isToday ? ' is-today' : ''}${isDropTarget ? ' is-drop-target' : ''}`}
                  onDragOver={(event) => {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    if (dragOverDate !== dateKey) {
                      setDragOverDate(dateKey);
                    }
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                      setDragOverDate((current) => (current === dateKey ? null : current));
                    }
                  }}
                  onDrop={(event) => void handleDayDrop(event, dateKey)}
                >
                  <div className="calendar-cell-header">
                    <span className="calendar-day-number">{day.getDate()}</span>
                    {dayEvents.length > 0 && (
                      <span className="calendar-day-count">{dayEvents.length}</span>
                    )}
                  </div>

                  <div className="calendar-cell-events">
                    {dayEvents.map((calEvent) => (
                      <button
                        key={calEvent.id}
                        type="button"
                        className={`calendar-event calendar-event-${calEvent.platform} calendar-event-state-${calEvent.platformStatus}`}
                        draggable={calEvent.platformStatus === 'scheduled'}
                        onDragStart={(event) => handleEventDragStart(event, calEvent)}
                        onClick={() => onOpenPiece(calEvent.slug)}
                        title={`${PLATFORM_LABELS[calEvent.platform]} · ${PLATFORM_STATUS_LABELS[calEvent.platformStatus]} · ${calEvent.title}${calEvent.platformStatus === 'scheduled' ? ' (arrastra para reprogramar)' : ''}`}
                      >
                        <span className="calendar-event-meta">
                          <span className="calendar-event-platform">
                            {PLATFORM_LABELS[calEvent.platform]}
                          </span>
                          <span className="calendar-event-badge">
                            {calEvent.platformStatus === 'published' ? '✓' : '◷'}
                          </span>
                        </span>
                        <span className="calendar-event-title">{calEvent.title}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <aside className="calendar-sidebar" aria-label="Piezas listas para agendar">
        <div className="calendar-sidebar-header">
          <h3>Listas para agendar</h3>
          <p>
            Piezas en <strong>Editado</strong> o parcialmente publicadas con
            plataformas pendientes.
          </p>
        </div>

        {schedulablePieces.length === 0 ? (
          <div className="calendar-sidebar-empty">
            No hay plataformas pendientes en piezas editadas o publicadas.
          </div>
        ) : (
          <div className="schedulable-list">
            {schedulablePieces.map(({ piece, pendingPlatforms }) => (
              <article key={piece.slug} className="schedulable-card">
                <div className="schedulable-card-top">
                  <button
                    type="button"
                    className="schedulable-title-link"
                    onClick={() => onOpenPiece(piece.slug)}
                  >
                    {piece.title}
                  </button>
                  <span className={`piece-status-chip status-chip-${piece.status}`}>
                    {PIECE_STATUS_LABELS[piece.status]}
                  </span>
                </div>

                <div className="schedulable-platforms">
                  {pendingPlatforms.map((platform) => {
                    const compositeKey = `${piece.slug}:${platform}`;
                    const dateVal = quickDateByKey[compositeKey] ?? todayKey;
                    const busy = schedulingKey === compositeKey;

                    return (
                      <div key={platform} className="quick-schedule-row">
                        <span className={`platform-pill platform-brand-${platform}`}>
                          {PLATFORM_LABELS[platform]}
                        </span>
                        <input
                          type="date"
                          aria-label={`Fecha para ${PLATFORM_LABELS[platform]} de ${piece.title}`}
                          value={dateVal}
                          disabled={busy}
                          onChange={(event) =>
                            setQuickDateByKey((current) => ({
                              ...current,
                              [compositeKey]: event.target.value,
                            }))
                          }
                        />
                        <button
                          type="button"
                          className="btn-secondary btn-compact"
                          disabled={busy || !dateVal}
                          onClick={() => void handleQuickSchedule(piece.slug, platform)}
                        >
                          {busy ? '…' : 'Agendar'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
        )}
      </aside>
    </section>
  );
}
