import { diagramBehind, diagramFen, type BookPlace } from './overlay';
import { isStructure } from '../vision/placement';
import type { BookOverlay, Diagram } from './types';
import { positionState } from './uci';

/** A place on the page as it is drawn on screen, in pixels from the page's top left corner. */
export interface PixelRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** From this size of square a piece is easy to pick up, with a mouse or a finger. */
const EASY_SQUARE = 44;
const PAGE_MARGIN = 8;

/**
 * True when what was read from a diagram may be wrong. A live board covers the printed drawing, and
 * with it the only thing that would show the mistake, so such a diagram is corrected first.
 */
export function isDiagramDoubtful(overlay: BookOverlay, diagram: Diagram): boolean {
  if (overlay.review.some((item) => item.targetId === diagram.id)) return true;
  // Nothing can be played on the pawns alone, but they can be looked at.
  if (isStructure(diagram.placement)) return false;
  if (diagram.issues.length) return true;
  const fen = diagramFen(overlay, diagram.id);
  return fen === null || positionState(fen) === 'impossible';
}

/** The diagram on this page that the board is at, or that its line last came past. Null if there is none to bring to life. */
export function liveDiagram(overlay: BookOverlay, place: BookPlace, page: number): Diagram | null {
  const diagram = diagramBehind(overlay, place, page);
  return diagram && !isDiagramDoubtful(overlay, diagram) ? diagram : null;
}

/** Whether a board of this width is too small to play on with ease. */
export const isSmallBoard = (width: number) => width < EASY_SQUARE * 8;

/**
 * A square board over a diagram's box, which is rarely quite square itself. Its squares are whole
 * pixels, as Chessground draws them, or it would leave a gap at two of its edges. It is rounded up, so
 * that nothing of the printed frame shows around it.
 */
export function boardRect(box: PixelRect): PixelRect {
  const size = Math.ceil(Math.max(box.width, box.height) / 8) * 8;
  return { left: box.left + (box.width - size) / 2, top: box.top + (box.height - size) / 2, width: size, height: size };
}

/** Where a column of tools goes: right of the board, or left of it at the edge of the page, or below it if neither has room. */
export function toolsPlace(board: PixelRect, page: { width: number }, tools: { width: number; gap: number }): { left: number; top: number; isBelow: boolean } {
  const right = board.left + board.width + tools.gap;
  if (right + tools.width <= page.width) return { left: right, top: board.top, isBelow: false };
  const left = board.left - tools.gap - tools.width;
  if (left >= 0) return { left, top: board.top, isBelow: false };
  return { left: board.left, top: board.top + board.height + tools.gap, isBelow: true };
}

/**
 * A larger board at the same diagram, kept on the page. It grows upwards, because the moves to
 * follow are printed below the diagram and must stay in sight.
 */
export function enlargedRect(rect: PixelRect, page: { width: number; height: number }): PixelRect {
  const room = Math.min(page.width, page.height) - PAGE_MARGIN * 2;
  const size = Math.max(rect.width, Math.min(EASY_SQUARE * 8, Math.floor(room / 8) * 8));
  const within = (value: number, length: number) => Math.min(Math.max(PAGE_MARGIN, value), Math.max(PAGE_MARGIN, length - size - PAGE_MARGIN));
  return {
    left: within(rect.left + (rect.width - size) / 2, page.width),
    top: within(rect.top + rect.height - size, page.height),
    width: size,
    height: size,
  };
}
