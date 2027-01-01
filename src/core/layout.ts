import type { Box, Word } from './types';

/** Words of one line with only ordinary gaps between them, such as a line of one column. */
export interface Segment {
  words: Word[];
  box: Box;
}

const heightOf = (box: Box) => box.y1 - box.y0;
const middleOf = (box: Box) => (box.y0 + box.y1) / 2;

/** A gap this many times the height of the text separates columns and table cells, and not words. */
const WIDE_GAP = 1.6;
/** Lines that may run across the space between two columns, such as headings, as a share of all. */
const MAX_CROSSING = 0.12;
const MIN_COLUMN_SHARE = 0.22;
const MIN_COLUMN_LINES = 6;
/** A line with fewer words than this says little about how wide the text is. */
const WORDS_OF_A_LINE = 4;

export function segmentsOf(words: readonly Word[]): Segment[] {
  const segments: Segment[] = [];
  for (const word of words) {
    const last = segments.at(-1);
    const before = last?.words.at(-1);
    const height = Math.max(4, Math.min(heightOf(word.box), before ? heightOf(before.box) : Infinity));
    const isNext = before && Math.abs(middleOf(before.box) - middleOf(word.box)) < height * 0.6 && word.box.x0 >= before.box.x0 && word.box.x0 - before.box.x1 < height * WIDE_GAP;
    if (last && isNext) {
      last.words.push(word);
      last.box = { x0: Math.min(last.box.x0, word.box.x0), y0: Math.min(last.box.y0, word.box.y0), x1: Math.max(last.box.x1, word.box.x1), y1: Math.max(last.box.y1, word.box.y1) };
    } else segments.push({ words: [word], box: { ...word.box } });
  }
  return segments;
}

/**
 * A list of moves in two columns, White's and Black's, reads across. Its left half has the numbers,
 * and each move on the right stands on the line of one on the left.
 */
function isMoveTable(left: readonly Segment[], right: readonly Segment[]): boolean {
  const numbered = left.filter((segment) => /^\d{1,3}[.\u2026)]?/.test(segment.words[0]!.text));
  if (numbered.length < left.length * 0.4) return false;
  const paired = right.filter((segment) => segment.words.length <= 5 && !/^\d{1,3}[.\u2026]/.test(segment.words[0]!.text) && left.some((other) => Math.abs(middleOf(other.box) - middleOf(segment.box)) < heightOf(segment.box) * 0.5));
  return paired.length >= right.length * 0.6;
}

const isSentence = (segment: Segment) => segment.words.length >= WORDS_OF_A_LINE;

/** Diagrams printed down one side, with only a number or a name to each, belong to the text beside them. */
const isMargin = (side: readonly Segment[], text: readonly Segment[]) => side.filter(isSentence).length < 3 && text.filter(isSentence).length >= MIN_COLUMN_LINES;

/** Where the space between two columns is, or null on a page with one. */
function findGutter(segments: readonly Segment[], boards: readonly Box[]): number | null {
  if (segments.length < MIN_COLUMN_LINES * 2) return null;
  const x0 = Math.min(...segments.map((segment) => segment.box.x0));
  const x1 = Math.max(...segments.map((segment) => segment.box.x1));
  const line = segments.map((segment) => heightOf(segment.box)).sort((a, b) => a - b)[Math.floor(segments.length / 2)]!;
  const total = segments.length;
  let best: { x: number; crossing: number; width: number } | null = null;
  let run: number[] = [];
  const settle = () => {
    if (!run.length) return;
    const x = (run[0]! + run.at(-1)!) / 2;
    const crossing = segments.filter((segment) => segment.box.x0 < x - 1 && segment.box.x1 > x + 1).length;
    const width = run.at(-1)! - run[0]!;
    if (!best || crossing < best.crossing || (crossing === best.crossing && width > best.width)) best = { x, crossing, width };
    run = [];
  };
  let level = Infinity;
  for (let x = x0 + (x1 - x0) * 0.3; x <= x0 + (x1 - x0) * 0.7; x += 1) {
    const crossing = segments.filter((segment) => segment.box.x0 < x - 1 && segment.box.x1 > x + 1).length + boards.filter((board) => board.x0 < x - 1 && board.x1 > x + 1).reduce((sum, board) => sum + heightOf(board) / line / 2, 0);
    if (crossing > total * MAX_CROSSING) {
      settle();
      level = Infinity;
      continue;
    }
    if (crossing !== level) settle();
    level = crossing;
    run.push(x);
  }
  settle();
  const found = best as { x: number; crossing: number; width: number } | null;
  if (!found) return null;
  const left = segments.filter((segment) => segment.box.x1 <= found.x + 1);
  const right = segments.filter((segment) => segment.box.x0 >= found.x - 1);
  const boardLines = (side: (board: Box) => boolean) => boards.filter(side).reduce((sum, board) => sum + heightOf(board) / line, 0);
  const leftSize = left.length + boardLines((board) => board.x1 <= found.x + 1);
  const rightSize = right.length + boardLines((board) => board.x0 >= found.x - 1);
  const least = Math.max(MIN_COLUMN_LINES, total * MIN_COLUMN_SHARE);
  if (leftSize < least || rightSize < least || left.length < 3 || right.length < 3) return null;
  if (isMargin(left, right) || isMargin(right, left)) return null;
  return isMoveTable(left, right) ? null : found.x;
}

