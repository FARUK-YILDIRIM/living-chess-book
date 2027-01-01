import { castlingSide, Chess } from 'chessops/chess';
import { makeFen, parseBoardFen, parseFen } from 'chessops/fen';
import { makeSanAndPlay } from 'chessops/san';
import { SquareSet } from 'chessops/squareSet';
import type { NormalMove, Role } from 'chessops/types';
import { parseSquare, roleToChar, squareFile, squareRank } from 'chessops/util';
import type { DescriptiveMove, DescriptiveSquare } from './descriptive';
import { FIGURES, PIECES, type Notation } from './notation';
import type { Color, MoveToken } from './types';

const BEAM_WIDTH = 10;
/** After a lost move any of dozens may have been played, and only the next few moves tell which. */
const WIDE_BEAM = 48;
const MOVES_TO_SETTLE = 6;
/** Trying every lost reply is slow, so only the likeliest states may do it. */
const INSERTING_STATES = 2;
const SKIP_COST = -7;
const UNLIKELY_USE_COST = -2;
const INSERT_COST = -6;
/** Dearer, since no number says that a move is missing. */
const UNSEEN_INSERT_COST = -6.6;
const WRONG_NUMBER_COST = -6;
const WRONG_COLOR_COST = -2;
const UNMARKED_CAPTURE_COST = -4;
const WRONG_FILE_COST = -2;
const RIGHT_FILE_BONUS = 1;
const WRONG_SQUARE_COST = -5;
const MISSING_PROMOTION_COST = -3;
/** The text says check, and the move gives none. The other way round is common, and costs little. */
const NO_CHECK_COST = -4;
const UNMARKED_CHECK_COST = -0.4;
const WRONG_WING_COST = -1.5;
/** A piece other than a queen is so rare that the text has to say so. */
const UNDERPROMOTION_COST = -5;
const LOW_CONFIDENCE_SCORE = Math.log(0.25);
/** With one piece that can go there at all, a symbol need only be a possible misreading. In clean print it still has to be right. */
const LOW_CONFIDENCE_ALONE = Math.log(0.02);
/** What reaching a position the book prints is worth, at about the place where it is printed. */
const SIGNPOST_BONUS = 6;
const SIGNPOST_REACH = 10;
/** A line this close behind the best one is a real alternative, so where the two differ is in doubt. */
const DOUBT_MARGIN = 1.2;
const PIECE_COUNT = 6;
const PRIOR_FOR_LETTERS = 20;
const PRIOR_FOR_FIGURES = 60;
const PRIOR_FOR_NO_PREFIX = 3;

/**
 * Learns what the damaged symbols of one book mean, from the moves that the rest
 * of the line already pinned down. Each book's OCR breaks symbols its own way.
 */
export class GlyphModel {
  private readonly counts = new Map<string, Map<string, number>>();

  /** Starts from the letters of the book's language, or of English for one that could not be told. */
  constructor(notation: Notation | null = null) {
    // Plain text is usually right: letters name their piece, and no prefix means a pawn.
    const letters = notation?.letters ?? ['K', 'Q', 'R', 'B', 'N'];
    letters.forEach((letter, i) => this.observe(letter, roleToChar(PIECES[i]!), PRIOR_FOR_LETTERS));
    for (const [figure, role] of Object.entries(FIGURES)) this.observe(figure, roleToChar(role), PRIOR_FOR_FIGURES);
    this.observe('', 'p', PRIOR_FOR_NO_PREFIX);
  }

  observe(key: string, piece: string, weight = 1): void {
    const pieces = this.counts.get(key) ?? new Map<string, number>();
    pieces.set(piece, (pieces.get(piece) ?? 0) + weight);
    this.counts.set(key, pieces);
  }

  /** Log probability of a piece given a symbol. Unknown symbols are neutral. */
  score(key: string, piece: string): number {
    const pieces = this.counts.get(key);
    if (!pieces) return 0;
    let total = 0;
    for (const count of pieces.values()) total += count;
    return Math.log(((pieces.get(piece) ?? 0) + 0.3) / (total + 0.3 * PIECE_COUNT));
  }
}

export type DecodedStep =
  | {
      kind: 'move';
      san: string;
      piece: string;
      fen: string;
      token: MoveToken;
      tokenIndex: number;
      lowConfidence: boolean;
    }
  /** A move the text seems to have lost, chosen only to keep the line going. */
  | { kind: 'inserted'; san: string; fen: string }
  /** A token that fits no position on the line. */
  | { kind: 'skip'; token: MoveToken; tokenIndex: number };

