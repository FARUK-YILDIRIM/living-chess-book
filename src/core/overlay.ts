import { Chess } from 'chess.js';
import { checkPlacement } from '../vision/placement';
import { fenFromDiagram } from './book';
import type { BookOverlay, Color, Diagram, MoveNode, ReviewItem, SideSource } from './types';

/** Where a game starts, and the board before anything has been chosen. */
export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const OVERLAY_FIELDS = ['schemaVersion', 'bookHash', 'pageCount', 'diagrams', 'moves', 'review'];
const DIAGRAM_FIELDS = ['id', 'page', 'box', 'placement', 'sideToMove', 'label', 'issues', 'confidence', 'fromBlack', 'afterMoveId', 'sideFrom'];
const MOVE_FIELDS = [
  'id',
  'parentId',
  'diagramId',
  'san',
  'fen',
  'page',
  'box',
  'isMainLine',
  'confidence',
  'numberOffset',
  'source',
  'nags',
];
const REVIEW_FIELDS = ['id', 'reason', 'page', 'box', 'targetId'];
const BOX_FIELDS = ['x0', 'y0', 'x1', 'y1'];

const byId = (overlay: BookOverlay, id: string) => overlay.moves.find((m) => m.id === id) ?? null;

/** The number printed in the book. A stored position is after its move, so it names the opponent. */
export function moveNumber(move: MoveNode): { number: number; movedWhite: boolean } {
  const [, side, , , , full] = move.fen.split(' ');
  const movedWhite = side === 'b';
  return { number: (movedWhite ? Number(full) : Number(full) - 1) + (move.numberOffset ?? 0), movedWhite };
}

/** The moves after a move, or the first moves of the book for null. Main line first. */
export function nextMoves(overlay: BookOverlay, moveId: string | null): MoveNode[] {
  return overlay.moves
    .filter((m) => m.parentId === moveId)
    .sort((a, b) => Number(b.isMainLine) - Number(a.isMainLine));
}

export function previousMove(overlay: BookOverlay, moveId: string): MoveNode | null {
  const move = byId(overlay, moveId);
  return move?.parentId ? byId(overlay, move.parentId) : null;
}

/** The whole line through a move: back to its start, then forward along the main line. */
export function findBookLine(overlay: BookOverlay, moveId: string): MoveNode[] {
  const line: MoveNode[] = [];
  for (let move = byId(overlay, moveId); move; move = move.parentId ? byId(overlay, move.parentId) : null) {
    line.unshift(move);
  }
  for (let next = nextMoves(overlay, moveId)[0]; next; next = nextMoves(overlay, next.id)[0]) {
    line.push(next);
  }
  return line;
}

/** The position a line starts from. */
export function startFenOf(overlay: BookOverlay, move: MoveNode): string {
  if (!move.diagramId) return INITIAL_FEN;
  const diagram = overlay.diagrams.find((d) => d.id === move.diagramId);
  if (!diagram) return INITIAL_FEN;
  // A book can also show what the other side would play, so the move itself says whose turn it was.
  return fenFromDiagram(diagram.placement, moverOf(move));
}

/** Who played a move. A stored position is after its move, so it names the opponent. */
export const moverOf = (move: MoveNode): Color => (move.fen.split(' ')[1] === 'w' ? 'b' : 'w');

/**
 * The moves the book gives from a diagram, main line first: a line of its own, and what follows the
 * move it was printed after, when it stands in the middle of a game. A book can also show what the other
 * side would play if it were its turn, and that comes last.
 */
export function movesFromDiagram(overlay: BookOverlay, diagramId: string): MoveNode[] {
  const diagram = overlay.diagrams.find((d) => d.id === diagramId);
  const isOutOfTurn = (m: MoveNode) => Boolean(diagram?.sideToMove) && moverOf(m) !== diagram!.sideToMove;
  return overlay.moves
    .filter((m) => (m.parentId === null ? m.diagramId === diagramId : m.parentId === diagram?.afterMoveId))
    .sort((a, b) => Number(isOutOfTurn(a)) - Number(isOutOfTurn(b)) || Number(b.isMainLine) - Number(a.isMainLine));
}

