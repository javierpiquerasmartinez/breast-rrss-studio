import { describe, expect, it } from 'vitest';
import { buildServer } from '../src/server/app.js';
import { allowAllAuthVerifier } from '../src/server/auth.js';
import { InMemoryContextStore } from '../src/server/context-repository.js';
import { InMemoryMediaStorage } from '../src/server/media-storage.js';
import { InMemoryPieceStore } from '../src/server/piece-repository.js';

describe('Cloud Media Presigned Flow (Seam 2)', () => {
  it('issues presigned PUT URL, completes raw upload with auto-transition to to_edit, serves presigned GET URL, and deletes from R2', async () => {
    const pieceStore = new InMemoryPieceStore();
    const contextStore = new InMemoryContextStore();
    const mediaStorage = new InMemoryMediaStorage();
    const app = await buildServer({
      pieceStore,
      contextStore,
      mediaStorage,
      authVerifier: allowAllAuthVerifier,
      docsDir: process.cwd() + '/docs',
    });

    await pieceStore.createPiece({
      slug: 'mamografia-contraste',
      title: 'Mamografía con contraste',
      format: 'reel_educativo',
      status: 'to_record',
    });

    // 1. Request presigned upload URL for raw video
    const uploadUrlRes = await app.inject({
      method: 'POST',
      url: '/api/pieces/mamografia-contraste/media/raw/upload-url',
      payload: { filename: 'toma-1.mov', contentType: 'video/quicktime' },
    });
    expect(uploadUrlRes.statusCode).toBe(200);
    const { uploadUrl, objectKey, contentType } = uploadUrlRes.json();
    expect(uploadUrl).toContain('presigned-put');
    expect(objectKey).toBe('pieces/mamografia-contraste/raw.mov');
    expect(contentType).toBe('video/quicktime');

    // Simulate direct browser upload to R2
    mediaStorage.putObject(objectKey, Buffer.from('fake-video-bytes'), contentType);

    // 2. Complete upload -> links piece.media.raw and transitions to to_edit
    const completeRes = await app.inject({
      method: 'POST',
      url: '/api/pieces/mamografia-contraste/media/raw/complete',
      payload: { objectKey },
    });
    expect(completeRes.statusCode).toBe(200);
    const updated = completeRes.json().piece;
    expect(updated.media.raw).toBe('pieces/mamografia-contraste/raw.mov');
    expect(updated.status).toBe('to_edit');

    // 3. Get private presigned playback URL
    const getUrlRes = await app.inject({
      method: 'GET',
      url: '/api/pieces/mamografia-contraste/media/raw/url',
    });
    expect(getUrlRes.statusCode).toBe(200);
    expect(getUrlRes.json().url).toContain('presigned-get');
    expect(getUrlRes.json().objectKey).toBe('pieces/mamografia-contraste/raw.mov');

    // 4. Delete media removes object from R2 and clears piece.media.raw
    const delRes = await app.inject({
      method: 'DELETE',
      url: '/api/pieces/mamografia-contraste/media/raw',
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().piece.media.raw).toBeNull();
    expect(await mediaStorage.objectExists(objectKey)).toBe(false);

    await app.close();
  });

  it('completes edited video without forcing status back to to_edit and supports thumbnail presigned URLs', async () => {
    const pieceStore = new InMemoryPieceStore();
    const contextStore = new InMemoryContextStore();
    const mediaStorage = new InMemoryMediaStorage();
    const app = await buildServer({
      pieceStore,
      contextStore,
      mediaStorage,
      authVerifier: allowAllAuthVerifier,
      docsDir: process.cwd() + '/docs',
    });

    await pieceStore.createPiece({
      slug: 'lesion-b3',
      title: 'Lesión B3',
      format: 'evergreen',
      status: 'edited',
    });

    const editedUpload = await app.inject({
      method: 'POST',
      url: '/api/pieces/lesion-b3/media/edited/upload-url',
      payload: { filename: 'edited.mp4', contentType: 'video/mp4' },
    });
    expect(editedUpload.statusCode).toBe(200);
    const { objectKey } = editedUpload.json();
    expect(objectKey).toBe('pieces/lesion-b3/edited.mp4');
    mediaStorage.putObject(objectKey, Buffer.from('edited-mp4-bytes'), 'video/mp4');

    const editedComplete = await app.inject({
      method: 'POST',
      url: '/api/pieces/lesion-b3/media/edited/complete',
      payload: { objectKey },
    });
    expect(editedComplete.statusCode).toBe(200);
    expect(editedComplete.json().piece.media.edited).toBe('pieces/lesion-b3/edited.mp4');
    expect(editedComplete.json().piece.status).toBe('edited');

    // Thumbnail upload & get URL
    const thumbUpload = await app.inject({
      method: 'POST',
      url: '/api/pieces/lesion-b3/media/thumbnail/upload-url',
      payload: { filename: 'thumbnail.png', contentType: 'image/png' },
    });
    expect(thumbUpload.statusCode).toBe(200);
    expect(thumbUpload.json().objectKey).toBe('pieces/lesion-b3/thumbnail.png');

    mediaStorage.putObject(thumbUpload.json().objectKey, Buffer.from('png-bytes'), 'image/png');
    const thumbGet = await app.inject({
      method: 'GET',
      url: '/api/pieces/lesion-b3/media/thumbnail/url',
    });
    expect(thumbGet.statusCode).toBe(200);
    expect(thumbGet.json().url).toContain('presigned-get');

    await app.close();
  });
});
