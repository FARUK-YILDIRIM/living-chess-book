import { parsePgn, startingPosition } from 'chessops/pgn';
import { parseSan } from 'chessops/san';
import { describe, expect, it } from 'vitest';
import { signsOf } from '../src/core/nags';
import { bookToPgn, lichessUrl, lineToPgn } from '../src/core/pgn';
import { nagsOf } from '../src/core/tokens';
import type { Diagram, MoveNode } from '../src/core/types';
import { bookOf, played, printedAfter } from './helpers/game';

const names = {
  book: 'My "own" book',
  diagram: (label: string | null) => (label ? `Diagram ${label.split(' ')[1]}` : 'Diagram'),
  game: (number: number) => `Game ${number}`,
  page: (number: number) => `page ${number}`,
};
const movesOf = (pgn: string) => pgn.split('\n\n').filter((part) => !part.startsWith('['));
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const PLACE = { x0: 0, y0: 0, x1: 1, y1: 1 };
const start = (placement: string, extra: Partial<Diagram> = {}): Diagram => ({ id: 'd', page: 4, box: PLACE, placement, sideToMove: 'w', label: 'diagram 17', issues: [], confidence: 1, ...extra });

/** Reads a file back, playing every move, so that nothing in it is wrong for other programs. */
function replay(pgn: string): string[][] {
  return parsePgn(pgn).map((game) => {
    const position = startingPosition(game.headers).unwrap();
    return [...game.moves.mainline()].map(({ san }) => {
      const move = parseSan(position, san);
      if (!move) throw new Error(`${san} cannot be played`);
      position.play(move);
      return san;
    });
  });
}

