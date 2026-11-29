import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { VisualCueMode } from '../shared/piece.js';
import type { PlannedVisualCue } from './visual-plan.js';

const execFileAsync = promisify(execFile);

export interface HyperFramesRenderRequest {
  slug: string;
  cue: PlannedVisualCue;
  width: number;
  height: number;
  fps: number;
  graphicsDir: string;
  specPath: string;
  outputPath: string;
}

export interface HyperFramesRenderResult {
  cueId: string;
  mode: VisualCueMode;
  specPath: string;
  outputPath: string;
  relativeOutputPath: string;
  durationSec: number;
}

export interface HyperFramesRenderer {
  renderCue(request: HyperFramesRenderRequest): Promise<HyperFramesRenderResult>;
}

export type ExecFileFn = (
  file: string,
  args: string[],
  options?: { cwd?: string; env?: NodeJS.ProcessEnv },
) => Promise<{ stdout: string; stderr: string }>;

export interface CliHyperFramesRendererOptions {
  command?: string;
  execFileFn?: ExecFileFn;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function generateHyperFramesCompositionHtml(request: HyperFramesRenderRequest): string {
  const { cue, width, height, fps } = request;
  const isOverlay = cue.mode === 'overlay';
  const safeAnchor = escapeHtml(cue.anchor);
  const safeDescription = escapeHtml(cue.description);
  const safeCueId = escapeHtml(cue.id);
  const modeLabel = isOverlay ? 'Superpuesto sobre cámara' : 'Pantalla completa';

  const bodyBackground = isOverlay
    ? 'transparent'
    : 'linear-gradient(160deg, #0f172a 0%, #1e293b 55%, #0f766e 100%)';

  const containerStyle = isOverlay
    ? `position: absolute; left: 64px; right: 64px; bottom: 260px; padding: 36px 42px; border-radius: 28px; background: rgba(15, 23, 42, 0.88); border: 2px solid rgba(45, 212, 191, 0.55); box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);`
    : `position: absolute; inset: 140px 72px; display: flex; flex-direction: column; justify-content: center; gap: 36px; padding: 64px; border-radius: 36px; background: rgba(15, 23, 42, 0.78); border: 2px solid rgba(94, 234, 212, 0.45); box-shadow: 0 32px 80px rgba(0, 0, 0, 0.4);`;

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=${width}, height=${height}" />
  <title>${safeCueId} — ${modeLabel}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: ${width}px;
      height: ${height}px;
      overflow: hidden;
      background: ${bodyBackground};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #f8fafc;
    }
    .canvas {
      position: relative;
      width: ${width}px;
      height: ${height}px;
    }
    .card {
      ${containerStyle}
      opacity: 0;
      transform: translateY(24px);
      transition: opacity 0.35s ease, transform 0.35s ease;
    }
    .card.visible {
      opacity: 1;
      transform: translateY(0);
    }
    .badge {
      display: inline-block;
      padding: 10px 20px;
      border-radius: 999px;
      background: rgba(20, 184, 166, 0.22);
      color: #5eead4;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: 0.04em;
      text-transform: uppercase;
      margin-bottom: 18px;
    }
    .description {
      font-size: ${isOverlay ? '44px' : '56px'};
      line-height: 1.25;
      font-weight: 700;
      color: #ffffff;
    }
    .anchor {
      margin-top: 20px;
      font-size: 28px;
      line-height: 1.35;
      color: #cbd5e1;
    }
  </style>
</head>
<body>
  <div
    class="canvas"
    data-composition-id="${safeCueId}"
    data-mode="${cue.mode}"
    data-width="${width}"
    data-height="${height}"
    data-fps="${fps}"
    data-duration="${cue.durationSec}"
  >
    <section class="card visible" id="cue-card">
      <div class="badge">${modeLabel}</div>
      <div class="description">${safeDescription}</div>
      <div class="anchor">«${safeAnchor}»</div>
    </section>
  </div>
  <script>
    window.__HYPERFRAMES_SPEC__ = ${JSON.stringify({
      slug: request.slug,
      cueId: cue.id,
      mode: cue.mode,
      anchor: cue.anchor,
      description: cue.description,
      width,
      height,
      fps,
      durationSec: cue.durationSec,
    })};
  </script>
</body>
</html>
`;
}

export class CliHyperFramesRenderer implements HyperFramesRenderer {
  private readonly command: string;
  private readonly usePnpmExec: boolean;
  private readonly execFileFn: ExecFileFn;

  constructor(options: CliHyperFramesRendererOptions = {}) {
    const explicitCommand = options.command ?? process.env['HYPERFRAMES_BIN'];
    if (explicitCommand) {
      this.command = explicitCommand;
      this.usePnpmExec = false;
    } else {
      this.command = 'pnpm';
      this.usePnpmExec = true;
    }
    this.execFileFn =
      options.execFileFn ??
      (async (file, args, execOpts) => {
        const result = await execFileAsync(file, args, execOpts);
        return {
          stdout: String(result.stdout ?? ''),
          stderr: String(result.stderr ?? ''),
        };
      });
  }

  async renderCue(request: HyperFramesRenderRequest): Promise<HyperFramesRenderResult> {
    await fs.mkdir(request.graphicsDir, { recursive: true });
    let hasExistingSpec = false;
    try {
      await fs.access(request.specPath);
      hasExistingSpec = true;
    } catch {
      hasExistingSpec = false;
    }
    if (!hasExistingSpec) {
      const html = generateHyperFramesCompositionHtml(request);
      await fs.writeFile(request.specPath, html, 'utf-8');
    }

    const format = request.cue.mode === 'overlay' ? 'mov' : 'mp4';
    const renderArgs = [
      'render',
      request.graphicsDir,
      '--composition',
      path.basename(request.specPath),
      '--format',
      format,
      '--output',
      request.outputPath,
      '--fps',
      String(request.fps),
    ];

    const args = this.usePnpmExec ? ['exec', 'hyperframes', ...renderArgs] : renderArgs;

    await this.execFileFn(this.command, args, {
      cwd: request.graphicsDir,
      env: process.env,
    });

    await fs.access(request.outputPath);

    return {
      cueId: request.cue.id,
      mode: request.cue.mode,
      specPath: request.specPath,
      outputPath: request.outputPath,
      relativeOutputPath: path.posix.join('media', 'graphics', request.cue.outputFilename),
      durationSec: request.cue.durationSec,
    };
  }
}
