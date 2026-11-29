import type { PieceContentEvent } from '../../shared/content-events.js';

interface ExternalChangeBannerProps {
  event: PieceContentEvent;
  onReload: () => void | Promise<void>;
  onKeepLocal: () => void;
  isReloading?: boolean;
}

export function ExternalChangeBanner({
  event,
  onReload,
  onKeepLocal,
  isReloading = false,
}: ExternalChangeBannerProps) {
  const isDeleted = event.type === 'piece:deleted';

  return (
    <div className="external-change-banner" role="status" aria-live="polite">
      <div className="external-change-message">
        <strong>
          {isDeleted
            ? 'Esta pieza ha sido eliminada en disco'
            : 'Esta pieza ha cambiado en disco'}
        </strong>
        <span>
          {isDeleted
            ? 'Se detectó el borrado externo mientras tenías cambios locales sin guardar.'
            : 'Se detectó una edición externa mientras tienes cambios sin guardar. Elige si quieres recargar la versión de disco o conservar tus cambios.'}
        </span>
      </div>
      <div className="external-change-actions">
        {!isDeleted && (
          <button
            type="button"
            className="btn-primary btn-compact"
            onClick={() => void onReload()}
            disabled={isReloading}
          >
            {isReloading ? 'Recargando…' : 'Recargar versión de disco'}
          </button>
        )}
        <button
          type="button"
          className="btn-secondary btn-compact"
          onClick={onKeepLocal}
          disabled={isReloading}
        >
          Conservar mis cambios
        </button>
      </div>
    </div>
  );
}
