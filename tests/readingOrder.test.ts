import { describe, expect, it } from 'vitest';
import { analyzeWords } from '../src/core/book';
import { layOut, takeBoardsOut } from '../src/core/layout';
import { findNotation } from '../src/core/notation';
import { isMisreadingOf, turnedAround, uprightness } from '../src/core/orientation';
import { fitToInk, wordsFromRuns } from '../src/pdf/textItems';
import type { Box, Word } from '../src/core/types';
import { createGray, fillRect } from './helpers/syntheticBoard';
import { played } from './helpers/game';

/** A line of words from a place on, with letters five points wide. */
function line(text: string, x: number, y: number, ink = 0.2, page = 0): Word[] {
  return text.split(' ').map((word) => {
    const box = { x0: x, y0: y, x1: x + word.length * 5, y1: y + 10 };
    x = box.x1 + 4;
    return { text: word, page, ink, box };
  });
}
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const sans = (moves: { san: string }[]) => moves.map((move) => move.san).join(' ');
const FULL = 'some words that fill a whole line of the column here';

describe('a page in two columns', () => {
  const left = Array.from({ length: 8 }, (_, i) => line('words of the left column', 40, 100 + i * 14)).flat();
  const right = Array.from({ length: 8 }, (_, i) => line('words of the right column', 300, 100 + i * 14)).flat();

  it('is read down the left one first, however the PDF stores it', () => {
    const mixed = Array.from({ length: 8 }, (_, i) => [...left.slice(i * 5, i * 5 + 5), ...right.slice(i * 5, i * 5 + 5)]).flat();
    const { words, gutter } = layOut(mixed, []);
    expect(gutter).not.toBeNull();
    expect(words.map((word) => word.text).join(' ')).toBe([...left, ...right].map((word) => word.text).join(' '));
  });

  it('knows that a diagram at the top of the right one comes after the left', () => {
    const { placeOf } = layOut([...left, ...right], [{ x0: 300, y0: 20, x1: 400, y1: 96 }]);
    expect(placeOf({ x0: 300, y0: 20, x1: 400, y1: 96 })[1]).toBe(1);
    expect(placeOf(left[0]!.box)[1]).toBe(0);
  });

  it('is not one when the columns are the moves of a table', () => {
    const table = Array.from({ length: 12 }, (_, i) => [...line(`${i + 1}. Kd${(i % 2) + 1}`, 40, 100 + i * 14), ...line(`Kd${8 - (i % 2)}`, 200, 100 + i * 14)]).flat();
    expect(layOut(table, []).gutter).toBeNull();
  });
});

describe('the words of a board', () => {
  const board: Box = { x0: 100, y0: 100, x1: 260, y1: 260 };
  const files = (letters: string) => [...letters].map((letter, i) => line(letter, 108 + i * 20, 264)[0]!);

  it('are no part of the text, and tell which way it is turned', () => {
    const inside = line('rnbqkb', 110, 120);
    const text = line('White is better', 100, 300);
    const white = takeBoardsOut([...inside, ...files('abcdefgh'), ...text], [board]);
    expect(white.outside.map((word) => word.text)).toEqual(['White', 'is', 'better']);
    expect(white.turned).toEqual([false]);
    expect(takeBoardsOut(files('hgfedcba'), [board]).turned).toEqual([true]);
    expect(takeBoardsOut(text, [board]).turned).toEqual([null]);
  });
});