/** The move whose position a place shows: the move itself, or the one a diagram was printed after. */
export function moveAt(overlay: BookOverlay, { moveId, diagramId }: BookPlace): MoveNode | null {
  const id = moveId ?? overlay.diagrams.find((d) => d.id === diagramId)?.afterMoveId;
  return id ? byId(overlay, id) : null;
}

/** The last diagram a line came past on its way to a place, on a given page if one is named. */
export function diagramBehind(overlay: BookOverlay, place: BookPlace, page?: number): Diagram | null {
  const isWanted = (d: Diagram) => page === undefined || d.page === page;
  const start = (id: string | null) => overlay.diagrams.find((d) => d.id === id && isWanted(d)) ?? null;
  if (!place.moveId) return start(place.diagramId);
  const moves = new Map(overlay.moves.map((m) => [m.id, m]));
  for (let move = moves.get(place.moveId); move; move = moves.get(move.parentId ?? '')) {
    const { id } = move;
    const printed = overlay.diagrams.find((d) => d.afterMoveId === id && isWanted(d));
    if (printed) return printed;
    if (!move.parentId) return start(move.diagramId);
  }
  return start(place.diagramId);
}

/**
 * Whether the book prints a line from Black's side. A game is seen as its last diagram shows it, and
 * before the first of them as that one does, so that the board does not turn around in between.
 */
export function isSeenFromBlack(overlay: BookOverlay, place: BookPlace): boolean {
  const behind = diagramBehind(overlay, place);
  if (behind) return Boolean(behind.fromBlack);
  const move = moveAt(overlay, place);
  if (!move) return false;
  const line = findBookLine(overlay, move.id);
  for (const later of line.slice(line.indexOf(move) + 1)) {
    const printed = overlay.diagrams.find((d) => d.afterMoveId === later.id);
    if (printed) return Boolean(printed.fromBlack);
  }
  return false;
}

/** The side to move a diagram shows: as printed, or else taken from its line, or else White. */
export function diagramSide(overlay: BookOverlay, diagramId: string): Color {
  const diagram = overlay.diagrams.find((d) => d.id === diagramId);
  if (diagram?.sideToMove) return diagram.sideToMove;
  const firstMove = overlay.moves.find((m) => m.diagramId === diagramId && m.parentId === null);
  return firstMove ? moverOf(firstMove) : 'w';
}

/** The position a diagram shows, with the side to move taken from its line if not printed. */
export function diagramFen(overlay: BookOverlay, diagramId: string): string | null {
  const diagram = overlay.diagrams.find((d) => d.id === diagramId);
  if (!diagram) return null;
  // The moves that lead here know about castling and en passant, which a drawing does not show.
  const reached = diagram.afterMoveId ? byId(overlay, diagram.afterMoveId) : null;
  if (reached && isShowing(diagram, reached)) return reached.fen;
  return fenFromDiagram(diagram.placement, diagramSide(overlay, diagramId));
}

const isShowing = ({ placement }: Pick<Diagram, 'placement'>, move: MoveNode) => move.fen.startsWith(`${placement} `);

/** Without the tie to a move, a diagram stands alone. */
export function apart(diagram: Diagram): Diagram {
  const { afterMoveId: _, ...alone } = diagram;
  return alone;
}

/** Sets whose move it is where the book does not say. Lines from a diagram, and a game that leads to it, settle that themselves. */
export function setDiagramSide(overlay: BookOverlay, diagramId: string, sideToMove: Color): BookOverlay {
  if (movesFromDiagram(overlay, diagramId).length || overlay.diagrams.some((d) => d.id === diagramId && d.afterMoveId)) return overlay;
  return { ...overlay, diagrams: overlay.diagrams.map((d) => (d.id === diagramId ? { ...d, sideToMove, sideFrom: 'reader' as const } : d)) };
}

function fenBefore(overlay: BookOverlay, move: MoveNode): string {
  const parent = move.parentId ? byId(overlay, move.parentId) : null;
  return parent ? parent.fen : startFenOf(overlay, move);
}

