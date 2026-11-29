import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildServer } from '../src/server/app.js';

describe('Knowledge Base HTTP API (real Fastify + tempDir)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-context-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('lists markdown documents from context/ including nested folders and returns empty list when missing', async () => {
    const server = await buildServer({ rootDir: tempDir });
    try {
      const emptyRes = await server.inject({ method: 'GET', url: '/api/context' });
      expect(emptyRes.statusCode).toBe(200);
      expect(emptyRes.json()).toEqual({ documents: [] });

      const contextDir = path.join(tempDir, 'context');
      await fs.mkdir(path.join(contextDir, 'ejemplos_aprobados'), { recursive: true });
      await fs.writeFile(
        path.join(contextDir, 'formatos.md'),
        '# Formatos de vídeo corto\n\nContenido de formatos.\n',
        'utf-8',
      );
      await fs.writeFile(
        path.join(contextDir, 'ejemplos_aprobados', 'README.md'),
        '# Ejemplos aprobados\n\nGuía de ejemplos.\n',
        'utf-8',
      );
      await fs.writeFile(
        path.join(contextDir, 'notas.txt'),
        'Archivo no markdown que no debe listarse.\n',
        'utf-8',
      );

      const listRes = await server.inject({ method: 'GET', url: '/api/context' });
      expect(listRes.statusCode).toBe(200);
      const { documents } = listRes.json();
      expect(documents).toHaveLength(2);
      expect(documents.map((d: { name: string }) => d.name)).toEqual([
        'formatos.md',
        'ejemplos_aprobados/README.md',
      ]);
      expect(documents[0]).toMatchObject({
        name: 'formatos.md',
        title: 'Formatos de vídeo corto',
      });
      expect(typeof documents[0].updated_at).toBe('string');
      expect(typeof documents[0].size).toBe('number');
    } finally {
      await server.close();
    }
  });

  it('reads individual markdown documents (root and nested) and returns 404 when missing', async () => {
    const contextDir = path.join(tempDir, 'context');
    await fs.mkdir(path.join(contextDir, 'ejemplos_aprobados'), { recursive: true });
    await fs.writeFile(
      path.join(contextDir, 'estilo_y_tono.md'),
      '# Estilo y tono\n\nCercano, riguroso y empático.\n',
      'utf-8',
    );
    await fs.writeFile(
      path.join(contextDir, 'ejemplos_aprobados', 'README.md'),
      '# Ejemplos aprobados\n\nReferencias reales de voz.\n',
      'utf-8',
    );

    const server = await buildServer({ rootDir: tempDir });
    try {
      const rootDocRes = await server.inject({
        method: 'GET',
        url: '/api/context/estilo_y_tono.md',
      });
      expect(rootDocRes.statusCode).toBe(200);
      expect(rootDocRes.json().document).toMatchObject({
        name: 'estilo_y_tono.md',
        title: 'Estilo y tono',
        content: '# Estilo y tono\n\nCercano, riguroso y empático.\n',
      });

      const nestedDocRes = await server.inject({
        method: 'GET',
        url: '/api/context/ejemplos_aprobados/README.md',
      });
      expect(nestedDocRes.statusCode).toBe(200);
      expect(nestedDocRes.json().document).toMatchObject({
        name: 'ejemplos_aprobados/README.md',
        title: 'Ejemplos aprobados',
        content: '# Ejemplos aprobados\n\nReferencias reales de voz.\n',
      });

      const encodedNestedRes = await server.inject({
        method: 'GET',
        url: '/api/context/ejemplos_aprobados%2FREADME.md',
      });
      expect(encodedNestedRes.statusCode).toBe(200);
      expect(encodedNestedRes.json().document.name).toBe('ejemplos_aprobados/README.md');

      const missingRes = await server.inject({
        method: 'GET',
        url: '/api/context/no_existe.md',
      });
      expect(missingRes.statusCode).toBe(404);
    } finally {
      await server.close();
    }
  });

  it('updates an existing document on disk via PUT and validates payload and existence', async () => {
    const contextDir = path.join(tempDir, 'context');
    await fs.mkdir(contextDir, { recursive: true });
    await fs.writeFile(
      path.join(contextDir, 'disclaimers.md'),
      '# Disclaimers iniciales\n\nTexto original.\n',
      'utf-8',
    );

    const server = await buildServer({ rootDir: tempDir });
    try {
      const updatedContent = '# Disclaimers médicos\n\nEste contenido es informativo y no sustituye una consulta.\n';
      const putRes = await server.inject({
        method: 'PUT',
        url: '/api/context/disclaimers.md',
        payload: { content: updatedContent },
      });
      expect(putRes.statusCode).toBe(200);
      expect(putRes.json().document).toMatchObject({
        name: 'disclaimers.md',
        title: 'Disclaimers médicos',
        content: updatedContent,
      });

      const onDisk = await fs.readFile(path.join(contextDir, 'disclaimers.md'), 'utf-8');
      expect(onDisk).toBe(updatedContent);

      const invalidBodyRes = await server.inject({
        method: 'PUT',
        url: '/api/context/disclaimers.md',
        payload: { content: 12345 },
      });
      expect(invalidBodyRes.statusCode).toBe(400);

      const missingPutRes = await server.inject({
        method: 'PUT',
        url: '/api/context/no_existe.md',
        payload: { content: '# Nuevo\n' },
      });
      expect(missingPutRes.statusCode).toBe(404);
    } finally {
      await server.close();
    }
  });

  it('blocks path traversal, non-markdown extensions, hidden files, and escaping symlinks on GET and PUT', async () => {
    const contextDir = path.join(tempDir, 'context');
    await fs.mkdir(contextDir, { recursive: true });
    const secretFile = path.join(tempDir, 'secret.md');
    await fs.writeFile(secretFile, '# Secreto fuera de context\n', 'utf-8');
    await fs.writeFile(path.join(contextDir, '.hidden.md'), '# Oculto\n', 'utf-8');
    await fs.writeFile(path.join(contextDir, 'config.json'), '{"a":1}', 'utf-8');
    await fs.symlink(secretFile, path.join(contextDir, 'escape.md'));

    const server = await buildServer({ rootDir: tempDir });
    try {
      const invalidUrls = [
        '/api/context/..%2Fsecret.md',
        '/api/context/sub%2F..%2F..%2Fsecret.md',
        '/api/context/..%5Csecret.md',
        '/api/context/.hidden.md',
        '/api/context/config.json',
        '/api/context/escape.md',
      ];

      for (const url of invalidUrls) {
        const getRes = await server.inject({ method: 'GET', url });
        expect(getRes.statusCode, `GET ${url}`).toBe(400);

        const putRes = await server.inject({
          method: 'PUT',
          url,
          payload: { content: '# Sobrescrito\n' },
        });
        expect(putRes.statusCode, `PUT ${url}`).toBe(400);
      }

      const secretAfter = await fs.readFile(secretFile, 'utf-8');
      expect(secretAfter).toBe('# Secreto fuera de context\n');
    } finally {
      await server.close();
    }
  });

  it('serves all starter breast-radiology Knowledge Base templates from context/', async () => {
    const server = await buildServer({ rootDir: process.cwd() });
    try {
      const listRes = await server.inject({ method: 'GET', url: '/api/context' });
      expect(listRes.statusCode).toBe(200);
      const { documents } = listRes.json();
      const names = documents.map((doc: { name: string }) => doc.name);
      expect(names).toEqual(
        expect.arrayContaining([
          'formatos.md',
          'estilo_y_tono.md',
          'fuentes_cientificas.md',
          'disclaimers.md',
          'ejemplos_aprobados/README.md',
        ]),
      );

      const sourcesRes = await server.inject({
        method: 'GET',
        url: '/api/context/fuentes_cientificas.md',
      });
      expect(sourcesRes.statusCode).toBe(200);
      const sourcesContent: string = sourcesRes.json().document.content;
      expect(sourcesContent).toContain('PubMed');
      expect(sourcesContent).toContain('RSNA');
      expect(sourcesContent).toContain('SEDIM');
      expect(sourcesContent).toContain('EUSOBI');
    } finally {
      await server.close();
    }
  });
});
