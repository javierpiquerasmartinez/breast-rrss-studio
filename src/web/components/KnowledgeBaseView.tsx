import { Fragment, useEffect, useState, type ReactNode } from 'react';
import type { ContextDocument, ContextDocumentSummary } from '../../shared/context.js';
import {
  fetchContextDocument,
  fetchContextDocuments,
  saveContextDocument,
} from '../context-api.js';
import './KnowledgeBaseView.css';

type EditorMode = 'read' | 'edit';

function formatUpdatedAt(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIndex = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('`')) {
      nodes.push(<code key={keyIndex++}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('**')) {
      nodes.push(<strong key={keyIndex++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*')) {
      nodes.push(<em key={keyIndex++}>{token.slice(1, -1)}</em>);
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function MarkdownPreview({ markdown }: { markdown: string }) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let blockKey = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const currentLine = lines[i] ?? '';
        if (currentLine.trim().startsWith('```')) break;
        codeLines.push(currentLine);
        i += 1;
      }
      i += 1;
      blocks.push(
        <pre key={blockKey++}>
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      blocks.push(<hr key={blockKey++} />);
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch && headingMatch[1] && headingMatch[2]) {
      const level = headingMatch[1].length;
      const content = renderInlineMarkdown(headingMatch[2]);
      if (level === 1) blocks.push(<h1 key={blockKey++}>{content}</h1>);
      else if (level === 2) blocks.push(<h2 key={blockKey++}>{content}</h2>);
      else blocks.push(<h3 key={blockKey++}>{content}</h3>);
      i += 1;
      continue;
    }

    if (trimmed.startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const currentTrimmed = (lines[i] ?? '').trim();
        if (!currentTrimmed.startsWith('> ')) break;
        quoteLines.push(currentTrimmed.slice(2));
        i += 1;
      }
      blocks.push(
        <blockquote key={blockKey++}>
          {quoteLines.map((quoteLine, idx) => (
            <Fragment key={idx}>
              {idx > 0 && <br />}
              {renderInlineMarkdown(quoteLine)}
            </Fragment>
          ))}
        </blockquote>,
      );
      continue;
    }

    const nextLine = lines[i + 1];
    if (trimmed.startsWith('|') && nextLine !== undefined && nextLine.trim().startsWith('|')) {
      const parseCells = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = parseCells(line);
      i += 2; // skip header + separator
      const rows: string[][] = [];
      while (i < lines.length) {
        const rowLine = lines[i] ?? '';
        if (!rowLine.trim().startsWith('|')) break;
        rows.push(parseCells(rowLine));
        i += 1;
      }
      blocks.push(
        <table key={blockKey++}>
          <thead>
            <tr>
              {headers.map((header, idx) => (
                <th key={idx}>{renderInlineMarkdown(header)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rIdx) => (
              <tr key={rIdx}>
                {row.map((cell, cIdx) => (
                  <td key={cIdx}>{renderInlineMarkdown(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const currentTrimmed = (lines[i] ?? '').trim();
        if (!/^[-*]\s+/.test(currentTrimmed)) break;
        items.push(currentTrimmed.replace(/^[-*]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={blockKey++}>
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length) {
        const currentTrimmed = (lines[i] ?? '').trim();
        if (!/^\d+\.\s+/.test(currentTrimmed)) break;
        items.push(currentTrimmed.replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={blockKey++}>
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paragraphLines: string[] = [];
    while (i < lines.length) {
      const currentTrimmed = (lines[i] ?? '').trim();
      if (
        currentTrimmed === '' ||
        /^(#{1,3}\s+|[-*]\s+|\d+\.\s+|>\s+|---|```|\|)/.test(currentTrimmed)
      ) {
        break;
      }
      paragraphLines.push(currentTrimmed);
      i += 1;
    }
    blocks.push(
      <p key={blockKey++}>{renderInlineMarkdown(paragraphLines.join(' '))}</p>,
    );
  }

  return <div className="kb-preview">{blocks}</div>;
}

export function KnowledgeBaseView() {
  const [documents, setDocuments] = useState<ContextDocumentSummary[]>([]);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [activeDoc, setActiveDoc] = useState<ContextDocument | null>(null);
  const [draftContent, setDraftContent] = useState('');
  const [mode, setMode] = useState<EditorMode>('read');
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const isDirty = activeDoc !== null && draftContent !== activeDoc.content;

  useEffect(() => {
    let active = true;
    fetchContextDocuments()
      .then((loaded) => {
        if (!active) return;
        setDocuments(loaded);
        const firstDoc = loaded[0];
        if (firstDoc) {
          setSelectedName((current) => current ?? firstDoc.name);
        }
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo cargar la Base de Conocimiento.',
        );
      })
      .finally(() => {
        if (active) setIsLoadingList(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedName) {
      setActiveDoc(null);
      setDraftContent('');
      return;
    }

    let active = true;
    setIsLoadingDoc(true);
    setSaveMessage(null);

    fetchContextDocument(selectedName)
      .then((doc) => {
        if (!active) return;
        setActiveDoc(doc);
        setDraftContent(doc.content);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : 'No se pudo leer el documento.',
        );
      })
      .finally(() => {
        if (active) setIsLoadingDoc(false);
      });

    return () => {
      active = false;
    };
  }, [selectedName]);

  function handleSelectDocument(name: string) {
    if (name === selectedName) return;
    if (isDirty) {
      const confirmed = window.confirm(
        'Tienes cambios sin guardar en este documento. ¿Quieres descartarlos y abrir otro?',
      );
      if (!confirmed) return;
    }
    setSelectedName(name);
    setMode('read');
  }

  async function handleSave() {
    if (!activeDoc || !isDirty || isSaving) return;
    setIsSaving(true);
    setError(null);
    setSaveMessage(null);

    try {
      const saved = await saveContextDocument(activeDoc.name, draftContent);
      setActiveDoc(saved);
      setDraftContent(saved.content);
      setDocuments((current) =>
        current.map((item) =>
          item.name === saved.name
            ? {
                name: saved.name,
                title: saved.title,
                updated_at: saved.updated_at,
                size: saved.size,
              }
            : item,
        ),
      );
      setSaveMessage('Cambios guardados correctamente en disco.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudieron guardar los cambios.',
      );
    } finally {
      setIsSaving(false);
    }
  }

  function handleDiscard() {
    if (!activeDoc) return;
    setDraftContent(activeDoc.content);
    setSaveMessage(null);
    setError(null);
  }

  if (isLoadingList) {
    return <div className="loading-state">Cargando Base de Conocimiento…</div>;
  }

  return (
    <section className="kb-layout" aria-label="Base de Conocimiento">
      <aside className="kb-sidebar">
        <div className="kb-sidebar-header">
          <h2>Base de Conocimiento</h2>
          <p>
            Documentos maestros que guían la investigación científica y la redacción de
            cada Guion.
          </p>
        </div>

        {documents.length === 0 ? (
          <div className="kb-empty-state">
            No se encontraron documentos Markdown en <code>context/</code>.
          </div>
        ) : (
          <ul className="kb-doc-list">
            {documents.map((doc) => {
              const isSelected = doc.name === selectedName;
              return (
                <li key={doc.name}>
                  <button
                    type="button"
                    className={`kb-doc-item${isSelected ? ' is-selected' : ''}`}
                    onClick={() => handleSelectDocument(doc.name)}
                    aria-current={isSelected ? 'page' : undefined}
                  >
                    <span className="kb-doc-title-row">
                      <span className="kb-doc-title">{doc.title}</span>
                      {isSelected && isDirty && (
                        <span
                          className="kb-unsaved-dot"
                          title="Cambios sin guardar"
                          aria-label="Cambios sin guardar"
                        />
                      )}
                    </span>
                    <span className="kb-doc-path">{doc.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <div className="kb-workspace">
        {isLoadingDoc || !activeDoc ? (
          <div className="kb-empty-state">
            {isLoadingDoc
              ? 'Cargando documento…'
              : 'Selecciona un documento de la izquierda para leerlo o editarlo.'}
          </div>
        ) : (
          <>
            <header className="kb-toolbar">
              <div className="kb-doc-heading">
                <h2>{activeDoc.title}</h2>
                <div className="kb-doc-meta">
                  <code>context/{activeDoc.name}</code>
                  <span>Actualizado: {formatUpdatedAt(activeDoc.updated_at)}</span>
                  {isDirty && <span className="kb-dirty-pill">Cambios sin guardar</span>}
                </div>
              </div>

              <div className="kb-toolbar-actions">
                <div className="kb-mode-switch" role="tablist" aria-label="Modo de visualización">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'read'}
                    className={`kb-mode-btn${mode === 'read' ? ' is-active' : ''}`}
                    onClick={() => setMode('read')}
                  >
                    Lectura
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'edit'}
                    className={`kb-mode-btn${mode === 'edit' ? ' is-active' : ''}`}
                    onClick={() => setMode('edit')}
                  >
                    Editar
                  </button>
                </div>

                {isDirty && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleDiscard}
                    disabled={isSaving}
                  >
                    Descartar
                  </button>
                )}

                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void handleSave()}
                  disabled={!isDirty || isSaving}
                >
                  {isSaving ? 'Guardando…' : 'Guardar cambios'}
                </button>
              </div>
            </header>

            {error && (
              <div className="kb-status-banner is-error" role="alert">
                {error}
              </div>
            )}

            {saveMessage && !error && (
              <div className="kb-status-banner is-success" role="status">
                {saveMessage}
              </div>
            )}

            {mode === 'edit' ? (
              <div className="kb-editor-pane">
                <label className="sr-only" htmlFor="kb-markdown-editor">
                  Editor Markdown de {activeDoc.title}
                </label>
                <textarea
                  id="kb-markdown-editor"
                  className="kb-textarea"
                  value={draftContent}
                  onChange={(event) => {
                    setDraftContent(event.target.value);
                    if (saveMessage) setSaveMessage(null);
                  }}
                  onKeyDown={(event) => {
                    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
                      event.preventDefault();
                      void handleSave();
                    }
                  }}
                  spellCheck
                />
              </div>
            ) : (
              <MarkdownPreview markdown={draftContent} />
            )}
          </>
        )}
      </div>
    </section>
  );
}