/** The moves a reader can choose from when correcting a move. */
export function legalAlternatives(overlay: BookOverlay, moveId: string): string[] {
  const move = byId(overlay, moveId);
  if (!move) return [];
  try {
    return new Chess(fenBefore(overlay, move)).moves();
  } catch {
    return [];
  }
}

export function play(fen: string, san: string): string | null {
  try {
    const chess = new Chess(fen);
    chess.move(san);
    return chess.fen();
  } catch {
    return null;
  }
}

const fullMoves = (fen: string) => Number(fen.split(' ')[5]);

/**
 * Plays the moves after a changed one again. Those that are no longer legal go, and leave a note. A
 * diagram printed further on still shows what the book has there, so the line starts again from it, and
 * one wrong correction does not lose the rest of a game.
 */
export class Replay {
  /** What has become of each move that was looked at, or null for one that is gone. */
  private readonly moves = new Map<string, MoveNode | null>();
  private readonly diagrams = new Map<string, Diagram>();
  private readonly notes: ReviewItem[] = [];
  private readonly children = new Map<string, MoveNode[]>();
  private readonly printed = new Map<string, Diagram[]>();

  constructor(private readonly overlay: BookOverlay) {
    const add = <T>(map: Map<string, T[]>, key: string, value: T) => map.set(key, [...(map.get(key) ?? []), value]);
    for (const move of overlay.moves) if (move.parentId) add(this.children, move.parentId, move);
    for (const diagram of overlay.diagrams) if (diagram.afterMoveId) add(this.printed, diagram.afterMoveId, diagram);
  }

  /** The book after everything that was asked for. */
  result(): BookOverlay {
    const { overlay } = this;
    const changed = [...this.moves.values()].filter((m) => m !== null);
    return settleReview({
      ...overlay,
      diagrams: overlay.diagrams.map((d) => this.diagrams.get(d.id) ?? this.joined(d, changed)),
      moves: overlay.moves.flatMap((m) => {
        const now = this.moves.get(m.id);
        return now === undefined ? [m] : now ? [now] : [];
      }),
      review: [...overlay.review, ...this.notes],
    });
  }

  /** A diagram that stood alone belongs to a game once the moves lead to what it shows. */
  private joined(diagram: Diagram, changed: readonly MoveNode[]): Diagram {
    if (diagram.afterMoveId || diagram.issues.length || this.overlay.moves.some((m) => m.diagramId === diagram.id && !m.parentId)) return diagram;
    const side = diagram.sideFrom ? diagram.sideToMove : null;
    const afterMoveId = nearestShowing(changed, diagram.page, (m) => isShowing(diagram, m) && (!side || m.fen.split(' ')[1] === side));
    if (!afterMoveId) return diagram;
    const [, sideToMove] = byId({ ...this.overlay, moves: changed as MoveNode[] }, afterMoveId)!.fen.split(' ') as [string, Color];
    return { ...diagram, afterMoveId, sideToMove, sideFrom: diagram.sideFrom ?? 'moves' };
  }

  /** Puts a move in its new form, and goes on with what follows it. */
  change(move: MoveNode, passedOn: Partial<MoveNode> = {}): void {
    this.moves.set(move.id, move);
    const other = this.printed.get(move.id)?.find((diagram) => !isShowing(diagram, move));
    if (other) {
      this.startFrom(other, move.id);
      return;
    }
    for (const child of this.children.get(move.id) ?? []) this.playAgain(child, move.fen, passedOn);
  }

  /** Plays a move from the position now before it. `passedOn` goes to it and to all after it. */
  playAgain(move: MoveNode, before: string, passedOn: Partial<MoveNode> = {}): void {
    const fen = play(before, move.san);
    if (fen !== null) {
      this.change({ ...move, ...passedOn, fen }, passedOn);
      return;
    }
    this.notes.push({ id: `r-${move.id}-replay`, reason: 'unresolved-move', page: move.page, box: move.box, targetId: move.parentId });
    this.giveUp(move);
  }

