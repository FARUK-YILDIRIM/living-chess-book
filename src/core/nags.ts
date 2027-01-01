/**
 * The signs books print after a move, by their standard numbers. Several say the same thing, and the
 * first is the one shown.
 */
const SIGNS: readonly (readonly [number, string])[] = [
  [1, '!'],
  [2, '?'],
  [3, '!!'],
  [4, '??'],
  [5, '!?'],
  [6, '?!'],
  [7, '□'],
  [10, '='],
  [13, '∞'],
  [14, '⩲'],
  [15, '⩱'],
  [16, '±'],
  [17, '∓'],
  [18, '+−'],
  [19, '−+'],
  [22, '⨀'],
  [32, '⟳'],
  [36, '→'],
  [40, '↑'],
  [44, '=/∞'],
  [132, '⇆'],
  [138, '⊕'],
  [146, 'N'],
];
const BY_NUMBER = new Map(SIGNS);

/** A move's signs as they are printed, close behind it. */
export const signsOf = (nags: readonly number[] | undefined): string => (nags ?? []).map((nag) => BY_NUMBER.get(nag) ?? '').join('');
