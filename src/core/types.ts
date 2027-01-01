import type { DescriptiveMove } from './descriptive';

/** A rectangle in PDF page points, with the origin at the top left. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A word from a PDF text layer. Held in memory during analysis, never persisted. */
export interface Word {
  text: string;
  page: number;
  box: Box;
  /** Share of dark pixels in the word's box, used to tell bold text from regular. */
  ink: number;
  /** True when a piece symbol seems to have been lost before this word's square. */
  glyphLost?: boolean;
  /** The font it is set in, by the name the PDF gives it. A scan's hidden text has one for everything. */
  font?: string;
  /** Where in `text` the font changes, as it does between a move and a sign from a font of signs. */
  breaks?: number[];
  /** What the name of its font says of its weight, for a font that has a name. */
  isBold?: boolean;
}

/** A move as read from text, before it is matched against a position. */
export interface MoveToken {
  moveNumber: number | null;
  dots: number;
  /** The text in front of the square, which identifies the piece in this book. */
  key: string;
  fromFile: string | null;
  /** The rank it moves from, if the text gives it. */
  fromRank?: string;
  /** The text gives the square it moves from in full, as in `e2-e4`. */
  isFull?: boolean;
  capture: boolean;
  to: string | null;
  /** For a pawn's capture that names only files, such as `exd`. */
  toFile?: string;
  promotion: boolean;
  /** The text that names the new piece. */
  promotionKey?: string;
  castle: 'k' | 'q' | null;
  /** Marked as not played: the idea behind a move, or a better one instead of it. */
  isIdea?: boolean;
  /** Made of letters alone, so a move only if its digit was misread, as in `Rel` for `Re1`. */
  isWord?: boolean;
  /** Marks after the move, such as `!` and `±`, by their standard numbers. */
  nags?: number[];
  /** The text says that it gives check. */
  isCheck?: boolean;
  /** `Castles` with no side named. */
  isEitherCastle?: boolean;
  /** A move in the old English notation, which names squares from the mover's side. */
  descriptive?: DescriptiveMove;
}

export type Color = 'w' | 'b';

export interface Diagram {
  id: string;
  page: number;
  box: Box;
  /** The piece placement field of a FEN. */
  placement: string;
  sideToMove: Color | null;
  /** The caption or heading of the diagram, such as `problem 17`. */
  label: string | null;
  /** Reasons the position cannot be right. Empty when it passes all checks. */
  issues: string[];
  /** The lowest square confidence on the board, from 0 to 1. */
  confidence: number;
  /** Printed with Black at the bottom. `placement` is written from White's side all the same. */
  fromBlack?: boolean;
  /** The move of the book's own line that leads to this position, if there is one. */
  afterMoveId?: string;
  /** Where the side to move was found. Missing when nothing gives it, and it was only assumed. */
  sideFrom?: SideSource;
}

/** Words by the diagram, a printed mark, the moves around it, or the reader. */
export type SideSource = 'caption' | 'mark' | 'moves' | 'reader';

/** One move in a book's move tree. */
export interface MoveNode {
  id: string;
  parentId: string | null;
  /** The diagram the line starts from, or null for the initial position. */
  diagramId: string | null;
  san: string;
  /** The position after this move. */
  fen: string;
  page: number;
  box: Box;
  isMainLine: boolean;
  confidence: Confidence;
  /** Added to the position's move number to get the number printed in the book. */
  numberOffset?: number;
  /** Set when a reader corrected this move, or a model read it. See ADR-0010. */
  source?: MoveSource;
  /** Marks the book prints after the move, such as `!` and `±`, by their standard numbers. */
  nags?: number[];
}

export type MoveSource = 'reader' | 'llm';

export type Confidence = 'high' | 'low';

export type ReviewReason =
  | 'invalid-diagram'
  | 'low-confidence-diagram'
  | 'low-confidence-move'
  | 'unresolved-move';

/** Something the app could not settle, and asks the reader to check. */
export interface ReviewItem {
  id: string;
  reason: ReviewReason;
  page: number;
  box: Box;
  targetId: string | null;
}

/**
 * What the app stores about a book. It deliberately has no field for book text
 * or page images: see ADR-0006.
 */
export interface BookOverlay {
  schemaVersion: 1;
  /** SHA-256 of the PDF bytes. */
  bookHash: string;
  pageCount: number;
  diagrams: Diagram[];
  moves: MoveNode[];
  review: ReviewItem[];
}
