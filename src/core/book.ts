import { readText, type AnalyzeInput, type BookText, type DiagramReading } from './bookText';
import { decodeLine, GlyphModel, type DecodedLine, type Signpost } from './decoder';
import { findMainLines, plyOf, stringsOf, type Mark, type MoveString, type PlacedToken } from './mainLine';
import { findNotation } from './notation';
import { agreement, isMisreadingOf, squaresOf, turnedAround } from './orientation';
import { checkPlacement, isStructure, placementFromLabels } from '../vision/placement';
import type { Box, Color, Diagram, MoveNode, ReviewItem } from './types';

export { boldThreshold, stretchesOf, type AnalyzeInput, type DiagramReading, type Stretch } from './bookText';
export { labelFromWords, sideToMoveFromWords } from './captions';

const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const LOW_DIAGRAM_CONFIDENCE = 0.5;
const LEARNING_PASSES = 2;
const MIN_SIDE_LINE_SHARE = 0.5;
/** Below this share of readable moves, a stretch of text is not a line from this position. */
const MIN_MAIN_LINE_SHARE = 0.5;
/** A whole game can follow a diagram that has nothing to do with it, and must then fit nearly every move. */
const MIN_NEW_GAME_SHARE = 0.85;
/** Fewer moves than this can be legal from the initial position by chance. */
const MIN_NEW_GAME_MOVES = 8;
/** How far from where a diagram is printed, in moves, the position it shows may be. */
const DIAGRAM_REACH = 8;
/** Fewer moves than this with nowhere to start from are a mention, and nothing for a reader to check. */
const MIN_LINE_TO_FLAG = 3;
/** What each move passed over at the start of a line costs, next to the score of the moves. */
const LEFT_OUT_COST = 3.5;
/** How many places a side line is tried from. */
const MAX_ANCHORS = 8;
/** What going on from a line whose brackets are closed costs, next to the score of the moves. */
const CLOSED_BRACKET_COST = 4;
/** What going against a printed caption or mark costs, next to the score of the moves. */
const AGAINST_PRINT_COST = 9;
/** A square the picture is this sure of is what is printed there, whatever the moves make of it. */
const SURE_SQUARE = 0.9;
/** How much better the moves after a diagram must fit it than the line they are in, for the line to have lost its way. */
const STRAY_MARGIN = 2;
/** And how many moves on that is looked at. */
const STRAY_REACH = 40;

function pieceAt(rank: string, file: number): string | null {
  let index = 0;
  for (const char of rank) {
    if (/\d/.test(char)) {
      index += Number(char);
    } else {
      if (index === file) return char;
      index++;
    }
  }
  return null;
}

/** Diagrams do not state castling rights, so assume them when the pieces allow it. */
export function fenFromDiagram(placement: string, sideToMove: Color): string {
  const ranks = placement.split('/');
  const black = ranks[0] ?? '';
  const white = ranks[7] ?? '';
  let rights = '';
  if (pieceAt(white, 4) === 'K') {
    if (pieceAt(white, 7) === 'R') rights += 'K';
    if (pieceAt(white, 0) === 'R') rights += 'Q';
  }
  if (pieceAt(black, 4) === 'k') {
    if (pieceAt(black, 7) === 'r') rights += 'k';
    if (pieceAt(black, 0) === 'r') rights += 'q';
  }
  return `${placement} ${sideToMove} ${rights || '-'} - 0 1`;
}

export interface WordAnalysis {
  moves: MoveNode[];
  review: ReviewItem[];
  /** The diagrams, with whatever the text settled about them. */
  diagrams: Diagram[];
  /** For diagrams in the middle of a game that was read without trouble, the positions around them, nearest first. */
  expected: { diagram: number; placements: string[] }[];
}

/** Somewhere a line can be played from. */
interface Start {
  fen: string;
  parent: MoveNode | null;
  diagram: number | null;
  isTurned: boolean;
  side: Color;
  cost: number;
  offset: number;
}

interface Attempt {
  start: Start;
  line: DecodedLine;
  readable: number;
  share: number;
  /** The same for its first moves alone. */
  head: { readable: number; share: number };
}

/** Where a line starts is settled by how it begins, and not by what may go wrong a hundred moves on. */
const HEAD_MOVES = 16;

const nextPly = (fen: string, offset: number) => {
  const [, side, , , , full] = fen.split(' ');
  return (Number(full) + offset - 1) * 2 + (side === 'b' ? 1 : 0);
};

/** Whether a move has the number that is printed at it, if one is. */
const isInStep = (fen: string, offset: number, token: PlacedToken['token']) => token.moveNumber === null || Math.floor((nextPly(fen, offset) - 1) / 2) + 1 === token.moveNumber;

