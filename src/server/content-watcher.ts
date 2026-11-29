import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { parsePieceMarkdown } from '../shared/piece.js';
import type {
  ConnectedContentEvent,
  ContentEvent,
  PieceContentEvent,
} from '../shared/content-events.js';

function computeVersion(rawContent: string): string {
  return crypto.createHash('sha256').update(rawContent).digest('hex').slice(0, 16);
}

function formatSseFrame(event: ContentEvent): string {
  return `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}

export interface ContentWatcherOptions {
  rootDir: string;
  debounceMs?: number;
}

export class ContentWatcher {
  private readonly rootDir: string;
  private readonly contentDir: string;
  private readonly debounceMs: number;
  private readonly emitter = new EventEmitter();
  private readonly knownVersions = new Map<string, string>();

  private contentWatcher: fs.FSWatcher | null = null;
  private rootWatcher: fs.FSWatcher | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;
  private isReconciling = false;
  private pendingReconcile = false;
  private closed = false;

  constructor(options: ContentWatcherOptions) {
    this.rootDir = options.rootDir;
    this.contentDir = path.join(options.rootDir, 'content');
    this.debounceMs = options.debounceMs ?? 50;
    this.emitter.setMaxListeners(0);
  }

  async start(): Promise<void> {
    if (this.closed) return;
    const snapshot = await this.scanContentDir();
    for (const [slug, version] of snapshot) {
      this.knownVersions.set(slug, version);
    }
    this.attachWatchers();
  }

  onEvent(listener: (event: PieceContentEvent) => void): () => void {
    this.emitter.on('change', listener);
    return () => {
      this.emitter.off('change', listener);
    };
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;

    if (this.reconcileTimer) {
      clearTimeout(this.reconcileTimer);
      this.reconcileTimer = null;
    }

    if (this.contentWatcher) {
      this.contentWatcher.close();
      this.contentWatcher = null;
    }

    if (this.rootWatcher) {
      this.rootWatcher.close();
      this.rootWatcher = null;
    }

    this.emitter.removeAllListeners();
  }

  private attachWatchers(): void {
    if (this.closed) return;

    if (fs.existsSync(this.contentDir)) {
      this.attachContentWatcher();
    } else if (fs.existsSync(this.rootDir)) {
      this.attachRootWatcher();
    }
  }

  private attachRootWatcher(): void {
    if (this.closed || this.rootWatcher) return;
    try {
      this.rootWatcher = fs.watch(this.rootDir, { persistent: false }, (_eventType, filename) => {
        if (this.closed) return;
        if (!filename || filename === 'content') {
          if (fs.existsSync(this.contentDir)) {
            this.rootWatcher?.close();
            this.rootWatcher = null;
            this.attachContentWatcher();
            this.scheduleReconcile();
          }
        }
      });
      this.rootWatcher.on('error', () => {
        this.rootWatcher?.close();
        this.rootWatcher = null;
      });
    } catch {
      // Ignore if rootDir does not exist or cannot be watched
    }
  }

  private attachContentWatcher(): void {
    if (this.closed || this.contentWatcher) return;
    try {
      this.contentWatcher = fs.watch(
        this.contentDir,
        { recursive: true, persistent: false },
        () => {
          if (this.closed) return;
          this.scheduleReconcile();
        },
      );
      this.contentWatcher.on('error', () => {
        this.contentWatcher?.close();
        this.contentWatcher = null;
        if (!this.closed && !fs.existsSync(this.contentDir)) {
          this.attachRootWatcher();
          this.scheduleReconcile();
        }
      });
    } catch {
      // Fallback if contentDir disappeared between existsSync and watch
      if (!this.closed && fs.existsSync(this.rootDir)) {
        this.attachRootWatcher();
      }
    }
  }

  private scheduleReconcile(): void {
    if (this.closed) return;
    if (this.reconcileTimer) {
      clearTimeout(this.reconcileTimer);
    }
    this.reconcileTimer = setTimeout(() => {
      this.reconcileTimer = null;
      void this.reconcile();
    }, this.debounceMs);
    this.reconcileTimer.unref();
  }

  private async reconcile(): Promise<void> {
    if (this.closed) return;
    if (this.isReconciling) {
      this.pendingReconcile = true;
      return;
    }

    this.isReconciling = true;
    try {
      const currentSnapshot = await this.scanContentDir();
      if (this.closed) return;

      const timestamp = new Date().toISOString();

      for (const [slug, version] of currentSnapshot) {
        const previousVersion = this.knownVersions.get(slug);
        if (previousVersion === undefined) {
          this.knownVersions.set(slug, version);
          this.emitter.emit('change', {
            type: 'piece:created',
            slug,
            version,
            timestamp,
          } satisfies PieceContentEvent);
        } else if (previousVersion !== version) {
          this.knownVersions.set(slug, version);
          this.emitter.emit('change', {
            type: 'piece:updated',
            slug,
            version,
            timestamp,
          } satisfies PieceContentEvent);
        }
      }

      for (const slug of Array.from(this.knownVersions.keys())) {
        if (!currentSnapshot.has(slug)) {
          this.knownVersions.delete(slug);
          this.emitter.emit('change', {
            type: 'piece:deleted',
            slug,
            timestamp,
          } satisfies PieceContentEvent);
        }
      }
    } finally {
      this.isReconciling = false;
      if (this.pendingReconcile && !this.closed) {
        this.pendingReconcile = false;
        this.scheduleReconcile();
      }
    }
  }

  private async scanContentDir(): Promise<Map<string, string>> {
    const snapshot = new Map<string, string>();
    let entries;
    try {
      entries = await fsp.readdir(this.contentDir, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return snapshot;
      }
      throw error;
    }

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const slug = entry.name;
      const piecePath = path.join(this.contentDir, slug, 'piece.md');
      let raw: string;
      try {
        raw = await fsp.readFile(piecePath, 'utf-8');
      } catch {
        continue;
      }

      try {
        // Validate markdown/YAML before broadcasting so partial mid-write files don't break clients
        parsePieceMarkdown(raw);
        snapshot.set(slug, computeVersion(raw));
      } catch {
        // File exists on disk but is temporarily invalid mid-write; preserve known version to avoid false delete
        const previousVersion = this.knownVersions.get(slug);
        if (previousVersion !== undefined) {
          snapshot.set(slug, previousVersion);
        }
      }
    }

    return snapshot;
  }
}

export async function registerContentEvents(
  app: FastifyInstance,
  rootDir: string,
): Promise<ContentWatcher> {
  const watcher = new ContentWatcher({ rootDir });
  await watcher.start();

  const clients = new Set<ServerResponse>();
  const unsubscribe = watcher.onEvent((event) => {
    const frame = formatSseFrame(event);
    for (const client of clients) {
      if (!client.writableEnded) {
        client.write(frame);
      }
    }
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.writableEnded) {
        client.write(': keep-alive\n\n');
      }
    }
  }, 25_000);
  heartbeat.unref();

  app.get('/api/events', async (request, reply) => {
    reply.hijack();
    const res = reply.raw;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });

    const connectedEvent: ConnectedContentEvent = {
      type: 'connected',
      timestamp: new Date().toISOString(),
    };
    res.write(formatSseFrame(connectedEvent));

    clients.add(res);

    const cleanup = () => {
      clients.delete(res);
    };

    request.raw.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  });

  app.addHook('preClose', async () => {
    clearInterval(heartbeat);
    unsubscribe();
    watcher.close();
    for (const client of clients) {
      if (!client.writableEnded) {
        client.end();
      }
    }
    clients.clear();
  });

  return watcher;
}
