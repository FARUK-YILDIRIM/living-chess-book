import { ChildNode, makePgn, Node, type PgnNodeData } from 'chessops/pgn';
import { startNode } from './annotatedLine';
import { asNumbered, diagramFen, INITIAL_FEN, moverOf, startFenOf } from './overlay';
import type { BookOverlay, Diagram, MoveNode } from './types';

/** A sign that a diagram is printed here, which programs that do not know it pass over. */
const DIAGRAM_NAG = 220;
const DIAGRAM_FROM_BLACK_NAG = 221;

/** The words a file needs, in the reader's language. */
export interface PgnNames {
  book: string;
  diagram: (label: string | null) => string;
  game: (number: number) => string;
  page: (number: number) => string;
}

/** A line of the reader's own, with what they wrote about it. */
export interface OwnVariation {
  /** The position it starts from. */
  start: string;
  sans: readonly string[];
  notes: readonly string[];
}

export interface OwnVariations {
  /** Put before each of them, as nothing else tells them apart from the book's lines. */
  name: string;
  /** By the place they leave the book at, as `nodeAt` names it. */
  at: ReadonlyMap<string, readonly OwnVariation[]>;
}

export interface PgnOptions {
  names: PgnNames;
  /** What the reader wrote on moves and diagrams, by their ids. */
  notes?: ReadonlyMap<string, readonly string[]>;
  own?: OwnVariations;
}

/** Moves that start from one position, as one game: the first is played, and the others are variations of it. */
interface Start {
  roots: MoveNode[];
  diagram: Diagram | null;
}

function startsOf(overlay: BookOverlay): Start[] {
  const starts: Start[] = [];
  const byDiagram = new Map<string, Start>();
  let game: Start | null = null;
  for (const move of overlay.moves) {
    if (move.parentId !== null) continue;
    // What each side would play from a diagram makes two games, since they do not start from one position.
    const key = move.diagramId ? `${move.diagramId} ${moverOf(move)}` : null;
    const known = key ? byDiagram.get(key) : move.isMainLine ? null : game;
    if (known) {
      known.roots.push(move);
      continue;
    }
    const start: Start = { roots: [move], diagram: overlay.diagrams.find((d) => d.id === move.diagramId) ?? null };
    starts.push(start);
    if (key) byDiagram.set(key, start);
    else game = start;
  }
  const placeOf = ({ roots, diagram }: Start) => (diagram ? [diagram.page, diagram.box.y0] : [roots[0]!.page, roots[0]!.box.y0]) as [number, number];
  return starts.sort((a, b) => placeOf(a)[0] - placeOf(b)[0] || placeOf(a)[1] - placeOf(b)[1]);
}

const sideOf = (fen: string) => fen.split(' ')[1];

class Writer {
  private readonly children = new Map<string, MoveNode[]>();
  private readonly printed = new Map<string, Diagram>();
  /** The places of the reader's lines and notes that a game of the book has had room for. */
  private readonly placed = new Set<OwnVariation | string>();

  constructor(
    private readonly overlay: BookOverlay,
    private readonly options: PgnOptions,
  ) {
    for (const move of overlay.moves) if (move.parentId) this.children.set(move.parentId, [...(this.children.get(move.parentId) ?? []), move]);
    for (const siblings of this.children.values()) siblings.sort((a, b) => Number(b.isMainLine) - Number(a.isMainLine));
    for (const diagram of overlay.diagrams) if (diagram.afterMoveId) this.printed.set(diagram.afterMoveId, diagram);
  }

  /** Moves that start from one position, with all that follows them. Lines are long, so this does not call itself. */
  tree(roots: readonly MoveNode[]): Node<PgnNodeData> {
    const top = new Node<PgnNodeData>();
    const waiting: { move: MoveNode; parent: Node<PgnNodeData> }[] = roots.map((move) => ({ move, parent: top })).reverse();
    const written: [string, Node<PgnNodeData>][] = [];
    while (waiting.length) {
      const { move, parent } = waiting.pop()!;
      const node = new ChildNode(this.dataOf(move));
      parent.children.push(node);
      written.push([move.id, node]);
      for (const child of (this.children.get(move.id) ?? []).slice().reverse()) waiting.push({ move: child, parent: node });
    }
    // Last, since the first of the moves from a position is the main line to every program.
    this.addOwnAtStart(roots, top);
    for (const [id, node] of written) this.addOwn(id, node);
    return top;
  }

  /** What each side would play from a diagram makes two games, and a line of the reader's belongs to one of them. */
  addOwnAtStart(roots: readonly MoveNode[], top: Node<PgnNodeData>): void {
    const [first] = roots;
    if (first?.diagramId) this.addOwn(first.diagramId, top, moverOf(first));
    else for (const root of roots) this.addOwn(startNode(root.id), top);
  }

  addOwn(id: string, from: Node<PgnNodeData>, side?: string): void {
    for (const variation of this.options.own?.at.get(id) ?? []) if (!side || sideOf(variation.start) === side) this.addVariation(variation, from);
  }

  private addVariation(variation: OwnVariation, from: Node<PgnNodeData>): void {
    this.placed.add(variation);
    const { sans, notes } = variation;
    let last = from;
    sans.forEach((san, i) => {
      const isEnd = i === sans.length - 1;
      const node = new ChildNode<PgnNodeData>({ san, ...(i ? {} : { startingComments: [this.options.own!.name] }), ...(isEnd && notes.length ? { comments: notes.map(oneLine) } : {}) });
      last.children.push(node);
      last = node;
    });
  }

