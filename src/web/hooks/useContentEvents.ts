import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  PieceContentEvent,
  PieceContentEventType,
} from '../../shared/content-events.js';
import { supabase } from '../supabase.js';

export type ContentEventsConnectionStatus =
  | 'connecting'
  | 'connected'
  | 'reconnecting';

export interface UseContentEventsOptions {
  enabled?: boolean;
  onEvent: (event: PieceContentEvent) => void;
}

function mapRealtimeEventType(eventType: string): PieceContentEventType {
  if (eventType === 'INSERT') return 'piece:created';
  if (eventType === 'DELETE') return 'piece:deleted';
  return 'piece:updated';
}

export function useContentEvents({
  enabled = true,
  onEvent,
}: UseContentEventsOptions): { status: ContentEventsConnectionStatus } {
  const [status, setStatus] = useState<ContentEventsConnectionStatus>('connecting');
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    const client = supabase;
    if (!enabled || !client) {
      return;
    }

    setStatus('connecting');
    const channel = client
      .channel('studio-pieces-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pieces' },
        (payload) => {
          const record = (payload.new && Object.keys(payload.new).length > 0
            ? payload.new
            : payload.old) as { slug?: string; version?: string; updated_at?: string } | undefined;
          if (!record?.slug) return;
          onEventRef.current({
            type: mapRealtimeEventType(payload.eventType),
            slug: record.slug,
            version: record.version,
            timestamp: record.updated_at ?? new Date().toISOString(),
          });
        },
      )
      .subscribe((subscriptionStatus) => {
        if (subscriptionStatus === 'SUBSCRIBED') {
          setStatus('connected');
        } else if (
          subscriptionStatus === 'CHANNEL_ERROR' ||
          subscriptionStatus === 'TIMED_OUT' ||
          subscriptionStatus === 'CLOSED'
        ) {
          setStatus('reconnecting');
        }
      });

    return () => {
      void client.removeChannel(channel);
    };
  }, [enabled]);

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
