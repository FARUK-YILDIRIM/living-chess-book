/**
 * Bringing saved positions back just before they would be forgotten. How long that takes is worked out
 * for each position by FSRS, from how well the reader knew it each time. See ADR-0031.
 */
export interface ReviewState {
  /** How many times in a row it has been known, from 0. Versions before FSRS went by this alone. */
  step: number;
  dueAt: number;
  lastAt: number | null;
  /** The days after which nine in ten such positions are still known. Missing until the first answer. */
  stability?: number;
  /** How hard it is to keep in mind, from 1 to 10. */
  difficulty?: number;
}

/** How well the reader knew a position, from not at all. */
export const GRADES = ['again', 'hard', 'good', 'easy'] as const;
export type Grade = (typeof GRADES)[number];

const DAY_MS = 86_400_000;
/** Something just missed comes back soon, since it is the first repeats that make a move stick. */
export const SOON_MS = 10 * 60_000;
/** The waits before FSRS, which still say how well a position was known then. */
export const WAIT_DAYS = [1, 3, 7, 16, 35, 90] as const;
/** However well it is known, a position is seen once a year. */
export const LONGEST_WAIT_DAYS = 365;
/** From this stability on, a position counts as learned. */
const LEARNED_DAYS = 21;

/**
 * The formulas and usual parameters of FSRS-6, from open-spaced-repetition (MIT): the first four are
 * the stability after a first answer, and the rest shape how it grows and shrinks.
 */
const W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542] as const; // prettier-ignore
const DECAY = -W[20];
const FACTOR = 0.9 ** (1 / DECAY) - 1;
const MIN_STABILITY = 0.001;

export interface Memory {
  stability: number;
  difficulty: number;
}

const within = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** From 1 for `again` to 4 for `easy`, as the formulas have it. */
const numberOf = (grade: Grade) => GRADES.indexOf(grade) + 1;
const firstDifficulty = (grade: Grade) => W[4] - Math.exp((numberOf(grade) - 1) * W[5]) + 1;

/** The chance that something is still known after a number of days. */
export const recallAfter = (days: number, stability: number): number => (1 + (FACTOR * days) / stability) ** DECAY;

/** What an answer after some days does to the memory of a position. Null is one never asked before. */
export function nextMemory(memory: Memory | null, grade: Grade, days: number): Memory {
  if (!memory) return { stability: W[numberOf(grade) - 1]!, difficulty: within(firstDifficulty(grade), 1, 10) };
  const { difficulty } = memory;
  const change = -W[6] * (numberOf(grade) - 3);
  const moved = difficulty + (change * (10 - difficulty)) / 9;
  return {
    stability: within(nextStability(memory, grade, days), MIN_STABILITY, 36_500),
    difficulty: within(W[7] * firstDifficulty('easy') + (1 - W[7]) * moved, 1, 10),
  };

  function nextStability({ stability, difficulty }: Memory, grade: Grade, days: number): number {
    // Within a day little is forgotten, so an answer then says less.
    if (days < 1) {
      const growth = stability ** -W[19] * Math.exp(W[17] * (numberOf(grade) - 3 + W[18]));
      return stability * (grade === 'again' ? growth : Math.max(1, growth));
    }
    const recall = recallAfter(days, stability);
    if (grade === 'again') return Math.min(stability, W[11] * difficulty ** -W[12] * ((stability + 1) ** W[13] - 1) * Math.exp((1 - recall) * W[14]));
    const bonus = grade === 'hard' ? W[15] : grade === 'easy' ? W[16] : 1;
    return stability * (1 + Math.exp(W[8]) * (11 - difficulty) * stability ** -W[9] * (Math.exp((1 - recall) * W[10]) - 1) * bonus);
  }
}

/** What is known of the reader's memory. A schedule from before FSRS tells it by the wait it had come to. */
function memoryOf(state: ReviewState): Memory | null {
  const { stability, difficulty, lastAt, step, dueAt } = state;
  if (Number.isFinite(stability) && stability! > 0) return { stability: stability!, difficulty: Number.isFinite(difficulty) ? within(difficulty!, 1, 10) : firstDifficulty('good') };
  if (lastAt === null) return null;
  if (dueAt - lastAt <= SOON_MS) return nextMemory(null, 'again', 0);
  return { stability: WAIT_DAYS[Math.min(step, WAIT_DAYS.length - 1)]!, difficulty: firstDifficulty('good') };
}