  /**
   * Games for what the reader wrote and tried where the book gives no moves, as at an exercise, or for the
   * other side than the book does.
   */
  besides(): string[] {
    const { own, notes, names } = this.options;
    const starts = new Map<string, { id: string; start: string | null; lines: OwnVariation[] }>();
    for (const [id, lines] of own?.at ?? []) {
      for (const line of lines) {
        if (this.placed.has(line)) continue;
        const key = `${id} ${sideOf(line.start)}`;
        const known = starts.get(key);
        if (known) known.lines.push(line);
        else starts.set(key, { id, start: line.start, lines: [line] });
      }
    }
    for (const id of notes?.keys() ?? []) if (!this.placed.has(id) && ![...starts.values()].some((start) => start.id === id)) starts.set(id, { id, start: null, lines: [] });
    const found = [...starts.values()].map(({ id, start, lines }) => ({ diagram: this.overlay.diagrams.find((d) => d.id === id) ?? null, start, lines }));
    return found
      .filter(({ diagram, lines }) => diagram || lines.length)
      .sort((a, b) => (a.diagram?.page ?? -1) - (b.diagram?.page ?? -1) || (a.diagram?.box.y0 ?? 0) - (b.diagram?.box.y0 ?? 0))
      .map(({ diagram, start, lines }) => {
        const moves = new Node<PgnNodeData>();
        for (const line of lines) this.addVariation(line, moves);
        return this.write({ white: diagram ? names.diagram(diagram.label) : own!.name, page: diagram?.page ?? null, diagram, start: start ?? (diagram && diagramFen(this.overlay, diagram.id)), moves });
      });
  }

  dataOf(move: MoveNode): PgnNodeData {
    const diagram = this.printed.get(move.id);
    const nags = [...(move.nags ?? []), ...(diagram ? [diagram.fromBlack ? DIAGRAM_FROM_BLACK_NAG : DIAGRAM_NAG] : [])];
    const notes = this.options.notes?.get(move.id);
    this.placed.add(move.id);
    return { san: move.san, ...(nags.length ? { nags } : {}), ...(notes?.length ? { comments: notes.map(oneLine) } : {}) };
  }

  /** `number` counts the games of the book, for one that starts from no diagram. */
  game({ roots, diagram }: Start, number: number, moves = this.tree(roots.slice().sort((a, b) => Number(b.isMainLine) - Number(a.isMainLine)))): string {
    const { names } = this.options;
    const start = diagram ? asNumbered(startFenOf(this.overlay, roots[0]!), roots[0]!.numberOffset ?? 0) : null;
    return this.write({ white: diagram ? names.diagram(diagram.label) : names.game(number), page: diagram?.page ?? roots[0]!.page, diagram, start, moves });
  }

  /** What was written on a diagram stands before its first move, once, though both sides can have a game from it. */
  private write({ white, page, diagram, start, moves }: { white: string; page: number | null; diagram: Diagram | null; start: string | null; moves: Node<PgnNodeData> }): string {
    const { names, notes } = this.options;
    // Programs list games by their players, so the place in the book stands there.
    const headers = new Map([
      ['Event', names.book],
      ['Site', '?'],
      ['Date', '????.??.??'],
      ['Round', '?'],
      ['White', white],
      ['Black', page === null ? '?' : names.page(page + 1)],
      ['Result', '*'],
    ]);
    if (start && start !== INITIAL_FEN) headers.set('SetUp', '1').set('FEN', start);
    const written = diagram && !this.placed.has(diagram.id) ? notes?.get(diagram.id) : undefined;
    if (diagram) this.placed.add(diagram.id);
    return makePgn({ headers, moves, ...(written?.length ? { comments: written.map(oneLine) } : {}) });
  }
}

/** A note as one line of a comment, which a brace of its own would end. */
const oneLine = (text: string) => text.replace(/[{}\s]+/g, ' ').trim();

/** Every line of a book as a PGN file, in the order of its pages. */
export function bookToPgn(overlay: BookOverlay, options: PgnOptions): string {
  const writer = new Writer(overlay, options);
  let games = 0;
  const ofBook = startsOf(overlay).map((start) => writer.game(start, start.diagram ? 0 : ++games));
  return [...ofBook, ...writer.besides()].join('\n');
}

/** The line through a move, from its start to its end in the book, without the lines beside it. */
export function lineToPgn(overlay: BookOverlay, line: readonly MoveNode[], options: PgnOptions): string {
  const first = line[0];
  if (!first) return '';
  const writer = new Writer(overlay, options);
  const top = new Node<PgnNodeData>();
  const written: [string, Node<PgnNodeData>][] = [];
  let last = top;
  for (const move of line) {
    const node = new ChildNode(writer.dataOf(move));
    last.children.push(node);
    written.push([move.id, node]);
    last = node;
  }
  writer.addOwnAtStart([first], top);
  for (const [id, node] of written) writer.addOwn(id, node);
  return writer.game({ roots: [first], diagram: overlay.diagrams.find((d) => d.id === first.diagramId) ?? null }, gameNumber(overlay, first), top);
}

const gameNumber = (overlay: BookOverlay, first: MoveNode) => startsOf(overlay).filter((start) => !start.diagram).findIndex((start) => start.roots.includes(first)) + 1;

/** The address that shows a position on Lichess's analysis board. Nothing goes there until it is opened. */
export const lichessUrl = (fen: string, isFromBlack = false): string => `https://lichess.org/analysis/standard/${fen.replace(/ /g, '_')}${isFromBlack ? '?color=black' : ''}`;