class TreeBuilder {
  readonly moves: MoveNode[] = [];
  readonly review: ReviewItem[] = [];
  readonly diagrams: Diagram[];
  readonly expected: WordAnalysis['expected'] = [];
  /** The learner for the next pass, fed only with moves that were not in doubt. */
  readonly learned: GlyphModel;
  private nextId = 0;
  /** Every position of the game being read, for side lines and diagrams to be found in. */
  private game: MoveNode[] = [];

  constructor(
    private readonly text: BookText,
    private readonly readings: readonly DiagramReading[],
    private readonly model: GlyphModel,
    learned: GlyphModel,
    /** Which tokens belong to a main line. */
    private readonly inMainLine: Uint8Array,
  ) {
    this.learned = learned;
    this.diagrams = readings.map(({ turned: _, sureness: __, ...diagram }, i) => {
      const settled: Diagram = { ...diagram, label: text.labels[i]!, sideToMove: text.sides[i]! };
      if (text.sideFrom[i]) settled.sideFrom = text.sideFrom[i]!;
      return this.turn(settled, text.turns[i]![0]!);
    });
  }

  /** Writes a diagram from White's side, whichever side it was printed from. */
  private turn(diagram: Diagram, isTurned: boolean): Diagram {
    if (Boolean(diagram.fromBlack) === isTurned) return diagram;
    const { fromBlack: _, ...rest } = diagram;
    return { ...rest, placement: turnedAround(diagram.placement), ...(isTurned ? { fromBlack: true } : {}) };
  }

  private flag(reason: ReviewItem['reason'], page: number, box: Box, targetId: string | null) {
    this.review.push({ id: `r${this.nextId++}`, reason, page, box, targetId });
  }

  /** The positions a diagram may show, with what choosing each costs. */
  private startsOfDiagram(index: number, first: PlacedToken | undefined, offset: number): Start[] {
    const { placement, issues } = this.readings[index]!;
    if (issues.length) return [];
    const known = this.text.sides[index]!;
    const printed = first && first.token.moveNumber !== null ? (first.token.dots >= 3 ? 'b' : 'w') : null;
    return this.text.turns[index]!.flatMap((isTurned, rank) =>
      (['w', 'b'] as const).map((side): Start => ({
        fen: fenFromDiagram(isTurned ? turnedAround(placement) : placement, side),
        parent: null,
        diagram: index,
        isTurned,
        side,
        cost: rank * 4 + (known && known !== side ? AGAINST_PRINT_COST : 0) + (printed && printed !== side ? 1.5 : 0),
        offset,
      })),
    );
  }

  private attempt(start: Start, from: number, to: number, membership: readonly number[]): Attempt {
    const placed = this.text.tokens.slice(from, to);
    const line = decodeLine(start.fen, placed.map((p) => p.token), { model: this.model, offset: start.offset, membership, signposts: this.signposts(from, to, start.diagram), isStartSure: start.diagram !== null }); // prettier-ignore
    const likely = membership.filter((share) => share >= 0.5).length;
    const read = line.steps.flatMap((step) => (step.kind === 'move' && membership[step.tokenIndex]! >= 0.5 ? [step.tokenIndex] : []));
    let headEnd = 0;
    for (let left = HEAD_MOVES; headEnd < membership.length && left > 0; headEnd++) if (membership[headEnd]! >= 0.5) left--;
    const inHead = read.filter((index) => index < headEnd).length;
    return { start, line, readable: read.length, share: read.length / Math.max(1, likely), head: { readable: inHead, share: inHead / Math.max(1, Math.min(HEAD_MOVES, likely)) } };
  }

  /** The diagrams printed among some tokens, as places a line should come past. */
  private signposts(from: number, to: number, except: number | null): Signpost[] {
    return this.text.marks.flatMap((mark) => {
      const { placement, issues } = this.readings[mark.diagram]!;
      if (mark.isHeading || mark.at <= from || mark.at > to || mark.diagram === except || issues.length) return [];
      return [{ at: mark.at - from, placements: this.text.turns[mark.diagram]!.map((isTurned) => (isTurned ? turnedAround(placement) : placement)) }];
    });
  }

  /** Whether a line comes past the position of a diagram that is printed along it. Few moves are then enough. */
  private leadsToDiagram({ line }: Attempt, from: number, to: number): boolean {
    const positions = new Set(line.steps.flatMap((step) => (step.kind === 'move' ? [step.fen.split(' ')[0]!] : [])));
    return this.signposts(from, to + 2, null).some(({ placements }) => placements.some((placement) => positions.has(placement)));
  }

  private best(starts: readonly Start[], from: number, to: number, membership: readonly number[]): Attempt | null {
    let best: Attempt | null = null;
    const worth = (attempt: Attempt) => attempt.line.score - attempt.start.cost;
    for (const start of starts) {
      const attempt = this.attempt(start, from, to, membership);
      if (!best || worth(attempt) > worth(best)) best = attempt;
    }
    return best;
  }

