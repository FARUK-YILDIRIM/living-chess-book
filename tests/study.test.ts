import { describe, expect, it } from 'vitest';
import { findPosition, isSamePlace } from '../src/core/positions';
import { addToLog, dayOf, effortOf, logFrom, NO_STUDY, recentDays, streakOf, totalOf } from '../src/core/studyLog';
import { booksInPlan, DEFAULT_PLAN, planFrom, stepsForToday, withBook, withoutBook } from '../src/core/studyPlan';
import type { Diagram } from '../src/core/types';
import { bookOf, played, printedAfter } from './helpers/game';

describe('findPosition', () => {
  const one = played('e4 e5 Nf3 Nc6 Bb5');
  // The same position by another order of moves.
  const two = played('Nf3 Nc6 e4 e5 Bc4', { prefix: 'b', page: 6 });
  const target = one[3]!.fen;

  it('finds it by whatever moves it is reached, and tells what each goes on with', () => {
    const hits = findPosition(bookOf([...two, ...one]), target);
    expect(hits.map(({ page, move, next }) => [page, move!.id, next.map((m) => m.san)])).toEqual([
      [0, 'm3', ['Bb5']],
      [6, 'b3', ['Bc4']],
    ]);
  });

  it('finds a diagram, but counts it once with the move that leads to it', () => {
    const [placement] = target.split(' ');
    const alone: Diagram = { id: 'd', page: 2, box: { x0: 0, y0: 0, x1: 1, y1: 1 }, placement: placement!, sideToMove: 'w', label: null, issues: [], confidence: 1 };
    const hits = findPosition(bookOf(one, [alone, printedAfter(one[3]!, 'tied')]), target);
    expect(hits.map(({ move, diagram }) => [move?.id ?? null, diagram?.id ?? null])).toEqual([['m3', 'tied'], [null, 'd']]);
  });

  it('is another position when it is the other side to move', () => {
    const other = target.replace(' w ', ' b ');
    expect(findPosition(bookOf(one), other)).toEqual([]);
  });

  it('knows a place from another', () => {
    expect(isSamePlace({ moveId: 'a', diagramId: 'x' }, { moveId: 'a', diagramId: null })).toBe(true);
    expect(isSamePlace({ moveId: null, diagramId: 'x' }, { moveId: null, diagramId: 'y' })).toBe(false);
  });
});

describe('the study log', () => {
  it('goes by the reader\'s own days', () => {
    expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(dayOf(new Date(2026, 0, 6, 0, 1))).toBe('2026-01-06');
  });

  it('adds up what is done on a day', () => {
    const log = addToLog(addToLog({}, '2026-01-05', { practised: 1, known: 1 }), '2026-01-05', { practised: 1, solved: 2 });
    expect(log['2026-01-05']).toEqual({ ...NO_STUDY, practised: 2, known: 1, solved: 2 });
  });

  it('counts days in a row, over the end of a month', () => {
    const log = ['2026-02-27', '2026-02-28', '2026-03-01'].reduce((so, day) => addToLog(so, day, { solved: 1 }), {});
    expect(streakOf(log, '2026-03-01')).toBe(3);
    expect(streakOf(log, '2026-03-02')).toBe(3);
    expect(streakOf(log, '2026-03-03')).toBe(0);
  });

  it('counts a day for any kind of work', () => {
    expect(effortOf({ ...NO_STUDY, solved: 2, asked: 5, practised: 3 })).toBe(8);
    expect(effortOf(undefined)).toBe(0);
  });

  it('shows the last days with the empty ones among them', () => {
    const log = addToLog(addToLog({}, '2026-01-03', { solved: 1 }), '2026-01-05', { practised: 4, known: 3 });
    expect(recentDays(log, '2026-01-05', 3)).toEqual([
      { day: '2026-01-03', effort: 1 },
      { day: '2026-01-04', effort: 0 },
      { day: '2026-01-05', effort: 4 },
    ]);
    expect(totalOf(log, '2026-01-05', 2)).toEqual({ ...NO_STUDY, practised: 4, known: 3 });
  });

  it('forgets days from long ago', () => {
    let log = {};
    for (let i = 0; i < 500; i++) log = addToLog(log, dayOf(new Date(2025, 0, 1 + i, 12)), { solved: 1 });
    expect(Object.keys(log)).toHaveLength(400);
    expect(log).toHaveProperty(dayOf(new Date(2025, 0, 500, 12)));
  });

  it('reads only counts back', () => {
    expect(logFrom(null)).toEqual({});
    expect(logFrom('not json')).toEqual({});
    expect(logFrom('[1]')).toEqual({});
    expect(logFrom('{"2026-01-05":{"solved":2,"known":"many","asked":-3},"notes":{"solved":1}}')).toEqual({ '2026-01-05': { ...NO_STUDY, solved: 2 } });
  });
});

