import type { PrintedMark } from '../vision/surroundings';
import type { Color } from './types';

/** A mark must stand by this share of a book's diagrams, in one place, to mean something. */
const MIN_SHARE = 0.25;
/** With fewer diagrams than this, one good mark is enough. */
const FEW_BOARDS = 6;
/** Marks that go against this share of the captions mean something else. */
const MAX_AGAINST = 0.35;

const placeOf = ({ x, y }: PrintedMark) => (x > 8 ? 'right' : x < 0 ? 'left' : y < 0 ? 'above' : 'below');

/**
 * Whose move the marks by a book's diagrams say it is. Publishers use triangles, squares or circles,
 * to the right, left, above or below, but one rule holds for all of them: an open shape is White, a
 * filled one Black. Both together mean that either side may move. A shape that is always filled says
 * it by its place instead: by the top row for Black, and by the bottom row for White.
 *
 * `known` holds what captions say, to check the rule against. `turned` tells boards printed from
 * Black's side, whose top row is White's.
 */
export function sidesFromMarks(marks: readonly (readonly PrintedMark[])[], known: readonly (Color | null)[], turned: readonly (boolean | null)[]): (Color | null)[] {
  const groups = new Map<string, Map<number, PrintedMark[]>>();
  marks.forEach((found, board) => {
    for (const mark of found) {
      const key = `${mark.shape} ${placeOf(mark)}`;
      const group = groups.get(key) ?? new Map<number, PrintedMark[]>();
      group.set(board, [...(group.get(board) ?? []), mark]);
      groups.set(key, group);
    }
  });

  const sides = marks.map((): Color | null => null);
  const ranked = [...groups.values()].filter((group) => group.size >= Math.max(marks.length < FEW_BOARDS ? 1 : 2, marks.length * MIN_SHARE)).sort((a, b) => b.size - a.size);
  for (const group of ranked) {
    const all = [...group.values()].flat();
    const isMixed = all.some((mark) => mark.isFilled) && all.some((mark) => !mark.isFilled);
    const rows = new Set(all.map((mark) => (mark.y < 2 ? 'top' : mark.y > 6 ? 'bottom' : 'middle')));
    const isByPlace = !isMixed && all.every((mark) => mark.isFilled) && all.length > 3;
    // Always the same shape in the same place tells nothing, so it is an ornament.
    if (isByPlace && (rows.size < 2 || rows.has('middle'))) continue;

    const read = new Map<number, Color>();
    for (const [board, found] of group) {
      if (new Set(found.map((mark) => mark.isFilled)).size > 1 || (isByPlace && found.length > 1)) continue;
      const isTop = found[0]!.y < 4;
      read.set(board, isByPlace ? (isTop !== Boolean(turned[board]) ? 'b' : 'w') : found[0]!.isFilled ? 'b' : 'w');
    }
    const checked = [...read].filter(([board]) => known[board]);
    const against = checked.filter(([board, side]) => known[board] !== side).length;
    if (checked.length >= 3 && against > checked.length * MAX_AGAINST) continue;
    for (const [board, side] of read) sides[board] ??= side;
  }
  return sides;
}
