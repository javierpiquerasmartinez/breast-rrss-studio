import { Fragment, useEffect, useId, useState, type ReactNode } from 'react';
import mermaid from 'mermaid';
import type { GuideDocument, GuideDocumentSummary } from '../../shared/guide.js';
import { fetchGuideDocument, fetchGuideDocuments } from '../guide-api.js';
import './GuideView.css';

let mermaidInitialized = false;

function ensureMermaidInitialized() {
  if (mermaidInitialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'base',
    securityLevel: 'strict',
    themeVariables: {
      background: '#ffffff',
      primaryColor: '#f7ecee',
      primaryBorderColor: '#c98996',
      primaryTextColor: '#1e242b',
      secondaryColor: '#f4f1ec',
      tertiaryColor: '#faf8f5',
      lineColor: '#6f7782',
      fontFamily: 'inherit',
    },
  });
  mermaidInitialized = true;
}

function formatUpdatedAt(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function MermaidDiagram({ chart }: { chart: string }) {
  const reactId = useId();
  const [svg, setSvg] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const diagramId = `guide-mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}-${Math.random()
      .toString(36)
      .slice(2, 8)}`;

    ensureMermaidInitialized();

    mermaid
      .render(diagramId, chart)
      .then((result) => {
        if (!active) return;
        setSvg(result.svg);
        setRenderError(null);
      })
      .catch((err) => {
        if (!active) return;
        setSvg(null);
        setRenderError(
          err instanceof Error
            ? err.message
            : 'No se pudo renderizar el diagrama Mermaid.',
        );
      });

    return () => {
      active = false;
    };
  }, [chart, reactId]);

  if (renderError) {
    return (
      <div className="guide-mermaid-card is-error" role="alert">
        <div className="guide-mermaid-error-label">
          No se pudo renderizar el diagrama ({renderError})
        </div>
        <pre>
          <code>{chart}</code>
        </pre>
      </div>
    );
  }

  if (!svg) {
    return (
      <div className="guide-mermaid-card is-loading" aria-busy="true">
        Renderizando diagrama…
      </div>
    );
  }

  return (
    <figure className="guide-mermaid-card">
      <div
        className="guide-mermaid-svg"
        dangerouslySetInnerHTML={{ __html: svg }}
      />
    </figure>
  );
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRegex = /(`[^`]+`|\[[^\]]+\]\([^)]+\)|\*\*[^*]+\*\*|\*[^*]+\*)/g;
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
    } else if (token.startsWith('[')) {
      const linkMatch = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      if (linkMatch && linkMatch[1] && linkMatch[2]) {
        const label = linkMatch[1];
        const href = linkMatch[2];
        const isExternal = /^https?:\/\//i.test(href);
        if (href.startsWith('#')) {
          nodes.push(
            <a key={keyIndex++} href={href}>
              {label}
            </a>,
          );
        } else if (isExternal) {
          nodes.push(
            <a key={keyIndex++} href={href} target="_blank" rel="noopener noreferrer">
              {label}
            </a>,
          );
        } else {
          nodes.push(
            <span key={keyIndex++} className="guide-doc-ref">
              {label} <code>{href}</code>
            </span>,
          );
        }
      } else {
        nodes.push(token);
      }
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

function GuideMarkdown({ markdown }: { markdown: string }) {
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
      const lang = trimmed.slice(3).trim().toLowerCase();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length) {
        const currentLine = lines[i] ?? '';
        if (currentLine.trim().startsWith('```')) break;
        codeLines.push(currentLine);
        i += 1;
      }
      i += 1;

      const rawCode = codeLines.join('\n');
      if (lang === 'mermaid') {
        blocks.push(<MermaidDiagram key={blockKey++} chart={rawCode} />);
      } else {
        blocks.push(
          <pre key={blockKey++}>
            <code>{rawCode}</code>
          </pre>,
        );
      }
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      blocks.push(<hr key={blockKey++} />);
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch && headingMatch[1] && headingMatch[2]) {
      const level = headingMatch[1].length;
      const headingText = headingMatch[2];
      const id = slugifyHeading(headingText);
      const content = renderInlineMarkdown(headingText);
      if (level === 1) {
        blocks.push(
          <h1 key={blockKey++} id={id}>
            {content}
          </h1>,
        );
      } else if (level === 2) {
        blocks.push(
          <h2 key={blockKey++} id={id}>
            {content}
          </h2>,
        );
      } else if (level === 3) {
        blocks.push(
          <h3 key={blockKey++} id={id}>
            {content}
          </h3>,
        );
      } else {
        blocks.push(
          <h4 key={blockKey++} id={id}>
            {content}
          </h4>,
        );
      }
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
        <div key={blockKey++} className="guide-table-wrap">
          <table>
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
          </table>
        </div>,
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
      const items: { text: string; subitems: string[] }[] = [];
      while (i < lines.length) {
        const currentLine = lines[i] ?? '';
        const currentTrimmed = currentLine.trim();
        if (/^\d+\.\s+/.test(currentTrimmed)) {
          items.push({ text: currentTrimmed.replace(/^\d+\.\s+/, ''), subitems: [] });
          i += 1;
        } else if (/^\s+[-*]\s+/.test(currentLine) && items.length > 0) {
          const lastItem = items[items.length - 1];
          if (lastItem) {
            lastItem.subitems.push(currentTrimmed.replace(/^[-*]\s+/, ''));
          }
          i += 1;
        } else {
          break;
        }
      }
      blocks.push(
        <ol key={blockKey++}>
          {items.map((item, idx) => (
            <li key={idx}>
              {renderInlineMarkdown(item.text)}
              {item.subitems.length > 0 && (
                <ul>
                  {item.subitems.map((sub, subIdx) => (
                    <li key={subIdx}>{renderInlineMarkdown(sub)}</li>
                  ))}
                </ul>
              )}
            </li>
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
        /^(#{1,4}\s+|[-*]\s+|\d+\.\s+|>\s+|---|```|\|)/.test(currentTrimmed)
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

  return <article className="guide-content">{blocks}</article>;
}

const DOC_DESCRIPTIONS: Record<string, string> = {
  'architecture.md': 'Topología Mac Mini, archivos, estados y flujo en vivo',
  'agents-and-skills.md': 'Inventario de agentes, skills, CLI e invocación',
  'creator-playbook.md': 'Recetas paso a paso para el día a día editorial',
};

export function GuideView() {
  const [documents, setDocuments] = useState<GuideDocumentSummary[]>([]);
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [activeDoc, setActiveDoc] = useState<GuideDocument | null>(null);
  const [isLoadingList, setIsLoadingList] = useState(true);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchGuideDocuments()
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
            : 'No se pudo cargar la Guía del estudio.',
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
      return;
    }

    let active = true;
    setIsLoadingDoc(true);

    fetchGuideDocument(selectedName)
      .then((doc) => {
        if (!active) return;
        setActiveDoc(doc);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'No se pudo leer el documento de la Guía.',
        );
      })
      .finally(() => {
        if (active) setIsLoadingDoc(false);
      });

    return () => {
      active = false;
    };
  }, [selectedName]);

  if (isLoadingList) {
    return <div className="loading-state">Cargando Guía del estudio…</div>;
  }

  return (
    <section className="guide-layout" aria-label="Guía del estudio">
      <aside className="guide-sidebar">
        <div className="guide-sidebar-header">
          <div className="guide-sidebar-title-row">
            <h2>Guía del estudio</h2>
            <span className="guide-readonly-pill">Solo lectura</span>
          </div>
          <p>
            Documentación viva del funcionamiento del estudio, agentes, skills y
            recetas paso a paso.
          </p>
        </div>

        {documents.length === 0 ? (
          <div className="guide-empty-state">
            No se encontraron documentos de guía en <code>docs/</code>.
          </div>
        ) : (
          <ul className="guide-doc-list">
            {documents.map((doc) => {
              const isSelected = doc.name === selectedName;
              const description = DOC_DESCRIPTIONS[doc.name];
              return (
                <li key={doc.name}>
                  <button
                    type="button"
                    className={`guide-doc-item${isSelected ? ' is-selected' : ''}`}
                    onClick={() => setSelectedName(doc.name)}
                    aria-current={isSelected ? 'page' : undefined}
                  >
                    <span className="guide-doc-title">{doc.title}</span>
                    {description && (
                      <span className="guide-doc-desc">{description}</span>
                    )}
                    <span className="guide-doc-path">docs/{doc.name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </aside>

      <div className="guide-workspace">
        {error && (
          <div className="guide-error-banner" role="alert">
            {error}
          </div>
        )}

        {isLoadingDoc || !activeDoc ? (
          <div className="guide-empty-state">
            {isLoadingDoc
              ? 'Cargando documento…'
              : 'Selecciona un documento de la izquierda para consultarlo.'}
          </div>
        ) : (
          <>
            <header className="guide-toolbar">
              <div className="guide-doc-heading">
                <h2>{activeDoc.title}</h2>
                <div className="guide-doc-meta">
                  <code>docs/{activeDoc.name}</code>
                  <span>Actualizado: {formatUpdatedAt(activeDoc.updated_at)}</span>
                  <span className="guide-readonly-pill">Documento vivo · Solo lectura</span>
                </div>
              </div>
            </header>

            <GuideMarkdown markdown={activeDoc.content} />
          </>
        )}
      </div>
    </section>
  );
}
