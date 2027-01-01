import type { MoveToken, Word } from './types';

/** A move as it stands in a book's text. */
export interface PlacedToken {
  token: MoveToken;
  word: Word;
  /** How many brackets it is inside. */
  depth: number;
  /** Which brackets those are, from the outermost. */
  within?: readonly number[];
  /** Counts up at every word of prose, so that moves with the same number have none between them. */
  run: number;
  /** From 0 for regular text to 1 for the weight that main lines are printed in, or for lines of their own. */
  weight: number;
  /** Stands on a line with nothing but moves, and not among prose. */
  isApart?: boolean;
  /** Has no number and no clear sign of being a move, and follows prose: it may only name a square. */
  isLoose: boolean;
}

/** Something in the text that a line can start from. */
export interface Mark {
  /** The place in the list of tokens that it comes before. */
  at: number;
  diagram: number;
  /** A heading that names a diagram printed elsewhere, as solutions do. */
  isHeading: boolean;
  /** Something new surely begins here, so no line goes on through it. */
  isBreak?: boolean;
}

/** Moves that follow one another with nothing between them and with numbers that agree. */
export interface MoveString {
  from: number;
  to: number;
  /** Half-moves from the start of the game to its first move, by the printed numbers. Null when it has none. */
  start: number | null;
  worth: number;
  isMain: boolean;
}

/** What one move in brackets is worth next to one in the main line's weight. */
const BRACKET_WORTH = 0.12;
const LOOSE_WORTH = 0.25;
/** What a break in the numbers costs, in moves. */
const LOST_MOVE_COST = 1;
const LOST_MOVES_COST = 2.5;
const NO_NUMBER_COST = 0.3;
const NEW_GAME_COST = 0.8;
const DIAGRAM_COST = 0.9;
const HEADING_COST = 0.2;
const JUMP_COST = 3.5;
/** A main line goes on just where it stopped, after a diagram or a paragraph of comment. Side lines do so less. */
const EXACT_BONUS = 1.5;
/** A line that goes over numbers just passed is mostly a side line, though a diagram stands before it. */
const OVERLAP_COST = 1.5;
const OVERLAP_REACH = 60;
const LOOK_BACK = 80;
/** Solutions begin with their first moves, so a number that fits says little up to here. */
const MIN_ONWARD_PLY = 3;

/** Half-moves before a numbered move: 0 for `1.e4`, 1 for `1...e5`. */
export function plyOf(token: MoveToken): number | null {
  if (token.moveNumber === null) return null;
  return (token.moveNumber - 1) * 2 + (token.dots >= 3 ? 1 : 0);
}

/** Whether a move can be the one at `expected`. Scans lose dots, so `3.` may stand for `3...`. */
function fits(token: MoveToken, expected: number | null): boolean {
  const ply = plyOf(token);
  if (ply === null || expected === null) return true;
  return ply === expected || (token.dots < 3 && ply + 1 === expected);
}

/** Cuts the text's moves wherever prose, a bracket, another weight or a number that does not follow comes between. */
export function stringsOf(tokens: readonly PlacedToken[], marks: readonly Mark[], hasWeights: boolean): MoveString[] {
  const strings: MoveString[] = [];
  const isMarked = new Set(marks.map((mark) => mark.at));
  let current: MoveString | null = null;
  let expected: number | null = null;
  tokens.forEach((placed, index) => {
    const { token } = placed;
    const before = tokens[index - 1];
    const isNew =
      !current ||
      !before ||
      isMarked.has(index) ||
      before.run !== placed.run ||
      before.depth !== placed.depth ||
      Boolean(before.token.isIdea) !== Boolean(token.isIdea) ||
      (hasWeights && Math.abs(before.weight - placed.weight) > 0.6) ||
      !fits(token, expected) ||
      // Nothing comes before a first move, so what stands there belongs to a title, as in `Colle System, e3`.
      (current.start === null && token.moveNumber !== null && plyOf(token)! < index - current.from);
    if (isNew) {
      current = { from: index, to: index + 1, start: plyOf(token), worth: 0, isMain: false };
      strings.push(current);
      expected = current.start === null ? null : current.start + 1;
    } else {
      current!.to = index + 1;
      // A number later in the string says where all of it is.
      const ply = plyOf(token);
      if (current!.start === null && ply !== null) current!.start = ply - (index - current!.from);
      expected = expected === null ? (ply === null ? null : ply + 1) : expected + 1;
    }
    const weight = hasWeights ? 0.3 + 0.7 * placed.weight : 1;
    current!.worth += token.isIdea ? 0 : weight * (placed.depth > 0 ? BRACKET_WORTH : 1) * (placed.isLoose ? LOOSE_WORTH : 1);
  });
  return strings;
}

