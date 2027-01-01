import { colorsOfLetters, diagramNumbers, isAfterCaption, labelAt, sidesOfChapters, turnLetters } from './captions';
import { isDescriptive, joinDescriptive, readDescriptive } from './descriptive';
import { isBefore, layOut, takeBoardsOut, type PageLayout, type Place } from './layout';
import type { Mark, PlacedToken } from './mainLine';
import { findNotation } from './notation';
import { uprightness } from './orientation';
import { isSameLine, mergeWords, readMove } from './tokens';
import type { Box, Color, Diagram, Word } from './types';

const MAYBE_TURNED = -3;
/** Below this, a position is so odd with White at the bottom that it must have been printed the other way. */
const SURELY_TURNED = -9;
const MAX_MOVE_NUMBER = 250;
const MIN_BOLD_GAP = 0.06;
/**
 * Finds the ink level that separates bold main lines from regular text, or null when
 * the book does not use two weights.
 */
export function boldThreshold(inks: readonly number[]): number | null {
  if (inks.length < 2) return null;
  const sorted = inks.slice().sort((a, b) => a - b);

  let bestGapScore = -1;
  let threshold = 0;
  let means: [number, number] = [0, 0];
  const total = sorted.reduce((a, b) => a + b, 0);
  let leftSum = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    leftSum += sorted[i]!;
    const leftCount = i + 1;
    const rightCount = sorted.length - leftCount;
    const leftMean = leftSum / leftCount;
    const rightMean = (total - leftSum) / rightCount;
    const score = leftCount * rightCount * (rightMean - leftMean) ** 2;
    if (score > bestGapScore) {
      bestGapScore = score;
      threshold = (sorted[i]! + sorted[i + 1]!) / 2;
      means = [leftMean, rightMean];
    }
  }
  return means[1] - means[0] >= MIN_BOLD_GAP ? threshold : null;
}

/** A diagram as it was read, before the text around it has had its say. */
export interface DiagramReading extends Diagram {
  /** What the letters and numbers on a board's edge say: true with Black at the bottom. */
  turned?: boolean | null;
  /** How sure the picture is of each square, a8 first as it is printed. */
  sureness?: readonly number[];
}

export interface AnalyzeInput {
  /** The words of each page, in the order the PDF stores them. */
  pages: readonly (readonly Word[])[];
  diagrams: readonly DiagramReading[];
}

/** A book's moves and diagrams in the order they are read, and what is printed about them. */
export interface BookText {
  tokens: PlacedToken[];
  marks: Mark[];
  /** Every word of the text, and how many of them come before each mark. */
  words: Word[];
  wordsBefore: number[];
  hasWeights: boolean;
  /** For each diagram, the ways it can be turned, the likelier first. */
  turns: boolean[][];
  /** The diagrams' own numbers and names. */
  labels: (string | null)[];
  /** The side a caption or a letter by the diagram gives the move to. */
  sides: (Color | null)[];
  sideFrom: Diagram['sideFrom'][];
  /** The diagrams in the order they are read in. */
  order: number[];
}

