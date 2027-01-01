import { describe, expect, it } from 'vitest';
import { bookMovesFrom, movesAhead, nextUnsolved, solvableDiagrams } from '../src/core/guess';
import { correctDiagram, correctMove, diagramFen, isSeenFromBlack, moveAt, movesFromDiagram, overlayFromJson, overlayToJson, setDiagramSide } from '../src/core/overlay';
import { liveDiagram } from '../src/core/pageBoard';
import { analysisFromFile, analysisToFile } from '../src/core/sharing';
import { bookOf, played, printedAfter } from './helpers/game';

const GAME = 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7';
const sansOf = (moves: { san: string }[]) => moves.map((m) => m.san);

describe('a diagram in the middle of a game', () => {
  const moves = played(GAME);
  const book = bookOf(moves, [printedAfter(moves[5]!, 'd')]);

  it('goes on with the game from the move it was printed after', () => {
    expect(sansOf(movesFromDiagram(book, 'd'))).toEqual(['Ba4']);
    expect(sansOf(bookMovesFrom(book, { moveId: null, diagramId: 'd' }))).toEqual(['Ba4']);
    expect(movesAhead(book, { moveId: null, diagramId: 'd' })).toEqual(new Set(['m6', 'm7', 'm8', 'm9']));
  });

  it('has the moves of its own line first, when the book also starts one from it', () => {
    const own = played('Bxc6 dxc6', { from: diagramFen(book, 'd')!, prefix: 's', diagramId: 'd' });
    expect(sansOf(movesFromDiagram({ ...book, moves: [...moves, ...own] }, 'd'))).toEqual(['Ba4', 'Bxc6']);
  });

  it('knows what a drawing does not show, such as that castling is still possible', () => {
    expect(diagramFen(book, 'd')).toBe(moves[5]!.fen);
    const castled = bookOf(moves, [printedAfter(moves[9]!, 'late')]);
    expect(diagramFen(castled, 'late')).toContain(' w kq - ');
  });

  it('stands at its move in the line', () => {
    expect(moveAt(book, { moveId: null, diagramId: 'd' })?.id).toBe('m5');
    expect(moveAt(book, { moveId: 'm2', diagramId: null })?.id).toBe('m2');
    expect(moveAt(book, { moveId: null, diagramId: 'gone' })).toBeNull();
  });

  it('can be solved, unless the game ends with it', () => {
    const last = printedAfter(moves[9]!, 'last');
    expect(solvableDiagrams(bookOf(moves, [printedAfter(moves[5]!, 'd'), last])).map((d) => d.id)).toEqual(['d']);
  });

  it('comes to life on the page for the moves after it, until the next one', () => {
    const two = bookOf(moves, [printedAfter(moves[3]!, 'a'), printedAfter(moves[7]!, 'b')]);
    const live = (moveId: string) => liveDiagram(two, { moveId, diagramId: null }, 0)?.id ?? null;
    expect(['m2', 'm3', 'm6', 'm7', 'm9'].map(live)).toEqual([null, 'a', 'a', 'b', 'b']);
  });

  it('is passed over on another page for one before it on this page', () => {
    const two = bookOf(moves, [printedAfter(moves[3]!, 'a'), printedAfter(moves[7]!, 'b', { page: 1 })]);
    expect(liveDiagram(two, { moveId: 'm9', diagramId: null }, 0)?.id).toBe('a');
    expect(liveDiagram(two, { moveId: 'm9', diagramId: null }, 1)?.id).toBe('b');
  });
});

