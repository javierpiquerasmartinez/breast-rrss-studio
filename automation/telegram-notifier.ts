import type { Piece } from '../src/shared/piece.js';

export interface TelegramMessage {
  text: string;
  parseMode?: 'HTML' | 'MarkdownV2';
  disableWebPagePreview?: boolean;
}

export interface TelegramSendResult {
  ok: boolean;
  messageId?: number;
}

export interface TelegramNotifier {
  sendMessage(message: TelegramMessage): Promise<TelegramSendResult>;
}

export interface HttpTelegramNotifierOptions {
  botToken: string;
  chatId: string;
  apiBaseUrl?: string;
  fetchFn?: typeof fetch;
}

const DEFAULT_TELEGRAM_API_BASE = 'https://api.telegram.org';

interface TelegramApiResponse {
  ok?: boolean;
  description?: string;
  result?: {
    message_id?: number;
  };
}

export class HttpTelegramNotifier implements TelegramNotifier {
  private readonly botToken: string;
  private readonly chatId: string;
  private readonly apiBaseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options: HttpTelegramNotifierOptions) {
    const botToken = options.botToken.trim();
    const chatId = options.chatId.trim();
    if (!botToken) {
      throw new Error('TELEGRAM_BOT_TOKEN es obligatorio para enviar notificaciones');
    }
    if (!chatId) {
      throw new Error('TELEGRAM_CHAT_ID es obligatorio para enviar notificaciones');
    }

    this.botToken = botToken;
    this.chatId = chatId;
    this.apiBaseUrl = (options.apiBaseUrl ?? DEFAULT_TELEGRAM_API_BASE).replace(/\/+$/, '');
    this.fetchFn = options.fetchFn ?? fetch;
  }

  async sendMessage(message: TelegramMessage): Promise<TelegramSendResult> {
    const endpoint = `${this.apiBaseUrl}/bot${this.botToken}/sendMessage`;
    const body: Record<string, unknown> = {
      chat_id: this.chatId,
      text: message.text,
      disable_web_page_preview: message.disableWebPagePreview ?? true,
    };
    if (message.parseMode) {
      body.parse_mode = message.parseMode;
    }

    const response = await this.fetchFn(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    let payload: TelegramApiResponse | null = null;
    try {
      payload = (await response.json()) as TelegramApiResponse;
    } catch {
      payload = null;
    }

    if (!response.ok || !payload?.ok) {
      const detail = payload?.description ?? `HTTP ${response.status}`;
      throw new Error(`Error al enviar notificación a Telegram: ${detail}`);
    }

    return {
      ok: true,
      messageId: payload.result?.message_id,
    };
  }
}

export function createHttpTelegramNotifier(
  options: HttpTelegramNotifierOptions,
): TelegramNotifier {
  return new HttpTelegramNotifier(options);
}

export interface DailyRadarSummaryInput {
  date: Date;
  newPieces: Piece[];
  studioUrl: string;
}

export function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function truncateRelevance(text: string, maxLength = 220): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength - 1).trimEnd()}…`;
}

export function isEvergreenFallbackSet(pieces: Piece[]): boolean {
  return pieces.length > 0 && pieces.every((piece) => piece.format === 'evergreen');
}

export function formatDailyRadarSummary(input: DailyRadarSummaryInput): string {
  const dateLabel = formatIsoDate(input.date);
  const count = input.newPieces.length;
  const evergreenOnly = isEvergreenFallbackSet(input.newPieces);

  const lines: string[] = [];
  lines.push(`<b>Breast RRSS Studio — Radar diario (${escapeHtml(dateLabel)})</b>`);

  if (count === 0) {
    lines.push('No se han añadido nuevas Piezas a Radar hoy (0 Piezas).');
    lines.push('');
    lines.push(`Abrir tablero: ${escapeHtml(input.studioUrl)}`);
    return lines.join('\n');
  }

  if (evergreenOnly) {
    const noun = count === 1 ? 'Pieza' : 'Piezas';
    lines.push(
      `Sin actualidad científica relevante hoy: ${count} ${noun} de respaldo <b>Tema Evergreen</b> en Radar.`,
    );
  } else {
    const noun = count === 1 ? 'Pieza nueva' : 'Piezas nuevas';
    const ready = count === 1 ? 'lista' : 'listas';
    lines.push(`${count} ${noun} en Radar ${ready} para revisión:`);
  }

  lines.push('');

  input.newPieces.forEach((piece, index) => {
    const isEvergreen = piece.format === 'evergreen';
    const badge = isEvergreen ? ' [Tema Evergreen]' : '';
    lines.push(`${index + 1}. <b>${escapeHtml(piece.title)}</b>${escapeHtml(badge)}`);

    const primarySource = piece.sources[0];
    const relevance = primarySource?.summary
      ? truncateRelevance(primarySource.summary)
      : 'Pendiente de revisión de relevancia clínica en el tablero.';
    lines.push(`Relevancia: ${escapeHtml(relevance)}`);

    if (primarySource) {
      const sourceDate = primarySource.date ? ` (${escapeHtml(primarySource.date)})` : '';
      lines.push(
        `Fuente: ${escapeHtml(primarySource.title)}${sourceDate} — ${escapeHtml(primarySource.url)}`,
      );
    } else {
      lines.push('Fuente: sin fuente registrada.');
    }

    lines.push('');
  });

  lines.push(`Abrir tablero web: ${escapeHtml(input.studioUrl)}`);
  return lines.join('\n');
}
