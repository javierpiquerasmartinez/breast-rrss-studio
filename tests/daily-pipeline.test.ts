import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  runDailyRadarPipeline,
} from '../automation/daily-radar-pipeline.js';
import {
  HeadlessCliRunner,
  type AgentCliRunRequest,
  type AgentCliRunner,
} from '../automation/headless-cli-runner.js';
import {
  HttpTelegramNotifier,
  type TelegramMessage,
  type TelegramNotifier,
} from '../automation/telegram-notifier.js';
import { InMemoryPieceStore } from '../src/server/piece-repository.js';

describe('daily radar pipeline', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-daily-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('runs the researcher CLI, detects newly added radar news pieces, and sends a Telegram summary', async () => {
    const repo = new InMemoryPieceStore();

    // Pre-existing pieces that must NOT be reported as new today
    await repo.createPiece({
      title: 'Mamografía anual desde los 40',
      format: 'noticia_cientifica',
      status: 'published',
      sources: [
        {
          title: 'USPSTF 2024',
          url: 'https://www.uspreventiveservicestaskforce.org/example',
          date: '2024-04-30',
          summary: 'Guía ya cubierta anteriormente.',
        },
      ],
    });
    await repo.createPiece({
      title: 'Termografía mamaria como cribado',
      format: 'mito_vs_realidad',
      status: 'discarded',
    });

    const receivedRequests: AgentCliRunRequest[] = [];
    const runner: AgentCliRunner = {
      async run(request) {
        receivedRequests.push(request);
        await repo.createPiece({
          title: 'Tomosíntesis digital reduce biopsias innecesarias en mama densa',
          format: 'noticia_cientifica',
          status: 'radar',
          sources: [
            {
              title: 'Radiology (RSNA) 2026: Digital Breast Tomosynthesis in Dense Breasts',
              url: 'https://pubmed.ncbi.nlm.nih.gov/40123456/',
              date: '2026-11-20',
              summary:
                'Ensayo multicéntrico (Nivel 1b) que muestra menor tasa de rellamadas sin perder sensibilidad en mujeres con densidad BI-RADS C y D.',
            },
          ],
        });
        await repo.createPiece({
          title: 'Nueva guía EUSOBI sobre resonancia mamaria abreviada',
          format: 'noticia_cientifica',
          status: 'radar',
          sources: [
            {
              title: 'EUSOBI Recommendations on Abbreviated Breast MRI 2026',
              url: 'https://www.eusobi.org/guidelines/abbreviated-mri-2026',
              date: '2026-11-18',
              summary:
                'Consenso europeo que detalla en qué perfiles de riesgo la RM abreviada aporta valor añadido frente al cribado estándar.',
            },
          ],
        });

        return {
          exitCode: 0,
          stdout: 'Created 2 radar pieces',
          stderr: '',
        };
      },
    };

    const sentMessages: TelegramMessage[] = [];
    const notifier: TelegramNotifier = {
      async sendMessage(message) {
        sentMessages.push(message);
        return { ok: true, messageId: 101 };
      },
    };

    const studioUrl = 'https://mac-mini.tailnet.ts.net:3000';
    const result = await runDailyRadarPipeline({
      rootDir: tempDir,
      pieceStore: repo,
      runner,
      notifier,
      studioUrl,
      now: new Date('2026-11-29T07:00:00Z'),
    });

    expect(receivedRequests).toHaveLength(1);
    expect(receivedRequests[0]?.cwd).toBe(tempDir);
    expect(receivedRequests[0]?.prompt).toContain('studio-researcher');
    expect(receivedRequests[0]?.prompt).toContain('radar');
    expect(receivedRequests[0]?.prompt).toContain('Tema Evergreen');
    expect(receivedRequests[0]?.prompt).toContain('Descartado');

    expect(result.date).toBe('2026-11-29');
    expect(result.isEvergreenFallback).toBe(false);
    expect(result.createdPieces).toHaveLength(2);
    expect(result.createdPieces.map((p) => p.title)).toEqual(
      expect.arrayContaining([
        'Tomosíntesis digital reduce biopsias innecesarias en mama densa',
        'Nueva guía EUSOBI sobre resonancia mamaria abreviada',
      ]),
    );

    expect(sentMessages).toHaveLength(1);
    const text = sentMessages[0]!.text;
    expect(text).toContain('2026-11-29');
    expect(text).toContain('2');
    expect(text).toContain('Tomosíntesis digital reduce biopsias innecesarias en mama densa');
    expect(text).toContain('Ensayo multicéntrico');
    expect(text).toContain('https://pubmed.ncbi.nlm.nih.gov/40123456/');
    expect(text).toContain('Nueva guía EUSOBI sobre resonancia mamaria abreviada');
    expect(text).toContain('https://www.eusobi.org/guidelines/abbreviated-mri-2026');
    expect(text).toContain(studioUrl);
  });

  it('marks evergreen fallback clearly when no scientific news are found and ignores non-radar pieces', async () => {
    const repo = new InMemoryPieceStore();

    const runner: AgentCliRunner = {
      async run() {
        await repo.createPiece({
          title: '¿Qué significa tener mamas densas en la mamografía?',
          format: 'evergreen',
          status: 'radar',
          sources: [
            {
              title: 'SEDIM — Guía informativa sobre densidad mamaria',
              url: 'https://www.sedim.es/guias/densidad-mamaria',
              date: '2025-05-01',
              summary:
                'Duda frecuente en consulta respaldada por guía clínica SEDIM/EUSOBI sobre densidad mamaria y pruebas complementarias.',
            },
          ],
        });
        // A piece created in another status should not be reported as a new Radar proposal
        await repo.createPiece({
          title: 'Borrador ajeno al radar',
          format: 'reel_educativo',
          status: 'draft',
        });

        return { exitCode: 0, stdout: 'Created 1 evergreen radar piece', stderr: '' };
      },
    };

    const sentMessages: TelegramMessage[] = [];
    const notifier: TelegramNotifier = {
      async sendMessage(message) {
        sentMessages.push(message);
        return { ok: true, messageId: 202 };
      },
    };

    const studioUrl = 'http://breast-studio.local:3000';
    const result = await runDailyRadarPipeline({
      rootDir: tempDir,
      pieceStore: repo,
      runner,
      notifier,
      studioUrl,
      now: new Date('2026-11-30T07:00:00Z'),
    });

    expect(result.isEvergreenFallback).toBe(true);
    expect(result.createdPieces).toHaveLength(1);
    expect(result.createdPieces[0]?.format).toBe('evergreen');

    expect(sentMessages).toHaveLength(1);
    const text = sentMessages[0]!.text;
    expect(text).toContain('2026-11-30');
    expect(text).toContain('Tema Evergreen');
    expect(text).toContain('¿Qué significa tener mamas densas en la mamografía?');
    expect(text).toContain('https://www.sedim.es/guias/densidad-mamaria');
    expect(text).toContain(studioUrl);
    expect(text).not.toContain('Borrador ajeno al radar');
  });

  it('sends an informative zero-new-pieces summary when the researcher creates nothing new', async () => {
    const runner: AgentCliRunner = {
      async run() {
        return { exitCode: 0, stdout: 'No new pieces created', stderr: '' };
      },
    };

    const sentMessages: TelegramMessage[] = [];
    const notifier: TelegramNotifier = {
      async sendMessage(message) {
        sentMessages.push(message);
        return { ok: true, messageId: 303 };
      },
    };

    const studioUrl = 'http://mac-mini.local:3000';
    const result = await runDailyRadarPipeline({
      rootDir: tempDir,
      pieceStore: new InMemoryPieceStore(),
      runner,
      notifier,
      studioUrl,
      now: new Date('2026-12-01T07:00:00Z'),
    });

    expect(result.createdPieces).toHaveLength(0);
    expect(result.isEvergreenFallback).toBe(false);
    expect(sentMessages).toHaveLength(1);
    expect(sentMessages[0]!.text).toContain('2026-12-01');
    expect(sentMessages[0]!.text).toContain('0');
    expect(sentMessages[0]!.text).toContain(studioUrl);
  });

  it('propagates runner failures (non-zero exit code or thrown error) without sending Telegram notifications', async () => {
    const sentMessages: TelegramMessage[] = [];
    const notifier: TelegramNotifier = {
      async sendMessage(message) {
        sentMessages.push(message);
        return { ok: true };
      },
    };

    const nonZeroRunner: AgentCliRunner = {
      async run() {
        return { exitCode: 2, stdout: '', stderr: 'CLI auth expired' };
      },
    };

    await expect(
      runDailyRadarPipeline({
        rootDir: tempDir,
        pieceStore: new InMemoryPieceStore(),
        runner: nonZeroRunner,
        notifier,
        studioUrl: 'http://localhost:3000',
        now: new Date('2026-12-02T07:00:00Z'),
      }),
    ).rejects.toThrow(/código 2.*CLI auth expired/);

    const throwingRunner: AgentCliRunner = {
      async run() {
        throw new Error('ENOENT: claude binary not found');
      },
    };

    await expect(
      runDailyRadarPipeline({
        rootDir: tempDir,
        pieceStore: new InMemoryPieceStore(),
        runner: throwingRunner,
        notifier,
        studioUrl: 'http://localhost:3000',
        now: new Date('2026-12-02T07:00:00Z'),
      }),
    ).rejects.toThrow(/ENOENT: claude binary not found/);

    expect(sentMessages).toHaveLength(0);
  });

  it('HttpTelegramNotifier posts to Telegram sendMessage API and hides bot token on errors', async () => {
    const capturedCalls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const okFetch: typeof fetch = async (input, init) => {
      capturedCalls.push({ url: String(input), init });
      return new Response(
        JSON.stringify({ ok: true, result: { message_id: 987 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    };

    const notifier = new HttpTelegramNotifier({
      botToken: '123456:SECRET_TOKEN',
      chatId: '-100999888',
      fetchFn: okFetch,
    });

    const res = await notifier.sendMessage({
      text: '<b>Hola Radar</b>',
      parseMode: 'HTML',
      disableWebPagePreview: true,
    });

    expect(res).toEqual({ ok: true, messageId: 987 });
    expect(capturedCalls).toHaveLength(1);
    expect(capturedCalls[0]?.url).toBe(
      'https://api.telegram.org/bot123456:SECRET_TOKEN/sendMessage',
    );
    const parsedBody = JSON.parse(String(capturedCalls[0]?.init?.body)) as Record<
      string,
      unknown
    >;
    expect(parsedBody).toEqual({
      chat_id: '-100999888',
      text: '<b>Hola Radar</b>',
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });

    const failFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({ ok: false, description: 'Bad Request: chat not found' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );

    const failingNotifier = new HttpTelegramNotifier({
      botToken: '123456:SECRET_TOKEN',
      chatId: 'invalid',
      fetchFn: failFetch,
    });

    await expect(
      failingNotifier.sendMessage({ text: 'test' }),
    ).rejects.toThrow(/Bad Request: chat not found/);

    try {
      await failingNotifier.sendMessage({ text: 'test' });
    } catch (error) {
      expect((error as Error).message).not.toContain('SECRET_TOKEN');
    }
  });

  it('HeadlessCliRunner invokes the configured binary with -p <prompt> in cwd', async () => {
    const runner = new HeadlessCliRunner({
      bin: process.execPath,
    });

    const res = await runner.run({
      prompt: 'process.cwd()',
      cwd: tempDir,
    });

    expect(res.exitCode).toBe(0);
    // On macOS /var or /tmp may resolve through /private; compare realpaths.
    const expectedRealPath = await fs.realpath(tempDir);
    expect(res.stdout.trim()).toBe(expectedRealPath);
  });
});
