import { describe, expect, it } from 'vitest';
import { annotate, bookAnchor, carryOver, nodeAt, nodeOfEntry, ownLineText, startNode, writtenBeside } from '../src/core/annotatedLine';
import { correctMove } from '../src/core/overlay';
import type { Anchor, NotebookEntry } from '../src/core/notebook';
import { movesOf, type Trial } from '../src/core/ownLine';
import type { Diagram, MoveNode } from '../src/core/types';
import { bookOf, played, printedAfter } from './helpers/game';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const game = played('e4 e5 Nf3 Nc6');
const side = played('Bc4 Nf6', { from: game[1]!.fen, prefix: 's', parent: 'm1', isMainLine: false });
const book = bookOf([...game, ...side]);
const HERE = { moveId: 'm1', diagramId: null };

const anchorAt = (move: MoveNode, extra: Partial<Anchor> = {}): Anchor => ({ page: move.page, fen: move.fen, bookFen: move.fen, moveId: move.id, diagramId: move.diagramId, bookPage: move.page, label: null, ...extra });
const entry = (id: string, anchor: Anchor, extra: Partial<NotebookEntry> = {}): NotebookEntry => ({ id, kind: 'note', text: id, createdAt: 1, updatedAt: 1, anchor, ...extra });
/** An entry written after some moves of the reader's own. */
const tried = (id: string, move: MoveNode, sans: string) => {
  const line = sans.split(' ');
  return entry(id, anchorAt(move, { fen: movesOf(move.fen, line)!.at(-1)!.fen, line }));
};
const trial = (from: Anchor, sans: string): Trial => {
  const line = sans.split(' ');
  return { anchor: { ...from, fen: movesOf(from.bookFen!, line)!.at(-1)!.fen, line } };
};
/** The start of a game, which goes by the page its first move is on. */
const gameStart = (bookPage: number | null, page = 0): Anchor => ({ page, fen: null, bookFen: START, moveId: null, diagramId: null, bookPage, label: null });
const sansIn = (own: readonly { moves: readonly { san: string }[] }[]) => own.map(({ moves }) => moves.map((m) => m.san).join(' '));

