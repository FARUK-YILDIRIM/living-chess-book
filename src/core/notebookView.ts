import { nodeOfEntry } from './annotatedLine';
import { MARKS, type Mark, type NotebookEntry } from './notebook';
import { fold } from './search';
import type { BookOverlay } from './types';

/** What the notebook shows: everything, one page, the saved positions, or what has one of the marks. */
export type NotebookFilter = 'all' | 'page' | 'positions' | Mark;

export interface PageNotes {
  page: number;
  entries: NotebookEntry[];
}

/**
 * Entries as notes in the margin of the book: page by page, and down each page as the reader meets what
 * they are about. A note on a page as a whole comes before those on something in it.
 */
export function entriesByPage(overlay: BookOverlay, entries: readonly NotebookEntry[]): PageNotes[] {
  const pages = new Map<number, NotebookEntry[]>();
  for (const entry of entries) pages.set(entry.anchor.page, [...(pages.get(entry.anchor.page) ?? []), entry]);

  return [...pages]
    .sort(([a], [b]) => a - b)
    .map(([page, onPage]) => {
      // Moves are kept in the order they are read, which columns side by side do not have from top to bottom.
      const moves = overlay.moves.filter((move) => move.page === page);
      const placeOf = (entry: NotebookEntry): number => {
        const found = nodeOfEntry(overlay, entry.anchor);
        const marked = entry.highlight?.[0];
        if (!marked && found) {
          const at = moves.findIndex((move) => move.id === found.node);
          if (at >= 0) return at;
          const next = moves.findIndex((move) => move.parentId === null && move.diagramId === found.node);
          if (next >= 0) return next - 0.5;
        }
        const box = marked ?? overlay.diagrams.find((diagram) => diagram.page === page && diagram.id === found?.place.diagramId)?.box;
        if (!box) return -1;
        const below = moves.findIndex((move) => move.box.y0 > box.y0);
        return below < 0 ? moves.length : below - 0.5;
      };
      const places = new Map(onPage.map((entry) => [entry, placeOf(entry)]));
      return { page, entries: onPage.sort((a, b) => places.get(a)! - places.get(b)! || a.createdAt - b.createdAt) };
    });
}

export function isShown(entry: NotebookEntry, filter: NotebookFilter, page: number): boolean {
  if (filter === 'all') return true;
  if (filter === 'page') return entry.anchor.page === page;
  if (filter === 'positions') return entry.kind === 'position';
  return entry.mark === filter;
}

/** How many entries have each mark. */
export function countMarks(entries: readonly NotebookEntry[]): Record<Mark, number> {
  const counts = Object.fromEntries(MARKS.map((mark) => [mark, 0])) as Record<Mark, number>;
  for (const { mark } of entries) if (mark && mark in counts) counts[mark] += 1;
  return counts;
}

/** Whether an entry has every word looked for, in what the reader wrote or in the moves it is about. */
export function hasWords(entry: NotebookEntry, query: string, ownLine: string | null = null): boolean {
  const text = fold([entry.text, entry.question, entry.anchor.label, ownLine].filter(Boolean).join(' '));
  return fold(query)
    .split(/\s+/)
    .every((word) => text.includes(word));
}
