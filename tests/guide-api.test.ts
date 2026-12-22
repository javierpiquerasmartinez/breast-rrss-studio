import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createTestApp } from './helpers/test-server.js';

describe('Guide HTTP API (real Fastify + tempDir)', () => {
  let tempDir: string;

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'breast-rrss-guide-'));
  });

  afterEach(async () => {
    await fs.rm(tempDir, { recursive: true, force: true });
  });

  it('lists top-level markdown guide documents from docs/ in preferred order and ignores subfolders and non-markdown files', async () => {
    const { app: server } = await createTestApp({ docsDir: path.join(tempDir, 'docs') });
    try {
      const emptyRes = await server.inject({ method: 'GET', url: '/api/guide' });
      expect(emptyRes.statusCode).toBe(200);
      expect(emptyRes.json()).toEqual({ documents: [] });

      const docsDir = path.join(tempDir, 'docs');
      await fs.mkdir(path.join(docsDir, 'adr'), { recursive: true });
      await fs.mkdir(path.join(docsDir, 'agents'), { recursive: true });
      await fs.writeFile(
        path.join(docsDir, 'creator-playbook.md'),
        '# Guía práctica de la creadora\n\nRecetas paso a paso.\n',
        'utf-8',
      );
      await fs.writeFile(
        path.join(docsDir, 'architecture.md'),
        '# Arquitectura y topología\n\nVisión general.\n',
        'utf-8',
      );
      await fs.writeFile(
        path.join(docsDir, 'agents-and-skills.md'),
        '# Catálogo de agentes y skills\n\nInventario.\n',
        'utf-8',
      );
      await fs.writeFile(
        path.join(docsDir, 'adr', '0001-decision.md'),
        '# ADR interno\n',
        'utf-8',
      );
      await fs.writeFile(
        path.join(docsDir, 'agents', 'issue-tracker.md'),
        '# Interno\n',
        'utf-8',
      );
      await fs.writeFile(
        path.join(docsDir, 'notes.txt'),
        'No debe listarse.\n',
        'utf-8',
      );
      await fs.writeFile(
        path.join(docsDir, '.hidden.md'),
        '# Oculto\n',
        'utf-8',
      );

      const listRes = await server.inject({ method: 'GET', url: '/api/guide' });
      expect(listRes.statusCode).toBe(200);
      const { documents } = listRes.json();
      expect(documents).toHaveLength(3);
      expect(documents.map((doc: { name: string }) => doc.name)).toEqual([
        'architecture.md',
        'agents-and-skills.md',
        'creator-playbook.md',
      ]);
      expect(documents[0]).toMatchObject({
        name: 'architecture.md',
        title: 'Arquitectura y topología',
      });
      expect(typeof documents[0].updated_at).toBe('string');
      expect(typeof documents[0].size).toBe('number');
    } finally {
      await server.close();
    }
  });

  it('reads an individual guide document via GET /api/guide/:name and returns 404 when missing', async () => {
    const docsDir = path.join(tempDir, 'docs');
    await fs.mkdir(docsDir, { recursive: true });
    const markdown = '# Arquitectura\n\n```mermaid\nflowchart LR\n  A --> B\n```\n';
    await fs.writeFile(path.join(docsDir, 'architecture.md'), markdown, 'utf-8');

    const { app: server } = await createTestApp({ docsDir: path.join(tempDir, 'docs') });
    try {
      const res = await server.inject({
        method: 'GET',
        url: '/api/guide/architecture.md',
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().document).toMatchObject({
        name: 'architecture.md',
        title: 'Arquitectura',
        content: markdown,
      });
      expect(typeof res.json().document.updated_at).toBe('string');
      expect(typeof res.json().document.size).toBe('number');

      const missingRes = await server.inject({
        method: 'GET',
        url: '/api/guide/no-existe.md',
      });
      expect(missingRes.statusCode).toBe(404);
    } finally {
      await server.close();
    }
  });

  it('blocks path traversal, nested paths, hidden files, non-markdown extensions, escaping symlinks, and stays strictly read-only', async () => {
    const docsDir = path.join(tempDir, 'docs');
    await fs.mkdir(path.join(docsDir, 'adr'), { recursive: true });
    const secretFile = path.join(tempDir, 'secret.md');
    await fs.writeFile(secretFile, '# Secreto fuera de docs\n', 'utf-8');
    await fs.writeFile(path.join(docsDir, 'architecture.md'), '# Arquitectura\n', 'utf-8');
    await fs.writeFile(path.join(docsDir, 'adr', '0001.md'), '# ADR\n', 'utf-8');
    await fs.writeFile(path.join(docsDir, '.hidden.md'), '# Oculto\n', 'utf-8');
    await fs.writeFile(path.join(docsDir, 'config.json'), '{"a":1}', 'utf-8');
    await fs.symlink(secretFile, path.join(docsDir, 'escape.md'));

    const { app: server } = await createTestApp({ docsDir: path.join(tempDir, 'docs') });
    try {
      const invalidUrls = [
        '/api/guide/..%2Fsecret.md',
        '/api/guide/..%5Csecret.md',
        '/api/guide/adr%2F0001.md',
        '/api/guide/.hidden.md',
        '/api/guide/config.json',
        '/api/guide/escape.md',
      ];

      for (const url of invalidUrls) {
        const res = await server.inject({ method: 'GET', url });
        expect(res.statusCode, `GET ${url}`).toBe(400);
      }

      const putRes = await server.inject({
        method: 'PUT',
        url: '/api/guide/architecture.md',
        payload: { content: '# Modificado\n' },
      });
      expect(putRes.statusCode).toBe(404);

      const postRes = await server.inject({
        method: 'POST',
        url: '/api/guide',
        payload: { name: 'nuevo.md', content: '# Nuevo\n' },
      });
      expect(postRes.statusCode).toBe(404);

      const deleteRes = await server.inject({
        method: 'DELETE',
        url: '/api/guide/architecture.md',
      });
      expect(deleteRes.statusCode).toBe(404);

      const originalOnDisk = await fs.readFile(path.join(docsDir, 'architecture.md'), 'utf-8');
      expect(originalOnDisk).toBe('# Arquitectura\n');
    } finally {
      await server.close();
    }
  });

  it('serves the three real living documentation files from docs/ with Mermaid diagrams', async () => {
    const { app: server } = await createTestApp({ docsDir: path.resolve(process.cwd(), 'docs') });
    try {
      const listRes = await server.inject({ method: 'GET', url: '/api/guide' });
      expect(listRes.statusCode).toBe(200);
      const { documents } = listRes.json();
      expect(documents.map((doc: { name: string }) => doc.name)).toEqual([
        'architecture.md',
        'agents-and-skills.md',
        'creator-playbook.md',
        'migration-to-cloud.md',
      ]);

      for (const name of ['architecture.md', 'agents-and-skills.md', 'creator-playbook.md']) {
        const res = await server.inject({ method: 'GET', url: `/api/guide/${name}` });
        expect(res.statusCode, `GET /api/guide/${name}`).toBe(200);
        const content: string = res.json().document.content;
        expect(content).toContain('```mermaid');
      }
    } finally {
      await server.close();
    }
  });
});
