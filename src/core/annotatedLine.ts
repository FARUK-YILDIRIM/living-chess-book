import { drawnInPgn } from './drawn';
import { lineText, numberedLine } from './engineView';
import { moveLabel, resolveAnchor, samePosition, type Anchor, type NotebookEntry } from './notebook';
import { asNumbered, diagramFen, INITIAL_FEN, moveAt, movesFromDiagram, numberOffsetAt, type BookPlace } from './overlay';
import { goesOn, movesOf, ownLineOf, type OwnLine, type Trial } from './ownLine';
import type { OwnVariation } from './pgn';
import type { BookOverlay, MoveNode } from './types';
import type { LineMove } from './uci';

/** Where the board can stand in a book: also at the start of one of its games, which goes by its first move. */
export interface BoardPlace extends BookPlace {
  startOf?: string;
}

/** A line of the reader's own beside the book's moves: one from the notebook, or one only tried so far. */
export interface OwnBeside {
  /** Where it leaves the book, as `nodeAt` names it. */
  node: string;
  /** The position it starts from, with the number its first move would have in the book. */
  numbered: string;
  moves: readonly LineMove[];
  entry: NotebookEntry | null;
  trial: Trial | null;
}

/** What stands after a move in the list, as in an annotated game. */
export interface Beside {
  /** Notes on the position after the move. */
  notes: readonly NotebookEntry[];
  /** The reader's lines that go another way than the move does. */
  own: readonly OwnBeside[];
  /** What else the book gives instead of the move. */
  others: readonly MoveNode[];
}

export interface AnnotatedLine {
  /** What belongs to the position the line starts from. */
  top: Beside;
  /** By the id of the move it stands after. */
  after: ReadonlyMap<string, Beside>;
}

const GAME_START = '^';
export const startNode = (firstMoveId: string) => `${GAME_START}${firstMoveId}`;

/**
 * What a position of the book goes by: the move that leads to it, or else the diagram that shows it, or the
 * game it is the start of. Before any game has been chosen, the start goes by an empty name.
 */
export const nodeAt = (overlay: BookOverlay, place: BoardPlace): string => moveAt(overlay, place)?.id ?? place.diagramId ?? (place.startOf ? startNode(place.startOf) : '');

/** The position of the book at a place, or null where there is none yet. */
function fenAt(overlay: BookOverlay, place: BoardPlace): string | null {
  const move = overlay.moves.find((m) => m.id === place.moveId);
  return move?.fen ?? (place.diagramId ? diagramFen(overlay, place.diagramId) : null);
}

/** What something written at a place of the book is tied to. */
export function bookAnchor(overlay: BookOverlay, place: BoardPlace, page: number): Anchor {
  const find = (id: string | null | undefined) => overlay.moves.find((m) => m.id === id);
  const move = find(place.moveId);
  const fen = fenAt(overlay, place);
  const bookPage = move?.page ?? overlay.diagrams.find((d) => d.id === place.diagramId)?.page ?? find(place.startOf)?.page ?? null;
  return { page, fen, bookFen: fen, moveId: place.moveId, diagramId: place.diagramId, bookPage, label: move ? moveLabel(move) : null };
}

export interface Found {
  node: string;
  place: BoardPlace;
  /** The reader's own moves from there, if the board showed any. */
  own: OwnLine | null;
}

/** Neither an analysis nor an anchor is ever changed in place, and the same ones are asked about with every move. */
const known = new WeakMap<BookOverlay, WeakMap<Anchor, Found | null>>();

/** Where in the book something was written, or null if the book no longer has the place. */
export function nodeOfEntry(overlay: BookOverlay, anchor: Anchor): Found | null {
  let ofBook = known.get(overlay);
  if (!ofBook) known.set(overlay, (ofBook = new WeakMap()));
  let found = ofBook.get(anchor);
  if (found === undefined) ofBook.set(anchor, (found = findNode(overlay, anchor)));
  return found;
}

function findNode(overlay: BookOverlay, anchor: Anchor): Found | null {
  const { board } = resolveAnchor(overlay, anchor);
  if (!board) return null;
  const isStart = !board.moveId && !board.diagramId;
  if (isStart && !samePosition(anchor.bookFen, INITIAL_FEN)) return null;
  // Games all start alike, so the page tells which one it was.
  const game = isStart ? overlay.moves.find((m) => m.parentId === null && m.diagramId === null && m.page === anchor.bookPage) : undefined;
  const place: BoardPlace = { moveId: board.moveId, diagramId: board.diagramId, ...(game ? { startOf: game.id } : {}) };
  // From the book's position as it stands now, whose move numbers can have changed.
  return { node: nodeAt(overlay, place), place, own: board.exploreFen === null ? null : ownLineOf(anchor, fenAt(overlay, place) ?? anchor.bookFen) };
}

/**
 * Takes a tried line along when the position under it has been corrected, as long as its moves can be played
 * there as well. One that cannot is no longer about anything in the book.
 */
