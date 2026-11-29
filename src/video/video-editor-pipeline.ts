import fs from 'node:fs/promises';
import path from 'node:path';
import type { Piece } from '../shared/piece.js';
import { PieceNotFoundError, PieceRepository } from '../server/piece-repository.js';
import {
  CapCutKitAssembler,
  type CapCutAssembler,
  type CapCutAssemblyManifest,
  type CapCutAssemblyResult,
} from './capcut-adapter.js';
import {
  CliHyperFramesRenderer,
  type HyperFramesRenderer,
  type HyperFramesRenderResult,
} from './hyperframes-adapter.js';
import {
  buildVideoEditPlan,
  MissingRawVideoError,
  type AspectRatio,
  type VideoEditPlan,
} from './visual-plan.js';

export interface RunVideoEditPipelineInput {
  rootDir: string;
  slug: string;
  hyperframes?: HyperFramesRenderer;
  capcut?: CapCutAssembler;
  allowUnapprovedCues?: boolean;
  aspectRatio?: AspectRatio;
  fps?: number;
}

export interface RunVideoEditPipelineResult {
  piece: Piece;
  plan: VideoEditPlan;
  renderedGraphics: HyperFramesRenderResult[];
  assembly: CapCutAssemblyResult;
}

export async function runVideoEditPipeline(
  input: RunVideoEditPipelineInput,
): Promise<RunVideoEditPipelineResult> {
  const rootDir = path.resolve(input.rootDir);
  const repository = new PieceRepository(rootDir);
  const piece = await repository.getPiece(input.slug);
  if (!piece) {
    throw new PieceNotFoundError(input.slug);
  }

  const plan = buildVideoEditPlan(piece, {
    aspectRatio: input.aspectRatio,
    fps: input.fps,
    allowUnapprovedCues: input.allowUnapprovedCues,
  });

  const pieceDir = path.join(rootDir, 'content', piece.slug);
  const mediaDir = path.join(pieceDir, 'media');
  const rawVideoPath = path.resolve(pieceDir, plan.rawVideoRelativePath);

  try {
    const stat = await fs.stat(rawVideoPath);
    if (!stat.isFile()) {
      throw new MissingRawVideoError(piece.slug, `la ruta no es un archivo regular (${rawVideoPath})`);
    }
  } catch (error) {
    if (error instanceof MissingRawVideoError) {
      throw error;
    }
    throw new MissingRawVideoError(piece.slug, `no existe el archivo en disco (${rawVideoPath})`);
  }

  const graphicsDir = path.join(mediaDir, 'graphics');
  await fs.mkdir(graphicsDir, { recursive: true });

  const hyperframes = input.hyperframes ?? new CliHyperFramesRenderer();
  const capcut = input.capcut ?? new CapCutKitAssembler();

  const renderedGraphics: HyperFramesRenderResult[] = [];
  for (const cue of plan.cues) {
    const specFilename = cue.outputFilename.replace(/\.(mp4|mov)$/, '.html');
    const specPath = path.join(graphicsDir, specFilename);
    const outputPath = path.join(graphicsDir, cue.outputFilename);

    const rendered = await hyperframes.renderCue({
      slug: piece.slug,
      cue,
      width: plan.width,
      height: plan.height,
      fps: plan.fps,
      graphicsDir,
      specPath,
      outputPath,
    });
    renderedGraphics.push(rendered);
  }

  const editedVideoRelativePath = path.posix.join('media', 'edited.mp4');
  const editedVideoPath = path.join(mediaDir, 'edited.mp4');
  const projectDir = path.join(mediaDir, 'capcut-project');
  const manifestPath = path.join(mediaDir, 'capcut-project.json');

  const manifest: CapCutAssemblyManifest = {
    schemaVersion: '1.0',
    slug: piece.slug,
    title: piece.title,
    canvas: {
      aspectRatio: plan.aspectRatio,
      width: plan.width,
      height: plan.height,
      fps: plan.fps,
    },
    rawVideoPath,
    subtitles: plan.subtitles,
    graphics: plan.cues.map((cue, idx) => {
      const rendered = renderedGraphics[idx]!;
      return {
        cueId: cue.id,
        mode: cue.mode,
        track: cue.track,
        startSec: cue.startSec,
        durationSec: cue.durationSec,
        endSec: cue.endSec,
        clipPath: rendered.outputPath,
        relativeClipPath: rendered.relativeOutputPath,
        anchor: cue.anchor,
        description: cue.description,
      };
    }),
    output: {
      projectDir,
      editedVideoPath,
      editedVideoRelativePath,
    },
  };

  await fs.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');

  const assembly = await capcut.assemble({
    slug: piece.slug,
    pieceDir,
    mediaDir,
    manifestPath,
    manifest,
  });

  const updatedPiece = await repository.updatePiece(piece.slug, {
    status: 'edited',
    media: {
      edited: assembly.editedVideoRelativePath,
    },
  });

  return {
    piece: updatedPiece,
    plan,
    renderedGraphics,
    assembly,
  };
}
