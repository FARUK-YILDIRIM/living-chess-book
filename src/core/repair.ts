import { Chess } from 'chess.js';
import { fenFromDiagram, stretchesOf, type Stretch } from './book';
import type { PlacedToken } from './mainLine';
import { apart, moverOf, Replay, startFenOf } from './overlay';
import type { BookOverlay, Box, Color, Diagram, MoveNode, ReviewItem, Word } from './types';

const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
/** Fewer moves than this are usually a passing mention, not a line worth paying to read. */
const MIN_JOB_TOKENS = 3;
const MAX_REGIONS_PER_JOB = 3;
const REGION_MARGIN = 8;
const MAX_LINES = 10;
const MAX_MOVES_PER_LINE = 400;
const MAX_MOVE_NUMBER = 500;
const LEGAL_MOVES_IN_HINT = 80;
/**
 * A model is told to stop at a move it cannot read, so a short reply can look complete. OCR
 * can also pad a line with side-line moves, so a somewhat shorter reply may well be right.
 */
const MIN_SHARE_OF_OLD_LINE = 0.6;

export type RepairScope = 'flagged' | 'all';

export interface JobRegion {
  page: number;
  box: Box;
}

export interface JobToken {
  to: string | null;
  castle: 'k' | 'q' | null;
  page: number;
  box: Box;
}

/** One stretch of text to read again, and the position its moves start from. */
export interface RepairJob {
  id: string;
  diagramId: string | null;
  label: string | null;
  /** The move before this stretch, when it goes on with a line begun earlier. */
  parentId?: string | null;
  /** The diagram this stretch is printed after, in a game that leads to it. */
  afterDiagramId?: string;
  /** Two when a diagram does not say whose move it is. */
  startFens: string[];
  regions: JobRegion[];
  tokens: JobToken[];
  /** The moves of this stretch now in the overlay. */
  moveIds: string[];
}

export interface FoundJobs {
  jobs: RepairJob[];
  /** Stretches left out because they run over too many pages to send at once. */
  tooLong: number;
}

const keyOf = (page: number, box: Box) => `${page}:${box.x0}:${box.y0}`;

function regionsOf(words: readonly Word[], tokens: readonly PlacedToken[]): JobRegion[] {
  const pages = [...new Set(tokens.map((t) => t.word.page))].sort((a, b) => a - b);
  return pages.map((page) => {
    const onPage = words.filter((w) => w.page === page);
    return {
      page,
      box: {
        x0: Math.min(...onPage.map((w) => w.box.x0)) - REGION_MARGIN,
        y0: Math.min(...onPage.map((w) => w.box.y0)) - REGION_MARGIN,
        x1: Math.max(...onPage.map((w) => w.box.x1)) + REGION_MARGIN,
        y1: Math.max(...onPage.map((w) => w.box.y1)) + REGION_MARGIN,
      },
    };
  });
}

/** A line of moves, with the text it is printed in and its first move, if it was read at all. */
interface Part {
  tokens: PlacedToken[];
  words: Word[];
  first: MoveNode | null;
}

/** What a line starts from: the move before it, or a diagram and whose move it is there. */
const startKey = (first: MoveNode) => (first.parentId ? `m ${first.parentId}` : `d ${first.diagramId} ${moverOf(first)}`);

/**
 * Takes a stretch apart where a line begins that starts from somewhere else. One can hold the end of a game and the
 * start of the next, and a model has to be told for each what it starts from.
 */
function partsOf({ tokens, words }: Stretch, main: readonly MoveNode[]): Part[] {
  const ids = new Set(main.map((m) => m.id));
  const firsts = new Map(main.filter((m) => !m.parentId || !ids.has(m.parentId)).map((m) => [keyOf(m.page, m.box), m]));
  const starts: { token: number; word: number; first: MoveNode | null }[] = [{ token: 0, word: 0, first: null }];
  tokens.forEach(({ word }, token) => {
    const first = firsts.get(keyOf(word.page, word.box));
    if (!first) return;
    const last = starts.at(-1)!;
    if (!last.first) last.first = first;
    else if (startKey(first) !== startKey(last.first)) starts.push({ token, word: Math.max(0, words.indexOf(word)), first });
  });
  return starts.map(({ token, word, first }, i) => ({ first, tokens: tokens.slice(token, starts[i + 1]?.token), words: words.slice(word, starts[i + 1]?.word) }));
}

