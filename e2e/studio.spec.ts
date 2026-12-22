import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { test as base, expect } from '@playwright/test';
import type { FastifyInstance } from 'fastify';
import { buildServer } from '../src/server/app.js';
import { allowAllAuthVerifier } from '../src/server/auth.js';
import { InMemoryContextStore } from '../src/server/context-repository.js';
import { InMemoryMediaStorage } from '../src/server/media-storage.js';
import { InMemoryPieceStore } from '../src/server/piece-repository.js';
import { parsePieceMarkdown, serializePieceMarkdown } from '../src/shared/piece.js';

interface StudioFixture {
  app: FastifyInstance;
  baseUrl: string;
  tempDir: string;
  repository: InMemoryPieceStore;
  mediaStorage: InMemoryMediaStorage;
}

const STATIC_DIR = path.resolve(process.cwd(), 'dist', 'web');

async function seedWorkspace(): Promise<{
  repository: InMemoryPieceStore;
  contextStore: InMemoryContextStore;
}> {
  const contextStore = new InMemoryContextStore({
    'formatos.md':
      '# Formatos editoriales\n\n- **Mito vs Evidencia**: desmentir creencias frecuentes con respaldo clínico.\n- **Educativo**: explicar conceptos de radiología mamaria de forma cercana.\n',
    'estilo_y_tono.md':
      '# Estilo y tono\n\nVoz cercana, empática y basada en evidencia científica.\n',
  });

  const repository = new InMemoryPieceStore();

  await repository.createPiece({
    title: 'Mitos sobre la mamografía',
    slug: 'mitos-mamografia',
    format: 'mito_vs_realidad',
    status: 'draft',
  });
  await repository.updatePiece('mitos-mamografia', {
    script: {
      hook: '¿Crees que la mamografía duele siempre?',
      body: 'Te explico qué ocurre realmente durante la prueba.',
      cta: 'Guarda este vídeo para tu próxima revisión.',
      visual_notes: 'Plano medio bien iluminado.',
    },
  });

  await repository.createPiece({
    title: 'Guía de ecografía mamaria',
    slug: 'guia-ecografia-mamaria',
    format: 'reel_educativo',
    status: 'to_record',
  });

  await repository.createPiece({
    title: 'Densidad mamaria explicada',
    slug: 'densidad-mamaria-explicada',
    format: 'reel_educativo',
    status: 'edited',
  });

  return { repository, contextStore };
}