export interface DecodedLine {
  steps: DecodedStep[];
  score: number;
  finalFen: string;
}

export interface DecodeOptions {
  /**
   * How likely each token is to belong to this line, from 0 to 1, by index. A likely token
   * costs a lot to skip, and an unlikely one costs a little to use, so that when print
   * weight is unclear the moves around a token can decide. Tokens default to 1.
   */
  membership?: readonly number[];
  model?: GlyphModel;
  /** Added to a position's full move number to get the number printed in the book. */
  offset?: number;
  /** Diagrams printed along the line, which tell apart moves that the text alone does not. */
  signposts?: readonly Signpost[];
  /** The text goes on from the start itself, as under a diagram, so no move can be missing before the first. */
  isStartSure?: boolean;
}

/** A diagram printed before the token at an index, and what it may show. */
export interface Signpost {
  at: number;
  placements: readonly string[];
}

/** The offset that makes the first numbered token match a position's move 1. */
export function moveFullNumberOffset(tokens: readonly MoveToken[]): number {
  const first = tokens.find((t) => t.moveNumber !== null);
  return first?.moveNumber ? first.moveNumber - 1 : 0;
}

/** A position to play from, or null when no game could reach it. */
function positionFrom(fen: string): Chess | null {
  const setup = parseFen(fen);
  if (setup.isErr) return null;
  const position = Chess.fromSetup(setup.value);
  return position.isErr ? null : position.value;
}

/** Steps are a linked list, so that beam states can share their history. */
type Taken = { kind: 'move'; move: NormalMove; piece: string; tokenIndex: number; lowConfidence: boolean } | { kind: 'inserted'; move: NormalMove } | { kind: 'skip'; tokenIndex: number };
interface Trail {
  taken: Taken;
  previous: Trail | null;
  /** Other ways to the same position that were nearly as good. */
  twins?: (Trail | null)[];
}

interface BeamState {
  position: Chess;
  score: number;
  trail: Trail | null;
  /** The signposts it has come past, as bits. */
  passed: number;
}

interface Candidate {
  move: NormalMove;
  piece: string;
  score: number;
}

const colorOf = (position: Chess): Color => (position.turn === 'white' ? 'w' : 'b');
const PROMOTIONS: readonly Role[] = ['queen', 'rook', 'bishop', 'knight'];

/** The squares a name like `KB3` can mean for the side to move. */
function squaresNamed({ files, rank }: DescriptiveSquare, isWhite: boolean): SquareSet {
  let squares = SquareSet.empty();
  for (const file of files) squares = rank === null ? squares.union(SquareSet.fromFile(file.charCodeAt(0) - 97)) : squares.with((isWhite ? rank - 1 : 8 - rank) * 8 + file.charCodeAt(0) - 97);
  return squares;
}