/**
 * Finds the stretches of a book to read again. Stretches with a reader's correction are
 * always left alone, as are those already read by a model.
 */
export function findRepairJobs(
  overlay: BookOverlay,
  pages: readonly (readonly Word[])[],
  scope: RepairScope = 'flagged',
): FoundJobs {
  const jobs: RepairJob[] = [];
  let tooLong = 0;
  const unresolved = new Set(
    overlay.review.filter((r) => r.reason === 'unresolved-move').map((r) => keyOf(r.page, r.box)),
  );

  const byId = new Map(overlay.moves.map((m) => [m.id, m]));
  for (const section of stretchesOf(pages, overlay.diagrams)) {
    const { diagram } = section;
    if (diagram?.issues.length) continue;

    const printed = new Set(section.tokens.map((t) => keyOf(t.word.page, t.word.box)));
    const all = overlay.moves.filter((m) => printed.has(keyOf(m.page, m.box)));
    partsOf(section, all.filter((m) => m.isMainLine)).forEach(({ tokens, words, first }, index) => {
      if (tokens.length < MIN_JOB_TOKENS) return;
      const keys = new Set(tokens.map((t) => keyOf(t.word.page, t.word.box)));
      const own = all.filter((m) => keys.has(keyOf(m.page, m.box)));
      if (own.some((m) => m.source)) return;

      const main = own.filter((m) => m.isMainLine);
      const isFlagged = main.length === 0 || main.some((m) => m.confidence === 'low') || [...keys].some((key) => unresolved.has(key));
      if (scope === 'flagged' && !isFlagged) return;

      const regions = regionsOf(words, tokens);
      if (regions.length > MAX_REGIONS_PER_JOB) {
        tooLong++;
        return;
      }

      // Moves that were read say what they start from. Without any, it is what is printed above them.
      const above = index === 0 ? diagram : null;
      const parent = byId.get((first ? first.parentId : above?.afterMoveId) ?? '') ?? null;
      const start = parent ? null : first ? (overlay.diagrams.find((d) => d.id === first.diagramId) ?? null) : above;
      const sides: Color[] = start && !start.sideToMove ? ['w', 'b'] : [first ? moverOf(first) : (start?.sideToMove ?? 'w')];
      const { word } = tokens[0]!;
      jobs.push({
        id: `j${word.page}-${Math.round(word.box.y0)}-${Math.round(word.box.x0)}`,
        diagramId: parent ? parent.diagramId : (start?.id ?? null),
        label: above?.label ?? null,
        ...(parent ? { parentId: parent.id, ...(above ? { afterDiagramId: above.id } : {}) } : {}),
        startFens: parent ? [parent.fen] : start ? sides.map((side) => fenFromDiagram(start.placement, side)) : [INITIAL_FEN],
        regions,
        tokens: tokens.map(({ token, word }) => ({ to: token.to, castle: token.castle, page: word.page, box: word.box })),
        moveIds: own.map((m) => m.id),
      });
    });
  }
  return { jobs, tooLong };
}

export interface ReplyLine {
  /** The number printed on the first move, or 0 when none can be read. */
  firstMoveNumber: number;
  moves: string[];
}

/** Reads a model's reply. Anything but move notation is dropped. Throws when it is not usable. */
export function parseLineReply(text: string): ReplyLine[] {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('The reply held no JSON');
  const parsed: unknown = JSON.parse(text.slice(start, end + 1));
  const lines = (parsed as { lines?: unknown } | null)?.lines;
  if (!Array.isArray(lines)) throw new Error('The reply held no lines');

  return lines.slice(0, MAX_LINES).map((line: unknown): ReplyLine => {
    const { firstMoveNumber, moves } = (line ?? {}) as { firstMoveNumber?: unknown; moves?: unknown };
    if (!Array.isArray(moves) || !moves.every((m) => typeof m === 'string')) {
      throw new Error('The reply has a line with no moves');
    }
    const isNumber = typeof firstMoveNumber === 'number' && Number.isInteger(firstMoveNumber);
    return {
      firstMoveNumber: isNumber && firstMoveNumber > 0 && firstMoveNumber <= MAX_MOVE_NUMBER ? firstMoveNumber : 0,
      moves: (moves as string[]).slice(0, MAX_MOVES_PER_LINE),
    };
  });
}

const FIGURINES: Record<string, string> = { '♔': 'K', '♕': 'Q', '♖': 'R', '♗': 'B', '♘': 'N', '♚': 'K', '♛': 'Q', '♜': 'R', '♝': 'B', '♞': 'N' };