/**
 * Finds the main lines among a book's strings of moves. A main line goes on where it stopped, move
 * by move, however much comes in between, while a side line goes back. So of all the ways to go
 * through the strings, the one that gathers the most moves with the fewest breaks in the numbers is
 * the main one. The weight of the print and brackets count too, but neither has to be there.
 *
 * Returns the main lines, each as the strings it is made of.
 */
export function findMainLines(strings: MoveString[], tokens: readonly PlacedToken[], marks: readonly Mark[]): MoveString[][] {
  const count = strings.length;
  const best = new Float64Array(count);
  const previous = new Int32Array(count).fill(-1);
  const isBreak = new Uint8Array(count);
  // Moves with no number are taken to go on from what comes before them, so where they end depends on that.
  const ends = strings.map((string) => (string.start === null ? null : string.start + (string.to - string.from)));
  // The kind of mark that comes last before each string, counted so that two strings can be compared.
  const weights = strings.map((string) => string.worth / Math.max(1, string.to - string.from));
  const marksBefore = new Int32Array(count);
  const headingsBefore = new Int32Array(count);
  const breaksBefore = new Int32Array(count);
  let next = 0;
  let seen = 0;
  let headings = 0;
  let breaksSeen = 0;
  strings.forEach((string, i) => {
    while (next < marks.length && marks[next]!.at <= string.from) {
      seen++;
      if (marks[next]!.isHeading) headings++;
      if (marks[next]!.isBreak) breaksSeen++;
      next++;
    }
    breaksBefore[i] = breaksSeen;
    marksBefore[i] = seen;
    headingsBefore[i] = headings;
  });

  for (let j = 0; j < count; j++) {
    const string = strings[j]!;
    best[j] = string.worth;
    isBreak[j] = 1;
    if (string.worth <= 0) {
      best[j] = -Infinity;
      continue;
    }
    let endHere = ends[j] ?? null;
    for (let i = j - 1; i >= Math.max(0, j - LOOK_BACK); i--) {
      if (best[i] === -Infinity) continue;
      const end = ends[i] ?? null;
      let cost = JUMP_COST;
      let breaks = true;
      const gap = string.start === null || end === null ? null : string.start - end;
      if (gap === null) {
        // With nothing but prose since, a move with no number goes on from the one before.
        if (string.start === null && marksBefore[i] === marksBefore[j]) [cost, breaks] = [NO_NUMBER_COST + (tokens[string.from]!.isLoose ? 1 : 0), false];
        // With no number on either side of a diagram, nothing says that the moves under it go on from those above.
        else if (string.start === null) [cost, breaks] = [DIAGRAM_COST, end === null];
        else [cost, breaks] = [LOST_MOVES_COST, false];
      } else if (gap === 0) [cost, breaks] = [-EXACT_BONUS * weights[i]! * weights[j]!, false];
      else if (gap === 1) [cost, breaks] = [LOST_MOVE_COST, false];
      else if (gap > 1 && gap <= 4) [cost, breaks] = [LOST_MOVES_COST, false];
      const isOver = gap !== null && gap < 0 && gap > -OVERLAP_REACH && string.start! > 1;
      // Going back over moves means that those were not the main line's, so they no longer count for it.
      if (isOver) cost += -gap;
      const restart = headingsBefore[i] !== headingsBefore[j] ? HEADING_COST : string.start === 0 ? NEW_GAME_COST : marksBefore[i] !== marksBefore[j] ? DIAGRAM_COST + (isOver ? OVERLAP_COST : 0) : JUMP_COST + (isOver ? -gap : 0); // prettier-ignore
      // A comment in points, as 1) and 2), looks like the solutions of two exercises. A game that goes on after it with just the right number was not over.
      const isOnward = gap === 0 && string.start! > MIN_ONWARD_PLY;
      if (restart < cost || (breaksBefore[i] !== breaksBefore[j] && !isOnward) || (headingsBefore[i] !== headingsBefore[j] && gap !== 0)) [cost, breaks] = [restart, true];
      const total = best[i]! + string.worth - cost;
      if (total > best[j]!) {
        best[j] = total;
        previous[j] = i;
        isBreak[j] = breaks ? 1 : 0;
        if (string.start === null) endHere = end === null || breaks || marksBefore[i] !== marksBefore[j] ? null : end + (string.to - string.from);
      }
    }
    ends[j] = endHere;
  }

  let at = -1;
  for (let j = 0; j < count; j++) if (best[j]! > -Infinity && (at < 0 || best[j]! >= best[at]!)) at = j;
  const lines: MoveString[][] = [];
  let line: MoveString[] = [];
  while (at >= 0) {
    strings[at]!.isMain = true;
    line.unshift(strings[at]!);
    if (isBreak[at] || previous[at]! < 0) {
      lines.unshift(line);
      line = [];
    }
    at = previous[at]!;
  }
  return lines;
}