export function carryOver(overlay: BookOverlay, trial: Trial): Trial {
  const { anchor } = trial;
  if (nodeOfEntry(overlay, anchor)) return trial;
  const place = { moveId: anchor.moveId, diagramId: anchor.diagramId };
  const fen = fenAt(overlay, place);
  const moves = fen && anchor.line ? movesOf(fen, anchor.line) : null;
  const end = moves?.[moves.length - 1];
  return end ? { anchor: { ...bookAnchor(overlay, place, anchor.page), fen: end.fen, line: moves!.map((move) => move.san) } } : trial;
}

const NOTHING: Beside = { notes: [], own: [], others: [] };

function add<T>(map: Map<string, T[]>, key: string, value: T): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/**
 * Puts the reader's notes, their own lines and the book's other moves where an annotated game has them:
 * a note after its move, and another way to play after the move it is instead of. `place` is where the
 * board stands, for a line that has no moves yet.
 */
export function annotate(overlay: BookOverlay, line: readonly MoveNode[], place: BoardPlace, entries: readonly NotebookEntry[], trials: readonly Trial[]): AnnotatedLine {
  const notes = new Map<string, NotebookEntry[]>();
  const own = new Map<string, OwnBeside[]>();
  const beside = ({ node, place: at, own: tried }: Found): Omit<OwnBeside, 'entry' | 'trial'> => ({ node, numbered: asNumbered(tried!.start, numberOffsetAt(overlay, at)), moves: tried!.moves });
  for (const entry of entries) {
    // An answer of the coach's is long, and has its place in the notebook.
    if (entry.kind === 'coach') continue;
    const found = nodeOfEntry(overlay, entry.anchor);
    if (!found) continue;
    if (found.own?.moves.length) add(own, found.node, { ...beside(found), entry, trial: null });
    else add(notes, found.node, entry);
  }
  for (const trial of trials) {
    const found = nodeOfEntry(overlay, trial.anchor);
    if (!found?.own?.moves.length) continue;
    const { moves } = found.own;
    if (own.get(found.node)?.some((kept) => goesOn(kept.moves, moves))) continue;
    add(own, found.node, { ...beside(found), entry: null, trial });
  }

  const children = new Map<string, MoveNode[]>();
  for (const move of overlay.moves) if (move.parentId) add(children, move.parentId, move);

  const first = line[0];
  const start = first ? (first.diagramId ?? startNode(first.id)) : nodeAt(overlay, place);
  const after = new Map<string, Beside>();
  line.forEach((move, i) => {
    const before = i ? line[i - 1]!.id : start;
    const siblings = move.parentId ? (children.get(move.parentId) ?? []) : move.diagramId ? movesFromDiagram(overlay, move.diagramId) : [];
    // A book can print one move in several lines, which is one choice for the reader.
    const others = siblings.filter((other, at) => other.san !== move.san && siblings.findIndex(({ san }) => san === other.san) === at);
    const isLast = i === line.length - 1;
    const here: Beside = { notes: notes.get(move.id) ?? [], own: [...(own.get(before) ?? []), ...(isLast ? (own.get(move.id) ?? []) : [])], others };
    if (here.notes.length || here.own.length || here.others.length) after.set(move.id, here);
  });
  const top = { ...NOTHING, notes: notes.get(start) ?? [], own: first ? [] : (own.get(start) ?? []) };
  return { top, after };
}

/** The reader's own moves of an entry as a book would write them, or null if it has none. */
export function ownLineText(overlay: BookOverlay, anchor: Anchor): string | null {
  const found = nodeOfEntry(overlay, anchor);
  const { start, moves } = found?.own ?? ownLineOf(anchor);
  return moves.length ? lineText(numberedLine(asNumbered(start, found ? numberOffsetAt(overlay, found.place) : 0), moves)) : null;
}

/** What the reader wrote and tried, by where a PGN file has it. */
export function writtenBeside(overlay: BookOverlay, entries: readonly NotebookEntry[], trials: readonly Trial[] = []): { notes: Map<string, string[]>; own: Map<string, OwnVariation[]> } {
  const notes = new Map<string, string[]>();
  const own = new Map<string, OwnVariation[]>();
  for (const { kind, text, anchor } of entries) {
    const found = kind === 'coach' ? null : nodeOfEntry(overlay, anchor);
    if (!found) continue;
    const written = [text, drawnInPgn(anchor.drawn)].filter(Boolean);
    // Of an entry from before own moves were kept, only the place it left the book at is known.
    if (found.own?.moves.length) add(own, found.node, { start: found.own.start, sans: found.own.moves.map((move) => move.san), notes: written });
    else for (const one of written) add(notes, found.node, one);
  }
  for (const { anchor } of trials) {
    const found = nodeOfEntry(overlay, anchor);
    if (found?.own?.moves.length) add(own, found.node, { start: found.own.start, sans: found.own.moves.map((move) => move.san), notes: [] });
  }
  return { notes, own };
}