describe('annotate', () => {
  it('puts a note after its move', () => {
    const { after, top } = annotate(book, game, HERE, [entry('mine', anchorAt(game[1]!))], []);
    expect(after.get('m1')!.notes.map((e) => e.id)).toEqual(['mine']);
    expect(top.notes).toEqual([]);
  });

  it('puts another way to play after the move it is instead of', () => {
    const { after } = annotate(book, game, HERE, [tried('mine', game[1]!, 'd4 exd4')], [trial(anchorAt(game[1]!), 'f4')]);
    expect(sansIn(after.get('m2')!.own)).toEqual(['d4 exd4', 'f4']);
    expect(after.get('m1')?.own ?? []).toEqual([]);
  });

  it('puts what goes on from the end of the book\'s line at its end', () => {
    const { after } = annotate(book, game, HERE, [], [trial(anchorAt(game[3]!), 'Bb5')]);
    expect(sansIn(after.get('m3')!.own)).toEqual(['Bb5']);
  });

  it('names what else the book plays, once each', () => {
    const again = played('Bc4', { from: game[1]!.fen, prefix: 't', parent: 'm1', isMainLine: false });
    const { after } = annotate(bookOf([...game, ...side, ...again]), game, HERE, [], []);
    expect(after.get('m2')!.others.map((m) => m.id)).toEqual(['s0']);
    // From a side line, the way back to the main one.
    const besides = annotate(book, [game[0]!, game[1]!, ...side], HERE, [], []);
    expect(besides.after.get('s0')!.others.map((m) => m.id)).toEqual(['m2']);
  });

  it('shows a line once, when what was tried has been kept', () => {
    const { after } = annotate(book, game, HERE, [tried('mine', game[1]!, 'd4 exd4')], [trial(anchorAt(game[1]!), 'd4')]);
    expect(sansIn(after.get('m2')!.own)).toEqual(['d4 exd4']);
  });

  it('leaves out the coach\'s answers, and what the book no longer has', () => {
    const gone = entry('gone', anchorAt(game[1]!, { bookFen: '8/8/4k3/8/8/4K3/8/8 w - - 0 1', fen: '8/8/4k3/8/8/4K3/8/8 w - - 0 1' }));
    const { after, top } = annotate(book, game, HERE, [entry('answer', anchorAt(game[1]!), { kind: 'coach', question: 'why' }), gone], []);
    expect(after.has('m1')).toBe(false);
    expect(top.notes).toEqual([]);
  });

  it('numbers own moves from a diagram as the book does', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 0 1';
    const diagram: Diagram = { id: 'd1', page: 0, box: { x0: 0, y0: 0, x1: 9, y1: 9 }, placement: fen.split(' ')[0]!, sideToMove: 'w', label: null, issues: [], confidence: 1 };
    const line = played('Bb5 a6', { from: fen, diagramId: 'd1', numberOffset: 13 });
    const place = { moveId: null, diagramId: 'd1' };
    const withDiagram = bookOf(line, [diagram]);
    const own = trial({ ...gameStart(0), bookFen: fen, diagramId: 'd1' }, 'Bc4');
    // Before the line has been started, nothing of it is given away.
    expect(sansIn(annotate(withDiagram, [], place, [], [own]).top.own)).toEqual(['Bc4']);
    expect(annotate(withDiagram, [], place, [], [own]).after.size).toBe(0);
    const { after } = annotate(withDiagram, line, { moveId: 'm0', diagramId: 'd1' }, [], [own]);
    expect(after.get('m0')!.own[0]!.numbered.split(' ')[5]).toBe('14');
    expect(ownLineText(withDiagram, own.anchor)).toBe('14. Bc4');
  });

  it('takes a diagram in the middle of a game for the move before it', () => {
    const withDiagram = bookOf(game, [printedAfter(game[1]!, 'd9')]);
    expect(nodeAt(withDiagram, { moveId: null, diagramId: 'd9' })).toBe('m1');
    const onDiagram = entry('mine', anchorAt(game[1]!, { moveId: null, diagramId: 'd9' }));
    expect(annotate(withDiagram, game, HERE, [onDiagram], []).after.get('m1')!.notes.map((e) => e.id)).toEqual(['mine']);
  });

  it('ties what is written to its place', () => {
    const withDiagram = bookOf(game, [{ ...printedAfter(game[1]!, 'd9'), page: 4 }]);
    expect(bookAnchor(withDiagram, HERE, 7)).toEqual({ page: 7, fen: game[1]!.fen, bookFen: game[1]!.fen, moveId: 'm1', diagramId: null, bookPage: 0, label: '1... e5' });
    expect(bookAnchor(withDiagram, { moveId: null, diagramId: 'd9' }, 7)).toMatchObject({ moveId: null, diagramId: 'd9', bookPage: 4, label: null });
    expect(bookAnchor(withDiagram, { moveId: null, diagramId: null }, 7)).toMatchObject({ fen: null, bookFen: null, bookPage: null });
    expect(bookAnchor(withDiagram, { moveId: null, diagramId: null, startOf: 'm0' }, 7)).toMatchObject({ fen: null, bookPage: 0 });
  });

  it('keeps lines from the start of one game apart from those of another', () => {
    const other = played('d4 d5', { prefix: 'q', page: 3 });
    const two = bookOf([...game, ...other]);
    const own = [trial(gameStart(3), 'c4')];
    expect(annotate(two, game, HERE, [], own).after.get('m0')?.own ?? []).toEqual([]);
    expect(sansIn(annotate(two, other, { moveId: 'q0', diagramId: null }, [], own).after.get('q0')!.own)).toEqual(['c4']);
    expect(nodeOfEntry(two, own[0]!.anchor)).toMatchObject({ node: startNode('q0'), place: { moveId: null, diagramId: null, startOf: 'q0' } });
  });

  it('keeps what is tried at the start of a game at the start', () => {
    const nowhere = { moveId: null, diagramId: null };
    expect(sansIn(annotate(book, [], nowhere, [], [trial(gameStart(null), 'd4')]).top.own)).toEqual(['d4']);
    // Kept in the notebook, it is found there again, and is not offered to be kept once more.
    const kept = entry('mine', trial(gameStart(null), 'd4').anchor);
    const { own } = annotate(book, [], nowhere, [kept], [trial(gameStart(null), 'd4')]).top;
    expect(own.map((line) => line.entry?.id)).toEqual(['mine']);
  });
});