  /** Starts the moves after one again from a diagram printed there, as a line of the diagram's own. */
  startFrom(diagram: Diagram, moveId: string): void {
    for (const other of this.printed.get(moveId) ?? []) this.diagrams.set(other.id, apart(other));
    this.diagrams.set(diagram.id, apart(diagram));
    for (const child of this.children.get(moveId) ?? []) this.restart(child, diagram, byId(this.overlay, moveId)!.fen);
  }

  /** Makes a move the first one from a diagram. `before` is the position it was played from, which had numbers of its own. */
  restart(move: MoveNode, diagram: Diagram, before: string): void {
    this.diagrams.set(diagram.id, apart(diagram));
    const start = fenFromDiagram(diagram.placement, diagram.sideToMove ?? 'w');
    const numbersBefore = fullMoves(before) - fullMoves(start);
    this.playAgain({ ...move, parentId: null }, start, { diagramId: diagram.id, numberOffset: (move.numberOffset ?? 0) + numbersBefore });
  }

  /** Whether the moves after one can all be played from another position, or just the first few of them. */
  goesOn(moveId: string, fen: string, depth = Infinity): boolean {
    if (depth === 0) return true;
    return (this.children.get(moveId) ?? []).every((child) => {
      const next = play(fen, child.san);
      return next !== null && this.goesOn(child.id, next, depth - 1);
    });
  }

  /** Takes a move out, with all that can only be played after it. */
  giveUp(move: MoveNode): void {
    this.moves.set(move.id, null);
    const diagram = this.printed.get(move.id)?.[0];
    if (diagram) this.startFrom(diagram, move.id);
    else for (const child of this.children.get(move.id) ?? []) this.giveUp(child);
  }
}

/** Removes notes about moves that no longer exist, and keeps notes about their place. */
export function settleReview(overlay: BookOverlay): BookOverlay {
  const targets = new Set([...overlay.moves.map((m) => m.id), ...overlay.diagrams.map((d) => d.id)]);
  const seen = new Set<string>();
  const review = overlay.review.flatMap((item) => {
    if (seen.has(item.id)) return [];
    seen.add(item.id);
    if (item.targetId === null || targets.has(item.targetId)) return [item];
    return item.reason === 'unresolved-move' ? [{ ...item, targetId: null }] : [];
  });
  return { ...overlay, review };
}

function withoutReviewFor(overlay: BookOverlay, targetId: string): BookOverlay {
  return { ...overlay, review: overlay.review.filter((r) => r.targetId !== targetId) };
}

/** Applies a reader's correction to a move, and replays everything that follows it. */
export function correctMove(overlay: BookOverlay, moveId: string, san: string): BookOverlay {
  const move = byId(overlay, moveId);
  if (!move) throw new Error(`No move ${moveId}`);
  const fen = play(fenBefore(overlay, move), san);
  if (fen === null) throw new Error(`${san} is not legal here`);

  const replay = new Replay(withoutReviewFor(overlay, moveId));
  replay.change({ ...move, san, fen, confidence: 'high', source: 'reader' });
  return replay.result();
}

/** This many moves that follow must be playable for a line to go on from a diagram as the reader corrected it. */
const MOVES_TO_GO_ON = 3;