/** Puts a move as printed into the form chess.js reads. */
export function normalizeSan(text: string): string {
  return text
    .trim()
    .replace(/[♔-♞]/g, (figure) => FIGURINES[figure] ?? '')
    .replace(/\s*e\.p\.?$/i, '')
    .replace(/[!?]+$/, '')
    .replace(/^0-0-0/, 'O-O-O')
    .replace(/^0-0/, 'O-O')
    .replace(/([a-h][18])([QRBN])(?=[+#]?$)/, '$1=$2')
    .trim();
}

interface PlayedMove {
  san: string;
  fen: string;
  to: string;
  castle: 'k' | 'q' | null;
}

export interface IllegalMove {
  lineIndex: number;
  moveIndex: number;
  san: string;
  fen: string;
  legal: string[];
}

function replay(startFen: string, moves: readonly string[]): { played: PlayedMove[]; illegalAt: number | null; fen: string } {
  const played: PlayedMove[] = [];
  let chess: Chess;
  try {
    chess = new Chess(startFen);
  } catch {
    return { played, illegalAt: moves.length ? 0 : null, fen: startFen };
  }
  for (let i = 0; i < moves.length; i++) {
    try {
      const san = normalizeSan(moves[i]!);
      // chess.js reads these as a null move, which no printed line can contain.
      if (san === '--' || san === 'Z0') throw new Error('Not a move');
      const move = chess.move(san);
      const castle = move.san.startsWith('O-O-O') ? 'q' : move.san.startsWith('O-O') ? 'k' : null;
      played.push({ san: move.san, fen: chess.fen(), to: move.to, castle });
    } catch {
      return { played, illegalAt: i, fen: chess.fen() };
    }
  }
  return { played, illegalAt: null, fen: chess.fen() };
}

export interface CheckedLine {
  startFen: string;
  firstMoveNumber: number;
  played: PlayedMove[];
  /** True when the reply held more moves than could be played. */
  isCut: boolean;
}

export interface CheckedReply {
  lines: CheckedLine[];
  illegal: IllegalMove | null;
}

/** Replays a reply on the board, from whichever start gets further. */
export function checkReply(job: RepairJob, lines: readonly ReplyLine[]): CheckedReply {
  const checked: CheckedLine[] = [];
  let illegal: IllegalMove | null = null;

  lines.forEach((line, lineIndex) => {
    if (!line.moves.length) return;
    let best: { startFen: string; result: ReturnType<typeof replay> } | null = null;
    for (const startFen of job.startFens) {
      const result = replay(startFen, line.moves);
      if (!best || result.played.length > best.result.played.length) best = { startFen, result };
    }
    const { startFen, result } = best!;
    checked.push({
      startFen,
      firstMoveNumber: line.firstMoveNumber,
      played: result.played,
      isCut: result.illegalAt !== null,
    });
    if (result.illegalAt !== null && !illegal) {
      illegal = {
        lineIndex,
        moveIndex: result.illegalAt,
        san: line.moves[result.illegalAt]!,
        fen: result.fen,
        legal: legalMoves(result.fen),
      };
    }
  });
  return { lines: checked, illegal };
}

function legalMoves(fen: string): string[] {
  try {
    return new Chess(fen).moves().slice(0, LEGAL_MOVES_IN_HINT);
  } catch {
    return [];
  }
}

/**
 * Matches moves to the words on the page by destination square, keeping their order. OCR
 * mangles piece symbols far more often than squares, so a square is good evidence. Returns
 * the token index of each move, or -1.
 */
export function alignToTokens(
  moves: readonly Pick<PlayedMove, 'to' | 'castle'>[],
  tokens: readonly Pick<JobToken, 'to' | 'castle'>[],
): number[] {
  const matches = (m: number, t: number) =>
    moves[m]!.castle ? moves[m]!.castle === tokens[t]!.castle : moves[m]!.to === tokens[t]!.to;

  const rows = moves.length + 1;
  const columns = tokens.length + 1;
  const best = new Uint16Array(rows * columns);
  for (let m = moves.length - 1; m >= 0; m--) {
    for (let t = tokens.length - 1; t >= 0; t--) {
      const skip = Math.max(best[(m + 1) * columns + t]!, best[m * columns + t + 1]!);
      const take = matches(m, t) ? best[(m + 1) * columns + t + 1]! + 1 : 0;
      best[m * columns + t] = Math.max(skip, take);
    }
  }

  const aligned = new Array<number>(moves.length).fill(-1);
  let m = 0;
  let t = 0;
  while (m < moves.length && t < tokens.length) {
    if (matches(m, t) && best[m * columns + t] === best[(m + 1) * columns + t + 1]! + 1) {
      aligned[m] = t;
      m++;
      t++;
    } else if (best[(m + 1) * columns + t] === best[m * columns + t]) {
      m++;
    } else {
      t++;
    }
  }
  return aligned;
}

export type RepairOutcome = 'replaced' | 'nothing-read' | 'kept-longer' | 'changed-meanwhile';

export interface RepairResult {
  overlay: BookOverlay;
  outcome: RepairOutcome;
  moves: number;
  confirmed: number;
  flagged: number;
}

const positionOf = (fen: string) => fen.split(' ').slice(0, 4).join(' ');

/** The pieces and whose turn it is, which is all that a drawing shows of a position. */
const shownBy = (fen: string) => fen.split(' ').slice(0, 2).join(' ');

/** Replaces a stretch's main lines with what a model read, keeping side lines where they still fit. */
export function applyRepair(overlay: BookOverlay, job: RepairJob, reply: CheckedReply): RepairResult {
  const none = { moves: 0, confirmed: 0, flagged: 0 };
  if (!reply.lines.some((line) => line.played.length) || !job.tokens.length) return { overlay, outcome: 'nothing-read', ...none };

  const ownIds = new Set(job.moveIds);
  const own = overlay.moves.filter((m) => ownIds.has(m.id));
  const oldMain = own.filter((m) => m.isMainLine);

  // The book may have changed while a model was reading: a reader's work always wins. Reading the stretch before
  // this one can give the move before it another id, or start its line again from the diagram above, and neither
  // changes what is printed here.
  const diagram = overlay.diagrams.find((d) => d.id === job.diagramId);
  const first = oldMain[0];
  const parentId = first ? first.parentId : overlay.diagrams.find((d) => d.id === job.afterDiagramId)?.afterMoveId;
  const parent = overlay.moves.find((m) => m.id === parentId);
  const startNow = parent?.fen ?? (first ? startFenOf(overlay, first) : null);
  const isStartGone = startNow
    ? !job.startFens.some((fen) => shownBy(fen) === shownBy(startNow))
    : Boolean(job.parentId) || (diagram && !job.startFens.some((fen) => fen.startsWith(`${diagram.placement} ${diagram.sideToMove ?? ''}`)));
  if (own.some((m) => m.source) || isStartGone) return { overlay, outcome: 'changed-meanwhile', ...none };

  const usable = reply.lines
    .map((line): CheckedLine => {
      if (!startNow || line.startFen === startNow) return line;
      const { played, illegalAt } = replay(startNow, line.played.map(({ san }) => san));
      return { ...line, startFen: startNow, played, isCut: line.isCut || illegalAt !== null };
    })
    .filter((line) => line.played.length);
  if (!usable.length) return { overlay, outcome: 'nothing-read', ...none };
  const readCount = usable.reduce((sum, line) => sum + line.played.length, 0);

  const isShorter = readCount < oldMain.length;
  const isCut = usable.some((line) => line.isCut);
  if (isShorter && (isCut || readCount < oldMain.length * MIN_SHARE_OF_OLD_LINE)) {
    return { overlay, outcome: 'kept-longer', ...none };
  }

  const added: MoveNode[] = [];
  const notes: ReviewItem[] = [];
  let confirmed = 0;
  let flagged = 0;
  let tokenStart = 0;

  usable.forEach((line, lineIndex) => {
    const rest = job.tokens.slice(tokenStart);
    const aligned = alignToTokens(line.played, rest);
    const placeFrom = (index: number) => {
      const after = aligned.slice(index).find((t) => t >= 0);
      if (after !== undefined) return rest[after]!;
      const before = aligned.slice(0, index).reverse().find((t) => t >= 0);
      return before !== undefined ? rest[before]! : (rest[0] ?? job.tokens[0]!);
    };

    const startNumber = Number(line.startFen.split(' ')[5]);
    const numberOffset = parent ? (parent.numberOffset ?? 0) : line.firstMoveNumber ? line.firstMoveNumber - startNumber : (first?.numberOffset ?? 0);
    let previousId: string | null = parent?.id ?? null;
    line.played.forEach((move, index) => {
      const token = placeFrom(index);
      const isConfirmed = aligned[index]! >= 0;
      const id = `${job.id}-${lineIndex}-${index}`;
      added.push({
        id,
        parentId: previousId,
        diagramId: parent ? parent.diagramId : first ? first.diagramId : job.diagramId,
        san: move.san,
        fen: move.fen,
        page: token.page,
        box: token.box,
        isMainLine: true,
        confidence: isConfirmed ? 'high' : 'low',
        numberOffset,
        source: 'llm',
      });
      if (isConfirmed) {
        confirmed++;
      } else {
        flagged++;
        notes.push({ id: `r${id}`, reason: 'low-confidence-move', page: token.page, box: token.box, targetId: id });
      }
      previousId = id;
    });

    const last = aligned.filter((t) => t >= 0).at(-1);
    if (last !== undefined) tokenStart += last + 1;
    if (line.isCut) {
      const token = placeFrom(line.played.length - 1);
      notes.push({ id: `r${job.id}-${lineIndex}-cut`, reason: 'unresolved-move', page: token.page, box: token.box, targetId: previousId });
    }
  });

  if (isShorter && !isCut) {
    const place = added.at(-1)!;
    notes.push({ id: `r${job.id}-shorter`, reason: 'unresolved-move', page: place.page, box: place.box, targetId: place.id });
  }

  // What follows a move of the old line goes on from the same position in the new one. Where the new one never
  // gets there, it starts again from a diagram, if there is one, and a side line goes.
  const removed = new Set(oldMain.map((m) => m.id));
  const newByPosition = new Map(added.slice().reverse().map((m) => [positionOf(m.fen), m.id]));
  const starts = new Set(job.startFens.map(positionOf));
  const byId = new Map(overlay.moves.map((m) => [m.id, m]));
  const joined = new Map<string, string | null>();
  const restarted: { move: MoveNode; diagram: Diagram; before: MoveNode }[] = [];
  const lost: MoveNode[] = [];
  for (const move of overlay.moves) {
    if (move.parentId === null || !removed.has(move.parentId) || removed.has(move.id)) continue;
    const before = byId.get(move.parentId)!;
    const position = positionOf(before.fen);
    const shown = overlay.diagrams.find((d) => d.afterMoveId === before.id && !d.issues.length);
    if (newByPosition.has(position)) joined.set(move.id, newByPosition.get(position)!);
    else if (shown) restarted.push({ move, diagram: shown, before });
    else if (starts.has(position)) joined.set(move.id, parent?.id ?? null);
    else if (ownIds.has(move.id)) {
      lost.push(move);
      notes.push({ id: `r${job.id}-side-${move.id}`, reason: 'unresolved-move', page: move.page, box: move.box, targetId: null });
    }
    // With no diagram to start again from, losing the rest of a line would cost more than it gains.
    else return { overlay, outcome: 'kept-longer', ...none };
  }

  const tokenKeys = new Set(job.tokens.map((t) => keyOf(t.page, t.box)));
  // The new line takes the old one's place, since order decides which line comes first.
  const moves = overlay.moves.flatMap((m) => {
    if (m.id === first?.id) return added;
    if (removed.has(m.id)) return [];
    return joined.has(m.id) ? [{ ...m, parentId: joined.get(m.id)! }] : [m];
  });
  if (!first) moves.push(...added);
  const diagrams = overlay.diagrams.map((d) => {
    if (!d.afterMoveId || !removed.has(d.afterMoveId)) return d;
    const now = newByPosition.get(positionOf(byId.get(d.afterMoveId)!.fen));
    return now ? { ...d, afterMoveId: now } : apart(d);
  });
  const review = overlay.review.filter((r) => {
    if (r.targetId && removed.has(r.targetId)) return false;
    // A note about a side line stays, because side lines are not read again.
    if (r.targetId) return true;
    return !(r.reason === 'unresolved-move' && tokenKeys.has(keyOf(r.page, r.box)));
  });

  const tree = new Replay({ ...overlay, diagrams, moves, review: [...review, ...notes] });
  for (const { move, diagram, before } of restarted) tree.restart(move, diagram, before.fen);
  for (const move of lost) tree.giveUp(move);
  return {
    overlay: tree.result(),
    outcome: 'replaced',
    moves: readCount,
    confirmed,
    flagged,
  };
}