describe('a book that has been corrected', () => {
  const tried = trial(anchorAt(game[2]!), 'd6 d4');

  it('takes tried lines along where their moves still fit', () => {
    const corrected = correctMove(book, 'm2', 'Nc3');
    const moved = carryOver(corrected, tried);
    expect(moved.anchor).toMatchObject({ bookFen: corrected.moves.find((m) => m.id === 'm2')!.fen, line: ['d6', 'd4'], label: '2. Nc3' });
    expect(sansIn(annotate(corrected, corrected.moves.filter((m) => m.isMainLine), HERE, [], [moved]).after.get('m3')!.own)).toEqual(['d6 d4']);
    // As it was, it is about a position the book does not have, and is not shown beside the new move.
    expect(annotate(corrected, corrected.moves.filter((m) => m.isMainLine), HERE, [], [tried]).after.get('m3')?.own ?? []).toEqual([]);
  });

  it('leaves a line behind whose moves cannot be played there', () => {
    const knight = trial(anchorAt(game[2]!), 'd6 Nxe5');
    const corrected = correctMove(book, 'm2', 'd3');
    expect(carryOver(corrected, knight)).toBe(knight);
    expect(carryOver(book, knight)).toBe(knight);
  });

  it('numbers own moves by the book as it stands now', () => {
    // The same position, reached from a diagram in the new analysis, whose moves count from one.
    const from = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 1';
    const diagram: Diagram = { id: 'd1', page: 0, box: { x0: 0, y0: 0, x1: 9, y1: 9 }, placement: from.split(' ')[0]!, sideToMove: 'b', label: null, issues: [], confidence: 1 };
    const line = played('Nc6 Bb5', { from: from.replace('KQkq - 1 1', 'KQkq - 0 1'), prefix: 'n', diagramId: 'd1', numberOffset: 1 });
    const again = bookOf(line, [diagram]);
    const kept = trial({ ...anchorAt(game[2]!), moveId: null, diagramId: 'd1' }, 'd6').anchor;
    expect(ownLineText(book, trial(anchorAt(game[2]!), 'd6').anchor)).toBe('2... d6');
    expect(ownLineText(again, kept)).toBe('2... d6');
  });
});

describe('writtenBeside', () => {
  it('finds a place in a PGN file for everything written, also from before own moves were kept', () => {
    const { line: _, ...older } = trial(anchorAt(game[1]!), 'd4').anchor;
    const { notes, own } = writtenBeside(book, [entry('Note', anchorAt(game[0]!)), entry('Older', older), entry('Line', trial(anchorAt(game[1]!), 'f4').anchor, { kind: 'note' }), entry('Coach', anchorAt(game[0]!), { kind: 'coach', question: 'why' })], [trial(gameStart(0), 'd4')]);
    expect(notes).toEqual(new Map([['m0', ['Note']], ['m1', ['Older']]]));
    expect(own.get('m1')).toEqual([{ start: game[1]!.fen, sans: ['f4'], notes: ['Line'] }]);
    expect(own.get(startNode('m0'))).toEqual([{ start: START, sans: ['d4'], notes: [] }]);
  });

  it('adds what was drawn to the note', () => {
    const { notes } = writtenBeside(book, [entry('Plan', anchorAt(game[0]!, { drawn: ['Ge2e4'] }))]);
    expect(notes.get('m0')).toEqual(['Plan', '[%cal Ge2e4]']);
  });
});