/** Applies a reader's correction to a diagram, and replays the lines that start from it. */
export function correctDiagram(
  overlay: BookOverlay,
  diagramId: string,
  placement: string,
  sideToMove: Color,
  isFromBlack?: boolean,
): BookOverlay {
  const before = overlay.diagrams.find((d) => d.id === diagramId);
  if (!before) return overlay;
  const issues = checkPlacement(placement);
  const { fromBlack: wasFromBlack, ...rest } = before;
  const corrected: Diagram = { ...rest, placement, sideToMove, issues, confidence: 1, sideFrom: 'reader', ...((isFromBlack ?? wasFromBlack) ? { fromBlack: true } : {}) };
  const withDiagram = (diagram: Diagram): BookOverlay => ({ ...overlay, diagrams: overlay.diagrams.map((d) => (d.id === diagramId ? diagram : d)) });
  // A position that cannot be real has no legal moves, so its lines stay as they were.
  if (issues.length) return withDiagram(corrected);

  const start = fenFromDiagram(placement, sideToMove);
  const isHere = (move: MoveNode | null | undefined) => Boolean(move?.fen.startsWith(`${placement} ${sideToMove} `));
  const own = overlay.moves.filter((m) => m.parentId === null && m.diagramId === diagramId);
  const tie = before.afterMoveId;
  const joined = isHere(tie ? byId(overlay, tie) : null) ? tie : own.length ? undefined : nearestShowing(overlay.moves, before.page, isHere);

  const replay = new Replay({ ...withDiagram(joined ? { ...corrected, afterMoveId: joined } : apart(corrected)), review: overlay.review.filter((r) => r.targetId !== diagramId) });
  // Where the book has a line for each side, each stays with its own. Otherwise the reader says whose line it is.
  const hasBoth = new Set(own.map(moverOf)).size > 1;
  for (const root of own) replay.playAgain(root, fenFromDiagram(placement, hasBoth || before.sideToMove === sideToMove ? moverOf(root) : sideToMove));
  // The moves before it may be what was misread, and those after it then start from what is printed.
  if (tie && !joined && replay.goesOn(tie, start, MOVES_TO_GO_ON)) replay.startFrom(corrected, tie);
  return replay.result();
}

/** A move that leads to what a diagram shows, on its page or one beside it. */
function nearestShowing(moves: readonly MoveNode[], page: number, isHere: (move: MoveNode) => boolean): string | undefined {
  const near = moves.filter((m) => Math.abs(m.page - page) <= 1 && isHere(m));
  return near.sort((a, b) => Number(b.isMainLine) - Number(a.isMainLine) || Math.abs(a.page - page) - Math.abs(b.page - page))[0]?.id;
}

export function dismissReview(overlay: BookOverlay, reviewId: string): BookOverlay {
  return { ...overlay, review: overlay.review.filter((r) => r.id !== reviewId) };
}

/**
 * How far the book's move numbers run ahead of those a position would give. A diagram does not say what
 * move it stands at, but the moves printed from it do.
 */
export function numberOffsetAt(overlay: BookOverlay, place: BookPlace): number {
  const move = moveAt(overlay, place) ?? (place.diagramId ? movesFromDiagram(overlay, place.diagramId)[0] : undefined);
  return move?.numberOffset ?? 0;
}

/** A position with the number its next move has in the book. */
export function asNumbered(fen: string, offset: number): string {
  if (!offset) return fen;
  const fields = fen.split(' ');
  fields[5] = String(Math.max(1, Number(fields[5]) + offset));
  return fields.join(' ');
}

/** Where the board was in a book: a move, or a diagram before its first move. */
export interface BookPlace {
  moveId: string | null;
  diagramId: string | null;
}

/** The same place in this analysis, or null if it is gone, as after a new analysis. */
export function placeIn(overlay: BookOverlay, place: BookPlace): BookPlace | null {
  const move = place.moveId ? overlay.moves.find((m) => m.id === place.moveId) : undefined;
  if (move) return { moveId: move.id, diagramId: move.diagramId };
  if (!place.moveId && place.diagramId && overlay.diagrams.some((d) => d.id === place.diagramId)) return { moveId: null, diagramId: place.diagramId };
  return null;
}

/** What is left to check, in reading order. */
export function reviewInOrder(overlay: BookOverlay): ReviewItem[] {
  return overlay.review.slice().sort((a, b) => a.page - b.page || a.box.y0 - b.box.y0);
}

/** Where to start checking: here or further on, and otherwise from the start of the book. */
export function firstReviewFrom(items: readonly ReviewItem[], page: number): ReviewItem | null {
  return items.find((item) => item.page >= page) ?? items[0] ?? null;
}

export function overlayToJson(overlay: BookOverlay): string {
  return JSON.stringify(overlay);
}

function assertFields(value: unknown, allowed: readonly string[], name: string): asserts value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error(`Not an overlay file: bad ${name}`);
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) throw new Error(`Unexpected field in overlay file: ${name}.${key}`);
  }
}

function assertText(value: unknown, pattern: RegExp, name: string): void {
  if (typeof value !== 'string' || !pattern.test(value)) throw new Error(`Unexpected value in overlay file: ${name}`);
}

