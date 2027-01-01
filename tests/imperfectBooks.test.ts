import { describe, expect, it } from 'vitest';
import { analyzeWords, type DiagramReading } from '../src/core/book';
import { colorsOfLetters } from '../src/core/captions';
import { mergeWords, parseToken } from '../src/core/tokens';
import type { Box, Word } from '../src/core/types';
import { readDrawnPage } from '../src/pdf/pageReader';
import { played } from './helpers/game';
import { createGray, drawBoard } from './helpers/syntheticBoard';

/** Lines of words under each other, with letters five points wide. */
function line(text: string, x: number, y: number, extra: Partial<Word> = {}): Word[] {
  return text.split(' ').map((word) => {
    const box = { x0: x, y0: y, x1: x + word.length * 5, y1: y + 10 };
    x = box.x1 + 4;
    return { text: word, page: 0, ink: 0.3, box, ...extra };
  });
}
const square = (x: number, y: number, size = 120): Box => ({ x0: x, y0: y, x1: x + size, y1: y + size });
const diagram = (id: string, placement: string, box: Box, extra: Partial<DiagramReading> = {}): DiagramReading => ({ id, page: 0, box, placement, sideToMove: null, label: null, issues: [], confidence: 0.95, ...extra });
const shownAfter = (move: { fen: string }) => move.fen.split(' ')[0]!;
const lineOf = (result: ReturnType<typeof analyzeWords>, id: string) => result.moves.filter((move) => move.diagramId === id).map((move) => move.san).join(' ');

describe('a game with moves missing', () => {
  const game = played('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Na5 Bc2 c5 d4 Qc7 Nbd2 cxd4 cxd4 Nc6 Nb3 a5 Be3 a4');
  const printed = diagram('d', shownAfter(game[19]!), square(40, 140));

  it('goes on from the next diagram, where the book shows where it is', () => {
    // 6.Re1 b5 is not there, and nothing after it would be right.
    const words = [...line('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 7.Bb3 d6', 40, 80), ...line('8.c3 O-O 9.h3 Na5 10.Bc2 c5', 40, 94), ...line('11.d4 Qc7 12.Nbd2 cxd4 13.cxd4 Nc6 14.Nb3 a5 15.Be3 a4', 40, 280)];
    const { moves } = analyzeWords({ pages: [words], diagrams: [printed] });
    const after = moves.filter((move) => move.box.y0 === 280);
    expect(after.map(shownAfter)).toEqual(game.slice(20).map(shownAfter));
  });

  it('is left whole when none are', () => {
    const words = [...line('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6', 40, 80), ...line('8.c3 O-O 9.h3 Na5 10.Bc2 c5', 40, 94), ...line('11.d4 Qc7 12.Nbd2 cxd4', 40, 280)];
    const { moves, diagrams } = analyzeWords({ pages: [words], diagrams: [printed] });
    expect(moves.filter((move) => move.parentId === null)).toHaveLength(1);
    expect(diagrams[0]!.afterMoveId).toBe(moves[19]!.id);
  });
});

describe('a diagram that is much like a position nearby', () => {
  it('stays as it is printed where the picture is sure', () => {
    // The same mate for each side, on two boards.
    const [white, black] = ['6k1/5ppp/8/8/8/8/5PPP/4R1K1', '4r1k1/5ppp/8/8/8/8/5PPP/6K1'];
    const sureness = Array<number>(64).fill(0.97);
    const words = [...line('1.Re8#', 40, 180), ...line('1...Re1#', 40, 340)];
    const result = analyzeWords({ pages: [words], diagrams: [diagram('w', white, square(40, 40), { sideToMove: 'w', sureness }), diagram('b', black, square(40, 200), { sideToMove: 'b', sureness })] });
    expect(result.diagrams.map((d) => d.placement)).toEqual([white, black]);
    expect([lineOf(result, 'w'), lineOf(result, 'b')]).toEqual(['Re8#', 'Re1#']);
  });
});

describe('answers without numbers', () => {
  it('each belong to the diagram above them, however many there are', () => {
    const count = 150;
    const pages: Word[][] = [];
    const diagrams: DiagramReading[] = [];
    for (let i = 0; i < count; i++) {
      const page = Math.floor(i / 4);
      const y = 30 + (i % 4) * 190;
      (pages[page] ??= []).push(...line('Qxh7+ Kxh7 Rh3+ Kg8 Rh8#', 40, y + 140, { page }));
      diagrams.push(diagram(`d${i}`, 'r1b2rk1/pp3ppp/2p5/7Q/8/4R3/PP3PPP/6K1'.replace('pp3ppp', i % 2 ? 'pp3p1p' : 'pp3p1p'), square(40, y), { page }));
    }
    const started = performance.now();
    const { moves } = analyzeWords({ pages, diagrams });
    // They once made one line through the whole book, which took minutes.
    expect(performance.now() - started).toBeLessThan(8000);
    expect(new Set(moves.map((move) => move.diagramId)).size).toBe(count);
  });
});

describe('moves of another game', () => {
  it('do not join the last one, when the diagram they start from cannot be read', () => {
    const words = [...line('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6 8.c3 O-O', 40, 20), ...line('In another game it went like this', 40, 50), ...line('7.Bd3 b6 8.Qe2 Re8', 40, 220)];
    const result = analyzeWords({ pages: [words], diagrams: [diagram('x', '8/8/8/8/8/8/8/8', square(40, 80), { issues: ['white king count is 0'], confidence: 0.3 })] });
    expect(result.moves.filter((move) => move.box.y0 === 220)).toEqual([]);
    expect(result.review.map((item) => item.targetId)).toEqual(['x']);
  });
});

