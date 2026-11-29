import {
  DEFAULT_PIECE_FORMATS,
  PLATFORM_STATUS_LABELS,
  type PlatformStatus,
} from '../../shared/piece.js';
import {
  PLATFORM_KEYS,
  PLATFORM_LABELS,
  type PlatformKey,
} from '../../shared/piece-filters.js';

export interface BoardFilterState {
  q: string;
  format: string;
  platform: PlatformKey | '';
  platformStatus: PlatformStatus | '';
}

export const EMPTY_BOARD_FILTERS: BoardFilterState = {
  q: '',
  format: '',
  platform: '',
  platformStatus: '',
};

interface BoardFiltersProps {
  filters: BoardFilterState;
  availableFormats: string[];
  totalCount: number;
  filteredCount: number;
  onChange: (next: BoardFilterState) => void;
  onReset: () => void;
}

const PLATFORM_STATUS_OPTIONS: PlatformStatus[] = [
  'pending',
  'scheduled',
  'published',
  'not_applicable',
];

export function BoardFilters({
  filters,
  availableFormats,
  totalCount,
  filteredCount,
  onChange,
  onReset,
}: BoardFiltersProps) {
  const hasActiveFilters = Boolean(
    filters.q.trim() || filters.format || filters.platform || filters.platformStatus,
  );

  const defaultFormatValues = new Set<string>(
    DEFAULT_PIECE_FORMATS.map((item) => item.value),
  );
  const extraFormats = availableFormats.filter((fmt) => !defaultFormatValues.has(fmt));

  return (
    <section className="board-filters" aria-label="Filtros del tablero">
      <div className="filter-group filter-group-search">
        <label className="sr-only" htmlFor="board-search">
          Buscar piezas por título o contenido
        </label>
        <input
          id="board-search"
          type="search"
          className="filter-input"
          placeholder="Buscar por título, guion o fuente…"
          value={filters.q}
          onChange={(event) => onChange({ ...filters, q: event.target.value })}
        />
      </div>

      <div className="filter-group">
        <label className="sr-only" htmlFor="filter-format">
          Filtrar por formato editorial
        </label>
        <select
          id="filter-format"
          className="filter-select"
          value={filters.format}
          onChange={(event) => onChange({ ...filters, format: event.target.value })}
        >
          <option value="">Todos los formatos</option>
          {DEFAULT_PIECE_FORMATS.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
          {extraFormats.map((fmt) => (
            <option key={fmt} value={fmt}>
              {fmt}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-group">
        <label className="sr-only" htmlFor="filter-platform">
          Filtrar por plataforma
        </label>
        <select
          id="filter-platform"
          className="filter-select"
          value={filters.platform}
          onChange={(event) =>
            onChange({
              ...filters,
              platform: event.target.value as PlatformKey | '',
            })
          }
        >
          <option value="">Todas las plataformas</option>
          {PLATFORM_KEYS.map((key) => (
            <option key={key} value={key}>
              {PLATFORM_LABELS[key]}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-group">
        <label className="sr-only" htmlFor="filter-platform-status">
          Filtrar por estado de publicación en plataforma
        </label>
        <select
          id="filter-platform-status"
          className="filter-select"
          value={filters.platformStatus}
          onChange={(event) =>
            onChange({
              ...filters,
              platformStatus: event.target.value as PlatformStatus | '',
            })
          }
        >
          <option value="">Cualquier estado de red</option>
          {PLATFORM_STATUS_OPTIONS.map((status) => (
            <option key={status} value={status}>
              {PLATFORM_STATUS_LABELS[status]}
            </option>
          ))}
        </select>
      </div>

      {hasActiveFilters && (
        <div className="filter-summary">
          <span className="filter-count">
            {filteredCount} de {totalCount}
          </span>
          <button
            type="button"
            className="btn-secondary btn-compact"
            onClick={onReset}
          >
            Limpiar filtros
          </button>
        </div>
      )}
    </section>
  );
}
