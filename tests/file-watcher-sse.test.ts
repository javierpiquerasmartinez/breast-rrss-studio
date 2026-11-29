import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server/app.js';
import { resolveExternalPieceEvent } from '../src/web/hooks/useContentEvents.js';

interface ParsedSseEvent {
  event: string;
  data: unknown;
}

class SseTestClient {
  private readonly events: ParsedSseEvent[] = [];
  private readonly waiters: Array<() => void> = [];
  private stream: NodeJS.ReadableStream | null = null;
  public status = 0;
  public contentType = '';

  async connect(server: FastifyInstance, url = '/api/events'): Promise<void> {
    const response = await server.inject({
      method: 'GET',
      url,
      headers: { accept: 'text/event-stream' },
      payloadAsStream: true,
    });
    this.status = response.statusCode;
    this.contentType = String(response.headers['content-type'] ?? '');

    const stream = response.stream();
    this.stream = stream;
    let buffer = '';

    stream.on('data', (chunk: Buffer | string) => {
      buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf-8');
      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';
      for (const frame of frames) {
        const parsed = this.parseFrame(frame);
        if (parsed) {
          this.events.push(parsed);
          this.notifyWaiters();
        }
      }
    });
  }

  private parseFrame(frame: string): ParsedSseEvent | null {
    const lines = frame.split('\n').filter((line) => line.length > 0 && !line.startsWith(':'));
    if (lines.length === 0) return null;

    let event = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        event = line.slice('event:'.length).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice('data:'.length).trim());
      }
    }
    if (dataLines.length === 0) return null;
    const rawData = dataLines.join('\n');
    try {
      return { event, data: JSON.parse(rawData) };
    } catch {
      return { event, data: rawData };
    }
  }

  private notifyWaiters(): void {
    while (this.waiters.length > 0) {
      const resolve = this.waiters.shift();
      resolve?.();
    }
  }

  async waitForEvent(
    predicate: (event: ParsedSseEvent) => boolean,
    timeoutMs = 4000,
  ): Promise<ParsedSseEvent> {
    const existing = this.events.find(predicate);
    if (existing) return existing;

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const remaining = deadline - Date.now();
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = this.waiters.indexOf(onEvent);
          if (idx >= 0) this.waiters.splice(idx, 1);
          reject(
            new Error(
              `Timed out after ${timeoutMs}ms waiting for SSE event. Received: ${JSON.stringify(this.events)}`,
            ),
          );
        }, Math.max(1, remaining));

        const onEvent = () => {
          clearTimeout(timer);
          resolve();
        };
        this.waiters.push(onEvent);
      });

      const found = this.events.find(predicate);
      if (found) return found;
    }

    throw new Error(`Timed out waiting for SSE event. Received: ${JSON.stringify(this.events)}`);
  }

  getEvents(): ParsedSseEvent[] {
    return [...this.events];
  }

  async close(): Promise<void> {
    if (this.stream && 'destroy' in this.stream && typeof this.stream.destroy === 'function') {
      this.stream.destroy();
    }
    this.stream = null;
  }
}

function buildPieceMarkdown(options: {
  slug: string;
  title: string;
  status?: string;
  hook?: string;
}): string {
  return `---
slug: ${options.slug}
title: ${options.title}
status: ${options.status ?? 'radar'}
format: reel_educativo
style_example: false
created_at: "2026-11-20T09:00:00.000Z"
updated_at: "2026-11-21T10:30:00.000Z"
---

## Gancho

${options.hook ?? 'Gancho inicial de prueba.'}

## Desarrollo

Desarrollo de prueba.

## Cierre / CTA

Cierre de prueba.

## Notas visuales

Notas visuales de prueba.
`;
}