describe('a comment in points', () => {
  it('does not cut a game that goes on after it', () => {
    const game = played('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O');
    const words = [
      ...line('Diagram 1', 60, 100), ...line('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6', 40, 60),
      ...line('5.O-O Be7', 40, 250), ...line('Both sides now have two plans and they are', 40, 270), ...line('1) to push the pawn on the queenside', 40, 284), ...line('2) to wait and to keep the center', 40, 298), ...line('6.Re1 b5 7.Bb3 d6 8.c3 O-O', 40, 320),
    ];
    const { moves } = analyzeWords({ pages: [words], diagrams: [diagram('d', shownAfter(game[7]!), square(40, 114), { label: 'diagram 1' })] });
    expect(moves.map((move) => move.san)).toEqual(game.map((move) => move.san));
  });
});

describe('a solution at the foot of a page', () => {
  it('finds its first move on the next one', () => {
    const boards = [0, 1, 2].map((i) => diagram(`d${i}`, `6k1/5ppp/8/8/8/8/5PPP/${['4R1K1', '3R2K1', '2R3K1'][i]}`, square(40, 40 + i * 160), { label: `exercise ${i + 1}`, sideToMove: 'w' }));
    const pages = [[], [...line('1) White mates at once with', 40, 40, { page: 1 }), ...line('1.Re8#', 40, 54, { page: 1 }), ...line('2) The same idea on another file', 40, 82, { page: 1 })], [...line('1.Rd8#', 40, 40, { page: 2 }), ...line('3) And once more', 40, 68, { page: 2 }), ...line('1.Rc8#', 40, 82, { page: 2 })]];
    const result = analyzeWords({ pages, diagrams: boards });
    expect(boards.map(({ id }) => lineOf(result, id))).toEqual(['Re8#', 'Rd8#', 'Rc8#']);
  });
});

describe('boards side by side', () => {
  it('each have the moves printed under them, though both boards would allow them', () => {
    const [left, right] = ['6k1/5ppp/8/8/8/8/5PPP/4R1K1', '6k1/5ppp/8/8/8/8/R4PPP/4R1K1'];
    const words = [...line('1.Re8#', 40, 180), ...line('1.Ra8#', 240, 180)];
    const result = analyzeWords({ pages: [words], diagrams: [diagram('l', left, square(40, 40), { sideToMove: 'w' }), diagram('r', right, square(240, 40), { sideToMove: 'w' })] });
    expect([lineOf(result, 'l'), lineOf(result, 'r')]).toEqual(['Re8#', 'Ra8#']);
  });
});

describe('a move with both squares in full', () => {
  const parts = (text: string) => mergeWords(line(text, 0, 0)).map((word) => word.text);
  it('is told from a move and the reply that ran into it', () => {
    expect(['5...Nb8d7', 'Qh4e1', '2.Ng1f3', 'e2e4', 'e7e5'].map((text) => parts(text).length)).toEqual([1, 1, 1, 1, 1]);
    expect(parts('1.e4e5')).toEqual(['1.e4', 'e5']);
    expect(parts('1.Nf3d5')).toEqual(['1.Nf3', 'd5']);
    expect(parts('12.Rd1d5')).toEqual(['12.Rd1', 'd5']);
    expect(parseToken('Nb8d7')).toMatchObject({ key: 'N', fromFile: 'b', fromRank: '8', to: 'd7', isFull: true, capture: false });
    expect(parseToken('e2e4')).toMatchObject({ key: '', fromFile: 'e', fromRank: '2', to: 'e4', isFull: true });
  });

  it('is played as such among short ones', () => {
    const { moves } = analyzeWords({ pages: [line('1.d4 d5 2.c4 e6 3.Nc3 Nf6 4.Nf3 Be7 5.Bg5 Nb8d7 6.e3 O-O', 40, 40)], diagrams: [] });
    expect(moves.map((move) => move.san).join(' ')).toBe('d4 d5 c4 e6 Nc3 Nf6 Nf3 Be7 Bg5 Nbd7 e3 O-O');
  });

  it('takes no time over signs that repeat', () => {
    const started = performance.now();
    parseToken(`e4${'ch.'.repeat(60)}a`);
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe('capitals by the boards', () => {
  it('name them when there are others than those for the colors', () => {
    expect(colorsOfLetters(['A', 'B', 'C', 'D']).size).toBe(0);
    // One stray initial does not undo a whole book.
    expect(colorsOfLetters(['W', 'B', 'W', 'W', 'B', 'W', 'B', 'T'])).toEqual(new Map([['W', 'w'], ['B', 'b']]));
  });
});

describe('a race of pawns', () => {
  it('is not taken for a board seen from the other side', () => {
    const race = '8/PP4k1/8/8/8/8/1K4pp/8';
    const { diagrams } = analyzeWords({ pages: [[]], diagrams: [diagram('d', race, square(40, 40))] });
    expect(diagrams[0]!.placement).toBe(race);
    expect(diagrams[0]!.fromBlack).toBeUndefined();
  });
});

describe('names under boards that stand close together', () => {
  it('go to the nearer board', () => {
    const scale = 200 / 72;
    const image = createGray(700, 1750);
    const tops = [40, 590, 1140];
    for (const y of tops) drawBoard(image, 100, y, 480);
    const runs = tops.map((y, i) => ({ text: `Diagram ${i + 1}`, x: 180 / scale, baseline: (y + 480 + 28) / scale, width: 50, height: 9, font: 'f' }));
    expect(readDrawnPage({ page: 0, image, runs }).boards.map((board) => board.label)).toEqual(['diagram 1', 'diagram 2', 'diagram 3']);
  });
});
