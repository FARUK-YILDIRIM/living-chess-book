import { describe, expect, it } from 'vitest';
import { bookOf, played } from './helpers/game';
import type { Anchor } from '../src/core/notebook';
import { alongBook, findTrial, isSameTrial, keepTrial, movesOf, ownFen, ownLastMove, ownLineOf, playAlong, playOwn, sansOf, standAt, writeAlone, type OwnLine, type Trial } from '../src/core/ownLine';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const line = (sans: string, at?: number): OwnLine => {
  const moves = movesOf(START, sans.split(' '))!;
  return { start: START, moves, at: at ?? moves.length };
};
const trial = (sans: string, moveId = 'm1', page = 0): Trial => {
  const line = sans.split(' ');
  return { anchor: { page, fen: movesOf(START, line)!.at(-1)!.fen, bookFen: START, moveId, diagramId: null, bookPage: 0, label: null, line } };
};
const written = (trials: readonly Trial[]) => trials.map(({ anchor }) => anchor.line!.join(' '));

describe('a line of the reader\'s own', () => {
  it('stands at the position its moves lead to', () => {
    const tried = line('e4 e5 Nf3', 2);
    expect(ownFen(tried)).toMatch(/^rnbqkbnr\/pppp1ppp\/8\/4p3\/4P3\/8\/PPPP1PPP\/RNBQKBNR w /);
    expect(ownLastMove(tried)).toEqual(['e7', 'e5']);
    expect(sansOf(tried)).toEqual(['e4', 'e5']);
    expect(ownFen(standAt(tried, 0))).toBe(START);
    expect(ownLastMove(standAt(tried, 0))).toBeUndefined();
  });

  it('keeps the moves ahead when they are played again, and leaves them when another is', () => {
    const back = line('e4 e5 Nf3', 1);
    expect(playOwn(back, 'e7', 'e5')).toEqual({ ...back, at: 2 });
    const other = playOwn(back, 'c7', 'c5')!;
    expect(sansOf(other)).toEqual(['e4', 'c5']);
    expect(other.moves).toHaveLength(2);
  });

  it('takes no move the rules do not allow', () => {
    expect(playOwn(line('e4'), 'e2', 'e4')).toBeNull();
    expect(movesOf(START, ['e4', 'e4'])).toBeNull();
    expect(movesOf(START, ['--'])).toBeNull();
    expect(movesOf('not a position', ['e4'])).toBeNull();
  });

  it('goes on with several moves at once, as from the engine', () => {
    const engine = movesOf(ownFen(line('e4')), ['c5', 'Nf3'])!;
    expect(sansOf(playAlong(line('e4 e5', 1), engine))).toEqual(['e4', 'c5', 'Nf3']);
  });

  it('promotes to what was chosen', () => {
    const start: OwnLine = { start: '8/P6k/8/8/8/8/8/K7 w - - 0 1', moves: [], at: 0 };
    expect(sansOf(playOwn(start, 'a7', 'a8', 'n')!)).toEqual(['a8=N']);
  });

  it('writes one move with the number it has in the book', () => {
    const [first, second] = line('e4 e5').moves;
    expect(writeAlone(first!)).toBe('1. e4');
    expect(writeAlone(second!, 13)).toBe('14... e5');
  });

  it('never stands before its start or after its end', () => {
    expect(standAt(line('e4 e5'), 9).at).toBe(2);
    expect(standAt(line('e4 e5'), -1).at).toBe(0);
  });
});

describe('ownLineOf', () => {
  const anchor = (extra: Partial<Anchor>): Anchor => ({ page: 0, fen: ownFen(line('e4 e5')), bookFen: START, moveId: null, diagramId: null, bookPage: 0, label: null, ...extra });

  it('plays the moves an entry was written on', () => {
    expect(ownLineOf(anchor({ line: ['e4', 'e5'] }))).toEqual(line('e4 e5'));
  });

  it('counts from the book\'s position as it is now, and plays the moves only once', () => {
    const kept = anchor({ line: ['e4', 'e5'] });
    const later = START.replace('0 1', '0 11');
    const moved = ownLineOf(kept, later);
    expect(moved.moves[1]!.fen.split(' ')[5]).toBe('12');
    expect(ownLineOf(kept, later)).toBe(moved);
  });

  it('shows the position alone for an entry from before the moves were kept', () => {
    const { fen } = anchor({});
    expect(ownLineOf(anchor({}))).toEqual({ start: fen, moves: [], at: 0 });
  });

  it.each([[['e4', 'c5']], [['e4', 'Qxf7#']], [[]]])('does not trust moves that lead elsewhere: %j', (moves) => {
    const { fen } = anchor({});
    expect(ownLineOf(anchor({ line: moves }))).toEqual({ start: fen, moves: [], at: 0 });
  });
});

