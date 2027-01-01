import { diagramFen, movesFromDiagram, nextMoves, type BookPlace } from './overlay';
import type { BookOverlay, Diagram, MoveNode } from './types';

/** A place in a book where a position stands. */
export interface PositionHit {
  place: BookPlace;
  page: number;
  /** The move that leads there, or null when only a diagram shows it. */
  move: MoveNode | null;
  diagram: Diagram | null;
  /** What the book goes on with from there, main line first. */
  next: MoveNode[];
}

/**
 * What makes two positions the same between books: the pieces, and whose move it is. What each side may
 * still castle is left out, since a diagram does not show it and the app can only assume it.
 */
export const positionKey = (fen: string): string => fen.split(' ').slice(0, 2).join(' ');

/** Every place in a book where a position stands, in the order of its pages. */
export function findPosition(overlay: BookOverlay, fen: string): PositionHit[] {
  const key = positionKey(fen);
  const [placement] = key.split(' ');
  const hits: PositionHit[] = [];
  const shown = new Map<string, Diagram>();
  for (const diagram of overlay.diagrams) {
    if (diagram.placement !== placement || positionKey(diagramFen(overlay, diagram.id) ?? '') !== key) continue;
    if (diagram.afterMoveId) shown.set(diagram.afterMoveId, diagram);
    else hits.push({ place: { moveId: null, diagramId: diagram.id }, page: diagram.page, move: null, diagram, next: movesFromDiagram(overlay, diagram.id) });
  }
  for (const move of overlay.moves) {
    if (positionKey(move.fen) !== key) continue;
    hits.push({ place: { moveId: move.id, diagramId: move.diagramId }, page: move.page, move, diagram: shown.get(move.id) ?? null, next: nextMoves(overlay, move.id) });
  }
  const topOf = (hit: PositionHit) => (hit.move ?? hit.diagram)!.box.y0;
  return hits.sort((a, b) => a.page - b.page || topOf(a) - topOf(b));
}

export const isSamePlace = (a: BookPlace, b: BookPlace): boolean => a.moveId === b.moveId && (a.moveId !== null || a.diagramId === b.diagramId);
