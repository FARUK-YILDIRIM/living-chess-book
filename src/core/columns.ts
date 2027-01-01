/** How wide the board and the notebook are beside the page, in pixels. Null leaves it to the app. */
export interface Columns {
  board: number | null;
  notes: number | null;
}

export interface Shown {
  board: boolean;
  notes: boolean;
}

/** Below these a column is of no use: a page cannot be read, and the tools under the board do not fit. */
export const PAGE_LEAST = 300;
export const BOARD_LEAST = 320;
export const NOTES_LEAST = 260;

/** What there is to share out: the width and height of the window. */
export interface Room {
  width: number;
  height: number;
}

/** How much of the height the board takes when the app chooses, and what the rest of its column needs in a low window. */
const BOARD_SHARE = 0.54;
const BESIDES_BOARD = 372;
/** What the column is wider than the board. */
const BOARD_PADDING = 24;
const BOARD_MOST = 760;
/** A whole page in view is about this wide for its height, with its margins. The board takes nothing from it. */
const PAGE_SHAPE = 0.72;

const within = (value: number, least: number, most: number) => Math.round(Math.max(least, Math.min(value, most)));

/** The widths to draw. What the reader chose on a large screen gives way on a small one, the notebook before the board. */
export function columnWidths({ width, height }: Room, wanted: Columns, shown: Shown): { board: number; notes: number } {
  const wantedNotes = shown.notes ? Math.max(NOTES_LEAST, Math.round(wanted.notes ?? within(width * 0.24, 280, 380))) : 0;
  const usualBoard = within(Math.min(height * BOARD_SHARE + BOARD_PADDING, height - BESIDES_BOARD + BOARD_PADDING, width - wantedNotes - height * PAGE_SHAPE), BOARD_LEAST, BOARD_MOST);
  const wantedBoard = shown.board ? Math.max(BOARD_LEAST, Math.round(wanted.board ?? usualBoard)) : 0;
  const most = width - PAGE_LEAST;
  const notes = shown.notes ? within(wantedNotes, NOTES_LEAST, most - wantedBoard) : 0;
  const board = shown.board ? within(wantedBoard, BOARD_LEAST, most - notes) : 0;
  return { board, notes };
}

/** Which line between two columns is moved: the one left of the board, or the one left of the notebook. */
export type Edge = 'board' | 'notes';

/** The widths once an edge has been moved to `x`, from the left of the room. Moving it takes from one side and gives to the other. */
export function moveEdge(edge: Edge, x: number, room: Room, wanted: Columns, shown: Shown): Columns {
  const now = columnWidths(room, wanted, shown);
  if (edge === 'board') return { ...wanted, board: within(room.width - x - now.notes, BOARD_LEAST, room.width - now.notes - PAGE_LEAST) };
  if (!shown.board) return { ...wanted, notes: within(room.width - x, NOTES_LEAST, room.width - PAGE_LEAST) };
  const both = now.board + now.notes;
  const notes = within(room.width - x, NOTES_LEAST, both - BOARD_LEAST);
  return { board: both - notes, notes };
}

/** Where an edge is, from the left of the room. */
export function edgeAt(edge: Edge, room: Room, wanted: Columns, shown: Shown): number {
  const now = columnWidths(room, wanted, shown);
  return room.width - now.notes - (edge === 'board' ? now.board : 0);
}

/** What the small board takes of the room at the right of the page, with some air between the two: see `.small-board`. */
const SMALL_BOARD_ROOM = 308;
/** Dragged further to the left than this, it no longer stands beside the page, but where the reader wants it. */
const STILL_BESIDE = 120;

/** What the page leaves free for the small board, which the reader has moved by `x` from its place at the right. */
export function roomForSmallBoard(x: number): number {
  return x < -STILL_BESIDE ? 0 : SMALL_BOARD_ROOM - Math.min(0, x);
}

/** Reads what was stored, leaving out anything that is not a width. */
export function columnsFrom(stored: unknown): Columns {
  const { board, notes } = (stored ?? {}) as { board?: unknown; notes?: unknown };
  const width = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null);
  return { board: width(board), notes: width(notes) };
}