describe('the side a game is printed from', () => {
  const moves = played(GAME);

  it('is that of the last diagram, and before the first that of the first', () => {
    const book = bookOf(moves, [printedAfter(moves[5]!, 'd', { fromBlack: true })]);
    expect(isSeenFromBlack(book, { moveId: 'm8', diagramId: null })).toBe(true);
    expect(isSeenFromBlack(book, { moveId: 'm1', diagramId: null })).toBe(true);
    expect(isSeenFromBlack(book, { moveId: null, diagramId: 'd' })).toBe(true);
  });

  it('is that of the diagram a line starts from', () => {
    const start = { ...printedAfter(moves[5]!, 'd', { fromBlack: true }) };
    delete start.afterMoveId;
    const line = played('Ba4 Nf6', { from: moves[5]!.fen, diagramId: 'd', prefix: 's' });
    expect(isSeenFromBlack(bookOf(line, [start]), { moveId: 's1', diagramId: 'd' })).toBe(true);
  });

  it('is White, when the book prints no diagram of it', () => {
    expect(isSeenFromBlack(bookOf(moves), { moveId: 'm1', diagramId: null })).toBe(false);
  });
});

describe('correcting a move in a game with diagrams', () => {
  const moves = played(GAME);

  it('starts the line again from the next diagram, when it no longer gets there', () => {
    const book = bookOf(moves, [printedAfter(moves[5]!, 'd')]);
    // With the bishop on c4, the move back to a4 is lost, and so is all that the diagram does not show.
    const fixed = correctMove(book, 'm4', 'Bc4');
    expect(sansOf(fixed.moves)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7']);
    const [root, next] = fixed.moves.slice(6);
    expect(root).toMatchObject({ parentId: null, diagramId: 'd' });
    expect(next).toMatchObject({ parentId: 'm6', diagramId: 'd' });
    expect(fixed.diagrams[0]).toMatchObject({ id: 'd', placement: moves[5]!.fen.split(' ')[0] });
    expect(fixed.diagrams[0]).not.toHaveProperty('afterMoveId');
  });

  it('keeps the numbers of the moves it starts again', () => {
    const fixed = correctMove(bookOf(moves, [printedAfter(moves[5]!, 'd')]), 'm4', 'Bc4');
    const root = fixed.moves.find((m) => m.id === 'm6')!;
    expect(root.fen.endsWith(' 1')).toBe(true);
    expect(root.numberOffset).toBe(3);
  });

  it('loses no more than up to the next diagram, when a move in between turns out impossible', () => {
    const book = bookOf(moves, [printedAfter(moves[7]!, 'd')]);
    const fixed = correctMove(book, 'm4', 'd4');
    expect(sansOf(fixed.moves)).toEqual(['e4', 'e5', 'Nf3', 'Nc6', 'd4', 'a6', 'O-O', 'Be7']);
    expect(fixed.review.filter((r) => r.reason === 'unresolved-move')).toHaveLength(1);
  });

  it('joins a diagram that the game leads to only now', () => {
    const line = played('Nf3 Nf6 Rg1 g6 g3 Bg7');
    const [placement] = played('Nf3 Nf6 a3 g6 g3 Bg7')[5]!.fen.split(' ');
    const { afterMoveId: _, sideFrom: __, ...alone } = printedAfter(line[5]!, 'd', { placement: placement!, sideToMove: null });
    expect(correctMove(bookOf(line, [alone]), 'm2', 'a3').diagrams[0]).toMatchObject({ afterMoveId: 'm5', sideToMove: 'w', sideFrom: 'moves' });
  });
});

describe('correcting a diagram in the middle of a game', () => {
  const moves = played(GAME);

  it('stays in the game when saved as the moves have it', () => {
    const book = bookOf(moves, [printedAfter(moves[5]!, 'd')]);
    const [placement] = moves[5]!.fen.split(' ');
    expect(correctDiagram(book, 'd', placement!, 'w').diagrams[0]).toMatchObject({ afterMoveId: 'm5', sideFrom: 'reader' });
  });

  it('leaves the game when it shows something else', () => {
    const book = bookOf(moves, [printedAfter(moves[5]!, 'd')]);
    const fixed = correctDiagram(book, 'd', '4k3/8/8/8/8/8/4P3/4K3', 'w');
    expect(fixed.diagrams[0]).not.toHaveProperty('afterMoveId');
    expect(fixed.moves).toEqual(moves);
  });

  it('joins the game once it shows a position of it', () => {
    const { afterMoveId: _, ...alone } = printedAfter(moves[5]!, 'd', { placement: '4k3/8/8/8/8/8/4P3/4K3' });
    const [placement] = moves[7]!.fen.split(' ');
    expect(correctDiagram(bookOf(moves, [alone]), 'd', placement!, 'w').diagrams[0]).toMatchObject({ afterMoveId: 'm7' });
  });
});

describe('a side to move the book does not give', () => {
  it('is set by the reader, with nothing else changed', () => {
    const lone = { id: 'd', page: 0, box: { x0: 0, y0: 0, x1: 1, y1: 1 }, placement: '4k3/8/8/8/8/8/4P3/4K3', sideToMove: null, label: null, issues: [], confidence: 0.4 };
    const review = [{ id: 'r', reason: 'low-confidence-diagram' as const, page: 0, box: lone.box, targetId: 'd' }];
    const set = setDiagramSide(bookOf([], [lone], { review }), 'd', 'b');
    expect(set.diagrams[0]).toEqual({ ...lone, sideToMove: 'b', sideFrom: 'reader' });
    expect(set.review).toEqual(review);
  });
});

describe('an analysis file with diagrams in games', () => {
  const moves = played(GAME);
  moves[2]!.nags = [1, 14];
  const book = bookOf(moves, [printedAfter(moves[5]!, 'd', { fromBlack: true })]);

  it('comes back as it was', () => {
    expect(overlayFromJson(overlayToJson(book))).toEqual(book);
    expect(analysisFromFile(analysisToFile(book), { hash: 'hash', pageCount: 9 }).overlay).toEqual(book);
  });

  it('may not carry anything but signs and names in the new fields', () => {
    const tampered = (diagram: object, move: object = {}) => () => overlayFromJson(JSON.stringify({ ...book, diagrams: [{ ...book.diagrams[0], ...diagram }], moves: [{ ...moves[0], ...move }] }));
    expect(tampered({ sideFrom: 'a chapter of a book' })).toThrow(/unexpected/i);
    expect(tampered({ fromBlack: 'a chapter of a book' })).toThrow(/unexpected/i);
    expect(tampered({ afterMoveId: 'a chapter of a book' })).toThrow(/unexpected/i);
    expect(tampered({}, { nags: ['a chapter of a book'] })).toThrow(/unexpected/i);
    expect(tampered({}, { nags: [1000] })).toThrow(/unexpected/i);
  });

  it('forgets a tie to a move that does not lead to the diagram', () => {
    const wrong = { ...book, diagrams: [{ ...book.diagrams[0]!, afterMoveId: 'm2' }] };
    expect(analysisFromFile(analysisToFile(wrong), { hash: 'hash', pageCount: 9 }).overlay.diagrams[0]).not.toHaveProperty('afterMoveId');
  });
});

describe('the next diagram to solve', () => {
  const at = (x0: number, y0: number) => ({ x0, y0, x1: x0 + 100, y1: y0 + 100 });
  const lines = ['a', 'b', 'c'].flatMap((id) => played('e4', { prefix: id, diagramId: id }));
  const diagram = (id: string, x0: number, y0: number) => ({ id, page: 0, box: at(x0, y0), placement: `4k3/8/8/8/8/8/${id === 'a' ? 'P7' : id === 'b' ? '1P6' : '2P5'}/4K3`, sideToMove: 'w' as const, label: null, issues: [], confidence: 1 });

  it('is the one beside it, though that is no lower on the page', () => {
    const book = bookOf(lines, [diagram('a', 0, 10), diagram('b', 150, 9.5), diagram('c', 0, 150)]);
    expect(nextUnsolved(book, new Set(), 0, book.diagrams[0])?.id).toBe('b');
    expect(nextUnsolved(book, new Set(), 0, book.diagrams[1])?.id).toBe('c');
  });
});