/** Where something stands in the order a page is read in: smaller comes first. */
export type Place = readonly [band: number, column: number, y: number];

export const isBefore = (a: Place, b: Place) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

export interface PageLayout {
  /** The words in the order they are read. */
  words: Word[];
  /** Where a box on the page comes in that order, judged by its top edge. */
  placeOf: (box: Box) => Place;
  gutter: number | null;
  /** How far right the lines go where a box is: to the edge of its column, or to a diagram beside it. */
  edgeAt: (box: Box) => number;
  /** Where a diagram comes in that order: before what is printed under it, or before a text of its own beside it. */
  placeOfBoard: (board: Box) => Place;
}

/** This many lines of text next to a board are about it, and fewer when they hold moves. */
const LINES_BESIDE = 3;
const LINES_ABOVE = 6;

/** A PDF whose words jump back up the page this often, as a share, does not store them in reading order. */
const MAX_JUMPS = 0.03;

/**
 * Works out how a page is read. A PDF usually stores its words in reading order, and that order is
 * kept when it makes sense. The columns are needed all the same, to know which words a diagram in
 * one of them comes before.
 */
export function layOut(words: readonly Word[], boards: readonly Box[]): PageLayout {
  const segments = segmentsOf(words);
  const gutter = findGutter(segments, boards);
  const wide = gutter === null ? [] : segments.filter((segment) => segment.box.x0 < gutter - 1 && segment.box.x1 > gutter + 1).map((segment) => middleOf(segment.box)).concat(boards.filter((board) => board.x0 < gutter - 1 && board.x1 > gutter + 1).map(middleOf)).sort((a, b) => a - b); // prettier-ignore
  const placeOf = (box: Box): Place => {
    if (gutter === null) return [0, 0, box.y0];
    // What runs across both columns ends the columns above it, and starts new ones below.
    const middle = middleOf(box);
    const above = wide.filter((y) => y < middle - 1).length;
    if (box.x0 < gutter - 1 && box.x1 > gutter + 1) return [above * 2 + 1, 0, box.y0];
    return [above * 2, box.x0 >= gutter - 1 ? 1 : 0, box.y0];
  };

  const edges = new Map<string, { real: number; any: number }>();
  const columnOf = (box: Box) => placeOf(box).slice(0, 2).join();
  for (const { box, words: own } of segments) {
    const edge = edges.get(columnOf(box)) ?? { real: -Infinity, any: -Infinity };
    edge.any = Math.max(edge.any, box.x1);
    if (own.length >= WORDS_OF_A_LINE) edge.real = Math.max(edge.real, box.x1);
    edges.set(columnOf(box), edge);
  }
  const edgeAt = (box: Box) => {
    const { real, any } = edges.get(columnOf(box)) ?? { real: Infinity, any: Infinity };
    const beside = boards.filter((board) => board.x0 >= box.x1 - 2 && middleOf(box) > board.y0 && middleOf(box) < board.y1).map((board) => board.x0 - heightOf(box));
    return Math.min(Number.isFinite(real) ? real : any, ...beside);
  };

  const placeOfBoard = (board: Box): Place => {
    const [band, column] = placeOf(board);
    const under: Place = [band, column, board.y1 - 2];
    if (gutter !== null) return under;
    const beside = segments.filter((segment) => segment.words.length > 1 && (segment.box.x0 >= board.x1 - 1 || segment.box.x1 <= board.x0 + 1)).sort((a, b) => b.box.y0 - a.box.y0);
    const level = beside.filter((segment) => middleOf(segment.box) > board.y0 && middleOf(segment.box) < board.y1);
    if (level.length < LINES_BESIDE && !level.some((segment) => /\d[.\u2026 ]*\S{0,3}[a-h][1-8]/.test(segment.words.map((word) => word.text).join(' ')))) return under;
    // What is beside it may begin a little higher, with the names of the players.
    let top = Math.min(...level.map((segment) => segment.box.y0));
    for (const segment of beside) {
      if (segment.box.y0 >= top || board.y0 - segment.box.y0 > heightOf(segment.box) * LINES_ABOVE) continue;
      if (top - segment.box.y1 < heightOf(segment.box) * 1.6) top = segment.box.y0;
    }
    return [band, column, Math.min(top, board.y0) - 1];
  };

  let jumps = 0;
  for (let i = 1; i < segments.length; i++) {
    const before = placeOf(segments[i - 1]!.box);
    const here = placeOf(segments[i]!.box);
    if (before[0] > here[0] || (before[0] === here[0] && (before[1] > here[1] || (before[1] === here[1] && before[2] > here[2] + heightOf(segments[i]!.box) * 1.5)))) jumps++;
  }
  if (jumps <= Math.max(2, segments.length * MAX_JUMPS)) return { words: words.slice(), placeOf, gutter, edgeAt, placeOfBoard };

  const placed = segments.map((segment) => ({ segment, place: placeOf(segment.box) }));
  placed.sort((a, b) => {
    const [band, column] = [a.place[0] - b.place[0], a.place[1] - b.place[1]];
    if (band || column) return band || column;
    const isSameLine = Math.abs(middleOf(a.segment.box) - middleOf(b.segment.box)) < Math.min(heightOf(a.segment.box), heightOf(b.segment.box)) * 0.5;
    return isSameLine ? a.segment.box.x0 - b.segment.box.x0 : a.place[2] - b.place[2];
  });
  return { words: placed.flatMap(({ segment }) => segment.words), placeOf, gutter, edgeAt, placeOfBoard };
}