describe('the study plan', () => {
  const book = (hash: string, due: number, unsolved: number) => ({ hash, name: hash.toUpperCase(), due, unsolved });

  it('starts with what is due, and goes on with new diagrams of the last book', () => {
    const steps = stepsForToday([book('a', 2, 9), book('b', 4, 9)], DEFAULT_PLAN, 0);
    expect(steps.map(({ hash, kind, count }) => [hash, kind, count])).toEqual([
      ['b', 'practice', 4],
      ['a', 'practice', 2],
      ['a', 'solve', 5],
    ]);
  });

  it('counts what was solved today already', () => {
    expect(stepsForToday([book('a', 0, 9)], DEFAULT_PLAN, 3)).toEqual([{ hash: 'a', name: 'A', kind: 'solve', count: 2 }]);
    expect(stepsForToday([book('a', 0, 9)], DEFAULT_PLAN, 8)).toEqual([]);
  });

  it('goes on to the next book of the plan when one runs out', () => {
    const steps = stepsForToday([book('a', 0, 2), book('b', 0, 9), book('c', 0, 9)], { books: ['a', 'c'], newPerDay: 5 }, 0);
    expect(steps.map(({ hash, count }) => [hash, count])).toEqual([['a', 2], ['c', 3]]);
  });

  it('can be only repeats', () => {
    expect(stepsForToday([book('a', 1, 9)], { books: null, newPerDay: 0 }, 0).map((step) => step.kind)).toEqual(['practice']);
  });

  it('takes books in and out, from what it stands for now', () => {
    const books = [book('a', 0, 0), book('b', 0, 0)];
    const both = withBook(DEFAULT_PLAN, books, 'b', true);
    expect(booksInPlan(books, both).map((b) => b.hash)).toEqual(['a', 'b']);
    expect(booksInPlan(books, withBook(both, books, 'a', false)).map((b) => b.hash)).toEqual(['b']);
    expect(withBook(both, books, 'b', true).books).toEqual(['a', 'b']);
  });

  it('goes back to the last book when the only one it named is removed', () => {
    expect(withoutBook({ books: ['a', 'b'], newPerDay: 5 }, 'a').books).toEqual(['b']);
    expect(withoutBook({ books: ['a'], newPerDay: 5 }, 'a').books).toBeNull();
    // A reader who wants no new diagrams from any book keeps it that way.
    expect(withoutBook({ books: [], newPerDay: 5 }, 'a').books).toEqual([]);
  });

  it('reads what was saved, and falls back on what is usual', () => {
    expect(planFrom('{"books":["a",3],"newPerDay":10}')).toEqual({ books: ['a'], newPerDay: 10 });
    expect(planFrom('{"newPerDay":7}')).toEqual(DEFAULT_PLAN);
    expect(planFrom('oops')).toEqual(DEFAULT_PLAN);
    expect(planFrom(null)).toEqual(DEFAULT_PLAN);
  });
});