describe('bookToPgn', () => {
  it('writes a game with its variations, signs and notes', () => {
    const main = played('e4 e5 Nf3 Nc6');
    main[2]!.nags = [1];
    const side = played('Bc4 Nf6', { from: main[1]!.fen, parent: 'm1', prefix: 's', isMainLine: false });
    const pgn = bookToPgn(bookOf([...main, ...side]), { names, notes: new Map([['m1', ['Holds the\ncentre }']]]) });
    expect(movesOf(pgn)[0]!.trim()).toBe('1. e4 e5 { Holds the centre } 2. Nf3 $1 ( 2. Bc4 Nf6 ) 2... Nc6 *');
    expect(replay(pgn)).toEqual([['e4', 'e5', 'Nf3', 'Nc6']]);
  });

  it('adds the reader\'s own lines after those of the book, and says whose they are', () => {
    const main = played('e4 e5 Nf3');
    const own = { name: 'My line', at: new Map([['m1', [{ start: main[1]!.fen, sans: ['f4', 'exf4'], notes: ['Too loose?'] }]], ['m2', [{ start: main[2]!.fen, sans: ['Nf6'], notes: [] }]]]) };
    const pgn = bookToPgn(bookOf(main), { names, own });
    expect(movesOf(pgn)[0]!.trim()).toBe('1. e4 e5 2. Nf3 ( { My line } 2. f4 exf4 { Too loose? } ) { My line } 2... Nf6 *');
    expect(replay(pgn)).toEqual([['e4', 'e5', 'Nf3', 'Nf6']]);
  });

  it('adds what the reader tried from a diagram', () => {
    const from = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    const own = { name: 'My line', at: new Map([['d', [{ start: from, sans: ['Kd2'], notes: [] }]]]) };
    const line = played('e4 Kd7', { from, diagramId: 'd', numberOffset: 41 });
    const book = bookOf(line, [start('4k3/8/8/8/8/8/4P3/4K3')]);
    expect(movesOf(bookToPgn(book, { names, own }))[0]!.trim()).toBe('42. e4 ( { My line } 42. Kd2 ) 42... Kd7 *');
    expect(movesOf(lineToPgn(book, line, { names, own }))[0]!.trim()).toBe('42. e4 ( { My line } 42. Kd2 ) 42... Kd7 *');
  });

  it('puts a line from the start of a game into that game', () => {
    const own = { name: 'My line', at: new Map([['^q0', [{ start: START, sans: ['c4'], notes: [] }]]]) };
    const other = played('d4 d5', { prefix: 'q', page: 3 });
    const book = bookOf([...played('e4 e5'), ...other]);
    expect(movesOf(bookToPgn(book, { names, own })).map((text) => text.trim())).toEqual(['1. e4 e5 *', '1. d4 ( { My line } 1. c4 ) 1... d5 *']);
    expect(movesOf(lineToPgn(book, other, { names, own }))[0]!.trim()).toBe('1. d4 ( { My line } 1. c4 ) 1... d5 *');
  });

  it('gives each side\'s game from a diagram the lines of that side', () => {
    const white = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    const black = '4k3/8/8/8/8/8/4P3/4K3 b - - 0 1';
    const own = { name: 'My line', at: new Map([['d', [{ start: white, sans: ['Kd2'], notes: [] }, { start: black, sans: ['Ke7'], notes: [] }]]]) };
    const book = bookOf([...played('e4', { from: white, diagramId: 'd' }), ...played('Kd7', { from: black, diagramId: 'd', prefix: 'b', isMainLine: false })], [start('4k3/8/8/8/8/8/4P3/4K3')]);
    const pgn = bookToPgn(book, { names, own });
    expect(movesOf(pgn).map((text) => text.trim())).toEqual(['1. e4 ( { My line } 1. Kd2 ) *', '1... Kd7 ( { My line } 1... Ke7 ) *']);
    expect(replay(pgn)).toEqual([['e4'], ['Kd7']]);
  });

  it('makes games of what was written where the book gives no moves', () => {
    const from = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    const own = { name: 'My line', at: new Map([['d', [{ start: from, sans: ['e4', 'Kd7'], notes: ['Wins'] }, { start: from, sans: ['Kd2'], notes: [] }]], ['', [{ start: START, sans: ['b3'], notes: [] }]]]) };
    const notes = new Map([['d', ['Hard']], ['e', ['Only a note']]]);
    const pgn = bookToPgn(bookOf(played('e4'), [start('4k3/8/8/8/8/8/4P3/4K3'), start('4k3/8/8/8/8/8/8/R3K3', { id: 'e', page: 5, label: 'diagram 18' })]), { names, own, notes });
    expect(movesOf(pgn).map((text) => text.trim())).toEqual(['1. e4 *', '{ My line } 1. b3 *', '{ Hard } { My line } 1. e4 ( { My line } 1. Kd2 ) 1... Kd7 { Wins } *', '{ Only a note } *']);
    expect(replay(pgn)).toEqual([['e4'], ['b3'], ['e4', 'Kd7'], []]);
    expect(pgn).toContain('[White "Diagram 18"]\n[Black "page 6"]');
  });

  it('names the place in the book where programs list the players', () => {
    const pgn = bookToPgn(bookOf(played('e4 e5', { page: 11 })), { names });
    expect(pgn).toContain('[White "Game 1"]\n[Black "page 12"]');
    expect(pgn).toContain('[Event "My \\"own\\" book"]');
    expect(pgn).not.toContain('FEN');
  });

  it('starts from a diagram with the numbers the book prints', () => {
    const diagram = start('4k3/8/8/8/8/8/4P3/4K3');
    const line = played('e4 Kd7 e5', { from: '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1', diagramId: 'd', numberOffset: 41 });
    const pgn = bookToPgn(bookOf(line, [diagram]), { names });
    expect(pgn).toContain('[White "Diagram 17"]\n[Black "page 5"]\n[Result "*"]\n[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 42"]');
    expect(movesOf(pgn)[0]!.trim()).toBe('42. e4 Kd7 43. e5 *');
    expect(replay(pgn)).toEqual([['e4', 'Kd7', 'e5']]);
  });

  it('starts with Black when the line does', () => {
    const line = played('Kd7 e4', { from: '4k3/8/8/8/8/8/4P3/4K3 b - - 0 1', diagramId: 'd', numberOffset: 41 });
    expect(movesOf(bookToPgn(bookOf(line, [start('4k3/8/8/8/8/8/4P3/4K3', { sideToMove: 'b' })]), { names }))[0]!.trim()).toBe('42... Kd7 43. e4 *');
  });

  it('makes one game of the lines from one position, with the main one first', () => {
    const from = '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1';
    const [side] = played('e3', { from, prefix: 's', diagramId: 'd', isMainLine: false });
    const main = played('e4 Kd7', { from, diagramId: 'd' });
    expect(movesOf(bookToPgn(bookOf([side!, ...main], [start('4k3/8/8/8/8/8/4P3/4K3')]), { names }))).toHaveLength(1);
    expect(movesOf(bookToPgn(bookOf([side!, ...main], [start('4k3/8/8/8/8/8/4P3/4K3')]), { names }))[0]!.trim()).toBe('1. e4 ( 1. e3 ) 1... Kd7 *');
  });

  it('keeps games apart, and gives a side line at the first move to its own', () => {
    const one = played('e4 e5', { prefix: 'a' });
    const beside = played('c4', { prefix: 'b', isMainLine: false });
    const two = played('d4 d5', { prefix: 'c', page: 3 });
    const pgn = bookToPgn(bookOf([...one, ...beside, ...two]), { names });
    expect(movesOf(pgn).map((moves) => moves.trim())).toEqual(['1. e4 ( 1. c4 ) 1... e5 *', '1. d4 d5 *']);
    expect(pgn).toContain('[White "Game 2"]');
  });

  it('marks where a diagram stands in a game, and does not start another there', () => {
    const line = played('e4 e5 Nf3');
    const pgn = bookToPgn(bookOf(line, [printedAfter(line[1]!, 'd')]), { names });
    expect(movesOf(pgn).map((moves) => moves.trim())).toEqual(['1. e4 e5 $220 2. Nf3 *']);
  });

  it('goes by the pages of the book', () => {
    const late = played('d4', { prefix: 'b', page: 7 });
    const early = played('e4', { prefix: 'a', page: 2 });
    expect(movesOf(bookToPgn(bookOf([...late, ...early]), { names })).map((moves) => moves.trim())).toEqual(['1. e4 *', '1. d4 *']);
  });

  it('is empty for a book without moves', () => {
    expect(bookToPgn(bookOf([]), { names })).toBe('');
  });
});

