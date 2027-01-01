export type PreparationStage = 'opening' | 'reading' | 'diagrams' | 'moves';

/** How far one stage of preparing a book has come, from 0 to 1. */
export interface Progress {
  stage: PreparationStage;
  share: number;
}

export type TimeLeft =
  | { kind: 'calculating' }
  | { kind: 'almost' }
  | { kind: 'under-a-minute' }
  | { kind: 'minutes'; minutes: number };

export interface PreparationView {
  stage: PreparationStage;
  percent: number;
  timeLeft: TimeLeft;
}

interface Sample {
  at: number;
  share: number;
}

export interface PreparationState {
  percent: number;
  /** Recent points in the whole job, the first of which is where it began. */
  samples: readonly Sample[];
  remainingMs: number | null;
}

export const NEW_PREPARATION: PreparationState = { percent: 0, samples: [], remainingMs: null };

/** Where each stage starts and ends in the whole. In a book of 230 pages, reading them took half of the time. */
const STAGE_RANGES: Record<PreparationStage, readonly [number, number]> = {
  opening: [0, 0],
  reading: [0, 50],
  diagrams: [50, 60],
  moves: [60, 100],
};

/** The first pages are mostly a cover and a list of contents, so they say little about the rest. */
const MIN_MS_BEFORE_ESTIMATE = 8000;
const MIN_SHARE_BEFORE_ESTIMATE = 0.1;
const RECENT_WINDOW_MS = 30_000;
const ALMOST_DONE_SHARE = 0.98;
const MINUTE_MS = 60_000;

const clamp = (share: number) => Math.min(1, Math.max(0, share));

/** One percent for the whole job, which only goes up and stays under 100 until it is done. */
function percentOf({ stage, share }: Progress): number {
  const [from, to] = STAGE_RANGES[stage];
  return from + (to - from) * clamp(share);
}

function timeLeftOf(state: PreparationState, share: number): TimeLeft {
  if (share >= ALMOST_DONE_SHARE) return { kind: 'almost' };
  if (state.remainingMs === null) return { kind: 'calculating' };
  if (state.remainingMs < MINUTE_MS) return { kind: 'under-a-minute' };
  return { kind: 'minutes', minutes: Math.ceil(state.remainingMs / MINUTE_MS) };
}

/** Takes in the latest progress, and says what to show. */
export function advancePreparation(
  previous: PreparationState,
  progress: Progress,
  now: number,
): { state: PreparationState; view: PreparationView } {
  const percent = Math.max(previous.percent, Math.min(99, Math.floor(percentOf(progress))));
  const share = percentOf(progress) / 100;
  let { samples, remainingMs } = previous;

  if (progress.stage !== 'opening') {
    const start = samples[0] ?? { at: now, share };
    const recent = samples.slice(1).filter((sample) => now - sample.at <= RECENT_WINDOW_MS);
    samples = [start, ...recent, { at: now, share }];

    const elapsed = now - start.at;
    const done = share - start.share;
    if (elapsed >= MIN_MS_BEFORE_ESTIMATE && done >= MIN_SHARE_BEFORE_ESTIMATE) {
      const left = 1 - share;
      const overall = (elapsed * left) / done;
      // The whole run says what is typical, and the last while says what is happening now.
      const anchor = samples[1] ?? start;
      const recentDone = share - anchor.share;
      const recentRate = recentDone > 0 ? ((now - anchor.at) * left) / recentDone : overall;
      remainingMs = (overall + recentRate) / 2;
    }
  }

  const state: PreparationState = { percent, samples, remainingMs };
  return { state, view: { stage: progress.stage, percent, timeLeft: timeLeftOf(state, share) } };
}