const ID = /^[\w-]{1,64}$/;
const SAN = /^[a-hKQRBNO0-8x=+#-]{2,10}$/;
const FEN = /^[pnbrqkPNBRQK1-8/]{15,71} [wb] [KQkq-]{1,4} [a-h1-8-]{1,2} \d{1,4} \d{1,4}$/;
const PLACEMENT = /^[pnbrqkPNBRQK1-8/]{15,71}$/;
const LABEL = /^[a-z]{1,12} \d{1,4}(?:[-.]\d{1,3})?$/;
const ISSUE = /^[a-z0-9 ]{1,64}$/;

const SIDE_SOURCES: readonly SideSource[] = ['caption', 'mark', 'moves', 'reader'];
const MAX_NAG = 255;
const MAX_NAGS = 8;

function assertOptionalId(value: unknown, name: string): void {
  if (value !== null) assertText(value, ID, name);
}

function assertThat(isRight: boolean, name: string): void {
  if (!isRight) throw new Error(`Unexpected value in overlay file: ${name}`);
}

const isNagList = (value: unknown) => Array.isArray(value) && value.length <= MAX_NAGS && value.every((nag) => Number.isInteger(nag) && nag > 0 && nag <= MAX_NAG);

function assertBox(value: unknown): void {
  assertFields(value, BOX_FIELDS, 'box');
  for (const key of BOX_FIELDS) {
    if (typeof value[key] !== 'number') throw new Error('Unexpected value in overlay file: box');
  }
}

/**
 * Reads an overlay file. Every field is checked, and text fields must look like what they
 * claim to be, so that a shared file cannot carry the text of a book (see ADR-0006).
 */
export function overlayFromJson(json: string): BookOverlay {
  const parsed: unknown = JSON.parse(json);
  assertFields(parsed, OVERLAY_FIELDS, 'overlay');
  if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.moves) || !Array.isArray(parsed.diagrams) || !Array.isArray(parsed.review)) {
    throw new Error('Not an overlay file');
  }
  assertText(parsed.bookHash, ID, 'bookHash');

  for (const diagram of parsed.diagrams as unknown[]) {
    assertFields(diagram, DIAGRAM_FIELDS, 'diagram');
    assertText(diagram.id, ID, 'diagram.id');
    assertText(diagram.placement, PLACEMENT, 'diagram.placement');
    if (diagram.label !== null) assertText(diagram.label, LABEL, 'diagram.label');
    assertThat(Array.isArray(diagram.issues), 'diagram.issues');
    assertThat(diagram.sideToMove === null || diagram.sideToMove === 'w' || diagram.sideToMove === 'b', 'diagram.sideToMove');
    assertThat(diagram.fromBlack === undefined || typeof diagram.fromBlack === 'boolean', 'diagram.fromBlack');
    assertThat(diagram.sideFrom === undefined || SIDE_SOURCES.includes(diagram.sideFrom as SideSource), 'diagram.sideFrom');
    if (diagram.afterMoveId !== undefined) assertText(diagram.afterMoveId, ID, 'diagram.afterMoveId');
    for (const issue of diagram.issues as unknown[]) assertText(issue, ISSUE, 'diagram.issues');
    assertBox(diagram.box);
  }
  for (const move of parsed.moves as unknown[]) {
    assertFields(move, MOVE_FIELDS, 'move');
    assertText(move.id, ID, 'move.id');
    assertOptionalId(move.parentId, 'move.parentId');
    assertOptionalId(move.diagramId, 'move.diagramId');
    assertText(move.san, SAN, 'move.san');
    assertText(move.fen, FEN, 'move.fen');
    assertThat(move.source === undefined || move.source === 'reader' || move.source === 'llm', 'move.source');
    assertThat(move.nags === undefined || isNagList(move.nags), 'move.nags');
    assertBox(move.box);
  }
  for (const item of parsed.review as unknown[]) {
    assertFields(item, REVIEW_FIELDS, 'review');
    assertText(item.id, ID, 'review.id');
    assertOptionalId(item.targetId, 'review.targetId');
    assertBox(item.box);
  }
  return parsed as unknown as BookOverlay;
}
