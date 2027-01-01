import { parsePgn, startingPosition } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import { describe, expect, it } from 'vitest';
import { analyzeWords } from '../src/core/book';
import { bookMovesFrom, movesToFind, solvableDiagrams } from '../src/core/guess';
import { correctDiagram, diagramFen, movesFromDiagram, setDiagramSide } from '../src/core/overlay';
import { bookToPgn } from '../src/core/pgn';
import type { Diagram, Word } from '../src/core/types';
import { bookOf, played, printedAfter } from './helpers/game';

/** An ending in which a book shows what happens with White to move, and then with Black. */
const PLACEMENT = '4k3/8/3K4/4P3/8/8/8/8';
const diagram: Diagram = { id: 'd', page: 0, box: { x0: 40, y0: 40, x1: 200, y1: 200 }, placement: PLACEMENT, sideToMove: 'w', label: null, issues: [], confidence: 1, sideFrom: 'caption' };
const here = { moveId: null, diagramId: 'd' };
const white = played('e6 Kd8 e7+ Ke8', { from: `${PLACEMENT} w - - 0 1`, prefix: 'w', diagramId: 'd' });
const black = played('Kd8 e6 Ke8 e7', { from: `${PLACEMENT} b - - 0 1`, prefix: 'b', diagramId: 'd' });
const book = bookOf([...black, ...white], [diagram]);

describe('a diagram with a line for each side', () => {
  it('has its side from the first line, or from the print', () => {
    const line = (text: string, y: number) => text.split(' ').map((word, i): Word => ({ text: word, page: 0, ink: 0.3, box: { x0: 40 + i * 40, y0: y, x1: 75 + i * 40, y1: y + 10 } }));
    const words = [...line('1.e6 Kd8 2.e7+ Ke8', 220), ...line('With Black to move it is', 250), ...line('1...Kd8 2.e6 Ke8 3.e7', 264)];
    const result = analyzeWords({ pages: [words], diagrams: [{ ...diagram, sideToMove: null, sideFrom: undefined as never }] });
    expect(result.diagrams[0]!.sideToMove).toBe('w');
    expect(result.moves.filter((m) => m.parentId === null).map((m) => m.san)).toEqual(['e6', 'Kd8']);
  });

  it('gives the line for its own side first, and asks for no other', () => {
    expect(movesFromDiagram(book, 'd').map((m) => m.san)).toEqual(['e6', 'Kd8']);
    expect(bookMovesFrom(book, here)).toHaveLength(2);
    expect(movesToFind(book, here).map((m) => m.san)).toEqual(['e6']);
    expect(solvableDiagrams(book)).toHaveLength(1);
    expect(solvableDiagrams(bookOf(black, [diagram]))).toEqual([]);
  });

  it('keeps both when the reader saves it as it is, or changes whose move it is', () => {
    for (const side of ['w', 'b'] as const) expect(correctDiagram(book, 'd', PLACEMENT, side).moves.map((m) => m.san)).toEqual(book.moves.map((m) => m.san));
  });

  it('makes two games in a file, each playable from its own position', () => {
    const names = { book: 'Book', diagram: () => 'Diagram', game: String, page: String };
    const games = [...parsePgn(bookToPgn(book, { names }))];
    expect(games).toHaveLength(2);
    for (const game of games) {
      const position = startingPosition(game.headers).unwrap();
      for (const { san } of game.moves.mainline()) {
        const move = parseSan(position, san);
        expect(move, san).toBeTruthy();
        position.play(move!);
      }
    }
  });
});

describe('the last diagram of a game', () => {
  it('has its side from the moves before it, and no other', () => {
    const moves = played('e4 e5 Nf3');
    const last = bookOf(moves, [printedAfter(moves[2]!, 'd')]);
    expect(setDiagramSide(last, 'd', 'w')).toBe(last);
    expect(diagramFen(last, 'd')).toBe(moves[2]!.fen);
  });
});