/** How far outside a board its letters and numbers can stand, in squares. */
const COORDINATE_REACH = 1.1;
/** How far outside a board its frame can be, when it is typed in the same font. */
const FRAME_REACH = 1.6;

export interface BoardWords {
  /** Words that are not on a board or part of its edge. */
  outside: Word[];
  /** True if a board's own letters or numbers say that Black is at the bottom, and null if it has none. */
  turned: (boolean | null)[];
  /** Words that a board covers and that are not its own, such as a caption hidden beneath it. */
  beneath: Word[][];
}

const isInside = ({ box }: Word, board: Box) => (box.x0 + box.x1) / 2 > board.x0 - 1 && (box.x0 + box.x1) / 2 < board.x1 + 1 && middleOf(box) > board.y0 - 1 && middleOf(box) < board.y1 + 1;

/** A diagram's font may name a mark or two elsewhere, but no more of the text than this. */
const MAX_FONT_OUTSIDE = 0.1;

/**
 * The fonts that diagrams are typed in, whose letters are each as high as a square. The hidden text of a
 * scan has one font for everything, so a font that the page's text is set in is none of them.
 */
function chessFonts(words: readonly Word[], boards: readonly Box[]): Set<string> {
  const fonts = new Set<string>();
  const isByBoard = ({ box }: Word) =>
    boards.some((board) => {
      const reach = ((board.x1 - board.x0) / 8) * FRAME_REACH;
      return box.x1 > board.x0 - reach && box.x0 < board.x1 + reach && middleOf(box) > board.y0 - reach && middleOf(box) < board.y1 + reach;
    });
  const outside = new Map<string, number>();
  for (const word of words) if (word.font && !isByBoard(word)) outside.set(word.font, (outside.get(word.font) ?? 0) + word.text.length);
  for (const board of boards) {
    const square = (board.x1 - board.x0) / 8;
    const counts = new Map<string, number>();
    for (const word of words) {
      const height = heightOf(word.box) / square;
      if (word.font && height > 0.8 && height < 1.25 && isInside(word, board)) counts.set(word.font, (counts.get(word.font) ?? 0) + word.text.length);
    }
    for (const [font, count] of counts) if (count >= 16 && (outside.get(font) ?? 0) <= count * MAX_FONT_OUTSIDE) fonts.add(font);
  }
  return fonts;
}