describe('File watcher & SSE stream (real Fastify + tempDir)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-sse-test-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('streams an initial connected event over GET /api/events and closes cleanly on server.close()', async () => {
    const server = await buildServer({ rootDir: tempDir });
    const client = new SseTestClient();
    try {
      await client.connect(server);
      expect(client.status).toBe(200);
      expect(client.contentType).toContain('text/event-stream');

      const connected = await client.waitForEvent((e) => e.event === 'connected');
      expect(connected.data).toMatchObject({ type: 'connected' });
    } finally {
      await server.close();
      await client.close();
    }
  });

  it('emits piece:created when a new Piece markdown file is written directly on disk (even if content/ did not exist yet)', async () => {
    const server = await buildServer({ rootDir: tempDir });
    const client = new SseTestClient();
    try {
      await client.connect(server);
      await client.waitForEvent((e) => e.event === 'connected');

      const pieceDir = path.join(tempDir, 'content', 'ecografia-mamaria');
      await fs.mkdir(pieceDir, { recursive: true });
      await fs.writeFile(
        path.join(pieceDir, 'piece.md'),
        buildPieceMarkdown({
          slug: 'ecografia-mamaria',
          title: '¿Cuándo complementamos con ecografía mamaria?',
          status: 'radar',
        }),
        'utf-8',
      );

      const createdEvent = await client.waitForEvent((e) => e.event === 'piece:created');
      expect(createdEvent.data).toMatchObject({
        type: 'piece:created',
        slug: 'ecografia-mamaria',
      });
      expect((createdEvent.data as { version?: string }).version).toMatch(/^[a-f0-9]{16}$/);

      const listRes = await server.inject({ method: 'GET', url: '/api/pieces' });
      expect(listRes.statusCode).toBe(200);
      expect(listRes.json().pieces).toHaveLength(1);
      expect(listRes.json().pieces[0].slug).toBe('ecografia-mamaria');
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('emits piece:updated when an existing Piece changes on disk and ignores unrelated files', async () => {
    const pieceDir = path.join(tempDir, 'content', 'densidad-mamaria');
    const piecePath = path.join(pieceDir, 'piece.md');
    await fs.mkdir(pieceDir, { recursive: true });
    await fs.writeFile(
      piecePath,
      buildPieceMarkdown({
        slug: 'densidad-mamaria',
        title: 'Densidad mamaria',
        status: 'radar',
      }),
      'utf-8',
    );

    const server = await buildServer({ rootDir: tempDir });
    const client = new SseTestClient();
    try {
      await client.connect(server);
      await client.waitForEvent((e) => e.event === 'connected');

      const beforeRes = await server.inject({ method: 'GET', url: '/api/pieces/densidad-mamaria' });
      const initialVersion = beforeRes.json().piece.version as string;

      // Write an unrelated file in media/ — should not trigger piece:updated
      const mediaDir = path.join(pieceDir, 'media');
      await fs.mkdir(mediaDir, { recursive: true });
      await fs.writeFile(path.join(mediaDir, 'notes.txt'), 'not a piece.md', 'utf-8');

      // Now update piece.md externally
      await fs.writeFile(
        piecePath,
        buildPieceMarkdown({
          slug: 'densidad-mamaria',
          title: 'Densidad mamaria',
          status: 'draft',
          hook: 'Nuevo gancho escrito desde Claude Code.',
        }),
        'utf-8',
      );

      const updatedEvent = await client.waitForEvent((e) => e.event === 'piece:updated');
      expect(updatedEvent.data).toMatchObject({
        type: 'piece:updated',
        slug: 'densidad-mamaria',
      });
      const updatedVersion = (updatedEvent.data as { version?: string }).version;
      expect(updatedVersion).toBeTruthy();
      expect(updatedVersion).not.toBe(initialVersion);

      const afterRes = await server.inject({ method: 'GET', url: '/api/pieces/densidad-mamaria' });
      expect(afterRes.json().piece.status).toBe('draft');
      expect(afterRes.json().piece.version).toBe(updatedVersion);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('emits piece:deleted when a Piece directory is removed from disk', async () => {
    const pieceDir = path.join(tempDir, 'content', 'autoexploracion-mitos');
    await fs.mkdir(pieceDir, { recursive: true });
    await fs.writeFile(
      path.join(pieceDir, 'piece.md'),
      buildPieceMarkdown({
        slug: 'autoexploracion-mitos',
        title: 'Mitos sobre la autoexploración mamaria',
        status: 'radar',
      }),
      'utf-8',
    );

    const server = await buildServer({ rootDir: tempDir });
    const client = new SseTestClient();
    try {
      await client.connect(server);
      await client.waitForEvent((e) => e.event === 'connected');

      await fs.rm(pieceDir, { recursive: true, force: true });

      const deletedEvent = await client.waitForEvent((e) => e.event === 'piece:deleted');
      expect(deletedEvent.data).toMatchObject({
        type: 'piece:deleted',
        slug: 'autoexploracion-mitos',
      });

      const listRes = await server.inject({ method: 'GET', url: '/api/pieces' });
      expect(listRes.json().pieces).toEqual([]);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('does not emit spurious piece events when unrelated files or temporarily invalid writes occur', async () => {
    const pieceDir = path.join(tempDir, 'content', 'control-anual');
    const piecePath = path.join(pieceDir, 'piece.md');
    await fs.mkdir(pieceDir, { recursive: true });
    await fs.writeFile(
      piecePath,
      buildPieceMarkdown({
        slug: 'control-anual',
        title: 'Control anual',
        status: 'radar',
      }),
      'utf-8',
    );

    const server = await buildServer({ rootDir: tempDir });
    const client = new SseTestClient();
    try {
      await client.connect(server);
      await client.waitForEvent((e) => e.event === 'connected');

      // Unrelated media file write
      const mediaDir = path.join(pieceDir, 'media');
      await fs.mkdir(mediaDir, { recursive: true });
      await fs.writeFile(path.join(mediaDir, 'raw.mp4'), 'binary-placeholder', 'utf-8');

      // Temporarily truncated/invalid piece.md mid-write
      await fs.writeFile(piecePath, '---invalid-frontmatter', 'utf-8');

      await new Promise((resolve) => setTimeout(resolve, 180));

      const pieceEvents = client.getEvents().filter((e) => e.event.startsWith('piece:'));
      expect(pieceEvents).toEqual([]);

      // Completing a valid write emits piece:updated (never a false piece:deleted)
      await fs.writeFile(
        piecePath,
        buildPieceMarkdown({
          slug: 'control-anual',
          title: 'Control anual actualizado',
          status: 'draft',
        }),
        'utf-8',
      );

      const updated = await client.waitForEvent((e) => e.event === 'piece:updated');
      expect(updated.data).toMatchObject({
        type: 'piece:updated',
        slug: 'control-anual',
      });
      expect(client.getEvents().some((e) => e.event === 'piece:deleted')).toBe(false);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe('External piece change resolution policy', () => {
  const baseEvent = {
    type: 'piece:updated' as const,
    slug: 'densidad-mamaria',
    version: 'bbbbbbbbbbbbbbbb',
    timestamp: '2026-11-29T12:00:00.000Z',
  };

  it('auto-reloads an open piece when there are no unsaved local changes', () => {
    expect(
      resolveExternalPieceEvent({
        event: baseEvent,
        openSlug: 'densidad-mamaria',
        currentVersion: 'aaaaaaaaaaaaaaaa',
        hasUnsavedChanges: false,
      }),
    ).toEqual({ kind: 'auto-reload', event: baseEvent });
  });

  it('prompts conflict banner instead of overwriting when there are unsaved local changes', () => {
    expect(
      resolveExternalPieceEvent({
        event: baseEvent,
        openSlug: 'densidad-mamaria',
        currentVersion: 'aaaaaaaaaaaaaaaa',
        hasUnsavedChanges: true,
      }),
    ).toEqual({ kind: 'prompt-conflict', event: baseEvent });
  });

  it('ignores events matching the already-loaded version (own save) or other slugs', () => {
    expect(
      resolveExternalPieceEvent({
        event: baseEvent,
        openSlug: 'densidad-mamaria',
        currentVersion: 'bbbbbbbbbbbbbbbb',
        hasUnsavedChanges: false,
      }),
    ).toEqual({ kind: 'ignore' });

    expect(
      resolveExternalPieceEvent({
        event: baseEvent,
        openSlug: 'otra-pieza',
        currentVersion: 'aaaaaaaaaaaaaaaa',
        hasUnsavedChanges: false,
      }),
    ).toEqual({ kind: 'ignore' });
  });

  it('prompts conflict if open piece is deleted while dirty, or reports deletion if clean', () => {
    const deleteEvent = {
      type: 'piece:deleted' as const,
      slug: 'densidad-mamaria',
      timestamp: '2026-11-29T12:05:00.000Z',
    };

    expect(
      resolveExternalPieceEvent({
        event: deleteEvent,
        openSlug: 'densidad-mamaria',
        currentVersion: 'aaaaaaaaaaaaaaaa',
        hasUnsavedChanges: true,
      }),
    ).toEqual({ kind: 'prompt-conflict', event: deleteEvent });

    expect(
      resolveExternalPieceEvent({
        event: deleteEvent,
        openSlug: 'densidad-mamaria',
        currentVersion: 'aaaaaaaaaaaaaaaa',
        hasUnsavedChanges: false,
      }),
    ).toEqual({ kind: 'deleted', event: deleteEvent });
  });
});