  /** What a line at some token would start from: the last diagram before it, or of several side by side the one it stands under. */
  private markOver(at: number): Mark | undefined {
    const passed = this.text.marks.filter((mark) => mark.at <= at);
    const last = passed.at(-1);
    const { page, box: own } = this.text.tokens[at]!.word;
    const isOver = (mark: Mark) => {
      const { page: on, box } = this.readings[mark.diagram]!;
      return on === page && own.y0 >= box.y1 - 2 && own.x0 > box.x0 - (box.x1 - box.x0) / 8 && own.x0 < box.x1;
    };
    return passed.find((mark) => mark.at === last!.at && !mark.isHeading && isOver(mark)) ?? last;
  }

  /** Reads one main line, with the side lines printed along it. */
  readLine(strings: readonly MoveString[], end: number, sides: readonly MoveString[]): void {
    const first = strings[0]!;
    const { tokens } = this.text;
    const isMain = new Uint8Array(tokens.length);
    for (const string of strings) isMain.fill(1, string.from, string.to);
    const last = strings.at(-1)!.to;
    const membershipOf = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => isMain[from + i]!);

    const mark = this.markOver(first.from);
    const previousMark = mark && (mark.isHeading || !tokens.slice(mark.at, first.from).some((_, i) => isMain[mark.at + i])) ? mark : undefined;
    const ply = first.start ?? 0;
    const offset = Math.floor(ply / 2);
    const starts: Start[] = previousMark ? this.startsOfDiagram(previousMark.diagram, tokens[first.from], offset) : [];
    const fromDiagram = this.best(starts, first.from, last, membershipOf(first.from, last));
    const others: Start[] = [];
    if (!previousMark?.isHeading) {
      const before = this.game.filter((node) => first.start !== null && nextPly(node.fen, node.numberOffset ?? 0) === first.start).slice(-3);
      others.push(...before.map((node): Start => ({ fen: node.fen, parent: node, diagram: null, isTurned: false, side: 'w', cost: 1, offset: node.numberOffset ?? 0 })));
    }
    const continued = this.best(others, first.from, last, membershipOf(first.from, last));
    const fresh = first.start === 0 && !previousMark?.isHeading ? this.attempt({ fen: INITIAL_FEN, parent: null, diagram: null, isTurned: false, side: 'w', cost: 0, offset: 0 }, first.from, last, membershipOf(first.from, last)) : null;

    let chosen: Attempt | null = fromDiagram;
    // With a diagram in between, which may be of another game, going on with the last one takes moves that all fit it without a guess.
    const isPlain = continued?.line.steps.every((step) => step.kind === 'skip' || (step.kind === 'move' && !step.lowConfidence));
    const isOnward = continued && (previousMark ? continued.head.share === 1 && isPlain : continued.head.share >= MIN_MAIN_LINE_SHARE);
    if (isOnward && continued.line.score - 1 > (chosen?.line.score ?? -Infinity)) chosen = continued;
    if (fresh) {
      const isGame = fresh.head.share >= MIN_NEW_GAME_SHARE && (fresh.head.readable >= MIN_NEW_GAME_MOVES || this.leadsToDiagram(fresh, first.from, last));
      // Nothing is numbered from 1 again after a diagram that a game has just come past, unless it is another game.
      const isPast = previousMark !== undefined && Boolean(this.diagrams[previousMark.diagram]!.afterMoveId);
      const lead = Math.min(chosen ? chosen.head.readable - fresh.head.readable : -1, chosen ? chosen.readable - fresh.readable : -1);
      const hasBetter = chosen !== null && chosen.head.share >= MIN_MAIN_LINE_SHARE && (isPast ? lead > 0 : lead >= 0);
      if (previousMark ? isGame && !hasBetter : fresh.head.share >= MIN_MAIN_LINE_SHARE && !(hasBetter && chosen!.line.score > fresh.line.score)) chosen = fresh;
    }

    const isPoor = !chosen || (chosen.share < MIN_MAIN_LINE_SHARE && chosen.head.share < MIN_NEW_GAME_SHARE);
    if (starts.length && (isPoor || (chosen === fromDiagram && chosen!.head.share < 0.9))) {
      const later = this.laterStart(strings);
      if (later && (isPoor || later.worth > chosen!.line.score - chosen!.start.cost)) {
        this.commit(later.attempt, later.from, end, sides.filter((string) => string.from >= later.from), previousMark!.diagram); // prettier-ignore
        return;
      }
    }
    if (isPoor) {
      const count = membershipOf(first.from, last).filter(Boolean).length;
      if (count >= MIN_LINE_TO_FLAG && !(previousMark && this.readings[previousMark.diagram]!.issues.length)) this.flag('unresolved-move', tokens[first.from]!.word.page, tokens[first.from]!.word.box, null);
      this.game = [];
      return;
    }

