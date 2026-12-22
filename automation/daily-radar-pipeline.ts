import { StudioApiClient } from '../src/cli/studio-api-client.js';
import type { PieceStore } from '../src/server/piece-repository.js';
import type { Piece } from '../src/shared/piece.js';
import type { AgentCliRunResult, AgentCliRunner } from './headless-cli-runner.js';
import {
  formatDailyRadarSummary,
  formatIsoDate,
  isEvergreenFallbackSet,
  type TelegramNotifier,
  type TelegramSendResult,
} from './telegram-notifier.js';

export interface DailyRadarPromptOptions {
  date: Date;
  existingPieces: Piece[];
}

export function buildDailyRadarPrompt(options: DailyRadarPromptOptions): string {
  const isoDate = formatIsoDate(options.date);
  const discardedCount = options.existingPieces.filter(
    (piece) => piece.status === 'discarded',
  ).length;

  return [
    `Ejecuta la investigación matutina del ${isoDate} siguiendo estrictamente la skill \`studio-researcher\` (.agents/skills/studio-researcher/SKILL.md).`,
    '',
    'Reglas obligatorias para esta ejecución automatizada:',
    '1. Carga `fuentes_cientificas.md` y `formatos.md` con `pnpm tsx src/cli/studio-pieces.ts context get <nombre>` antes de investigar.',
    `2. Ejecuta \`pnpm tsx src/cli/studio-pieces.ts list\` para revisar todo el histórico (${options.existingPieces.length} Piezas registradas, incluidas ${discardedCount} en estado Descartado como memoria negativa estricta) y evita cualquier duplicado de estudio, titular o enfoque.`,
    '3. Busca novedades científicas recientes en las fuentes permitidas (Nivel 1 y Nivel 2) y crea entre 1 y 3 Piezas nuevas.',
    '4. Si hoy no existe actualidad científica relevante en las fuentes permitidas, propone exactamente 1 Tema Evergreen (`format: "evergreen"`) basado en dudas frecuentes de pacientes y respaldado por guías vigentes (SEDIM, EUSOBI, ACR, ECIBC).',
    '5. Crea cada Pieza exclusivamente con `pnpm tsx src/cli/studio-pieces.ts create --json ...` en estado `status: "radar"`, con `sources` completos (título, URL directa, fecha y resumen breve con nivel de evidencia y relevancia para pacientes) y dejando `script` vacío. Nunca redactes Guiones ni muevas Piezas a Borrador.',
  ].join('\n');
}

export interface DailyRadarPipelineOptions {
  rootDir: string;
  runner: AgentCliRunner;
  notifier: TelegramNotifier;
  studioUrl: string;
  pieceStore?: Pick<PieceStore, 'listPieces'>;
  now?: Date;
  timeoutMs?: number;
}

export interface DailyRadarPipelineResult {
  date: string;
  createdPieces: Piece[];
  isEvergreenFallback: boolean;
  runnerResult: AgentCliRunResult;
  notificationText: string;
  notificationResult: TelegramSendResult;
}

export async function runDailyRadarPipeline(
  options: DailyRadarPipelineOptions,
): Promise<DailyRadarPipelineResult> {
  const now = options.now ?? new Date();
  const repo = options.pieceStore ?? new StudioApiClient();

  const beforePieces = await repo.listPieces();
  const existingSlugs = new Set(beforePieces.map((piece) => piece.slug));

  const prompt = buildDailyRadarPrompt({
    date: now,
    existingPieces: beforePieces,
  });

  const runnerResult = await options.runner.run({
    prompt,
    cwd: options.rootDir,
    timeoutMs: options.timeoutMs,
  });

  if (runnerResult.exitCode !== 0) {
    const stderrDetail = runnerResult.stderr.trim();
    throw new Error(
      `El runner CLI del agente investigador finalizó con código ${runnerResult.exitCode}${
        stderrDetail ? `: ${stderrDetail}` : ''
      }`,
    );
  }

  const afterPieces = await repo.listPieces();
  const createdPieces = afterPieces.filter(
    (piece) => !existingSlugs.has(piece.slug) && piece.status === 'radar',
  );

  const notificationText = formatDailyRadarSummary({
    date: now,
    newPieces: createdPieces,
    studioUrl: options.studioUrl,
  });

  const notificationResult = await options.notifier.sendMessage({
    text: notificationText,
    parseMode: 'HTML',
    disableWebPagePreview: true,
  });

  return {
    date: formatIsoDate(now),
    createdPieces,
    isEvergreenFallback: isEvergreenFallbackSet(createdPieces),
    runnerResult,
    notificationText,
    notificationResult,
  };
}
