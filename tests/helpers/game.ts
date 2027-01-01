import { Chess } from 'chess.js';
import type { BookOverlay, Diagram, MoveNode } from '../../src/core/types';

const place = { x0: 0, y0: 0, x1: 10, y1: 10 };

/** Moves played one after another, as `m0`, `m1` and so on, each on the page its turn number gives. */
export function played(sans: string, { from, prefix = 'm', parent = null, ...rest }: { from?: string; prefix?: string; parent?: string | null } & Partial<MoveNode> = {}): MoveNode[] {
  const chess = from ? new Chess(from) : new Chess();
  let parentId = parent;
  return sans.split(' ').map((san, i) => {
    const move = chess.move(san);
    const node: MoveNode = { id: `${prefix}${i}`, parentId, diagramId: null, san: move.san, fen: chess.fen(), page: 0, box: place, isMainLine: true, confidence: 'high', ...rest };
    parentId = node.id;
    return node;
  });
}

/** A diagram printed after a move, showing just what the move leads to. */
export function printedAfter(move: MoveNode, id: string, extra: Partial<Diagram> = {}): Diagram {
  const [placement, side] = move.fen.split(' ') as [string, 'w' | 'b'];
  return { id, page: move.page, box: place, placement, sideToMove: side, label: null, issues: [], confidence: 1, afterMoveId: move.id, sideFrom: 'moves', ...extra };
}

export function bookOf(moves: MoveNode[], diagrams: Diagram[] = [], extra: Partial<BookOverlay> = {}): BookOverlay {
  return { schemaVersion: 1, bookHash: 'hash', pageCount: 9, diagrams, moves, review: [], ...extra };
}
