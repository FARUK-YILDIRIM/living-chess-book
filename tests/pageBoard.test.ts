import { describe, expect, it } from 'vitest';
import { boardRect, enlargedRect, isDiagramDoubtful, isSmallBoard, liveDiagram, toolsPlace } from '../src/core/pageBoard';
import type { BookOverlay, Diagram } from '../src/core/types';

const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
const diagram = (id: string, extra: Partial<Diagram> = {}): Diagram => ({
  id,
  page: 0,
  box,
  placement: '6k1/5ppp/8/8/8/8/5PPP/3R2K1',
  sideToMove: 'w',
  label: null,
  issues: [],
  confidence: 1,
  ...extra,
});
const book = (diagrams: Diagram[], extra: Partial<BookOverlay> = {}): BookOverlay => ({
  schemaVersion: 1,
  bookHash: 'h',
  pageCount: 2,
  diagrams,
  moves: [],
  review: [],
  ...extra,
});
const at = (diagramId: string | null, moveId: string | null = null) => ({ diagramId, moveId });

describe('liveDiagram', () => {
  it('finds the diagram the board is at', () => {
    expect(liveDiagram(book([diagram('a'), diagram('b')]), at('b'), 0)?.id).toBe('b');
  });

  it('stays at the diagram while its line is played', () => {
    expect(liveDiagram(book([diagram('a')]), at('a', 'm1'), 0)?.id).toBe('a');
  });

  it('has none on another page, or for a line that starts from no diagram', () => {
    expect(liveDiagram(book([diagram('a')]), at('a'), 1)).toBeNull();
    expect(liveDiagram(book([diagram('a')]), at(null, 'm1'), 0)).toBeNull();
  });

  it('leaves a doubtful diagram as it is printed', () => {
    expect(liveDiagram(book([diagram('a', { issues: ['white king count is 0'] })]), at('a'), 0)).toBeNull();
  });
});

describe('isDiagramDoubtful', () => {
  it('trusts a position that can occur', () => {
    const a = diagram('a');
    expect(isDiagramDoubtful(book([a]), a)).toBe(false);
  });

  it('doubts one still waiting to be checked', () => {
    const a = diagram('a');
    const review = [{ id: 'r', reason: 'low-confidence-diagram' as const, page: 0, box, targetId: 'a' }];
    expect(isDiagramDoubtful(book([a], { review }), a)).toBe(true);
  });

  it('doubts a third rook beside eight pawns, which passes the other checks', () => {
    const a = diagram('a', { placement: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNRQK2R' });
    expect(isDiagramDoubtful(book([a]), a)).toBe(true);
  });

  it('shows the pawns of an opening, which a book prints without kings', () => {
    const a = diagram('a', { placement: '8/pp3ppp/4p3/3pP3/3P4/8/PP3PPP/8', issues: ['white king count is 0', 'black king count is 0'] });
    expect(isDiagramDoubtful(book([a]), a)).toBe(false);
    expect(liveDiagram(book([a]), at('a'), 0)?.id).toBe('a');
  });

  it('trusts a position in which the game is over', () => {
    const a = diagram('a', { placement: '3R2k1/5ppp/8/8/8/8/5PPP/6K1', sideToMove: 'b' });
    expect(isDiagramDoubtful(book([a]), a)).toBe(false);
  });
});

describe('where the board goes', () => {
  const page = { width: 450, height: 680 };

  it('is square with whole squares, and covers a box that is not', () => {
    expect(boardRect({ left: 100, top: 50, width: 183, height: 180 })).toEqual({ left: 99.5, top: 48, width: 184, height: 184 });
  });

  it('grows upwards, so that the moves below the diagram stay in sight', () => {
    const large = enlargedRect({ left: 130, top: 400, width: 180, height: 180 }, page);
    expect(large.width).toBe(352);
    expect(large.top + large.height).toBe(580);
  });

  it('stays on the page at its edges', () => {
    const large = enlargedRect({ left: 0, top: 0, width: 180, height: 180 }, page);
    expect(large).toEqual({ left: 8, top: 8, width: 352, height: 352 });
    const right = enlargedRect({ left: 260, top: 490, width: 180, height: 180 }, page);
    expect(right.left + right.width).toBeLessThanOrEqual(page.width - 8);
  });

  it('is no larger than a small page, and never smaller than the diagram', () => {
    expect(enlargedRect({ left: 10, top: 10, width: 100, height: 100 }, { width: 200, height: 300 }).width).toBe(184);
    expect(enlargedRect({ left: 10, top: 10, width: 500, height: 500 }, { width: 520, height: 700 }).width).toBe(500);
  });

  it('never puts its tools over the board', () => {
    const tools = { width: 30, gap: 4 };
    const board = { left: 40, top: 10, width: 160, height: 160 };
    expect(toolsPlace(board, { width: 400 }, tools)).toEqual({ left: 204, top: 10, isBelow: false });
    expect(toolsPlace(board, { width: 210 }, tools)).toEqual({ left: 6, top: 10, isBelow: false });
    expect(toolsPlace({ ...board, left: 8 }, { width: 176 }, tools)).toEqual({ left: 8, top: 174, isBelow: true });
  });

  it('knows when a board is too small to play on', () => {
    expect(isSmallBoard(184)).toBe(true);
    expect(isSmallBoard(352)).toBe(false);
  });
});
