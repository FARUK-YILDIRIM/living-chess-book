import type { BoardPlace } from '../core/annotatedLine';
import type { OwnLine } from '../core/ownLine';

/** Where the board is in the book, and what the reader is trying from there. */
export interface BoardState extends BoardPlace {
  /** Moves of the reader's own, or null while the board follows the book. */
  own: OwnLine | null;
  /** Where the book's move came from and went. */
  lastMove?: [string, string] | undefined;
}

export const EMPTY_BOARD: BoardState = { moveId: null, diagramId: null, own: null };
