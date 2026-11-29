import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runDailyRadarPipeline } from './daily-radar-pipeline.js';
import { createHeadlessCliRunner } from './headless-cli-runner.js';
import {
  createHttpTelegramNotifier,
  type TelegramNotifier,
} from './telegram-notifier.js';

export async function loadDotEnvIfPresent(rootDir: string): Promise<void> {
  const envPath = path.join(rootDir, '.env');
  let raw: string;
  try {
    raw = await fs.readFile(envPath, 'utf-8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return;
    }
    throw error;
  }

  for (const rawLine of raw.replace(/\r\n/g, '\n').split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function createDryRunNotifier(): TelegramNotifier {
  return {
    async sendMessage(message) {
      console.log('--- [DRY RUN] Mensaje Telegram ---');
      console.log(message.text);
      console.log('----------------------------------');
      return { ok: true, messageId: 0 };
    },
  };
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const rootDir = process.env.STUDIO_ROOT_DIR
    ? path.resolve(process.env.STUDIO_ROOT_DIR)
    : process.cwd();

  await loadDotEnvIfPresent(rootDir);

  const dryRun = argv.includes('--dry-run') || process.env.DRY_RUN === '1';
  const studioUrl = (process.env.STUDIO_WEB_URL ?? 'http://localhost:3000').trim();
  const timeoutRaw = process.env.AGENT_CLI_TIMEOUT_MS;
  const timeoutMs =
    timeoutRaw && Number.isFinite(Number(timeoutRaw)) && Number(timeoutRaw) > 0
      ? Number(timeoutRaw)
      : undefined;

  const runner = createHeadlessCliRunner({
    bin: process.env.AGENT_CLI_BIN,
    defaultTimeoutMs: timeoutMs,
  });

  const notifier: TelegramNotifier = dryRun
    ? createDryRunNotifier()
    : createHttpTelegramNotifier({
        botToken: process.env.TELEGRAM_BOT_TOKEN ?? '',
        chatId: process.env.TELEGRAM_CHAT_ID ?? '',
      });

  const result = await runDailyRadarPipeline({
    rootDir,
    runner,
    notifier,
    studioUrl,
    timeoutMs,
  });

  const summaryKind = result.isEvergreenFallback ? 'evergreen' : 'news';
  console.log(
    `[daily-radar] ${result.date} completado: ${result.createdPieces.length} Pieza(s) nuevas en Radar (${summaryKind}).`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[daily-radar] Error: ${message}`);
    process.exitCode = 1;
  });
}
