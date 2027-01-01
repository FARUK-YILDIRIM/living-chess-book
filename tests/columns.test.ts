import { describe, expect, it } from 'vitest';
import { BOARD_LEAST, columnWidths, columnsFrom, edgeAt, moveEdge, NOTES_LEAST, PAGE_LEAST, roomForSmallBoard, type Columns } from '../src/core/columns';

const USUAL: Columns = { board: null, notes: null };
const BOTH = { board: true, notes: true };
const LAPTOP = { width: 1440, height: 900 };
const sized = (width: number, height = 900) => ({ width, height });

describe('columnWidths', () => {
  it('gives the page what the others leave', () => {
    expect(columnWidths(LAPTOP, USUAL, BOTH)).toEqual({ board: 446, notes: 346 });
    expect(columnWidths(LAPTOP, USUAL, { board: true, notes: false })).toEqual({ board: 510, notes: 0 });
    expect(columnWidths(LAPTOP, USUAL, { board: false, notes: false })).toEqual({ board: 0, notes: 0 });
  });

  it('has a larger board on a larger screen, but not at the cost of a whole page in view', () => {
    const large = columnWidths(sized(1920, 1080), USUAL, BOTH);
    expect(large).toEqual({ board: 607, notes: 380 });
    expect(1920 - large.board - large.notes).toBeGreaterThan(1080 * 0.72);
    expect(columnWidths(sized(3840, 2160), USUAL, BOTH).board).toBe(760);
    // In a low window the moves and the engine need some of the height.
    expect(columnWidths(sized(1280, 720), USUAL, BOTH).board).toBe(372);
    // Upright, the page takes nearly all of the width.
    expect(columnWidths(sized(820, 1100), USUAL, { board: true, notes: false }).board).toBe(BOARD_LEAST);
  });

  it('keeps what the reader chose', () => {
    expect(columnWidths(sized(1920), { board: 700, notes: 300 }, BOTH)).toEqual({ board: 700, notes: 300 });
  });

  it('takes from the notebook first, and then from the board, when the window is small', () => {
    expect(columnWidths(sized(1200), { board: 560, notes: 500 }, BOTH)).toEqual({ board: 560, notes: 340 });
    expect(columnWidths(sized(1000), { board: 700, notes: 500 }, BOTH)).toEqual({ board: 1000 - PAGE_LEAST - NOTES_LEAST, notes: NOTES_LEAST });
    expect(columnWidths(sized(700), { board: 700, notes: 500 }, BOTH)).toEqual({ board: BOARD_LEAST, notes: NOTES_LEAST });
  });
});

describe('moveEdge', () => {
  it('gives the board what it takes from the page', () => {
    const moved = moveEdge('board', 500, LAPTOP, USUAL, BOTH);
    expect(columnWidths(sized(1440), moved, BOTH)).toEqual({ board: 1440 - 500 - 346, notes: 346 });
    expect(edgeAt('board', LAPTOP, moved, BOTH)).toBe(500);
  });

  it('moves room between the board and the notebook, and leaves the page alone', () => {
    const moved = moveEdge('notes', 1000, LAPTOP, USUAL, BOTH);
    expect(moved.board! + moved.notes!).toBe(446 + 346);
    expect(edgeAt('board', LAPTOP, moved, BOTH)).toBe(edgeAt('board', LAPTOP, USUAL, BOTH));
    expect(edgeAt('notes', LAPTOP, moved, BOTH)).toBe(1000);
  });

  it('stops where a column would be of no use', () => {
    expect(moveEdge('board', 0, LAPTOP, USUAL, BOTH).board).toBe(1440 - 346 - PAGE_LEAST);
    expect(moveEdge('board', 1439, LAPTOP, USUAL, BOTH).board).toBe(BOARD_LEAST);
    expect(moveEdge('notes', 1439, LAPTOP, USUAL, BOTH).notes).toBe(NOTES_LEAST);
    expect(moveEdge('notes', 0, LAPTOP, USUAL, { board: false, notes: true }).notes).toBe(1440 - PAGE_LEAST);
  });
});

describe('roomForSmallBoard', () => {
  it('is what the board takes at the right of the page, in its own place', () => {
    expect(roomForSmallBoard(0)).toBe(308);
  });

  it('grows with a board that stands a little nearer to the page, and no less is left where it stands further away', () => {
    expect(roomForSmallBoard(-1)).toBe(309);
    expect(roomForSmallBoard(-60)).toBe(368);
    expect(roomForSmallBoard(12)).toBe(308);
  });

  it('is none once the reader has put the board over the page', () => {
    expect(roomForSmallBoard(-400)).toBe(0);
  });
});

describe('columnsFrom', () => {
  it('takes only widths', () => {
    expect(columnsFrom({ board: 500, notes: 'wide' })).toEqual({ board: 500, notes: null });
    expect(columnsFrom({ board: -5, notes: Number.NaN })).toEqual(USUAL);
    expect(columnsFrom(null)).toEqual(USUAL);
  });
});