const daysSince = (state: ReviewState, now: number) => (state.lastAt === null ? 0 : Math.max(0, (now - state.lastAt) / DAY_MS));

/** A newly saved position first comes back tomorrow, when it has had time to fade. */
export function firstReview(now: number): ReviewState {
  return { step: 0, dueAt: now + DAY_MS, lastAt: null };
}

/** For a position the reader has just missed. */
export function soonReview(now: number, before?: ReviewState): ReviewState {
  return nextReview(before ?? firstReview(now), 'again', now);
}

/** How long each answer would put a position off, in milliseconds. A better answer is always a longer wait. */
export function waitsOf(state: ReviewState, now: number): Record<Grade, number> {
  const memory = memoryOf(state);
  const days = daysSince(state, now);
  const daysFor = (grade: Grade) => within(Math.round(nextMemory(memory, grade, days).stability), 1, LONGEST_WAIT_DAYS);
  const hard = daysFor('hard');
  const good = Math.min(LONGEST_WAIT_DAYS, Math.max(daysFor('good'), hard + 1));
  const easy = Math.min(LONGEST_WAIT_DAYS, Math.max(daysFor('easy'), good + 1));
  return { again: SOON_MS, hard: hard * DAY_MS, good: good * DAY_MS, easy: easy * DAY_MS };
}

export function nextReview(state: ReviewState, grade: Grade, now: number): ReviewState {
  const memory = nextMemory(memoryOf(state), grade, daysSince(state, now));
  const step = grade === 'again' ? 0 : Math.min(state.step + 1, WAIT_DAYS.length - 1);
  return { step, dueAt: now + waitsOf(state, now)[grade], lastAt: now, ...memory };
}

/** Whether a position has settled in the reader's memory, and only needs to be seen now and then. */
export const isLearned = (state: ReviewState | undefined): boolean => Boolean(state && (memoryOf(state)?.stability ?? 0) >= LEARNED_DAYS);

/** Whether a number is a time that can be shown as a date. */
export const isTime = (value: unknown): value is number => typeof value === 'number' && !Number.isNaN(new Date(value).getTime());

export function isReviewState(value: unknown): value is ReviewState {
  const state = value as Partial<ReviewState> | null;
  return (
    Number.isInteger(state?.step) &&
    state!.step! >= 0 &&
    isTime(state?.dueAt) &&
    (state?.lastAt === null || isTime(state?.lastAt))
  );
}

/** Saved positions that are due, the longest overdue first. */
export function dueEntries<T extends { kind: string; createdAt: number; review?: ReviewState }>(entries: readonly T[], now: number): T[] {
  return entries.filter((entry) => entry.kind === 'position' && dueAt(entry) <= now).sort((a, b) => dueAt(a) - dueAt(b));
}

/**
 * When a position comes back. One that was put off by days is due from the start of its day, whatever the hour it
 * was last seen at, so that a day's study is there all day. One saved before practice existed has no schedule, and
 * counts as if saved with one.
 */
function dueAt(entry: { createdAt: number; review?: ReviewState }): number {
  const { dueAt: due, lastAt } = entry.review ?? firstReview(entry.createdAt);
  const from = lastAt ?? entry.createdAt;
  if (due - from < DAY_MS) return due;
  const start = new Date(from);
  // By the calendar, since the days when clocks change are not 24 hours long.
  return new Date(start.getFullYear(), start.getMonth(), start.getDate() + Math.round((due - from) / DAY_MS)).getTime();
}

/** When the next saved position comes back, if one does. Those that are due already do not count. */
export function nextRepeatAt(entries: readonly { kind: string; createdAt: number; review?: ReviewState }[], now: number): number | null {
  const later = entries.filter((entry) => entry.kind === 'position').map(dueAt).filter((time) => time > now);
  return later.length ? Math.min(...later) : null;
}