    const amended = this.outvoted(chosen!, first.from, last);
    const again = amended && this.attempt(amended, first.from, last, membershipOf(first.from, last));
    if (again && again.line.score >= chosen!.line.score) chosen = again;

    // A diagram further on can begin something of its own, whatever its numbers. The moves after it then make no sense from here.
    const cut = this.whereToCut(chosen!, first.from, last, isMain);
    const kept = cut === null ? strings : strings.filter((string) => string.from < cut);
    if (cut !== null && kept.length) chosen = this.attempt(chosen!.start, first.from, kept.at(-1)!.to, membershipOf(first.from, kept.at(-1)!.to));

    // The diagram that the next line starts from is not this one's to settle.
    this.commit(chosen!, first.from, cut === null ? end : cut - 1, sides.filter((string) => cut === null || string.from < cut), previousMark?.diagram ?? null);
    if (cut !== null) {
      const rest = strings.filter((string) => string.from >= cut);
      if (rest.length) this.readLine(rest, end, sides.filter((string) => string.from >= cut)); // prettier-ignore
    }
  }

  /**
   * Gives each diagram that nothing was read from the moves printed right after it, if all of them fit. They
   * may be too few, or too lightly printed, to look like a main line.
   */
  readLeftovers(strings: readonly MoveString[]): void {
    const { tokens, marks } = this.text;
    const isTaken = new Set(this.moves.map(({ page, box }) => `${page} ${box.x0} ${box.y0}`));
    const isFree = (index: number) => !isTaken.has(`${tokens[index]!.word.page} ${tokens[index]!.word.box.x0} ${tokens[index]!.word.box.y0}`);
    marks.forEach((mark, i) => {
      const { id, afterMoveId } = this.diagrams[mark.diagram]!;
      if (afterMoveId || this.moves.some((move) => !move.parentId && move.diagramId === id)) return;
      const { page, box } = this.readings[mark.diagram]!;
      const square = (box.x1 - box.x0) / 8;
      // Boards side by side have their moves side by side as well, each under its own.
      const isUnder = ({ from }: MoveString) => {
        const { word } = tokens[from]!;
        return word.page === page && word.box.y0 >= box.y1 - 2 && word.box.y0 < box.y1 + square * 3 && word.box.x0 > box.x0 - square * 3 && word.box.x0 < box.x1;
      };
      const near = strings.filter(({ from, start }) => from >= mark.at && start !== null && tokens[from]!.depth === 0).slice(0, 12);
      const string = near.find(isUnder) ?? near.find(({ from }) => from < (marks[i + 1]?.at ?? tokens.length));
      if (!string || string.start === null) return;
      const count = string.to - string.from;
      if (!Array.from({ length: count }, (_, k) => string.from + k).every(isFree)) return;
      const attempt = this.best(this.startsOfDiagram(mark.diagram, tokens[string.from], Math.floor(string.start / 2)), string.from, string.to, Array(count).fill(1));
      const known = this.text.sides[mark.diagram];
      // One move alone fits by chance, unless the print says that it is that side's turn.
      if (!attempt || (known ? known !== attempt.start.side : count < 3)) return;
      if (attempt.line.steps.some((step) => step.kind !== 'move' || step.lowConfidence)) return;
      const end = marks.slice(i + 1).find((next) => next.at > string.from)?.at ?? tokens.length;
      this.commit(attempt, string.from, string.to, strings.filter((other) => other.from >= string.to && other.from < end && isFree(other.from)).map((other) => ({ ...other, isMain: false })), mark.diagram);
    });
  }

  /** A book may print the moves that lead up to a diagram under it, so a line may only fit from further on. */
  private laterStart(strings: readonly MoveString[]): { attempt: Attempt; from: number; worth: number } | null {
    const { tokens, marks } = this.text;
    const first = strings[0]!;
    const last = strings.at(-1)!.to;
    const mark = marks.filter((m) => m.at <= first.from).at(-1)!;
    const isMain = (index: number) => strings.some((string) => index >= string.from && index < string.to);
    const numbered = Array.from({ length: last - first.from - 1 }, (_, i) => first.from + 1 + i).filter((index) => isMain(index) && tokens[index]!.token.moveNumber !== null);
    const step = Math.max(1, Math.ceil(numbered.length / 6));
    let best: { attempt: Attempt; from: number; worth: number } | null = null;
    for (let i = 0; i < numbered.length; i += step) {
      const from = numbered[i]!;
      const attempt = this.best(this.startsOfDiagram(mark.diagram, tokens[from], Math.floor(plyOf(tokens[from]!.token)! / 2)), from, last, Array.from({ length: last - from }, (_, k) => (isMain(from + k) ? 1 : 0))); // prettier-ignore
      if (!attempt || attempt.share < MIN_MAIN_LINE_SHARE || attempt.readable < 4) continue;
      // What is left out counts against it, though less than moves that make no sense.
      const leftOut = Array.from({ length: from - first.from }, (_, k) => first.from + k).filter(isMain).length;
      const worth = attempt.line.score - attempt.start.cost - leftOut * LEFT_OUT_COST;
      if (!best || worth > best.worth) best = { attempt, from, worth };
    }
    return best;
  }

  /**
   * Whether a line goes on past a place without any trouble: the last few moves before it and the first few after
   * it are all as printed, numbers included. A diagram there shows where the line is, even if the picture is sure
   * of something else.
   */
  private isPlainAround(at: number, moves: readonly { at: number; fen: string; offset: number; isHigh: boolean }[]): boolean {
    const [before, after] = [moves.filter((move) => move.at < at).slice(-3), moves.filter((move) => move.at >= at).slice(0, 3)];
    return before.length > 0 && after.length > 0 && [...before, ...after].every((move) => move.isHigh && isInStep(move.fen, move.offset, this.text.tokens[move.at]!.token));
  }

  /** Whether a print can be a misreading of a position, going by the squares they differ on. */
  private canBeMisread({ placement, issues, confidence, sureness }: DiagramReading, position: string): boolean {
    return [false, true].some((isTurned) => {
      if (!isMisreadingOf(isTurned ? turnedAround(placement) : placement, position)) return false;
      if (issues.length) return true;
      if (!sureness) return confidence < SURE_SQUARE;
      // As it is printed, which is how the squares were looked at.
      const [seen, real] = [squaresOf(placement), squaresOf(isTurned ? turnedAround(position) : position)];
      return [...seen].every((piece, i) => piece === real[i] || sureness[i]! < SURE_SQUARE);
    });
  }

  /**
   * The start of a line, put right where the diagrams along it agree against it. A piece misread in the first
   * one would otherwise be carried through the whole game, over prints that show it as it is.
   */
  private outvoted({ start, line }: Attempt, from: number, to: number): Start | null {
    if (start.diagram === null) return null;
    const begun = [...squaresOf(start.fen.split(' ')[0]!)];
    const votes = begun.map(() => new Map<string, number>());
    for (const { at, placements } of this.signposts(from, to, start.diagram)) {
      const near = line.steps.flatMap((step) => (step.kind === 'move' && Math.abs(step.tokenIndex - at) <= DIAGRAM_REACH ? [{ board: step.fen.split(' ')[0]!, distance: Math.abs(step.tokenIndex + 0.5 - at) }] : [])).sort((a, b) => a.distance - b.distance);
      const shown = near.flatMap(({ board }) => placements.filter((placement) => placement === board || isMisreadingOf(placement, board)).map((placement) => ({ board: squaresOf(board), seen: squaresOf(placement) })))[0];
      if (!shown) continue;
      // Only a piece that has stood there since the start says anything about it.
      begun.forEach((piece, i) => {
        if (piece !== '.' && shown.board[i] === piece) votes[i]!.set(shown.seen[i]!, (votes[i]!.get(shown.seen[i]!) ?? 0) + 1);
      });
    }
    const { sureness } = this.readings[start.diagram]!;
    const squares = begun.map((piece, i) => {
      if (sureness && sureness[start.isTurned ? 63 - i : i]! >= SURE_SQUARE) return piece;
      const [other, count] = [...votes[i]!].filter(([seen]) => seen !== piece).sort((a, b) => b[1] - a[1])[0] ?? ['', 0];
      return count >= 2 && count > (votes[i]!.get(piece) ?? 0) + 1 ? other : piece;
    });
    const placement = placementFromLabels(squares);
    if (squares.every((piece, i) => piece === begun[i]) || checkPlacement(placement).length) return null;
    return { ...start, fen: fenFromDiagram(placement, start.side) };
  }

  /**
   * Where a line has to end because something else begins, or because it has lost its way and a diagram shows where
   * the game really is. A book, or a scan of it, can leave out a move, and all that follows is then wrong.
   */
  private whereToCut(attempt: Attempt, from: number, to: number, isMain: Uint8Array): number | null {
    const { tokens, marks } = this.text;
    const { line, start } = attempt;
    const inside = marks.filter((mark) => mark.at > from && mark.at < to && !mark.isHeading);
    const placed = line.steps.flatMap((step) => (step.kind === 'move' ? [{ step, at: from + step.tokenIndex }] : []));
    const boards = new Set(line.steps.flatMap((step) => (step.kind === 'skip' ? [] : [step.fen.split(' ')[0]!])));
    const plain = placed.map(({ step, at }) => ({ at, fen: step.fen, offset: start.offset, isHigh: !step.lowConfidence }));
    for (const [i, mark] of inside.entries()) {
      const { placement, issues } = this.readings[mark.diagram]!;
      if (issues.length || boards.has(placement) || boards.has(turnedAround(placement))) continue;
      const next = inside[i + 1]?.at ?? to;
      const membershipTo = (end: number) => Array.from({ length: end - mark.at }, (_, k) => isMain[mark.at + k]!);
      const main = Array.from({ length: to - mark.at }, (_, k) => mark.at + k).filter((k) => isMain[k]);
      const numbered = main.map((k) => tokens[k]!.token).find((token) => token.moveNumber !== null);
      if (!main.length) continue;
      const starts = this.startsOfDiagram(mark.diagram, tokens[main[0]!], Math.floor((numbered ? plyOf(numbered)! : 0) / 2));
      const likely = main.filter((k) => k < next).length;
      const played = placed.filter(({ step, at }) => !step.lowConfidence && isInStep(step.fen, start.offset, step.token) && at >= mark.at && at < next).length;
      if (likely >= 2 && played / likely < 0.6) {
        const own = this.best(starts, mark.at, next, membershipTo(next));
        if (own && own.share > played / likely + 0.2) return mark.at;
      }
      // A print that only looks like another position, because a piece in it was misread, says nothing against the line.
      const near = placed.filter(({ at }) => Math.abs(at - mark.at) <= DIAGRAM_REACH).map(({ step, at }) => ({ board: step.fen.split(' ')[0]!, at }));
      const isMisread =
        near.some(({ board }) => this.canBeMisread(this.readings[mark.diagram]!, board)) ||
        (this.isPlainAround(mark.at, plain) && near.some(({ board, at }) => Math.abs(at - mark.at) <= 1 && [placement, turnedAround(placement)].some((print) => isMisreadingOf(print, board))));
      if (main.length < 2 || isMisread) continue;
      // Which fits the rest of the line better: where its moves have led, or what is printed here?
      const last = placed.filter(({ at }) => at < mark.at).at(-1)?.step;
      const here = last?.fen ?? start.fen;
      const before = last ? line.steps.slice(0, line.steps.indexOf(last) + 1) : [];
      const end = Math.min(to, mark.at + STRAY_REACH);
      const asPlayed = this.attempt({ ...start, fen: here, diagram: null, cost: 0, side: here.split(' ')[1] as Color }, mark.at, end, membershipTo(end));
      const asPrinted = this.best(starts, mark.at, end, membershipTo(end));
      const isDoubtful = before.some((step) => step.kind === 'inserted' || (step.kind === 'move' && step.lowConfidence));
      if (asPrinted && asPrinted.line.score - asPrinted.start.cost > asPlayed.line.score + (isDoubtful ? -0.5 : STRAY_MARGIN)) return mark.at;
    }
    return null;
  }

  /** Turns the moves that were read into the book's tree, and settles the diagrams among them. */
  private commit(attempt: Attempt, from: number, end: number, sides: readonly MoveString[], startDiagram: number | null): void {
    const { start, line } = attempt;
    const { tokens, marks } = this.text;
    const startId = start.diagram === null ? null : this.diagrams[start.diagram]!.id;
    if (start.diagram !== null) {
      const settled = { ...this.turn(this.diagrams[start.diagram]!, start.isTurned), placement: start.fen.split(' ')[0]! };
      // After a line for one side a book can show what the other would play. The first one says whose turn it is.
      const isSame = settled.sideToMove === start.side || this.moves.some((move) => move.parentId === null && move.diagramId === startId);
      this.diagrams[start.diagram] = isSame ? settled : { ...settled, sideToMove: start.side, sideFrom: 'moves' };
    }
    if (!start.parent) this.game = [];
    // With no diagram to confirm where it starts, a reader should look over such a line.
    const isWholeGame = attempt.head.share >= MIN_NEW_GAME_SHARE && attempt.head.readable >= MIN_NEW_GAME_MOVES;
    const isDoubtful = start.diagram === null && !start.parent && startDiagram !== null && this.readings[startDiagram]!.issues.length > 0 && !isWholeGame;
    const main = this.addSteps(line, from, start.parent, start.parent?.diagramId ?? startId, true, start.offset, isDoubtful);

    const nodeBefore = (index: number) => {
      let found: MoveNode | null = start.parent;
      for (const { node, at } of main) if (at < index) found = node;
      return found;
    };
    const settle = (mark: Mark, pool: readonly { node: MoveNode; at: number }[]) => {
      const reading = this.readings[mark.diagram]!;
      if (this.diagrams[mark.diagram]!.afterMoveId) return true;
      const both = [reading.placement, turnedAround(reading.placement)];
      const near = pool.filter(({ at }) => Math.abs(at - mark.at) <= DIAGRAM_REACH * 6).sort((a, b) => Math.abs(a.at - mark.at + 0.5) - Math.abs(b.at - mark.at + 0.5));
      const isAt = ({ node }: { node: MoveNode }) => both.includes(node.fen.split(' ')[0]!);
      let found = near.find(isAt) ?? null;
      // Moves that lead to all but a piece or two of a print show what those must be, where the picture is not sure of them.
      const isPlain = this.isPlainAround(mark.at, pool.filter(({ at }) => at >= 0).map(({ node, at }) => ({ at, fen: node.fen, offset: node.numberOffset ?? 0, isHigh: node.confidence === 'high' })));
      if (isPlain) found ??= near.slice(0, 2).find(({ node }) => both.some((placement) => isMisreadingOf(placement, node.fen.split(' ')[0]!))) ?? null;
      found ??= near.slice(0, DIAGRAM_REACH).find(({ node }) => this.canBeMisread(reading, node.fen.split(' ')[0]!)) ?? null;
      if (!found) return false;
      const [placement, side] = found.node.fen.split(' ') as [string, Color];
      const isTurned = agreement(both[1]!, placement) > agreement(both[0]!, placement);
      const { fromBlack: _, issues: __, ...rest } = this.diagrams[mark.diagram]!;
      this.diagrams[mark.diagram] = { ...rest, placement, issues: [], confidence: 1, ...(isTurned ? { fromBlack: true } : {}), sideToMove: side, sideFrom: 'moves', afterMoveId: found.node.id };
      return true;
    };
    // What is printed before the diagram a line starts from cannot come after its moves.
    const startMark = marks.reduce((found, mark, i) => (mark.diagram === start.diagram && mark.at <= from ? i : found), -1);
    const inside = marks.filter((mark, i) => i > startMark && !mark.isHeading && mark.at >= from && mark.at <= end);
    const beforeAll = startDiagram !== null && startDiagram !== start.diagram ? marks.filter((mark) => mark.diagram === startDiagram && !mark.isHeading) : [];
    // A run of good moves on both sides leaves little doubt about the position in between.
    for (const mark of inside) {
      const around = main.filter(({ at }) => at >= mark.at - 6 && at < mark.at + 4).sort((a, b) => Math.abs(a.at + 0.5 - mark.at) - Math.abs(b.at + 0.5 - mark.at));
      if (around.length >= 6 && around.every(({ node }) => node.confidence === 'high')) this.expected.push({ diagram: mark.diagram, placements: around.map(({ node }) => node.fen.split(' ')[0]!) });
    }
    const open = [...beforeAll, ...inside].filter((mark) => !settle(mark, [...(start.parent ? [{ node: start.parent, at: from - 1 }] : []), ...main]));

    const known: { fen: string; node: MoveNode | null; within: readonly number[] }[] = [
      ...(start.parent ? this.game.map((node) => ({ fen: node.fen, node, within: [] })) : []),
      ...(start.parent ? [] : [{ fen: start.fen, node: null, within: [] }]),
      ...main.map(({ node, at }) => ({ fen: node.fen, node, within: tokens[at]!.within ?? [] })),
    ];
    const branches: { node: MoveNode; at: number }[] = [];
    const lastMain = main.at(-1)?.at ?? from;
    // A diagram after the last move of a game, which no side line leads to, begins something else.
    const after = open.filter((mark) => mark.at > lastMain);
    for (const side of sides) {
      if (side.isMain || side.from < from) continue;
      while (after.length && after[0]!.at <= side.from && settle(after[0]!, branches)) after.shift();
      if (after.length && after[0]!.at <= side.from) break;
      const placed = tokens.slice(side.from, side.to);
      if (placed[0]!.token.isIdea || (placed[0]!.isLoose && side.start === null)) continue;
      const ply = side.start;
      const within = placed[0]!.within ?? [];
      const anchors = ply === null ? [nodeBefore(side.from)].map((node) => ({ fen: node?.fen ?? start.fen, node, within: [] as readonly number[] })) : known.filter((k) => nextPly(k.fen, start.offset) === ply);
      if (!anchors.length) continue;
      // The latest that fits comes first: a side line mostly goes back to the move just before it, or on from the
      // last one. But a line in brackets that are closed by now has ended, and nothing goes on from it.
      const isOpen = (anchor: (typeof anchors)[number]) => anchor.within.every((bracket, i) => within[i] === bracket);
      const latest = anchors.slice().reverse();
      const ranked = [...latest.filter(isOpen), ...latest.filter((anchor) => !isOpen(anchor))].slice(0, MAX_ANCHORS);
      let best: { line: DecodedLine; anchor: (typeof ranked)[number]; score: number } | null = null;
      for (const [rank, anchor] of ranked.entries()) {
        const tried = decodeLine(anchor.fen, placed.map((p) => p.token), { model: this.model, offset: start.offset }); // prettier-ignore
        const score = tried.score - rank * 0.6 - (isOpen(anchor) ? 0 : CLOSED_BRACKET_COST);
        if (!best || score > best.score) best = { line: tried, anchor, score };
      }
      const resolved = best!.line.steps.filter((step) => step.kind === 'move').length;
      if (resolved / placed.length < MIN_SIDE_LINE_SHARE) continue;
      const nodes = this.addSteps(best!.line, side.from, best!.anchor.node, best!.anchor.node?.diagramId ?? startId, false, start.offset, false);
      branches.push(...nodes);
      known.push(...nodes.map(({ node, at }) => ({ fen: node.fen, node, within: tokens[at]!.within ?? [] })));
    }
    for (const mark of open) settle(mark, branches);
    this.game.push(...main.map(({ node }) => node), ...branches.map(({ node }) => node));
  }

  private addSteps(line: DecodedLine, from: number, parent: MoveNode | null, diagramId: string | null, isMainLine: boolean, numberOffset: number, allDoubtful: boolean): { node: MoveNode; at: number }[] {
    const { tokens } = this.text;
    const added: { node: MoveNode; at: number }[] = [];
    let previous = parent;
    let lastFlag = -Infinity;
    const isLikely = (index: number) => isMainLine && this.inMainLine[index] === 1 && !tokens[index]!.isLoose;

    line.steps.forEach((step, stepIndex) => {
      if (step.kind === 'skip') {
        const at = from + step.tokenIndex;
        // One note for each place is enough: a reader checks the place, not each fragment.
        if (isLikely(at) && at - lastFlag > 6) {
          lastFlag = at;
          this.flag('unresolved-move', tokens[at]!.word.page, tokens[at]!.word.box, previous?.id ?? null);
        }
        return;
      }
      // A filled-in move has no text of its own, so it points at the move after it.
      const source = step.kind === 'move' ? step : line.steps.slice(stepIndex).find((s) => s.kind === 'move');
      if (!source) return;
      const at = from + source.tokenIndex;
      const { word } = tokens[at]!;
      const isDoubtful = allDoubtful || step.kind === 'inserted' || step.lowConfidence;
      const node: MoveNode = {
        id: `m${this.nextId++}`,
        parentId: previous?.id ?? null,
        diagramId,
        san: step.san,
        fen: step.fen,
        page: word.page,
        box: word.box,
        isMainLine,
        confidence: isDoubtful ? 'low' : 'high',
        numberOffset,
      };
      if (step.kind === 'move' && step.token.nags) node.nags = step.token.nags;
      this.moves.push(node);
      added.push({ node, at });
      previous = node;
      if (isDoubtful) this.flag('low-confidence-move', node.page, node.box, node.id);
      if (step.kind === 'move' && !step.lowConfidence) this.learned.observe(step.token.key, step.piece);
    });
    return added;
  }
}

