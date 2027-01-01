/** Widths of the printable ASCII characters, from space on, in thousandths of the type size. */
const SANS = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584]; // prettier-ignore
const SERIF = [250, 333, 408, 500, 500, 833, 778, 180, 333, 333, 500, 564, 250, 333, 250, 278, 500, 500, 500, 500, 500, 500, 500, 500, 500, 500, 278, 278, 564, 564, 564, 444, 921, 722, 667, 667, 722, 611, 556, 722, 722, 333, 389, 722, 611, 889, 722, 722, 556, 722, 667, 556, 611, 722, 722, 944, 722, 722, 611, 333, 278, 333, 469, 500, 333, 444, 500, 444, 500, 444, 333, 500, 500, 278, 278, 500, 278, 778, 500, 500, 500, 500, 333, 389, 278, 500, 500, 722, 500, 500, 444, 480, 200, 480, 541]; // prettier-ignore
const USUAL = 540;
const WIDE = 860;

/** The three kinds of type pdf.js tells apart. */
export type FontKind = 'serif' | 'sans-serif' | 'monospace';

/**
 * About how wide a character is next to others of its font. A PDF gives the width of a whole run of
 * text and not of its letters, and sharing it out evenly puts an `i` and an `m` far from where they
 * are. The proportions of the two most common fonts are close enough for any other.
 */
export function charWidth(char: string, kind: FontKind = 'sans-serif'): number {
  if (kind === 'monospace') return USUAL;
  const plain = char.normalize('NFD')[0]!;
  const width = (kind === 'serif' ? SERIF : SANS)[plain.charCodeAt(0) - 32];
  if (width !== undefined) return width;
  if (/[\u2654-\u265f\u2014\u2026]/.test(char)) return WIDE;
  return /\p{Lu}/u.test(char) ? 700 : USUAL;
}
