import { describe, expect, it } from 'vitest';
import { dueEntries, firstReview, isLearned, isReviewState, LONGEST_WAIT_DAYS, nextMemory, nextRepeatAt, nextReview, recallAfter, soonReview, waitsOf, type Grade, type ReviewState } from '../src/core/repetition';

const DAY = 86_400_000;
const SOON = 600_000;

describe('nextMemory', () => {
  // Worked out with ts-fsrs 5.4.2, the reference implementation of FSRS-6, with its usual parameters.
  it.each<[Grade[], number, number]>([
    [['good'], 2.3065, 2.11810397],
    [['good', 'good'], 21.41139201, 2.11121424],
    [['again', 'good', 'hard'], 10.08206057, 7.59678469],
    [['good', 'again'], 0.71785277, 7.39450274],
    [['easy', 'easy', 'again', 'good'], 12.16641693, 7.01519095],
  ])('gives what the reference gives for %j', (grades, stability, difficulty) => {
    let memory = null as ReturnType<typeof nextMemory> | null;
    grades.forEach((grade) => (memory = nextMemory(memory, grade, memory ? 7 : 0)));
    expect(memory!.stability).toBeCloseTo(stability, 5);
    expect(memory!.difficulty).toBeCloseTo(difficulty, 5);
  });

  it('counts a stability as the days after which nine in ten are still known', () => {
    expect(recallAfter(12, 12)).toBeCloseTo(0.9, 10);
    expect(recallAfter(0, 12)).toBe(1);
  });
});

describe('waits', () => {
  it('first comes back after a day', () => {
    expect(firstReview(1000)).toEqual({ step: 0, dueAt: 1000 + DAY, lastAt: null });
  });

  it('waits longer each time it is known, up to a year', () => {
    let state = firstReview(0);
    let now = 0;
    const waits: number[] = [];
    for (let i = 0; i < 12; i++) {
      now = state.dueAt;
      state = nextReview(state, 'good', now);
      waits.push((state.dueAt - now) / DAY);
    }
    expect(waits.slice(0, 3)).toEqual([2, 11, 46]);
    expect(waits).toEqual(waits.slice().sort((a, b) => a - b));
    expect(waits.at(-1)).toBe(LONGEST_WAIT_DAYS);
  });

  it('gives a longer wait for a better answer', () => {
    let state = firstReview(0);
    for (const grade of ['good', 'again', 'hard', 'good', 'easy'] as const) {
      const waits = waitsOf(state, state.dueAt);
      expect(waits.again).toBe(SOON);
      expect(waits.hard).toBeGreaterThanOrEqual(DAY);
      expect(waits.good).toBeGreaterThan(waits.hard);
      expect(waits.easy).toBeGreaterThan(waits.good);
      state = nextReview(state, grade, state.dueAt);
    }
  });

  it('comes back soon, and starts counting again, when it is not known', () => {
    const state = nextReview({ step: 4, dueAt: 0, lastAt: -35 * DAY }, 'again', 500);
    expect(state).toMatchObject({ step: 0, dueAt: 500 + SOON, lastAt: 500 });
    expect(state.stability!).toBeLessThan(35);
  });

  it('is asked again within days after being missed', () => {
    const missed = soonReview(1000);
    expect(missed.dueAt).toBe(1000 + SOON);
    const known = nextReview(missed, 'good', missed.dueAt);
    expect((known.dueAt - missed.dueAt) / DAY).toBeLessThanOrEqual(2);
  });

  it('keeps what is known of a position that was missed while guessing', () => {
    const before: ReviewState = { step: 3, dueAt: 100 * DAY, lastAt: 60 * DAY, stability: 40, difficulty: 3 };
    const missed = soonReview(90 * DAY, before);
    expect(missed.dueAt).toBe(90 * DAY + SOON);
    expect(missed.difficulty!).toBeGreaterThan(3);
  });
});

describe('a schedule from before FSRS', () => {
  it('goes on from the wait it had come to', () => {
    const old: ReviewState = { step: 3, dueAt: 16 * DAY, lastAt: 0 };
    const next = nextReview(old, 'good', old.dueAt);
    expect((next.dueAt - old.dueAt) / DAY).toBeGreaterThan(16);
    expect(next.step).toBe(4);
  });

  it('counts one that was only just missed as new', () => {
    const old: ReviewState = { step: 0, dueAt: SOON, lastAt: 0 };
    expect((nextReview(old, 'good', old.dueAt).dueAt - old.dueAt) / DAY).toBeLessThanOrEqual(2);
  });

  it('can still be read by a version before FSRS', () => {
    const next = nextReview(firstReview(0), 'good', DAY);
    expect(Number.isInteger(next.step)).toBe(true);
    expect(isReviewState(JSON.parse(JSON.stringify(next)))).toBe(true);
  });

  it('is not misled by numbers that make no sense', () => {
    const broken: ReviewState = { step: 1, dueAt: DAY, lastAt: 0, stability: -5, difficulty: 90 };
    expect(nextReview(broken, 'good', DAY).stability!).toBeGreaterThan(0);
  });
});