describe('alongBook', () => {
  const game = played('e4 e5 Nf3 Nc6');
  const side = played('Bc4 Nf6', { from: game[1]!.fen, prefix: 's', parent: 'm1', isMainLine: false });
  const other = played('d4 d5', { prefix: 'q' });
  const book = bookOf([...game, ...side, ...other]);
  const from = (fen: string, sans: string) => movesOf(fen, sans.split(' '))!;
  const at = (moveId: string) => ({ moveId, diagramId: null });

  it('reads on in the book while the moves are the book\'s', () => {
    const all = alongBook(book, at('m0'), from(game[0]!.fen, 'e5 Nf3'));
    expect(all.last?.id).toBe('m2');
    expect(all.rest).toEqual([]);
    expect(alongBook(book, at('m1'), from(game[1]!.fen, 'Bc4')).last?.id).toBe('s0');
  });

  it('leaves the book where the moves do', () => {
    const { last, rest } = alongBook(book, at('m0'), from(game[0]!.fen, 'e5 Nf3 d6 d4'));
    expect(last?.id).toBe('m2');
    expect(rest.map((m) => m.san)).toEqual(['d6', 'd4']);
    expect(alongBook(book, at('m0'), from(game[0]!.fen, 'c5')).last).toBeNull();
  });

  it('starts the game whose start is shown, and none before one is', () => {
    const start = (startOf?: string) => ({ moveId: null, diagramId: null, ...(startOf ? { startOf } : {}) });
    expect(alongBook(book, start('m0'), from(START, 'e4')).last?.id).toBe('m0');
    expect(alongBook(book, start('m0'), from(START, 'd4')).last).toBeNull();
    // Before a game has been chosen, no move is that of any one of them.
    expect(alongBook(book, start(), from(START, 'd4')).last).toBeNull();
  });
});

describe('keepTrial', () => {
  it('makes a line longer as it is played on, and keeps another way beside it', () => {
    let trials: readonly Trial[] = keepTrial([], trial('e4'));
    trials = keepTrial(trials, trial('e4 e5'));
    trials = keepTrial(trials, trial('e4 c5'));
    expect(written(trials)).toEqual(['e4 e5', 'e4 c5']);
  });

  it('changes nothing when a line is gone over again', () => {
    const trials = keepTrial([], trial('e4 e5 Nf3'));
    expect(keepTrial(trials, trial('e4 e5'))).toBe(trials);
    expect(keepTrial(trials, trial('e4 e5 Nf3'))).toBe(trials);
  });

  it('gives up the oldest at one place, and none at another', () => {
    const trials = ['e4', 'd4', 'c4', 'Nf3', 'g3', 'f4'].reduce<readonly Trial[]>((all, san) => keepTrial(all, trial(san)), keepTrial([], trial('b3', 'm2')));
    expect(written(trials)).toEqual(['b3', 'd4', 'c4', 'Nf3', 'g3', 'f4']);
  });

  it('leaves a line on the page where it was begun', () => {
    const [grown] = keepTrial(keepTrial([], trial('e4', 'm1', 3)), trial('e4 e5', 'm1', 4));
    expect(grown!.anchor).toMatchObject({ page: 3, line: ['e4', 'e5'] });
  });

  it('finds a line again by how it begins', () => {
    const trials = [trial('d4'), trial('e4 e5 Nf3')];
    expect(findTrial(trials, trial('e4'))).toBe(trials[1]);
    expect(findTrial(trials, trial('e4 c5'))).toBeUndefined();
    expect(findTrial(trials, trial('e4', 'm2'))).toBeUndefined();
  });

  it('tells lines apart by their moves and their place', () => {
    expect(isSameTrial(trial('e4 e5'), trial('e4 e5'))).toBe(true);
    expect(isSameTrial(trial('e4 e5'), trial('e4'))).toBe(false);
    expect(isSameTrial(trial('e4'), trial('e4', 'm2'))).toBe(false);
  });
});
