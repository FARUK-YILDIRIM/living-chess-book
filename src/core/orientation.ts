/** The same position seen from the other side of the board. */
export const turnedAround = (placement: string): string => [...placement].reverse().join('');

/** How much likelier a white pawn is on each rank, from the first, than on the one across from it. */
const PAWN_RANKS = [0, 3, 2, 0.9, -0.9, -2, -3, 0];
const KING_RANKS = [1.6, 1, 0.5, 0.1, -0.1, -0.5, -1, -1.6];
const PIECE_RANKS = [0.6, 0.3, 0.2, 0.1, -0.1, -0.2, -0.3, -0.6];

/**
 * How natural a position is with White at the bottom, compared with Black. Pawns say most: they start
 * near their own side and only move away from it. Large and positive for an opening, near nothing for
 * an ending without pawns, and negative for a diagram printed from Black's side.
 */
export function uprightness(placement: string): number {
  let total = 0;
  placement.split('/').forEach((rank, row) => {
    for (const char of rank) {
      if (/\d/.test(char)) continue;
      const isWhite = char === char.toUpperCase();
      const own = isWhite ? 7 - row : row;
      const table = /p/i.test(char) ? PAWN_RANKS : /k/i.test(char) ? KING_RANKS : PIECE_RANKS;
      total += table[own] ?? 0;
    }
  });
  return total;
}

/** The 64 squares of a placement in order, with `.` for an empty one. */
export const squaresOf = (placement: string): string => placement.replace(/\//g, '').replace(/\d/g, (digit) => '.'.repeat(Number(digit)));

/** How many squares two placements agree on. */
export function agreement(a: string, b: string): number {
  const [left, right] = [squaresOf(a), squaresOf(b)];
  let same = 0;
  for (let i = 0; i < 64; i++) if (left[i] === right[i]) same++;
  return same;
}

const MAX_MISREAD = 4;
const MAX_MISSED = 2;

/**
 * Whether a print can be a misreading of a position: a piece or two taken for another, or missed. When
 * a piece stands on one square in the print and on another in the position, it has moved in between, so
 * the print shows another position.
 */
export function isMisreadingOf(print: string, position: string): boolean {
  const [seen, real] = [squaresOf(print), squaresOf(position)];
  const differing = [...seen].flatMap((piece, i) => (piece === real[i] ? [] : [[piece, real[i]!] as const]));
  const extra = differing.filter(([, there]) => there === '.').length;
  const missed = differing.filter(([piece]) => piece === '.').length;
  if (differing.length > MAX_MISREAD || extra + missed > MAX_MISSED || (extra && missed)) return false;
  return !differing.some(([piece]) => piece !== '.' && differing.some(([, there]) => there === piece));
}