describe('isLearned', () => {
  it('is so once a position is kept for weeks', () => {
    expect(isLearned(undefined)).toBe(false);
    expect(isLearned(firstReview(0))).toBe(false);
    expect(isLearned({ step: 2, dueAt: 0, lastAt: 0, stability: 20, difficulty: 5 })).toBe(false);
    expect(isLearned({ step: 3, dueAt: 0, lastAt: 0, stability: 21, difficulty: 5 })).toBe(true);
    expect(isLearned({ step: 4, dueAt: 35 * DAY, lastAt: 0 })).toBe(true);
  });
});

describe('dueEntries', () => {
  const entry = (id: string, dueAt: number | null, kind = 'position', createdAt = 0) => ({
    id,
    kind,
    createdAt,
    ...(dueAt === null ? {} : { review: { step: 0, dueAt, lastAt: null } }),
  });

  it('takes what is due, the longest overdue first', () => {
    const due = dueEntries([entry('later', 50), entry('sooner', 10), entry('future', 500)], 100);
    expect(due.map((e) => e.id)).toEqual(['sooner', 'later']);
  });

  it('leaves out notes', () => {
    expect(dueEntries([entry('note', 1, 'note')], 100)).toEqual([]);
  });

  it('counts a position with no schedule as if saved with one', () => {
    expect(dueEntries([entry('old', null, 'position', 0)], DAY - 1)).toEqual([]);
    expect(dueEntries([entry('old', null, 'position', 0)], DAY + 1).map((e) => e.id)).toEqual(['old']);
  });
});

describe('a day', () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 2, day, hour, minute).getTime();
  const seen = (now: number, grade: Grade) => ({ id: 'p', kind: 'position' as const, createdAt: at(1, 12), review: nextReview(firstReview(at(1, 12)), grade, now) });

  it('begins at midnight for what was put off by days, whatever the hour it was last seen at', () => {
    const entry = seen(at(10, 20, 3), 'hard');
    expect(dueEntries([entry], at(10, 23, 59))).toEqual([]);
    expect(nextRepeatAt([entry], at(10, 23, 59))).toBe(at(11, 0));
    expect(dueEntries([entry], at(11, 0, 1))).toHaveLength(1);
  });

  it('does not matter for what was missed, which comes back within the hour', () => {
    const entry = seen(at(10, 23, 55), 'again');
    expect(dueEntries([entry], at(11, 0, 1))).toEqual([]);
    expect(dueEntries([entry], at(11, 0, 6))).toHaveLength(1);
  });

  it('counts by the calendar over the days on which clocks change', () => {
    for (const month of [2, 3, 9, 10]) {
      for (let day = 1; day <= 31; day++) {
        const now = new Date(2026, month, day, 0, 30).getTime();
        const entry = { id: 'p', kind: 'position' as const, createdAt: now, review: { step: 1, dueAt: now + 3 * 86_400_000, lastAt: now } };
        expect(nextRepeatAt([entry], now)).toBe(new Date(2026, month, day + 3).getTime());
      }
    }
  });
});

describe('isReviewState', () => {
  it('refuses times that are no dates, since they could not be shown', () => {
    expect(isReviewState({ step: 0, dueAt: 9e15, lastAt: null })).toBe(false);
    expect(isReviewState({ step: 0, dueAt: 0, lastAt: -9e15 })).toBe(false);
    expect(isReviewState({ step: 0, dueAt: 0, lastAt: 0 })).toBe(true);
  });

  it('takes a real state', () => {
    expect(isReviewState({ step: 1, dueAt: 5, lastAt: null })).toBe(true);
    expect(isReviewState({ step: 1, dueAt: 5, lastAt: 4 })).toBe(true);
    expect(isReviewState({ step: 1, dueAt: 5, lastAt: 4, stability: 3, difficulty: 5 })).toBe(true);
  });

  it('turns down anything else', () => {
    expect(isReviewState(null)).toBe(false);
    expect(isReviewState({ step: -1, dueAt: 5, lastAt: null })).toBe(false);
    expect(isReviewState({ step: 1, dueAt: 'soon', lastAt: null })).toBe(false);
    expect(isReviewState({ step: 1, dueAt: 5 })).toBe(false);
  });
});
