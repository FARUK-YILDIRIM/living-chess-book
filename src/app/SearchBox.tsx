import { useEffect, useMemo, useRef, useState } from 'react';
import { signsOf } from '../core/nags';
import { ownLineText } from '../core/annotatedLine';
import { moveLabel, type NotebookEntry } from '../core/notebook';
import { hasWords } from '../core/notebookView';
import { indexPage, searchBook, type PageText } from '../core/search';
import type { BookOverlay, Box, Diagram, MoveNode, Word } from '../core/types';
import { diagramName } from './diagramName';
import { Icon } from './Icon';
import { useI18n } from './I18nContext';

export interface FoundText {
  page: number;
  boxes: Box[];
}

interface SearchBoxProps {
  overlay: BookOverlay;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** Reads the words of the whole book, which are kept in memory only. */
  getWords: (signal: AbortSignal) => Promise<Word[][]>;
  onMove: (move: MoveNode) => void;
  onDiagram: (diagram: Diagram) => void;
  onText: (found: FoundText) => void;
  /** What the reader wrote is looked through as well. */
  entries: readonly NotebookEntry[];
  onNote: (entry: NotebookEntry) => void;
}

const NOTES_SHOWN = 20;

/** One line of the results, whatever it leads to. */
type Row = { key: string; go: () => void; page: number } & ({ kind: 'name'; name: string } | { kind: 'note'; name: string | null; text: string } | { kind: 'text'; before: string; match: string; after: string });

/** Finds words, moves and diagrams in the book that is open. */
export function SearchBox({ overlay, isOpen, onOpenChange, getWords, onMove, onDiagram, onText, entries, onNote }: SearchBoxProps) {
  const { t, language } = useI18n();
  const [query, setQuery] = useState('');
  const [pages, setPages] = useState<PageText[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [at, setAt] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // Read once the reader wants to search, since a long book takes a few seconds.
  useEffect(() => {
    if (!isOpen || pages) return;
    const controller = new AbortController();
    setHasFailed(false);
    getWords(controller.signal).then(
      (words) => {
        if (!controller.signal.aborted) setPages(words.map(indexPage));
      },
      () => {
        if (!controller.signal.aborted) setHasFailed(true);
      },
    );
    return () => controller.abort();
  }, [isOpen, pages, getWords]);

  useEffect(() => {
    if (!isOpen) return;
    input.current?.focus();
    input.current?.select();
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onOpenChange(false);
    };
    document.addEventListener('pointerdown', onPointer);
    return () => document.removeEventListener('pointerdown', onPointer);
  }, [isOpen, onOpenChange]);

  const result = useMemo(() => (query.trim() ? searchBook(pages ?? [], overlay, query) : null), [query, pages, overlay]);
  const notes = useMemo(() => (query.trim() ? entries.filter((entry) => hasWords(entry, query, entry.anchor.line ? ownLineText(overlay, entry.anchor) : null)) : []), [query, entries, overlay]);
  const rows = useMemo<Row[]>(() => {
    if (!result) return [];
    return [
      ...notes.slice(0, NOTES_SHOWN).map((entry): Row => ({ key: `n${entry.id}`, page: entry.anchor.page, kind: 'note', name: entry.anchor.label, text: entry.text || (ownLineText(overlay, entry.anchor) ?? ''), go: () => onNote(entry) })),
      ...result.diagrams.map((diagram): Row => ({ key: `d${diagram.id}`, page: diagram.page, kind: 'name', name: diagramName(diagram.label, t), go: () => onDiagram(diagram) })),
      ...result.moves.map((move): Row => ({ key: `m${move.id}`, page: move.page, kind: 'name', name: `${moveLabel(move)}${signsOf(move.nags)}`, go: () => onMove(move) })),
      ...result.text.map((hit, i): Row => ({ key: `t${i}`, page: hit.page, kind: 'text', before: hit.before, match: hit.match, after: hit.after, go: () => onText({ page: hit.page, boxes: hit.boxes }) })),
    ];
  }, [result, notes, overlay, onDiagram, onMove, onText, onNote, t]);
  const total = (result?.total ?? 0) + notes.length;

  const goTo = (index: number) => {
    const row = rows[(index + rows.length) % rows.length];
    if (!row) return;
    setAt((index + rows.length) % rows.length);
    row.go();
  };
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const close = () => {
    onOpenChange(false);
    button.current?.focus();
  };

  return (
    <div className="more search" ref={root}>
      <button ref={button} type="button" className="quiet search-button" aria-expanded={isOpen} aria-label={t('Search this book')} title={`${t('Search this book')} (Ctrl+F)`} onClick={() => onOpenChange(!isOpen)}>
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6" />
          <path d="M15 15l5 5" />
        </svg>
      </button>
      {isOpen && (
        <div
          className="more-list search-list"
          role="search"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              close();
            }
          }}
        >
          <input
            ref={input}
            type="search"
            value={query}
            placeholder={t('A word, a move or a diagram number')}
            title={t('A word, a move, a diagram number or something from your notes')}
            aria-label={t('Search this book')}
            spellCheck={false}
            onChange={(event) => {
              setQuery(event.target.value);
              setAt(-1);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                goTo(event.key === 'ArrowUp' || event.shiftKey ? (at < 0 ? rows.length : at) - 1 : at + 1);
              }
            }}
          />
          <p className="search-count" role="status">
            {hasFailed
              ? t('The words of this book could not be read.')
              : !pages && query.trim()
                ? t('Reading the words of the book…')
                : result
                  ? total === 0
                    ? t('Nothing found.')
                    : total > rows.length
                      ? t('{total} places, the first {count} shown', { total: total.toLocaleString(language), count: rows.length })
                      : t('{count} places', { count: total })
                  : t('Several moves in a row work too, such as 1.e4 c5 2.Nf3.')}
          </p>
          {rows.length > 0 && (
            <ul ref={list} className="search-results">
              {rows.map((row, index) => (
                <li key={row.key}>
                  <button type="button" className="quiet" aria-current={index === at ? 'true' : undefined} onClick={() => goTo(index)}>
                    <span className="position-page">{t('Page {page}', { page: row.page + 1 })}</span>
                    {row.kind === 'name' ? (
                      <span className="search-move">{row.name}</span>
                    ) : row.kind === 'note' ? (
                      <span className="search-note">
                        <Icon name="notes" size={13} /> {row.name && <strong>{row.name}</strong>} {row.text}
                      </span>
                    ) : (
                      <span className="search-text">
                        {row.before} <mark>{row.match}</mark> {row.after}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