describe('lineToPgn', () => {
  it('leaves the other lines out', () => {
    const main = played('e4 e5 Nf3 Nc6');
    const side = played('Bc4 Nf6', { from: main[1]!.fen, parent: 'm1', prefix: 's', isMainLine: false });
    const line: MoveNode[] = [main[0]!, main[1]!, ...side];
    expect(movesOf(lineToPgn(bookOf([...main, ...side]), line, { names }))[0]!.trim()).toBe('1. e4 e5 2. Bc4 Nf6 *');
  });

  it('is empty without a line', () => {
    expect(lineToPgn(bookOf([]), [], { names })).toBe('');
  });
});

describe('lichessUrl', () => {
  it('holds the position and nothing else', () => {
    expect(lichessUrl('4k3/8/8/8/8/8/4P3/4K3 w - - 0 1')).toBe('https://lichess.org/analysis/standard/4k3/8/8/8/8/8/4P3/4K3_w_-_-_0_1');
    expect(lichessUrl('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1', true)).toMatch(/\?color=black$/);
  });
});

describe('signsOf', () => {
  it('shows what the book prints', () => {
    for (const signs of ['!', '?!', '!±', '∞']) expect(signsOf(nagsOf(signs))).toBe(signs);
    expect(signsOf(undefined)).toBe('');
  });
});