describe('the end of a paragraph', () => {
  const page = (...lines: Word[][]) => analyzeWords({ pages: [lines.flat()], diagrams: [] }).moves;

  it('ends a line of moves, so that a remark does not go on with it', () => {
    const moves = page(line(FULL, 40, 80), line('1.e4 e5', 90, 100), line('2.Nf3', 90, 114), line('d4 would be the other way to open the centre at once', 40, 130), line('2...Nc6 3.Bb5', 90, 146), line(FULL, 40, 162));
    expect(sans(moves.filter((move) => move.isMainLine))).toBe('e4 e5 Nf3 Nc6 Bb5');
  });

  it('does not end one that runs on because the next move did not fit', () => {
    const long = '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Re1';
    const moves = page(line(FULL, 40, 80), line(long, 40, 100), line('b5 7.Bb3 d6 and the pieces are out', 40, 114), line(FULL, 40, 128));
    expect(sans(moves)).toBe('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6');
  });

  it('lets a book set its main line apart by giving it lines of its own', () => {
    const game = played('e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5 Nb3 Be7 O-O O-O Be3 Be6 a4 Nbd7 f4 Rc8 Kh1 exf4 Rxf4 Ne5 Nd4 Bc4', { from: START });
    const lines: Word[][] = [];
    let y = 40;
    for (let i = 0; i < game.length; i += 2) {
      lines.push(line(`${i / 2 + 1}.${game[i]!.san}`, 120, (y += 14)), line(game[i + 1]!.san, 220, y));
      // A longer line in the remarks, which goes on from the same move.
      if (i === 8) lines.push(line('The other way is 5...g6 6.Be3 Bg7 7.f3 O-O 8.Qd2 Nc6 9.Bc4 Bd7 10.h4 Rc8', 40, (y += 14)), line('11.Bb3 Ne5 12.O-O-O Nc4 13.Bxc4 Rxc4 with chances for both sides', 40, (y += 14)));
    }
    const { moves } = analyzeWords({ pages: [lines.flat()], diagrams: [] });
    expect(sans(moves.filter((move) => move.isMainLine))).toBe(sans(game));
    expect(moves.some((move) => !move.isMainLine && move.san === 'g6')).toBe(true);
  });
});

describe('diagrams side by side', () => {
  const place = (x: number, y: number): Box => ({ x0: x, y0: y, x1: x + 100, y1: y + 100 });
  const PAWNS = ['P7', '1P6', '2P5', '3P4'];
  const diagram = (i: number, x: number, y: number, label: string | null) => ({ id: `d${i}`, page: 0, box: place(x, y), placement: `4k3/8/8/8/8/8/${PAWNS[i]}/4K3`, sideToMove: null, label, issues: [], confidence: 1 });

  it('are kept in the order of their numbers, across or down', () => {
    const down = [diagram(0, 40, 40, 'diagram 1'), diagram(1, 200, 41, 'diagram 3'), diagram(2, 40, 200, 'diagram 2'), diagram(3, 200, 200, 'diagram 4')];
    expect(analyzeWords({ pages: [[]], diagrams: down }).diagrams.map((d) => d.label)).toEqual(['diagram 1', 'diagram 2', 'diagram 3', 'diagram 4']);
  });
});

describe('a diagram further on', () => {
  // Both knights can go to d2, and the text does not say which.
  const FROM = 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2PP1N2/PP3PPP/RNBQ1RK1 w - - 0 1';
  const word = (text: string, i: number): Word => line(text, 40 + i * 60, 300)[0]!;
  const start = { id: 's', page: 0, box: { x0: 40, y0: 20, x1: 140, y1: 120 }, placement: FROM.split(' ')[0]!, sideToMove: 'w' as const, label: null, issues: [], confidence: 1 };
  const after = (sansPlayed: string) => played(sansPlayed, { from: FROM }).at(-1)!.fen.split(' ')[0]!;
  const text = ['1.Nd2', 'a6', '2.h3', 'h6'].map(word);
  const read = (placement: string | null, sureness?: readonly number[]) => {
    const later = placement ? [{ ...start, id: 'l', box: { x0: 40, y0: 400, x1: 140, y1: 500 }, placement, sideToMove: null, ...(sureness ? { sureness } : {}) }] : [];
    return analyzeWords({ pages: [text], diagrams: [start, ...later] });
  };

  it('settles which of two pieces moved', () => {
    for (const first of ['Nbd2', 'Nfd2']) {
      const { moves, diagrams } = read(after(`${first} a6 h3 h6`));
      expect(sans(moves)).toBe(`${first} a6 h3 h6`);
      expect(moves.every((move) => move.confidence === 'high')).toBe(true);
      expect(diagrams.find((d) => d.id === 'l')!.afterMoveId).toBe(moves.at(-1)!.id);
    }
  });

  it('leaves the move in doubt when there is none', () => {
    const { moves } = read(null);
    expect(moves[0]).toMatchObject({ confidence: 'low' });
    expect(moves.slice(1).every((move) => move.confidence === 'high')).toBe(true);
  });

  it('is put right by the moves only where a piece was misread, and not where one has moved', () => {
    const right = after('Nbd2 a6 h3 h6');
    const misread = right.replace('r1bq', 'r1br');
    const unsureOf = (square: number) => Array.from({ length: 64 }, (_, i) => (i === square ? 0.6 : 0.99));
    const shown = (placement: string, sureness: readonly number[]) => read(placement, sureness).diagrams.find((d) => d.id === 'l')!;
    expect(shown(misread, unsureOf(3)).placement).toBe(right);
    const other = after('Nbd2 a6 h3 h5');
    expect(shown(other, unsureOf(3))).toMatchObject({ placement: other });
    expect(shown(other, unsureOf(3)).afterMoveId).toBeUndefined();
    // Where the picture is sure, it is the moves that led somewhere else.
    expect(shown(misread, unsureOf(40)).placement).toBe(misread);
    expect(shown(misread, unsureOf(40))).not.toHaveProperty('sureness');
  });
});

