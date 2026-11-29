import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PieceContentEvent,
  PieceContentEventType,
} from '../../shared/content-events.js';

export type ContentEventsConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting';

export interface UseContentEventsOptions {
  url?: string;
  enabled?: boolean;
  onEvent: (event: PieceContentEvent) => void;
}

const PIECE_EVENT_TYPES: PieceContentEventType[] = [
  'piece:created',
  'piece:updated',
  'piece:deleted',
];

export function useContentEvents({
  url = '/api/events',
  enabled = true,
  onEvent,
}: UseContentEventsOptions): { status: ContentEventsConnectionStatus } {
  const [status, setStatus] = useState<ContentEventsConnectionStatus>('connecting');
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') {
      return;
    }

    setStatus('connecting');
    const source = new EventSource(url);

    const handleConnected = () => {
      setStatus('connected');
    };

    const handlePieceEvent = (rawEvent: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(rawEvent.data) as PieceContentEvent;
        if (parsed && typeof parsed.slug === 'string') {
          onEventRef.current(parsed);
        }
      } catch {
        // Ignore malformed SSE frames
      }
    };

    const handleError = () => {
      setStatus('reconnecting');
    };

    source.addEventListener('connected', handleConnected);
    for (const eventType of PIECE_EVENT_TYPES) {
      source.addEventListener(eventType, handlePieceEvent as EventListener);
    }
    source.onerror = handleError;

    return () => {
      source.removeEventListener('connected', handleConnected);
      for (const eventType of PIECE_EVENT_TYPES) {
        source.removeEventListener(eventType, handlePieceEvent as EventListener);
      }
      source.close();
    };
  }, [url, enabled]);

  return { status };
}

export type ExternalPieceAction =
  | { kind: 'ignore' }
  | { kind: 'auto-reload'; event: PieceContentEvent }
  | { kind: 'prompt-conflict'; event: PieceContentEvent }
  | { kind: 'deleted'; event: PieceContentEvent };

export function resolveExternalPieceEvent(params: {
  event: PieceContentEvent;
  openSlug: string | null;
  currentVersion?: string;
  hasUnsavedChanges: boolean;
}): ExternalPieceAction {
  const { event, openSlug, currentVersion, hasUnsavedChanges } = params;
  if (!openSlug || event.slug !== openSlug) {
    return { kind: 'ignore' };
  }

  if (event.type === 'piece:deleted') {
    if (hasUnsavedChanges) {
      return { kind: 'prompt-conflict', event };
    }
    return { kind: 'deleted', event };
  }

  if (event.version && currentVersion && event.version === currentVersion) {
    return { kind: 'ignore' };
  }

  if (hasUnsavedChanges) {
    return { kind: 'prompt-conflict', event };
  }

  return { kind: 'auto-reload', event };
}

export interface UseExternalPieceSyncOptions {
  slug: string | null;
  currentVersion?: string;
  hasUnsavedChanges: boolean;
  onAutoReload: (slug: string) => void | Promise<void>;
  onDeleted?: (slug: string) => void;
}

export interface UseExternalPieceSyncResult {
  externalChange: PieceContentEvent | null;
  handleContentEvent: (event: PieceContentEvent) => void;
  reloadFromDisk: () => Promise<void>;
  keepLocalChanges: () => void;
}

export function useExternalPieceSync({
  slug,
  currentVersion,
  hasUnsavedChanges,
  onAutoReload,
  onDeleted,
}: UseExternalPieceSyncOptions): UseExternalPieceSyncResult {
  const [externalChange, setExternalChange] = useState<PieceContentEvent | null>(null);

  useEffect(() => {
    setExternalChange(null);
  }, [slug]);

  useEffect(() => {
    if (
      externalChange &&
      externalChange.version &&
      currentVersion &&
      externalChange.version === currentVersion
    ) {
      setExternalChange(null);
    }
  }, [currentVersion, externalChange]);

  const handleContentEvent = useCallback(
    (event: PieceContentEvent) => {
      const action = resolveExternalPieceEvent({
        event,
        openSlug: slug,
        currentVersion,
        hasUnsavedChanges,
      });

      switch (action.kind) {
        case 'ignore':
          return;
        case 'auto-reload':
          setExternalChange(null);
          void onAutoReload(event.slug);
          return;
        case 'prompt-conflict':
          setExternalChange(event);
          return;
        case 'deleted':
          setExternalChange(null);
          onDeleted?.(event.slug);
          return;
      }
    },
    [slug, currentVersion, hasUnsavedChanges, onAutoReload, onDeleted],
  );

  const reloadFromDisk = useCallback(async () => {
    if (!slug) return;
    setExternalChange(null);
    await onAutoReload(slug);
  }, [slug, onAutoReload]);

  const keepLocalChanges = useCallback(() => {
    setExternalChange(null);
  }, []);

  return {
    externalChange,
    handleContentEvent,
    reloadFromDisk,
    keepLocalChanges,
  };
}
