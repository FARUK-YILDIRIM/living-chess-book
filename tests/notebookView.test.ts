import { describe, expect, it } from 'vitest';
import { isEntry, keepOwnLine, markEntry, notebookToMarkdown, type Anchor, type NotebookEntry } from '../src/core/notebook';
import { countMarks, entriesByPage, hasWords, isShown } from '../src/core/notebookView';
import type { MoveNode } from '../src/core/types';
import { bookOf, played, printedAfter } from './helpers/game';

const lineAt = (y: number, x = 0) => ({ x0: x, y0: y, x1: x + 20, y1: y + 10 });
const game = played('e4 e5 Nf3 Nc6').map((move, i): MoveNode => ({ ...move, page: i < 2 ? 0 : 1, box: lineAt(100 + 40 * (i % 2)) }));
const book = bookOf(game, [{ ...printedAfter(game[2]!, 'd1'), page: 1, box: { x0: 0, y0: 110, x1: 80, y1: 135 } }]);

const anchorAt = (move: MoveNode, extra: Partial<Anchor> = {}): Anchor => ({ page: move.page, fen: move.fen, bookFen: move.fen, moveId: move.id, diagramId: move.diagramId, bookPage: move.page, label: null, ...extra });
const entry = (id: string, anchor: Anchor, extra: Partial<NotebookEntry> = {}): NotebookEntry => ({ id, kind: 'note', text: id, createdAt: 1, updatedAt: 1, anchor, ...extra });
const nowhere = (page: number): Anchor => ({ page, fen: null, bookFen: null, moveId: null, diagramId: null, bookPage: null, label: null });

describe('entriesByPage', () => {
  it('follows the book, whatever was written first', () => {
    const pages = entriesByPage(book, [entry('last', anchorAt(game[3]!)), entry('first', anchorAt(game[0]!)), entry('third', anchorAt(game[2]!)), entry('second', anchorAt(game[1]!))]);
    expect(pages.map(({ page, entries }) => [page, entries.map((e) => e.id)])).toEqual([
      [0, ['first', 'second']],
      [1, ['third', 'last']],
    ]);
  });

  it('puts a note on the whole page first, and one on some words where they stand', () => {
    const [notes] = entriesByPage(book, [entry('move', anchorAt(game[0]!)), entry('words', nowhere(0), { highlight: [lineAt(120)] }), entry('page', nowhere(0)), entry('end', nowhere(0), { highlight: [lineAt(600)] })]);
    expect(notes!.entries.map((e) => e.id)).toEqual(['page', 'move', 'words', 'end']);
  });

  it('takes a diagram for the place it is printed at', () => {
    const onDiagram = entry('diagram', anchorAt(game[2]!, { moveId: null, diagramId: 'd1' }));
    const [notes] = entriesByPage(book, [entry('after', anchorAt(game[3]!)), onDiagram]);
    expect(notes!.entries.map((e) => e.id)).toEqual(['diagram', 'after']);
  });

  it('keeps the order of writing for notes on one move', () => {
    const [notes] = entriesByPage(book, [entry('later', anchorAt(game[0]!), { createdAt: 9 }), entry('sooner', anchorAt(game[0]!), { createdAt: 2 })]);
    expect(notes!.entries.map((e) => e.id)).toEqual(['sooner', 'later']);
  });
});

describe('finding notes', () => {
  const idea = entry('a', anchorAt(game[2]!, { label: '2. Nf3' }), { text: 'Şah kanadında saldırı', mark: 'idea' });

  it('filters by page, kind and mark', () => {
    expect(isShown(idea, 'all', 5)).toBe(true);
    expect(isShown(idea, 'page', 1)).toBe(true);
    expect(isShown(idea, 'page', 0)).toBe(false);
    expect(isShown(idea, 'positions', 1)).toBe(false);
    expect(isShown(idea, 'idea', 5)).toBe(true);
    expect(isShown(idea, 'question', 5)).toBe(false);
  });

  it('finds every word, whatever its case and accents, in the note or its moves', () => {
    expect(hasWords(idea, 'saldiri SAH')).toBe(true);
    expect(hasWords(idea, 'nf3')).toBe(true);
    expect(hasWords(idea, 'saldırı vezir')).toBe(false);
    expect(hasWords(idea, 'exd4', '2. d4 exd4')).toBe(true);
  });

  it('counts marks, and passes over one it does not know', () => {
    expect(countMarks([idea, entry('b', nowhere(0), { mark: 'later' as never }), entry('c', nowhere(0))])).toEqual({ important: 0, question: 0, idea: 1 });
  });
});

describe('marks and own moves in an entry', () => {
  const kept = entry('a', nowhere(0));

  it('puts a mark on and takes it off', () => {
    const notebook = { schemaVersion: 1 as const, bookHash: 'h', entries: [kept] };
    const marked = markEntry(notebook, 'a', 'question', 5);
    expect(marked.entries[0]).toMatchObject({ mark: 'question', updatedAt: 5 });
    expect('mark' in markEntry(marked, 'a', null, 6).entries[0]!).toBe(false);
  });

  it('lets a kept line grow, but not one with words on it, or from another place', () => {
    const own = (id: string, line: string[], extra: Partial<NotebookEntry> = {}, move = game[1]!) => entry(id, anchorAt(move, { line }), { text: '', ...extra });
    const notebook = { schemaVersion: 1 as const, bookHash: 'h', entries: [own('a', ['d4'])] };
    const grown = keepOwnLine(notebook, own('b', ['d4', 'exd4'], { updatedAt: 8 }));
    expect(grown.id).toBe('a');
    expect(grown.notebook.entries).toHaveLength(1);
    expect(grown.notebook.entries[0]).toMatchObject({ id: 'a', updatedAt: 8, createdAt: 1, anchor: { line: ['d4', 'exd4'] } });
    expect(keepOwnLine(notebook, own('b', ['f4'])).notebook.entries).toHaveLength(2);
    expect(keepOwnLine(notebook, own('b', ['d4', 'exd4'], {}, game[0]!)).notebook.entries).toHaveLength(2);
    const noted = { ...notebook, entries: [own('a', ['d4'], { text: 'Mine' })] };
    expect(keepOwnLine(noted, own('b', ['d4', 'exd4'])).notebook.entries).toHaveLength(2);
  });

  it('reads an entry from before there were any, and one with a mark from a later version', () => {
    expect(isEntry(kept)).toBe(true);
    expect(isEntry({ ...kept, mark: 'later' })).toBe(true);
    expect(isEntry({ ...kept, mark: 3 })).toBe(false);
    expect(isEntry({ ...kept, anchor: { ...kept.anchor, line: ['e4'], drawn: ['Ge2e4'] } })).toBe(true);
    expect(isEntry({ ...kept, anchor: { ...kept.anchor, line: 'e4' } })).toBe(false);
    expect(isEntry({ ...kept, anchor: { ...kept.anchor, drawn: [4] } })).toBe(false);
  });

  it('writes both into the file of notes', () => {
    const words = { title: 'T', page: (n: number) => `P${n}`, savedPosition: 'S', ownMoves: 'Own', coach: 'C', marks: { important: 'I', question: 'Q', idea: 'D' }, ownLine: () => '3. d4 exd4' };
    const own = entry('x', anchorAt(game[2]!, { fen: '8/8/4k3/8/8/4K3/8/8 w - - 0 1' }), { mark: 'question' });
    expect(notebookToMarkdown([own], words)).toContain('## P2 · Own · Q\n\n3. d4 exd4\n\n');
  });
});