/** The moves that a description in the old English notation fits. */
function describedMoves(position: Chess, described: DescriptiveMove, token: MoveToken, model: GlyphModel): Candidate[] {
  const isWhite = position.turn === 'white';
  const context = position.ctx();
  const { board } = position;
  const role = Object.entries({ p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' } as const).find(([letter]) => letter === described.piece)![1];
  const own = board[position.turn].intersect(board[role]);
  const targets = described.to ? squaresNamed(described.to, isWhite) : described.takes?.at ? squaresNamed(described.takes.at, isWhite) : SquareSet.full();
  const candidates: Candidate[] = [];
  for (const from of own) {
    if (described.from && !squaresNamed(described.from, isWhite).has(from)) continue;
    if (described.files && !described.files.includes(String.fromCharCode(97 + squareFile(from)))) continue;
    // The queen's rook is the one nearer to that side, once both have moved.
    const isOnWing = !described.wing || own.size() < 2 || (described.wing === 'q' ? squareFile(from) === Math.min(...[...own].map(squareFile)) : squareFile(from) === Math.max(...[...own].map(squareFile)));
    for (const to of position.dests(from, context).intersect(targets)) {
      const move: NormalMove = { from, to };
      if (role === 'king' && castlingSide(position, move)) continue;
      const taken = board.getRole(to) ?? (role === 'pawn' && squareFile(from) !== squareFile(to) ? 'pawn' : undefined);
      if (Boolean(described.takes) !== Boolean(taken)) continue;
      if (described.takes && (roleToChar(taken!) !== described.takes.piece || (described.takes.files && !described.takes.files.includes(String.fromCharCode(97 + squareFile(to)))))) continue;
      const score = isOnWing ? 0 : WRONG_WING_COST;
      if (role !== 'pawn' || (squareRank(to) !== 0 && squareRank(to) !== 7)) candidates.push({ move, piece: described.piece, score });
      else for (const promotion of PROMOTIONS) candidates.push({ move: { ...move, promotion }, piece: 'p', score: score + (token.promotionKey ? model.score(token.promotionKey, roleToChar(promotion)) : promotion === 'queen' ? 0 : UNDERPROMOTION_COST) });
    }
  }
  return candidates;
}

/** The squares a token can be about. */
function targetsOf(token: MoveToken): SquareSet {
  if (token.to) {
    const square = parseSquare(token.to);
    return square === undefined ? SquareSet.empty() : SquareSet.fromSquare(square);
  }
  return token.toFile ? SquareSet.fromFile(token.toFile.charCodeAt(0) - 97) : SquareSet.empty();
}

function candidatesFor(position: Chess, token: MoveToken, model: GlyphModel): Candidate[] {
  if (token.descriptive) return describedMoves(position, token.descriptive, token, model);
  const candidates: Candidate[] = [];
  const context = position.ctx();
  if (token.castle) {
    if (context.king === undefined) return [];
    for (const to of position.dests(context.king, context)) {
      const move = { from: context.king, to };
      const side = castlingSide(position, move);
      if (side === (token.castle === 'k' ? 'h' : 'a')) candidates.push({ move, piece: 'k', score: 0 });
      else if (side && token.isEitherCastle) candidates.push({ move, piece: 'k', score: UNMARKED_CHECK_COST });
    }
    return candidates;
  }

  const targets = targetsOf(token);
  for (const from of position.board[position.turn]) {
    const dests = position.dests(from, context).intersect(targets);
    if (dests.isEmpty()) continue;
    const role = position.board.getRole(from)!;
    const piece = roleToChar(role);
    if (token.toFile && role !== 'pawn') continue;
    for (const to of dests) {
      const move: NormalMove = { from, to };
      // A king that takes its own rook is castling, which books write another way.
      if (role === 'king' && castlingSide(position, move)) continue;
      const isCapture = position.board.occupied.has(to) || (role === 'pawn' && squareFile(from) !== squareFile(to));
      if (token.capture && !isCapture) continue;

      let score = token.toFile ? 0 : model.score(token.key, piece);
      if (!token.capture && isCapture) score += UNMARKED_CAPTURE_COST;
      const isFile = token.fromFile === null || squareFile(from) === token.fromFile.charCodeAt(0) - 97;
      const isRank = !token.fromRank || squareRank(from) === Number(token.fromRank) - 1;
      if (token.isFull) score += isFile && isRank ? RIGHT_FILE_BONUS : WRONG_SQUARE_COST;
      else {
        if (token.fromFile) score += isFile ? RIGHT_FILE_BONUS : WRONG_FILE_COST;
        if (token.fromRank) score += isRank ? RIGHT_FILE_BONUS : WRONG_FILE_COST;
      }
      const isPromotion = role === 'pawn' && (squareRank(to) === 0 || squareRank(to) === 7);
      if (!isPromotion) {
        if (token.promotion) score += MISSING_PROMOTION_COST;
        candidates.push({ move, piece, score });
        continue;
      }
      for (const promotion of PROMOTIONS) {
        const named = token.promotionKey ? model.score(token.promotionKey, roleToChar(promotion)) : 0;
        candidates.push({ move: { ...move, promotion }, piece, score: score + (promotion === 'queen' ? Math.max(named, UNDERPROMOTION_COST) : named === 0 ? UNDERPROMOTION_COST * 2 : named) });
      }
    }
  }
  return candidates;
}

function numberPenalty(token: MoveToken, position: Chess, offset: number): number {
  if (token.moveNumber === null) return token.dots >= 3 && position.turn === 'white' ? WRONG_COLOR_COST * 2 : 0;
  let penalty = position.fullmoves + offset === token.moveNumber ? 0 : WRONG_NUMBER_COST;
  // `3.` and `3...` are unreliable in OCR, so a mismatch only costs a little.
  if (token.dots >= 3 && position.turn === 'white') penalty += WRONG_COLOR_COST;
  if (token.dots === 1 && position.turn === 'black') penalty += WRONG_COLOR_COST;
  return penalty;
}

/** True when the token's number says a move is missing just before it. */
function isReplyMissing(token: MoveToken, position: Chess, offset: number): boolean {
  if (token.moveNumber === null) return false;
  const here = position.fullmoves + offset;
  const tokenColor: Color = token.dots >= 3 ? 'b' : 'w';
  if (here > token.moveNumber) return false;
  return !(here === token.moveNumber && colorOf(position) === tokenColor);
}

function keyOfBoard(board: Chess['board']): string {
  const parts = [board.white, board.pawn, board.knight, board.bishop, board.rook, board.queen, board.king];
  return parts.map((set) => `${set.lo},${set.hi}`).join(';');
}

/** What makes two states the same, for as long as what follows is concerned. */
const keyOf = (position: Chess) => `${keyOfBoard(position.board)}${position.turn}${position.fullmoves}`;

function keepBest(states: BeamState[], width: number): BeamState[] {
  states.sort((a, b) => b.score - a.score);
  const seen = new Map<string, BeamState>();
  for (const state of states) {
    const key = keyOf(state.position);
    const better = seen.get(key);
    if (!better) {
      if (seen.size >= width) break;
      seen.set(key, state);
    } else if (better.trail && better.score - state.score < DOUBT_MARGIN) (better.trail.twins ??= []).push(state.trail);
  }
  return [...seen.values()];
}

function hasMoves(trail: Trail | null): boolean {
  for (let t = trail; t; t = t.previous) if (t.taken.kind === 'move') return true;
  return false;
}

/** The tokens at which two ways through a line part, up to where they were still one. */
function markDifferences(a: Trail | null, b: Trail | null, doubtful: Set<number>): void {
  const indexOf = (trail: Trail | null) => {
    for (let t = trail; t; t = t.previous) if (t.taken.kind !== 'inserted') return t.taken.tokenIndex;
    return -1;
  };
  let [left, right] = [a, b];
  while (left !== right && (left || right)) {
    // Moves filled in have no token, so the two are brought level by the token that comes next.
    if (left?.taken.kind === 'inserted') left = left.previous;
    else if (right?.taken.kind === 'inserted') right = right.previous;
    else if (indexOf(left) !== indexOf(right)) [left, right] = indexOf(left) > indexOf(right) ? [left!.previous, right] : [left, right!.previous];
    else {
      const [one, other] = [left!.taken, right!.taken];
      if (one.kind === 'move' && (other.kind !== 'move' || one.move.from !== other.move.from || one.move.to !== other.move.to || one.move.promotion !== other.move.promotion)) doubtful.add(one.tokenIndex);
      [left, right] = [left!.previous, right!.previous];
    }
  }
}

/** Moves for which the text allows another choice, with nothing further on to settle it. */
function findDoubts(beam: readonly BeamState[]): Set<number> {
  const doubtful = new Set<number>();
  const [best, ...rivals] = beam;
  for (const rival of rivals) if (best!.score - rival.score < DOUBT_MARGIN) markDifferences(best!.trail, rival.trail, doubtful);
  for (let t = best!.trail; t; t = t.previous) for (const twin of t.twins ?? []) markDifferences(t, twin, doubtful);
  return doubtful;
}

function after(position: Chess, move: NormalMove): Chess {
  const next = position.clone();
  next.play(move);
  return next;
}

/** Writes the chosen moves out, which is too slow to do for every one that was tried. */
function toSteps(start: Chess, trail: Trail | null, tokens: readonly MoveToken[], doubtful: ReadonlySet<number>): { steps: DecodedStep[]; finalFen: string } {
  const taken: Taken[] = [];
  for (let t = trail; t; t = t.previous) taken.push(t.taken);
  taken.reverse();
  const position = start.clone();
  const steps = taken.map((step): DecodedStep => {
    if (step.kind === 'skip') return { kind: 'skip', token: tokens[step.tokenIndex]!, tokenIndex: step.tokenIndex };
    const san = makeSanAndPlay(position, step.move);
    const fen = makeFen(position.toSetup());
    if (step.kind === 'inserted') return { kind: 'inserted', san, fen };
    return { kind: 'move', san, piece: step.piece, fen, token: tokens[step.tokenIndex]!, tokenIndex: step.tokenIndex, lowConfidence: step.lowConfidence || doubtful.has(step.tokenIndex) };
  });
  return { steps, finalFen: makeFen(position.toSetup()) };
}

/**
 * Finds the most likely sequence of legal moves for a line of damaged tokens.
 *
 * A single token is often ambiguous, and a legal move can still be the wrong one.
 * Searching over the whole line lets later moves settle earlier ones.
 */
export function decodeLine(startFen: string, tokens: readonly MoveToken[], options: DecodeOptions = {}): DecodedLine {
  const { model = new GlyphModel(), offset = moveFullNumberOffset(tokens), membership, signposts = [], isStartSure = false } = options;
  const start = positionFrom(startFen);
  // Nothing can be played from an impossible position, such as one with the wrong side to move.
  if (!start) {
    return {
      steps: tokens.map((token, tokenIndex) => ({ kind: 'skip', token, tokenIndex })),
      score: tokens.reduce((sum, _, i) => sum + SKIP_COST * (membership?.[i] ?? 1), 0) - 1,
      finalFen: startFen,
    };
  }
  const prints = signposts.slice(0, 30).map(({ at, placements }) => ({ at, keys: new Set(placements.flatMap((placement) => parseBoardFen(placement).unwrap((board) => [keyOfBoard(board)], () => []))) })); // prettier-ignore
  let beam: BeamState[] = [{ position: start, score: 0, trail: null, passed: 0 }];
  let settledAt = 0;

  tokens.forEach((token, tokenIndex) => {
    const next: BeamState[] = [];
    const belonging = membership?.[tokenIndex] ?? 1;
    const skipCost = SKIP_COST * belonging;
    const useCost = UNLIKELY_USE_COST * (1 - belonging);
    const near = prints.flatMap(({ at, keys }, i) => (Math.abs(tokenIndex + 0.5 - at) <= SIGNPOST_REACH ? [{ keys, bit: 1 << i }] : []));

    const addMoves = (state: BeamState, position: Chess, extra: number, trail: Trail | null) => {
      const candidates = candidatesFor(position, token, model);
      for (const { move, piece, score } of candidates) {
        const played = after(position, move);
        // A sign for check tells apart moves that are otherwise alike.
        const check = candidates.length < 2 && !token.isCheck ? 0 : played.isCheck() === Boolean(token.isCheck) ? 0 : token.isCheck ? NO_CHECK_COST : UNMARKED_CHECK_COST;
        const key = near.length ? keyOfBoard(played.board) : '';
        const reached = near.find(({ keys, bit }) => !(state.passed & bit) && keys.has(key));
        next.push({
          position: played,
          passed: state.passed | (reached?.bit ?? 0),
          score: state.score + score + check + extra + useCost + numberPenalty(token, position, offset) + (reached ? SIGNPOST_BONUS : 0),
          trail: { taken: { kind: 'move', move, piece, tokenIndex, lowConfidence: score < (candidates.length === 1 ? LOW_CONFIDENCE_ALONE : LOW_CONFIDENCE_SCORE) }, previous: trail },
        });
      }
    };

    beam.forEach((state, rank) => {
      next.push({ position: state.position, passed: state.passed, score: state.score + skipCost, trail: { taken: { kind: 'skip', tokenIndex }, previous: state.trail } });
      const count = next.length;
      addMoves(state, state.position, 0, state.trail);

      const isMissing = isReplyMissing(token, state.position, offset);
      if (rank < INSERTING_STATES && belonging >= 0.5 && !(isStartSure && !hasMoves(state.trail)) && (isMissing || (token.moveNumber === null && next.length === count))) {
        settledAt = tokenIndex + MOVES_TO_SETTLE;
        const context = state.position.ctx();
        for (const from of state.position.board[state.position.turn]) {
          const isPawn = state.position.board.pawn.has(from);
          for (const to of state.position.dests(from, context)) {
            const move: NormalMove = isPawn && (squareRank(to) === 0 || squareRank(to) === 7) ? { from, to, promotion: 'queen' } : { from, to };
            addMoves(state, after(state.position, move), isMissing ? INSERT_COST : UNSEEN_INSERT_COST, { taken: { kind: 'inserted', move }, previous: state.trail });
          }
        }
      }
    });
    beam = keepBest(next, tokenIndex < settledAt ? WIDE_BEAM : BEAM_WIDTH);
  });

  const best = beam[0]!;
  return { ...toSteps(start, best.trail, tokens, findDoubts(beam)), score: best.score };
}
