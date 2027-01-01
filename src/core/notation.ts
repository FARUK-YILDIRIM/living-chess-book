import type { Role } from 'chessops';

/** One way of naming the pieces: the letters for the king, queen, rook, bishop and knight. */
export interface Notation {
  name: string;
  letters: readonly [king: string, queen: string, rook: string, bishop: string, knight: string];
}

export const PIECES: readonly Role[] = ['king', 'queen', 'rook', 'bishop', 'knight'];

/**
 * The letters books use for the pieces, language by language. Several languages share a set, and one
 * letter can mean different pieces: K is the king in most, a rook in Turkish and a knight in Russian.
 */
export const NOTATIONS: readonly Notation[] = [
  { name: 'English', letters: ['K', 'Q', 'R', 'B', 'N'] },
  { name: 'German', letters: ['K', 'D', 'T', 'L', 'S'] },
  { name: 'French', letters: ['R', 'D', 'T', 'F', 'C'] },
  { name: 'Spanish', letters: ['R', 'D', 'T', 'A', 'C'] },
  { name: 'Portuguese', letters: ['R', 'D', 'T', 'B', 'C'] },
  { name: 'Romanian', letters: ['R', 'D', 'T', 'N', 'C'] },
  { name: 'Dutch', letters: ['K', 'D', 'T', 'L', 'P'] },
  { name: 'Turkish', letters: ['Ş', 'V', 'K', 'F', 'A'] },
  { name: 'Turkish, without its own letters', letters: ['S', 'V', 'K', 'F', 'A'] },
  { name: 'Polish', letters: ['K', 'H', 'W', 'G', 'S'] },
  { name: 'Hungarian', letters: ['K', 'V', 'B', 'F', 'H'] },
  { name: 'Czech', letters: ['K', 'D', 'V', 'S', 'J'] },
  { name: 'Finnish', letters: ['K', 'D', 'T', 'L', 'R'] },
  { name: 'Icelandic', letters: ['K', 'D', 'H', 'B', 'R'] },
  { name: 'Russian', letters: ['Кр', 'Ф', 'Л', 'С', 'К'] },
  { name: 'Ukrainian', letters: ['Кр', 'Ф', 'Т', 'С', 'К'] },
  { name: 'Bulgarian', letters: ['Ц', 'Д', 'Т', 'О', 'К'] },
  { name: 'Serbian', letters: ['К', 'Д', 'Т', 'Л', 'С'] },
  { name: 'Greek', letters: ['Ρ', 'Β', 'Π', 'Α', 'Ι'] },
];

/**
 * Books that print figures in place of letters often use a font that keeps them where other signs
 * belong, so a PDF gives `¤f3` for a knight's move. These are the fonts publishers use most.
 */
const FIGURE_FONTS: readonly Notation[] = [
  { name: 'Figures, as ChessBase keeps them', letters: ['¢', '£', '¦', '¥', '¤'] },
  { name: 'Figures, as New In Chess kept them', letters: ['®', '©', 'Õ', 'Ã', 'À'] },
  { name: 'Figures, as Everyman keeps them', letters: ['Ê', 'Ë', 'Î', 'Í', 'Ì'] },
];

/** Printed figures mean the same in every language. */
export const FIGURES: Readonly<Record<string, Role>> = {
  '♔': 'king', '♕': 'queen', '♖': 'rook', '♗': 'bishop', '♘': 'knight', '♙': 'pawn',
  '♚': 'king', '♛': 'queen', '♜': 'rook', '♝': 'bishop', '♞': 'knight', '♟': 'pawn',
}; // prettier-ignore

/** Too few moves with letters say nothing, and damaged print has letters of every kind. */
const MIN_LETTERED = 8;
const MIN_SHARE = 0.72;
/** Signs like these stand before a square for no other reason, so a few are enough. */
const MIN_SIGNS = 3;

/**
 * Finds the language a book names its pieces in, from the text in front of the squares. The set whose
 * letters cover the most moves wins, and between equals the one that uses more of its letters. Null
 * for a book of figures, and for one too damaged to tell.
 */
export function findNotation(keys: Iterable<string>): Notation | null {
  const all = [...keys];
  const single = all.filter((key) => /^[^a-z.\s]$/u.test(key));
  const signs = FIGURE_FONTS.map((notation) => ({ notation, count: single.filter((key) => notation.letters.includes(key)).length })).sort((a, b) => b.count - a.count)[0]!;
  if (signs.count >= MIN_SIGNS && signs.count >= single.length * MIN_SHARE) return signs.notation;

  const counts = new Map<string, number>();
  let total = 0;
  for (const key of all) {
    if (!/^\p{Lu}\p{Ll}?$/u.test(key)) continue;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    total++;
  }
  if (total < MIN_LETTERED) return null;
  let best: Notation | null = null;
  let bestScore = 0;
  for (const notation of NOTATIONS) {
    let covered = 0;
    let used = 0;
    for (const letter of notation.letters) {
      const count = counts.get(letter) ?? 0;
      covered += count;
      if (count >= Math.max(1, total * 0.01)) used++;
    }
    const score = covered / total + used * 0.02;
    if (covered / total >= MIN_SHARE && score > bestScore) {
      best = notation;
      bestScore = score;
    }
  }
  return best;
}