function reviewDiagrams(diagrams: readonly Diagram[]): ReviewItem[] {
  return diagrams.flatMap((diagram): ReviewItem[] => {
    const isWrong = diagram.issues.length > 0 && !isStructure(diagram.placement);
    const reason = isWrong ? 'invalid-diagram' : diagram.confidence < LOW_DIAGRAM_CONFIDENCE ? 'low-confidence-diagram' : null;
    return reason ? [{ id: `rd-${diagram.id}`, reason, page: diagram.page, box: diagram.box, targetId: diagram.id }] : [];
  });
}

/**
 * Turns a book's words and diagrams into a move tree. It runs over the book more than
 * once, because what the first pass learns about damaged symbols helps the next.
 */
export function analyzeWords(input: AnalyzeInput, onSection?: (done: number, total: number) => void): WordAnalysis {
  const text = readText(input);
  const strings = stringsOf(text.tokens, text.marks, text.hasWeights);
  const lines = findMainLines(strings, text.tokens, text.marks);
  const notation = findNotation(text.tokens.map(({ token }) => token.key));

  const inMainLine = new Uint8Array(text.tokens.length);
  for (const string of strings) if (string.isMain) inMainLine.fill(1, string.from, string.to);

  let model = new GlyphModel(notation);
  let builder = new TreeBuilder(text, input.diagrams, model, new GlyphModel(notation), inMainLine);
  for (let pass = 0; pass < LEARNING_PASSES; pass++) {
    builder = new TreeBuilder(text, input.diagrams, model, new GlyphModel(notation), inMainLine);
    lines.forEach((line, index) => {
      const from = line[0]!.from;
      const end = lines[index + 1]?.[0]!.from ?? text.tokens.length;
      builder.readLine(line, end, strings.filter((string) => !string.isMain && string.from >= from && string.from < end));
      onSection?.(pass * lines.length + index + 1, LEARNING_PASSES * lines.length);
    });
    builder.readLeftovers(strings);
    model = builder.learned;
  }
  return { moves: builder.moves, diagrams: text.order.map((index) => builder.diagrams[index]!), expected: builder.expected, review: [...reviewDiagrams(builder.diagrams), ...builder.review] };
}