const isProse = (text: string) => /^\p{L}{2,}|\p{L}{3}/u.test(text);
const NUMBER_AT_START = /^[(#]?(\d{1,4}(?:[-.]\d{1,3})?)[.):\]]{0,2}$/;

/** The name of each diagram: the one it has in words, or the number that is printed by it. */
function labelsOf(pages: readonly (readonly Word[])[], diagrams: readonly DiagramReading[]): (string | null)[] {
  const unnamed = diagrams.flatMap((diagram, index) => (diagram.label ? [] : [index]));
  const numbers = diagramNumbers(pages, unnamed.map((index) => diagrams[index]!));
  const labels = diagrams.map((diagram) => diagram.label);
  unnamed.forEach((index, i) => {
    if (numbers[i]) labels[index] = `diagram ${numbers[i]}`;
  });
  return labels;
}

const numberOfLabel = (label: string | null) => label?.split(' ')[1] ?? null;

/** A share of bold moves below this, or above what is left of it, does not tell main lines from the rest. */
const MIN_SHARE_OF_WEIGHT = 0.03;

/**
 * How heavily each move is printed, from 0 to 1, or null for a book with one weight. The names of fonts say
 * it where they are known. Otherwise it comes from a picture of the page, with words of one font judged together.
 */
function weightsOf(tokens: readonly PlacedToken[]): number[] | null {
  const bold = tokens.filter(({ word }) => word.isBold).length;
  const isNamed = tokens.length > 0 && tokens.every(({ word }) => word.isBold !== undefined);
  if (isNamed && bold >= tokens.length * MIN_SHARE_OF_WEIGHT && bold <= tokens.length * (1 - MIN_SHARE_OF_WEIGHT)) return tokens.map(({ word }) => (word.isBold ? 1 : 0));
  const byFont = new Map<string, number[]>();
  for (const { word } of tokens) {
    if (!word.font) continue;
    const own = byFont.get(word.font);
    if (own) own.push(word.ink);
    else byFont.set(word.font, [word.ink]);
  }
  const usual = new Map([...byFont].filter(([, inks]) => inks.length >= 6 && byFont.size > 1).map(([font, inks]) => [font, inks.sort((a, b) => a - b)[Math.floor(inks.length / 2)]!]));
  const inks = tokens.map(({ word }) => (word.font ? (usual.get(word.font) ?? word.ink) : word.ink));
  const threshold = boldThreshold(inks);
  if (threshold === null) return null;
  return inks.map((ink, index) => {
    const token = tokens[index]!;
    if (token.word.font && usual.has(token.word.font)) return ink >= threshold ? 1 : 0;
    // One word of a scan can look lighter or darker than it is, and its neighbors are good evidence.
    const around = [index - 1, index, index + 1].flatMap((i) => (tokens[i] && tokens[i]!.run === token.run ? [inks[i]!] : [])).sort((a, b) => a - b);
    return Math.min(1, Math.max(0, (around[Math.floor(around.length / 2)]! - (threshold - WEIGHT_MARGIN)) / WEIGHT_MARGIN));
  });
}

/** Tokens this far under the bold threshold are clearly regular text. */
const WEIGHT_MARGIN = 0.03;

/** One page, ready to be read from its first word to its last. */
interface PageText {
  words: Word[];
  layout: PageLayout;
  /** Its diagrams, from the first to the last, each with the word it comes before. */
  diagrams: { diagram: number; at: number }[];
  /** Words of captions that lead up to a diagram. */
  captions: Set<Word>;
}

/** Lays out the pages, and takes their diagrams out of the text. */
function layOutPages({ pages, diagrams }: AnalyzeInput, join: (layout: PageLayout) => Word[], onBoard: (diagram: number, isTurned: boolean | null) => void, onLetter: (diagram: number, letter: string) => void): PageText[] {
  return pages.map((pageWords, page) => {
    const here = diagrams.flatMap((diagram, index) => (diagram.page === page ? [index] : []));
    const boxes = here.map((index) => diagrams[index]!.box);
    const { outside, turned } = takeBoardsOut(pageWords, boxes);
    here.forEach((diagram, i) => onBoard(diagram, turned[i]!));
    for (const { board, letter } of turnLetters(outside, boxes)) onLetter(here[board]!, letter);

    const layout = layOut(outside, boxes);
    const words = join(layout);
    const places = words.map((word) => layout.placeOf(word.box));
    const placeOf = (index: number) => layout.placeOfBoard(diagrams[index]!.box);
    const inOrder = here.slice().sort((a, b) => isBefore(placeOf(a), placeOf(b)));
    return { words, layout, diagrams: inOrder.map((diagram) => ({ diagram, at: placeAmong(places, placeOf(diagram)) })), captions: afterCaptions(words, boxes) };
  });
}

/** Words of one line this far apart, in heights of the text, belong to different things. */
const FAR_OFF = 3;

/** How far above or below a diagram its own name can be, in squares. */
const OWN_CAPTION = 3.4;

/** Whether a word is part of what is printed over or under a board. */
function isCaptionOf(word: Word, board: Box): boolean {
  const square = (board.x1 - board.x0) / 8;
  const isAcross = word.box.x1 > board.x0 - square * 2 && word.box.x0 < board.x1 + square;
  return isAcross && word.box.y1 > board.y0 - square * OWN_CAPTION && word.box.y0 < board.y1 + square * OWN_CAPTION;
}

/** How many words the line that starts at an index has, leaving out signs. */
function lengthOfLine(words: readonly Word[], index: number): number {
  let end = index + 1;
  while (end < words.length && isSameLine(words[end - 1]!.box, words[end]!.box) && words[end]!.box.x0 >= words[end - 1]!.box.x0) end++;
  return words.slice(index, end).filter((word) => /[\p{L}\p{N}]/u.test(word.text)).length;
}

/**
 * Some books print their diagrams in the margin, and name each on a line of its own in the text where it
 * belongs. That line then says where it stands, and not the drawing. Gives page and word for each.
 */
function namedPlaces(texts: readonly PageText[], diagrams: readonly DiagramReading[], byLabel: ReadonlyMap<string, readonly number[]>): Map<number, { page: number; at: number }> {
  const places = new Map<number, { page: number; at: number }>();
  texts.forEach(({ words }, page) => {
    words.forEach((word, at) => {
      const label = labelAt(words, at);
      const named = label && lengthOfLine(words, at) <= 3 ? byLabel.get(label) : undefined;
      if (!named || (at > 0 && isSameLine(words[at - 1]!.box, word.box) && words[at - 1]!.box.x0 < word.box.x0 && /[\p{L}\p{N}]/u.test(words[at - 1]!.text) && word.box.x0 - words[at - 1]!.box.x1 < (word.box.y1 - word.box.y0) * 1.6)) return;
      const near = named.filter((diagram) => Math.abs(diagrams[diagram]!.page - page) <= 1);
      if (near.some((diagram) => diagrams[diagram]!.page === page && isCaptionOf(word, diagrams[diagram]!.box))) return;
      // A solution on the next page has a heading just like it, but a diagram for the text has one name in words by it.
      for (const diagram of near) if (diagrams[diagram]!.page === page && !places.has(diagram)) places.set(diagram, { page, at });
    });
  });
  return places;
}

/** Words from a bracket to where it must have been closed. */
const LONGEST_BRACKET = 600;

interface Bracket {
  id: number;
  sign: string;
  at: number;
  isClosed: boolean;
  /** The paragraph it was opened in has ended. */
  isPast: boolean;
}

/**
 * Keeps count of brackets. One can go on over diagrams and pages, but a scan also loses some. So whether a
 * bracket counts is only known once it is closed. One that never is counts to the end of its paragraph.
 */
class Brackets {
  private open: Bracket[] = [];
  private at = 0;
  private count = 0;

  /** Goes on to the next word. Tells, once all is read, which brackets are around the move in it. */
  read(text: string): () => number[] {
    this.at++;
    this.open = this.open.filter((bracket) => this.at - bracket.at < LONGEST_BRACKET);
    const start = text.search(/[\p{L}\p{N}♔-♟]/u);
    let around: { bracket: Bracket; isPast: boolean }[] | null = null;
    const look = () => (around = this.open.map((bracket) => ({ bracket, isPast: bracket.isPast })));
    [...text].forEach((sign, i) => {
      if (i === start) look();
      if (sign === '(' || sign === '[') this.open.push({ id: this.count++, sign, at: this.at, isClosed: false, isPast: false });
      if (sign === ')' || sign === ']') this.close(sign === ')' ? '(' : '[');
    });
    const found = around ?? look();
    return () => found.filter(({ bracket, isPast }) => bracket.isClosed || !isPast).map(({ bracket }) => bracket.id);
  }

  private close(sign: string) {
    // Scans take one kind for the other, so any will do if there is none of its own.
    let index = this.open.length - 1;
    while (index >= 0 && this.open[index]!.sign !== sign) index--;
    if (index < 0) index = this.open.length - 1;
    if (index < 0) return;
    this.open[index]!.isClosed = true;
    this.open = this.open.slice(0, index);
  }

  endParagraph() {
    for (const bracket of this.open) bracket.isPast = true;
  }

  clear() {
    this.open = [];
  }
}

/**
 * A heading that names a diagram printed elsewhere. With a line to itself, or with moves right after it, it
 * surely begins something new. Within a sentence a name is only a mention.
 */
function headingAt(words: readonly Word[], index: number, isLineStart: boolean, byLabel: ReadonlyMap<string, readonly number[]>, last: number, read: typeof readMove, following: readonly Word[]): { label: string; isSure: boolean } | null {
  const label = labelAt(words, index);
  if (label) {
    const isAlone = isLineStart && lengthOfLine(words, index) <= 3;
    const isBeforeMoves = [2, 3].some((next) => words[index + next] && read(words[index + next]!)?.moveNumber != null);
    return isLineStart || isBeforeMoves ? { label, isSure: isAlone || isBeforeMoves } : null;
  }
  const numbered = isLineStart ? numberedSolution(words, index, byLabel, last, read, following) : null;
  return numbered ? { label: numbered, isSure: true } : null;
}

/** Goes through the book once, in the order it is read, and gathers its moves and what they can start from. */
export function readText(input: AnalyzeInput): BookText {
  const { pages, diagrams } = input;
  const labels = labelsOf(pages, diagrams);
  const turned: (boolean | null)[] = diagrams.map((diagram) => diagram.turned ?? null);
  const sides: (Color | null)[] = diagrams.map((diagram) => diagram.sideToMove);
  const sideFrom: Diagram['sideFrom'][] = diagrams.map((diagram) => (diagram.sideToMove ? (diagram.sideFrom ?? 'caption') : undefined));
  const letters: { diagram: number; letter: string }[] = [];
  const isOld = isDescriptive(pages);
  const read = isOld ? readDescriptive : knownMoves(pages);
  const join = (layout: PageLayout) => (isOld ? joinDescriptive(layout.words, (before, start, word) => isNewParagraph(before, start, word, layout.edgeAt(before.box))) : mergeWords(layout.words));
  const texts = layOutPages(input, join, (diagram, isTurned) => { turned[diagram] = isTurned ?? turned[diagram]!; }, (diagram, letter) => letters.push({ diagram, letter })); // prettier-ignore

  const order = texts.flatMap((text) => byNumber(text.diagrams.map(({ diagram }) => diagram), labels)); // prettier-ignore
  const orderOf = new Map(order.map((diagram, i) => [diagram, i]));
  /** The diagrams of each name. Chapters may count from one again, so a name can stand for several. */
  const byLabel = new Map<string, number[]>();
  for (const diagram of order) if (labels[diagram]) byLabel.set(labels[diagram]!, [...(byLabel.get(labels[diagram]!) ?? []), diagram]);
  const inText = namedPlaces(texts, diagrams, byLabel);

  const tokens: (PlacedToken & { isWeak: boolean })[] = [];
  const brackets = new Brackets();
  const marks: Mark[] = [];
  const words: Word[] = [];
  const wordsBefore: number[] = [];
  const around: (() => number[])[] = [];
  let run = 0;
  let isChained = false;
  let lastNumber = 0;
  let lastNamed = -1;
  const place = (diagram: number, isHeading: boolean, isBreak = false) => {
    marks.push({ at: tokens.length, diagram, isHeading, ...(isBreak ? { isBreak } : {}) });
    wordsBefore.push(words.length);
    isChained = false;
    run++;
    if (isBreak) brackets.clear();
  };
  /** Solutions come in the order of their exercises, chapter by chapter, and after them. */
  const namedBy = (label: string, page: number): number | undefined => {
    const named = (byLabel.get(label) ?? []).filter((diagram) => diagrams[diagram]!.page <= page + 1);
    return named.find((diagram) => orderOf.get(diagram)! > lastNamed) ?? named.at(-1);
  };

  texts.forEach(({ words: merged, layout, diagrams: here, captions }, page) => {
    const pending = [
      ...here.filter(({ diagram }) => !inText.has(diagram)),
      ...[...inText].flatMap(([diagram, named]) => (named.page === page ? [{ diagram, at: named.at }] : [])),
    ].sort((a, b) => a.at - b.at);
    let previous: Word | null = null;
    let lineStart: Word | null = null;
    let isApart = false;
    brackets.endParagraph();

    merged.forEach((word, index) => {
      let isNamed = false;
      while (pending.length && pending[0]!.at <= index) {
        const { diagram } = pending.shift()!;
        isNamed ||= inText.has(diagram);
        place(diagram, false);
      }
      const isLineStart = !previous || !isSameLine(previous.box, word.box) || word.box.x0 < previous.box.x0;
      const isFarOff = !isLineStart && word.box.x0 - previous!.box.x1 > (word.box.y1 - word.box.y0) * FAR_OFF;
      if (previous && isLineStart && word.box.y0 - previous.box.y1 > (word.box.y1 - word.box.y0) * 0.75) brackets.endParagraph();
      if (isLineStart) {
        isApart = !hasProse(merged, index, read);
        if (previous && lineStart && isNewParagraph(previous, lineStart, word, layout.edgeAt(previous.box))) {
          run++;
          isChained = isApart;
        }
        lineStart = word;
      }
      previous = word;

      const heading = isNamed ? null : headingAt(merged, index, isLineStart, byLabel, lastNumber, read, texts[page + 1]?.words ?? []);
      const label = heading?.label ?? null;
      const named = label ? namedBy(label, page) : undefined;
      // The name printed by a diagram is no heading of something about it.
      if (named !== undefined && !here.some(({ diagram }) => labels[diagram] === label && isCaptionOf(word, diagrams[diagram]!.box))) {
        lastNamed = orderOf.get(named)!;
        place(named, true, heading!.isSure);
        lastNumber = Number(numberOfLabel(label)?.split(/[-.]/).at(-1)) || 0;
        // The number belongs to the heading, and is no move number.
        if (NUMBER_AT_START.test(word.text)) return;
      }
      words.push(word);

      const inside = brackets.read(word.text);
      const token = captions.has(word) ? null : read(word);
      if (!token || (token.moveNumber !== null && (token.moveNumber > MAX_MOVE_NUMBER || token.moveNumber === 0))) {
        if (isProse(word.text)) {
          isChained = false;
          run++;
        }
        return;
      }
      // Under boards side by side stand the moves of each. In a table of moves, Black's have no number of their own.
      if (isFarOff && token.moveNumber !== null) run++;
      // With no number and nothing before it, a move is told from the name of a square by its piece or signs.
      const isBare = token.moveNumber === null && !isChained;
      const isPlain = !token.castle && !token.capture && !token.key && !token.promotion && !token.nags && !token.descriptive;
      tokens.push({ token, word, depth: 0, run, weight: 1, isApart, isLoose: isBare, isWeak: isBare && isPlain });
      around.push(inside);
      isChained = true;
    });
    for (const { diagram } of pending) place(diagram, false);
  });

  tokens.forEach((token, i) => {
    token.within = around[i]!();
    token.depth = token.within.length;
  });

  const weights = weightsOf(tokens.filter((token) => !token.isWeak));
  const threshold = weights ? weightsOf(tokens) : null;
  tokens.forEach((token, i) => (token.weight = threshold ? threshold[i]! : 1));
  // A square named in prose is no move, unless it stands out in the print that moves have.
  const kept: PlacedToken[] = [];
  const at: number[] = [];
  tokens.forEach((token, i) => {
    at[i] = kept.length;
    if (token.token.isWord && token.isLoose && !ENGLISH.includes(token.token.key)) return;
    if (!token.isWeak || (threshold !== null && token.weight > 0.9)) kept.push(token);
  });
  at.push(kept.length);
  const hasLines = threshold === null && setsMovesApart(kept);
  if (hasLines) for (const token of kept) token.weight = token.isApart ? 1 : AMONG_PROSE_WEIGHT;

  const colors = colorsOfLetters(letters.map(({ letter }) => letter));
  for (const { diagram, letter } of letters) {
    const color = colors.get(letter);
    if (color && !sides[diagram]) {
      sides[diagram] = color;
      sideFrom[diagram] = 'mark';
    }
  }
  sidesOfChapters(pages, diagrams, sides).forEach((side, diagram) => {
    if (!side) return;
    sides[diagram] = side;
    sideFrom[diagram] = 'caption';
  });
  // A solution may print its exercise again, without saying whose move it is.
  const sideOf = new Map(diagrams.flatMap(({ placement }, i) => (sides[i] ? [[placement, i] as const] : [])));
  diagrams.forEach(({ placement }, diagram) => {
    const same = sideOf.get(placement);
    if (sides[diagram] || same === undefined) return;
    sides[diagram] = sides[same]!;
    sideFrom[diagram] = sideFrom[same];
  });

  return { tokens: kept, marks: marks.map((mark) => ({ ...mark, at: at[mark.at]! })), words, wordsBefore, hasWeights: threshold !== null || hasLines, turns: turnsOf(diagrams, turned), labels, sides, sideFrom, order };
}

const ENGLISH = ['K', 'Q', 'R', 'B', 'N'];

/**
 * How to read the moves of a book. A scan writes `Rel` for a rook's move, so words can be moves too, but
 * not in a book that names no piece with their first letter: there `Tal` was a player, and `Level` a word.
 */
function knownMoves(pages: AnalyzeInput['pages']): typeof readMove {
  const letters = findNotation(pages.flatMap((words) => words.flatMap((word) => readMove(word)?.key ?? [])))?.letters;
  return (word) => {
    const token = readMove(word);
    return token?.isWord && (letters ? !letters.includes(token.key) : token.key.length > 1) ? null : token;
  };
}

/**
 * Which word something on the page comes before. A PDF can store a page's number or its title ahead of
 * everything else, so this is where the fewest words are on the wrong side, and not the first word below.
 */
function placeAmong(words: readonly Place[], place: Place): number {
  let wrong = words.filter((word) => isBefore(word, place) < 0).length;
  let best = { at: 0, wrong };
  words.forEach((word, index) => {
    wrong += isBefore(word, place) < 0 ? -1 : 1;
    if (wrong < best.wrong) best = { at: index + 1, wrong };
  });
  return best.at;
}

/** What moves among prose weigh in a book that gives its main lines lines of their own. */
const AMONG_PROSE_WEIGHT = 0.42;
const MIN_APART = 24;
const MIN_APART_SHARE = 0.25;

/** Whether a book with one weight of print tells its main lines apart by giving them lines to themselves. */
function setsMovesApart(tokens: readonly PlacedToken[]): boolean {
  const numbered = tokens.filter(({ token }) => token.moveNumber !== null);
  const apart = numbered.filter((token) => token.isApart).length;
  return apart >= MIN_APART && apart >= numbered.length * MIN_APART_SHARE && apart < numbered.length;
}

/** Lines of one paragraph start this near to each other, in heights of the text, though the first may be indented. */
const PARAGRAPH_INDENT = 2.5;

/**
 * Whether a line begins something new. A line of running text ends only where the next word does not
 * fit, so one that stops sooner ends its paragraph, or stands by itself as the moves of a game do.
 */
function isNewParagraph(before: Word, lineStart: Word, word: Word, edge: number): boolean {
  const height = Math.max(1, word.box.y1 - word.box.y0);
  if (Math.abs(word.box.x0 - lineStart.box.x0) > height * PARAGRAPH_INDENT) return true;
  return edge - before.box.x1 > word.box.x1 - word.box.x0 + height * 0.35 || word.box.y0 - before.box.y1 > height * 0.75;
}

/** Whether the line that starts at a word has anything in it but moves. */
function hasProse(words: readonly Word[], index: number, read: typeof readMove): boolean {
  for (let i = index; i < words.length; i++) {
    const word = words[i]!;
    if (i > index && (!isSameLine(words[i - 1]!.box, word.box) || word.box.x0 < words[i - 1]!.box.x0)) return false;
    if (isProse(word.text) && !read(word)) return true;
  }
  return false;
}

/** Diagrams side by side can be meant to be read across or down, and where they are numbered that tells which. */
function byNumber(diagrams: readonly number[], labels: readonly (string | null)[]): number[] {
  const numberOf = (diagram: number) => numberOfLabel(labels[diagram]!)?.split(/[-.]/).map(Number) ?? [];
  const numbers = diagrams.map(numberOf);
  if (!numbers.every((number) => number.length === (numbers[0]?.length ?? 0) && number.length > 0)) return diagrams.slice();
  const compare = (a: readonly number[], b: readonly number[]) => a.map((part, i) => part - b[i]!).find((difference) => difference !== 0) ?? 0;
  return diagrams.slice().sort((a, b) => compare(numberOf(a), numberOf(b)));
}

/** The text from one diagram, or a heading that names one, to the next. */
export interface Stretch {
  diagram: Diagram | null;
  tokens: PlacedToken[];
  words: Word[];
}

export function stretchesOf(pages: readonly (readonly Word[])[], diagrams: readonly Diagram[]): Stretch[] {
  const text = readText({ pages, diagrams });
  const starts = [{ at: 0, word: 0, diagram: null as Diagram | null }, ...text.marks.map((mark, i) => ({ at: mark.at, word: text.wordsBefore[i]!, diagram: diagrams[mark.diagram]! }))];
  return starts.map((start, i) => ({ diagram: start.diagram, tokens: text.tokens.slice(start.at, starts[i + 1]?.at), words: text.words.slice(start.word, starts[i + 1]?.word) }));
}

/** Words of captions such as `after 14...Nd7`, whose move led to a diagram and is not played again under it. */
function afterCaptions(words: readonly Word[], boards: readonly Box[]): Set<Word> {
  const found = new Set<Word>();
  for (const board of boards) {
    const near = words.filter((word) => {
      const middle = (word.box.x0 + word.box.x1) / 2;
      const height = word.box.y1 - word.box.y0;
      return middle > board.x0 - 20 && middle < board.x1 + 20 && ((word.box.y0 >= board.y1 - 2 && word.box.y0 < board.y1 + height * 2.6) || (word.box.y1 <= board.y0 + 2 && word.box.y1 > board.y0 - height * 2.2));
    });
    for (const start of near.filter((word) => isAfterCaption([word]))) {
      const height = start.box.y1 - start.box.y0;
      const line = near.filter((word) => isSameLine(word.box, start.box));
      // The words of a sentence go on past the board, or come closely before.
      const isWhole = !words.some((word) => !line.includes(word) && isSameLine(word.box, start.box) && line.some((own) => word.box.x0 - own.box.x1 < height * 1.6 && own.box.x0 - word.box.x1 < height * 1.6));
      if (isWhole && line.length <= 6) for (const word of line) found.add(word);
    }
  }
  return found;
}

/** A bare number in the first or last line of a page counts the page. */
function isPageNumber(words: readonly Word[], index: number): boolean {
  const { text, box } = words[index]!;
  if (!/^\d+$/.test(text)) return false;
  const isElsewhere = (word: Word) => !isSameLine(word.box, box);
  return !words.some((word) => isElsewhere(word) && word.box.y0 < box.y0) || !words.some((word) => isElsewhere(word) && word.box.y0 > box.y0);
}

/** A solution can begin with the names of the players and a sentence or two. */
const WORDS_BEFORE_SOLUTION = 80;

/** A line that opens with the number of an exercise and goes on to its first move, as solutions at the back do. `following` is the next page. */
function numberedSolution(words: readonly Word[], index: number, byLabel: ReadonlyMap<string, readonly number[]>, last: number, read: typeof readMove, following: readonly Word[]): string | null {
  const number = words[index]!.text.match(NUMBER_AT_START)?.[1];
  if (!number || isPageNumber(words, index)) return null;
  const label = ['exercise', 'diagram', 'problem', 'puzzle', 'position', 'example', 'test'].map((kind) => `${kind} ${number}`).find((name) => byLabel.has(name));
  if (!label) return null;
  const value = Number(number.split(/[-.]/).at(-1));
  // Solutions are counted one by one, though a scan may lose a few. A number out of turn is a year or a score.
  if (value !== 1 && (value <= last || value > last + 6) && last !== 0) return null;
  const after = words.slice(index + 1, index + WORDS_BEFORE_SOLUTION);
  for (const word of [...after, ...following.slice(0, WORDS_BEFORE_SOLUTION - 1 - after.length)]) {
    const token = read(word);
    if (token?.moveNumber) return token.moveNumber <= 2 || token.moveNumber !== value ? label : null;
  }
  return null;
}

/** The ways each diagram can be turned, going by its edges, by where its pawns stand, and by the rest of the book. */
function turnsOf(diagrams: readonly DiagramReading[], edges: readonly (boolean | null)[]): boolean[][] {
  const naturals = diagrams.map((diagram) => uprightness(diagram.placement));
  // What was taken for an edge was something else when no position could be more natural the other way.
  const known = edges.map((edge, i) => (edge === true && naturals[i]! > -SURELY_TURNED ? null : edge));
  const isUsed = known.some((turned) => turned === true) || naturals.filter((natural, i) => known[i] === null && natural < SURELY_TURNED * 1.5).length >= 2;
  return diagrams.map((_, i) => {
    if (known[i] !== null) return [known[i]!];
    const natural = naturals[i]!;
    // Pawns that have nearly all come through look turned around as well, so one diagram alone is only that if moves say so.
    if (isUsed && natural < MAYBE_TURNED) return [true, false];
    if (natural < SURELY_TURNED) return [false, true];
    return isUsed && natural < -MAYBE_TURNED * 2 ? [false, true] : [false];
  });
}