const test = base.extend<{ studio: StudioFixture }>({
  studio: async ({}, use) => {
    await fs.access(path.join(STATIC_DIR, 'index.html')).catch(() => {
      throw new Error(
        `No se encontró ${path.join(STATIC_DIR, 'index.html')}. Ejecuta "pnpm run build" antes de lanzar la suite E2E.`,
      );
    });

    const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-e2e-'));
    const { repository, contextStore } = await seedWorkspace();
    const mediaStorage = new InMemoryMediaStorage();
    const app = await buildServer({
      pieceStore: repository,
      contextStore,
      mediaStorage,
      authVerifier: allowAllAuthVerifier,
      docsDir: path.resolve(process.cwd(), 'docs'),
      staticDir: STATIC_DIR,
    });

    await app.listen({ host: '127.0.0.1', port: 0 });
    const address = app.server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${address.port}`;

    try {
      await use({ app, baseUrl, tempDir, repository, mediaStorage });
    } finally {
      await app.close();
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  },
});

test.describe('Breast RRSS Studio — E2E', () => {
  test('crea una pieza, la mueve entre columnas del Tablero Kanban y persiste tras recargar', async ({
    page,
    studio,
  }) => {
    await page.goto(studio.baseUrl);
    await expect(page.getByRole('heading', { name: 'Dra. Tania Valverde' })).toBeVisible();

    await page.getByRole('button', { name: '+ Nueva pieza' }).click();

    const modal = page.getByRole('dialog', { name: 'Nueva pieza' });
    await expect(modal).toBeVisible();

    const pieceTitle = 'Autoexploración mamaria en 3 pasos';
    await modal.locator('#piece-title-input').fill(pieceTitle);
    await modal.locator('#piece-format-select').selectOption('reel_educativo');
    await modal.locator('#piece-status-select').selectOption('radar');
    await modal.getByRole('button', { name: 'Crear pieza' }).click();

    await expect(modal).toBeHidden();

    const radarColumn = page.locator('.kanban-column.status-radar');
    const draftColumn = page.locator('.kanban-column.status-draft');
    const cardInRadar = radarColumn.getByRole('article', { name: `Pieza: ${pieceTitle}` });
    await expect(cardInRadar).toBeVisible();

    await cardInRadar.dragTo(draftColumn);

    const cardInDraft = draftColumn.getByRole('article', { name: `Pieza: ${pieceTitle}` });
    await expect(cardInDraft).toBeVisible();
    await expect(cardInRadar).toHaveCount(0);

    await page.reload();

    await expect(
      page
        .locator('.kanban-column.status-draft')
        .getByRole('article', { name: `Pieza: ${pieceTitle}` }),
    ).toBeVisible();
    await expect(
      page
        .locator('.kanban-column.status-radar')
        .getByRole('article', { name: `Pieza: ${pieceTitle}` }),
    ).toHaveCount(0);
  });

  test('abre una pieza, edita bloques del Guion e Indicaciones Visuales y guarda en disco', async ({
    page,
    studio,
  }) => {
    await page.goto(studio.baseUrl);

    await page.getByRole('article', { name: 'Pieza: Mitos sobre la mamografía' }).click();
    await expect(
      page.getByRole('region', { name: 'Editor de pieza: Mitos sobre la mamografía' }),
    ).toBeVisible();

    const updatedHook = '¿Sabías que la densidad mamaria se clasifica en categorías A, B, C y D?';
    const updatedBody =
      'Una mama densa tiene más tejido fibroglandular y se evalúa junto a la radióloga.';
    const updatedCta = 'Comparte este vídeo con alguien que tenga su primera mamografía.';
    const updatedNotes = 'Mantener tono sereno y pausado.';

    await page.locator('#script-hook').fill(updatedHook);
    await page.locator('#script-body').fill(updatedBody);
    await page.locator('#script-cta').fill(updatedCta);
    await page.locator('#script-visual-notes').fill(updatedNotes);

    const visualCuesCard = page
      .locator('.editor-sidebar .editor-card')
      .filter({ has: page.getByRole('heading', { name: 'Indicaciones Visuales' }) });

    await visualCuesCard.getByRole('button', { name: '+ Añadir' }).click();

    await visualCuesCard.locator('#cue-mode-cue-1').selectOption('fullscreen');
    await visualCuesCard.locator('#cue-anchor-cue-1').fill('categorías A, B, C y D');
    await expect(visualCuesCard.getByText('Enlazado al guion')).toBeVisible();

    await visualCuesCard
      .locator('#cue-desc-cue-1')
      .fill('Esquema ilustrado de las 4 categorías BI-RADS de densidad mamaria');
    await visualCuesCard.getByLabel('Indicación validada').check();

    await page.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(page.getByText('Guardado en piece.md')).toBeVisible();

    await page.getByRole('tab', { name: 'Vista de lectura' }).click();
    const readingView = page.getByRole('article', { name: 'Vista de lectura limpia del guion' });
    await expect(readingView).toContainText('¿Sabías que la densidad mamaria se clasifica en');
    await expect(readingView.locator('mark.reading-anchor')).toContainText('categorías A, B, C y D');
    await expect(readingView).toContainText(updatedBody);
    await expect(readingView).toContainText(
      'Esquema ilustrado de las 4 categorías BI-RADS de densidad mamaria',
    );

    await page.reload();
    await page.getByRole('article', { name: 'Pieza: Mitos sobre la mamografía' }).click();

    await expect(page.locator('#script-hook')).toHaveValue(updatedHook);
    await expect(page.locator('#script-body')).toHaveValue(updatedBody);
    await expect(page.locator('#script-cta')).toHaveValue(updatedCta);
    await expect(page.locator('#script-visual-notes')).toHaveValue(updatedNotes);
    await expect(page.locator('#cue-anchor-cue-1')).toHaveValue('categorías A, B, C y D');
    await expect(page.locator('#cue-desc-cue-1')).toHaveValue(
      'Esquema ilustrado de las 4 categorías BI-RADS de densidad mamaria',
    );
    await expect(page.locator('.cue-approve-toggle input[type="checkbox"]')).toBeChecked();
  });

  test('recarga en vivo vía SSE al modificar un piece.md directamente en disco', async ({
    page,
    studio,
  }) => {
    await page.goto(studio.baseUrl);

    await expect(page.locator('.live-indicator.live-connected')).toBeVisible();
    await expect(
      page
        .locator('.kanban-column.status-draft')
        .getByRole('article', { name: 'Pieza: Mitos sobre la mamografía' }),
    ).toBeVisible();

    const piecePath = path.join(studio.tempDir, 'content', 'mitos-mamografia', 'piece.md');
    const raw = await fs.readFile(piecePath, 'utf-8');
    const parsed = parsePieceMarkdown(raw);
    const updatedMarkdown = serializePieceMarkdown({
      ...parsed,
      title: 'Mitos sobre la mamografía (editado en disco)',
      status: 'to_record',
      updated_at: new Date().toISOString(),
    });
    await fs.writeFile(piecePath, updatedMarkdown, 'utf-8');

    await expect(
      page
        .locator('.kanban-column.status-to_record')
        .getByRole('article', { name: 'Pieza: Mitos sobre la mamografía (editado en disco)' }),
    ).toBeVisible();
    await expect(
      page
        .locator('.kanban-column.status-draft')
        .getByRole('article', { name: 'Pieza: Mitos sobre la mamografía' }),
    ).toHaveCount(0);
  });

  test('agenda en Calendario Editorial, sube vídeo bruto con transición a Pendiente de editar y edita la Base de Conocimiento', async ({
    page,
    studio,
  }) => {
    await page.goto(studio.baseUrl);

    await test.step('Agendar publicación en el Calendario Editorial', async () => {
      await page.getByRole('button', { name: 'Calendario Editorial' }).click();

      const sidebar = page.getByRole('complementary', { name: 'Piezas listas para agendar' });
      const schedulableCard = sidebar
        .locator('.schedulable-card')
        .filter({ hasText: 'Densidad mamaria explicada' });
      await expect(schedulableCard).toBeVisible();

      const instagramRow = schedulableCard
        .locator('.quick-schedule-row')
        .filter({ hasText: 'Instagram' });
      await instagramRow.getByRole('button', { name: 'Agendar' }).click();

      const calendarEvent = page
        .locator('.calendar-grid .calendar-event-instagram')
        .filter({ hasText: 'Densidad mamaria explicada' });
      await expect(calendarEvent).toBeVisible();

      await page.reload();
      await page.getByRole('button', { name: 'Calendario Editorial' }).click();
      await expect(
        page
          .locator('.calendar-grid .calendar-event-instagram')
          .filter({ hasText: 'Densidad mamaria explicada' }),
      ).toBeVisible();
    });

    await test.step('Subir vídeo bruto y verificar paso automático a Pendiente de editar', async () => {
      await page.getByRole('button', { name: /^Tablero/ }).click();

      const toRecordColumn = page.locator('.kanban-column.status-to_record');
      const mediaCard = toRecordColumn.getByRole('article', {
        name: 'Pieza: Guía de ecografía mamaria',
      });
      await expect(mediaCard).toBeVisible();

      await mediaCard.getByRole('button', { name: 'Vídeo' }).click();

      const mediaModal = page.getByRole('dialog', { name: 'Guía de ecografía mamaria' });
      await expect(mediaModal).toBeVisible();

      // Simula Cloudflare R2: guarda el PUT firmado y sirve el GET firmado
      await page.route('https://r2.test/**', async (route) => {
        const request = route.request();
        const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET, PUT' };
        const objectKey = decodeURIComponent(new URL(request.url()).pathname.split('/')[2] ?? '');
        if (request.method() === 'PUT') {
          studio.mediaStorage.putObject(
            objectKey,
            request.postDataBuffer() ?? Buffer.alloc(0),
            request.headers()['content-type'] ?? 'application/octet-stream',
          );
          await route.fulfill({ status: 200, headers: cors });
          return;
        }
        const stored = studio.mediaStorage.getObject(objectKey);
        await route.fulfill({ status: stored ? 200 : 404, headers: cors, contentType: stored?.contentType, body: stored?.data });
      });

      await mediaModal.locator('input[type="file"][accept="video/*"]').setInputFiles({
        name: 'toma-bruta.mp4',
        mimeType: 'video/mp4',
        buffer: Buffer.from('fake-mp4-video-stream-for-e2e'),
      });

      await expect(
        mediaModal.getByText(
          'Vídeo bruto subido a la nube (Cloudflare R2). La pieza ha pasado automáticamente a Pendiente de editar.',
        ),
      ).toBeVisible();
      await expect(mediaModal.locator('.modal-subtitle')).toContainText('Pendiente de editar');

      // Portada: se sube, se muestra y no cambia el estado
      await mediaModal.getByLabel('Archivo de portada').setInputFiles({
        name: 'portada.png',
        mimeType: 'image/png',
        buffer: Buffer.from(
          'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
          'base64',
        ),
      });
      const cover = mediaModal.getByRole('img', { name: /^Portada de/ });
      await expect(cover).toBeVisible();
      await expect
        .poll(() => cover.evaluate((img) => (img as HTMLImageElement).naturalWidth))
        .toBe(1);
      await expect(mediaModal.locator('.modal-subtitle')).toContainText('Pendiente de editar');

      await mediaModal.getByRole('button', { name: 'Cerrar panel de medios' }).click();
      await expect(mediaModal).toBeHidden();

      const toEditCard = page
        .locator('.kanban-column.status-to_edit')
        .getByRole('article', { name: 'Pieza: Guía de ecografía mamaria' });
      await expect(toEditCard).toBeVisible();
      await expect(toEditCard.getByText('Vídeo bruto')).toBeVisible();

      await page.reload();
      await expect(
        page
          .locator('.kanban-column.status-to_edit')
          .getByRole('article', { name: 'Pieza: Guía de ecografía mamaria' }),
      ).toBeVisible();
    });

    await test.step('Editar y guardar un documento en la Base de Conocimiento', async () => {
      await page.getByRole('button', { name: 'Base de Conocimiento' }).click();

      const kbSection = page.getByRole('region', { name: 'Base de Conocimiento' });
      await expect(kbSection).toBeVisible();

      await kbSection.getByRole('button', { name: /estilo_y_tono\.md/ }).click();
      await kbSection.getByRole('tab', { name: 'Editar' }).click();

      const updatedMarkdown =
        '# Estilo y tono\n\nVoz cercana, empática y rigurosa.\n\n- Validar siempre con guías EUSOBI y ACR.\n';
      await kbSection.locator('#kb-markdown-editor').fill(updatedMarkdown);

      await kbSection.getByRole('button', { name: 'Guardar cambios' }).click();
      await expect(
        kbSection.getByText('Cambios guardados correctamente en disco.'),
      ).toBeVisible();

      await kbSection.getByRole('tab', { name: 'Lectura' }).click();
      await expect(kbSection.locator('.kb-preview')).toContainText(
        'Validar siempre con guías EUSOBI y ACR.',
      );

      await page.reload();
      await page.getByRole('button', { name: 'Base de Conocimiento' }).click();
      await page
        .getByRole('region', { name: 'Base de Conocimiento' })
        .getByRole('button', { name: /estilo_y_tono\.md/ })
        .click();
      await expect(page.locator('.kb-preview')).toContainText(
        'Validar siempre con guías EUSOBI y ACR.',
      );
    });
  });
});