/**
 * Takes a page's diagrams out of its words. A diagram set in a chess font is made of letters, and
 * its coordinates are words too. Neither belongs to the text, but the coordinates tell which way
 * the board is turned.
 */
export function takeBoardsOut(words: readonly Word[], boards: readonly Box[]): BoardWords {
  const taken = new Set<Word>();
  const fonts = chessFonts(words, boards);
  const beneath: Word[][] = boards.map(() => []);
  const texts = segmentsOf(words.filter((word) => !word.font || !fonts.has(word.font)));
  const turned = boards.map((board, index) => {
    // A line that is partly on the board is beneath it as a whole.
    beneath[index] = texts.flatMap((line) => (line.words.some((word) => isInside(word, board)) ? line.words : []));
    const square = (board.x1 - board.x0) / 8;
    const reach = square * COORDINATE_REACH;
    const evidence: number[] = [];
    const files: { letter: string; x: number; word: Word }[] = [];
    const ranks: { digit: number; y: number; word: Word }[] = [];
    for (const word of words) {
      const x = (word.box.x0 + word.box.x1) / 2;
      const y = middleOf(word.box);
      if (isInside(word, board)) {
        taken.add(word);
        continue;
      }
      const isFrame = word.font !== undefined && fonts.has(word.font) && word.box.x1 > board.x0 - square * FRAME_REACH && word.box.x0 < board.x1 + square * FRAME_REACH && y > board.y0 - square * FRAME_REACH && y < board.y1 + square * FRAME_REACH;
      if (isFrame) taken.add(word);
      if (x < board.x0 - reach || x > board.x1 + reach || y < board.y0 - reach || y > board.y1 + reach) continue;
      const isBeside = y > board.y0 - 1 && y < board.y1 + 1;
      const isOverOrUnder = x > board.x0 - 1 && x < board.x1 + 1;
      // No word of a text is as wide as a board, but a line of its frame is.
      if (isOverOrUnder && word.box.x1 - word.box.x0 > (board.x1 - board.x0) * 0.95) taken.add(word);
      // All eight can be one word, spread out over the width of the board, with the corners of a frame.
      const letters = word.text.toLowerCase().match(/^x?(abcdefgh|hgfedcba)y?$/)?.[1];
      if (isOverOrUnder && letters) {
        taken.add(word);
        evidence.push(letters[0] === 'h' ? 1 : -1);
      } else if (isOverOrUnder && /^[a-h]$/i.test(word.text)) files.push({ letter: word.text.toLowerCase(), x, word });
      else if (isBeside && /^[1-8]$/.test(word.text)) ranks.push({ digit: Number(word.text), y, word });
    }
    // Each letter votes by whether it stands over its own file, or over the one across from it.
    const vote = (index: number, position: number) => {
      if (Math.abs(position - index) < 0.45) return -1;
      return Math.abs(position - (7 - index)) < 0.45 ? 1 : 0;
    };
    const fileVotes = files.map((file) => ({ word: file.word, vote: vote(file.letter.charCodeAt(0) - 97, (file.x - board.x0) / square - 0.5) }));
    const rankVotes = ranks.map((rank) => ({ word: rank.word, vote: vote(8 - rank.digit, (rank.y - board.y0) / square - 0.5) }));
    for (const votes of [fileVotes, rankVotes]) {
      const real = votes.filter((v) => v.vote !== 0);
      if (real.length < 3) continue;
      for (const { word, vote: cast } of real) {
        taken.add(word);
        evidence.push(cast);
      }
    }
    const sum = evidence.reduce((a, b) => a + b, 0);
    return Math.abs(sum) >= 3 || (evidence.length === 1 && sum !== 0) ? sum > 0 : null;
  });
  return { outside: words.filter((word) => !taken.has(word)), turned, beneath };
}