describe('isMisreadingOf', () => {
  const real = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R';
  it.each<[string, string, boolean]>([
    ['the same', real, true],
    ['a bishop taken for a pawn', real.replace('2b1p3', '2p1p3'), true],
    ['a knight missed', real.replace('2n2n2', '2n5'), true],
    ['a knight that has moved', real.replace('5N2', '8').replace('2b1p3', '2b1p1N1'), false],
    ['another game', '4k3/8/8/8/8/8/4P3/4K3', false],
  ])('tells %s', (_, print, isMisread) => {
    expect(isMisreadingOf(print, real)).toBe(isMisread);
  });
});

describe('which way a board is turned', () => {
  it('shows in where the pawns stand', () => {
    const opening = 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R';
    expect(uprightness(opening)).toBeGreaterThan(20);
    expect(uprightness(turnedAround(opening))).toBeLessThan(-20);
    expect(turnedAround(turnedAround(opening))).toBe(opening);
  });
});

describe('findNotation', () => {
  const keys = (letters: string, times = 4) => [...letters.split(' ')].flatMap((letter) => Array.from({ length: times }, () => letter));
  it.each([
    ['English', 'K Q R B N', 'K'],
    ['German', 'K D T L S', 'K'],
    ['Turkish', 'Ş V K F A', 'Ş'],
    ['French', 'R D T F C', 'R'],
  ])('tells %s by its letters', (_, letters, king) => {
    const found = findNotation(keys(letters));
    expect(found!.letters.join(' ')).toBe(letters);
    expect(found!.letters[0]).toBe(king);
  });

  it('gives up on too few, and on letters of every kind', () => {
    expect(findNotation(['N', 'B'])).toBeNull();
    expect(findNotation(keys('W X Y Z J'))).toBeNull();
  });
});

describe('where words stand', () => {
  const run = (text: string, x: number, width: number) => ({ text, x, baseline: 20, width, height: 10 });

  it('is worked out from how wide letters are', () => {
    const [narrow, wide] = wordsFromRuns([run('illi WWWW', 0, 90)], 0);
    expect(narrow!.box.x1).toBeLessThan(20);
    expect(wide!.box.x1).toBeCloseTo(90, 5);
  });

  it('remembers where the font changes within a word', () => {
    const [word] = wordsFromRuns([{ ...run('Nf3', 0, 15), font: 'a' }, { ...run('q', 15, 5), font: 'b' }], 0);
    expect(word).toMatchObject({ text: 'Nf3q', breaks: [3], font: 'b' });
  });

  it('is put right by the white on the page', () => {
    const page = createGray(200, 40);
    fillRect(page, 10, 12, 50, 16, 0);
    fillRect(page, 72, 12, 60, 16, 0);
    // Both edges are a few points off, as they come out of a scan.
    const words = [{ text: 'one', page: 0, ink: 0, box: { x0: 5, y0: 5, x1: 33, y1: 15 } }, { text: 'two', page: 0, ink: 0, box: { x0: 34, y0: 5, x1: 66, y1: 15 } }];
    fitToInk(words, page, 2);
    expect(words[0]!.box.x1).toBeCloseTo(30, 0);
    expect(words[1]!.box.x0).toBeCloseTo(36, 0);
  });
});
