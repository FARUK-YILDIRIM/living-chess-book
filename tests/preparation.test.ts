import { describe, expect, it } from 'vitest';
import { advancePreparation, NEW_PREPARATION, type PreparationState, type Progress } from '../src/app/preparation';

/** Plays a series of updates, each given with the time it arrives. */
function play(steps: readonly (Progress & { at: number })[]) {
  let state: PreparationState = NEW_PREPARATION;
  return steps.map(({ at, ...progress }) => {
    const result = advancePreparation(state, progress, at);
    state = result.state;
    return result.view;
  });
}

describe('one percent for the whole job', () => {
  it('runs through every stage without starting over', () => {
    const views = play([
      { stage: 'reading', share: 0, at: 0 },
      { stage: 'reading', share: 1, at: 1 },
      { stage: 'diagrams', share: 0, at: 2 },
      { stage: 'diagrams', share: 1, at: 3 },
      { stage: 'moves', share: 0, at: 4 },
      { stage: 'moves', share: 0.5, at: 5 },
    ]);
    expect(views.map((v) => v.percent)).toEqual([0, 50, 50, 60, 60, 80]);
  });

  it('moves on with every few pages', () => {
    const views = play([0.1, 0.2, 0.3].map((share, at) => ({ stage: 'reading', share, at })));
    expect(views.map((v) => v.percent)).toEqual([5, 10, 15]);
  });

  it('never goes backwards, whatever arrives', () => {
    const views = play([
      { stage: 'moves', share: 0.5, at: 0 },
      { stage: 'moves', share: 0.2, at: 1 },
      { stage: 'reading', share: 0, at: 2 },
    ]);
    expect(views.map((v) => v.percent)).toEqual([80, 80, 80]);
  });

  it('stays under 100 until the result is in', () => {
    expect(play([{ stage: 'moves', share: 1, at: 0 }])[0]!.percent).toBe(99);
  });

  it('copes with values out of range', () => {
    expect(play([{ stage: 'moves', share: -1, at: 0 }])[0]!.percent).toBe(60);
    expect(play([{ stage: 'moves', share: 9, at: 0 }])[0]!.percent).toBe(99);
  });

  it('shows nothing yet while opening', () => {
    expect(play([{ stage: 'opening', share: 0, at: 0 }])[0]!.percent).toBe(0);
  });

  it('starts further on when reading is skipped', () => {
    expect(play([{ stage: 'diagrams', share: 0, at: 0 }])[0]!.percent).toBe(50);
  });
});

describe('time left', () => {
  const pages = (share: number, at: number): Progress & { at: number } => ({ stage: 'reading', share, at });
  const moves = (share: number, at: number): Progress & { at: number } => ({ stage: 'moves', share, at });

  it('says it is still working it out at first', () => {
    const views = play([{ stage: 'opening', share: 0, at: 0 }, pages(0, 1000), pages(0.4, 5000)]);
    expect(views.map((v) => v.timeLeft.kind)).toEqual(['calculating', 'calculating', 'calculating']);
  });

  it('waits until enough of the pages are read', () => {
    expect(play([pages(0, 0), pages(0.1, 60_000)])[1]!.timeLeft.kind).toBe('calculating');
  });

  it('gives whole minutes, rounded up', () => {
    // A quarter of the whole in a minute leaves three.
    expect(play([pages(0, 0), pages(0.5, 60_000)])[1]!.timeLeft).toEqual({ kind: 'minutes', minutes: 3 });
  });

  it('says under a minute near the end', () => {
    expect(play([pages(0, 0), moves(0.5, 60_000)])[1]!.timeLeft).toEqual({ kind: 'under-a-minute' });
  });

  it('says almost done at the very end', () => {
    expect(play([pages(0, 0), moves(0.99, 60_000)])[1]!.timeLeft).toEqual({ kind: 'almost' });
  });

  it('can go up when work slows down, since hiding that would mislead', () => {
    const views = play([pages(0, 0), pages(0.9, 40_000), moves(0, 60_000), moves(0.05, 180_000)]);
    expect(views[1]!.timeLeft.kind).toBe('under-a-minute');
    expect(views[3]!.timeLeft.kind).toBe('minutes');
    expect((views[3]!.timeLeft as { minutes: number }).minutes).toBeGreaterThan(1);
  });

  it('counts from where the work began, when the pages were read before', () => {
    const views = play([{ stage: 'diagrams', share: 0, at: 500_000 }, moves(0.375, 560_000)]);
    expect(views[1]!.timeLeft).toEqual({ kind: 'minutes', minutes: 1 });
  });

  it('is close on the speeds that books showed', () => {
    // One of 230 pages that took 57 seconds, and one of 105 whose pages are slow to draw, which took 64.
    const quick = play([pages(0, 400), pages(0.35, 10_400), pages(1, 29_100), moves(0, 34_900), moves(0.6, 48_000)]);
    expect(quick.slice(1).map((view) => view.timeLeft.kind)).toEqual(['under-a-minute', 'under-a-minute', 'under-a-minute', 'under-a-minute']);
    const slow = play([pages(0, 1000), pages(0.25, 13_000), pages(0.5, 26_000), pages(1, 51_000), moves(0.5, 60_000)]);
    expect(slow[1]!.timeLeft).toEqual({ kind: 'minutes', minutes: 2 });
    expect(slow.slice(3).map((view) => view.timeLeft.kind)).toEqual(['under-a-minute', 'under-a-minute']);
  });
});
