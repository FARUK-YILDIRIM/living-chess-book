import { Chess } from 'chess.js';
import { bookMovesFrom } from './guess';
import { samePosition, type Anchor } from './notebook';
import type { BookPlace } from './overlay';
import type { BookOverlay, MoveNode } from './types';
import type { LineMove } from './uci';

/** Moves the reader tries away from the book, and how far along them the board stands. */
export interface OwnLine {
  /** The position they start from: the book's, unless only the end of them was kept. */
  start: string;
  moves: readonly LineMove[];
  /** How many of them have been played on the board. */
  at: number;
}

export const ownFen = ({ start, moves, at }: OwnLine): string => moves[at - 1]?.fen ?? start;

export function ownLastMove({ moves, at }: OwnLine): [string, string] | undefined {
  const last = moves[at - 1];
  return last && [last.from, last.to];
}

/** A move as a book writes it by itself, such as `14... Nb6`. The offset is as `numberOffsetAt` gives it. */
export function writeAlone({ san, fen }: LineMove, offset = 0): string {
  const [, side, , , , full] = fen.split(' ');
  const isWhites = side === 'b';
  return `${(isWhites ? Number(full) : Number(full) - 1) + offset}${isWhites ? '.' : '...'} ${san}`;
}

/** The moves up to the board's position, as they are written. */
export const sansOf = ({ moves, at }: OwnLine): string[] => moves.slice(0, at).map((move) => move.san);

/** Moves played one after another, going on along the line where they are the same as in it, and another way where not. */
export function playAlong(line: OwnLine, moves: readonly LineMove[]): OwnLine {
  const isKnown = moves.every((move, i) => line.moves[line.at + i]?.uci === move.uci);
  return { ...line, moves: isKnown ? line.moves : [...line.moves.slice(0, line.at), ...moves], at: line.at + moves.length };
}

/** The line with one more move on the board, or null if the rules do not allow it. */
export function playOwn(line: OwnLine, from: string, to: string, promotion = 'q'): OwnLine | null {
  try {
    const chess = new Chess(ownFen(line));
    const move = chess.move({ from, to, promotion });
    return playAlong(line, [{ san: move.san, fen: chess.fen(), from: move.from, to: move.to, uci: `${move.from}${move.to}${move.promotion ?? ''}` }]);
  } catch {
    return null;
  }
}

export const standAt = (line: OwnLine, at: number): OwnLine => ({ ...line, at: Math.max(0, Math.min(at, line.moves.length)) });

/** Plays written moves from a position, or null if one of them does not fit. */
export function movesOf(start: string, sans: readonly string[]): LineMove[] | null {
  try {
    const chess = new Chess(start);
    return sans.map((san) => {
      const move = chess.move(san);
      // chess.js takes `--` as passing a turn, which is not a move in chess.
      if (move.san === '--') throw new Error('not a move');
      return { san: move.san, fen: chess.fen(), from: move.from, to: move.to, uci: `${move.from}${move.to}${move.promotion ?? ''}` };
    });
  } catch {
    return null;
  }
}

/** Playing moves takes time, and the same ones are asked for with every step. An anchor is never changed in place. */
const played = new WeakMap<Anchor, OwnLine>();

/**
 * The reader's own moves that something was written on. Entries from before they were kept hold only
 * where the moves ended, and so does one whose moves no longer lead there. `from` is the same position
 * as the anchor's own, with the book's present counters.
 */
export function ownLineOf(anchor: Anchor, from: string | null = anchor.bookFen): OwnLine {
  const known = played.get(anchor);
  if (known && (known.start === from || !known.moves.length)) return known;
  const moves = from && anchor.line?.length ? movesOf(from, anchor.line) : null;
  const isRight = moves !== null && samePosition(moves[moves.length - 1]!.fen, anchor.fen);
  const line = isRight ? { start: from!, moves, at: moves.length } : { start: anchor.fen ?? '', moves: [], at: 0 };
  played.set(anchor, line);
  return line;
}

/**
 * How far moves go along with the book from where the board stands, and what is left once the two part.
 * Playing the book's own move is reading on, and only what comes after leaving it is the reader's.
 * `startOf` names the game whose start the board shows, as the games of a book all start alike.
 */
export function alongBook(overlay: BookOverlay, place: BookPlace & { startOf?: string }, moves: readonly LineMove[]): { last: MoveNode | null; rest: readonly LineMove[] } {
  let last: MoveNode | null = null;
  let here: BookPlace = place;
  let count = 0;
  for (; count < moves.length; count += 1) {
    const { fen } = moves[count]!;
    const isFirst = !here.moveId && !here.diagramId;
    const given = isFirst ? overlay.moves.filter((m) => m.id === place.startOf) : bookMovesFrom(overlay, here);
    const next = given.find((move) => samePosition(move.fen, fen));
    if (!next) break;
    last = next;
    here = { moveId: next.id, diagramId: next.diagramId };
  }
  return { last, rest: moves.slice(count) };
}

/**
 * A line the reader tried, written down as an entry of the notebook would be, so that it is found again in
 * the same way and can be kept as it is. It lasts until the book is closed.
 */
export interface Trial {
  /** With the moves in `line`. */
  anchor: Anchor;
}

/** Enough to compare the moves worth a thought, without the list filling up with every move tried. */
const TRIALS_AT_A_PLACE = 5;

const sansIn = ({ anchor }: Trial): readonly string[] => anchor.line ?? [];

const startsWith = (long: readonly string[], short: readonly string[]) => short.length <= long.length && short.every((san, i) => long[i] === san);

/** Whether one line goes on from another, or is the same. */
export const goesOn = (long: readonly LineMove[], short: readonly LineMove[]): boolean => short.length <= long.length && short.every((move, i) => long[i]!.uci === move.uci);

const isSameStart = ({ anchor: a }: Trial, { anchor: b }: Trial) => a.moveId === b.moveId && a.diagramId === b.diagramId && a.bookPage === b.bookPage && samePosition(a.bookFen, b.bookFen);

export const isSameTrial = (a: Trial, b: Trial) => isSameStart(a, b) && sansIn(a).length === sansIn(b).length && startsWith(sansIn(a), sansIn(b));

/** A line tried before from the same place that begins with these moves. */
export const findTrial = (trials: readonly Trial[], begun: Trial): Trial | undefined => trials.find((trial) => isSameStart(trial, begun) && startsWith(sansIn(trial), sansIn(begun)));

/** Remembers what was tried. Playing on makes a line longer, and going over it again changes nothing. */
export function keepTrial(trials: readonly Trial[], tried: Trial): readonly Trial[] {
  if (!sansIn(tried).length || findTrial(trials, tried)) return trials;
  const here = trials.filter((trial) => isSameStart(trial, tried));
  const shorter = here.find((trial) => startsWith(sansIn(tried), sansIn(trial)));
  // It stays on the page where it was begun, whatever page is on the screen by now.
  if (shorter) return trials.map((trial) => (trial === shorter ? { anchor: { ...tried.anchor, page: shorter.anchor.page } } : trial));
  const oldest = here.length >= TRIALS_AT_A_PLACE ? here[0] : null;
  return [...trials.filter((trial) => trial !== oldest), tried];
}
