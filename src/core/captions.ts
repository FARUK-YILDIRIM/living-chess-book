import { segmentsOf, takeBoardsOut, type Segment } from './layout';
import { parseToken } from './tokens';
import type { Box, Color, Word } from './types';

/**
 * What a diagram is called, in the languages chess books come in. The app keeps one name for each
 * kind, so that a solution finds its exercise and no words of a book are stored.
 */
const LABELS: readonly (readonly [kind: string, words: readonly string[]])[] = [
  ['problem', ['problem', 'probleme', 'problème', 'problema', 'проблема', 'задача', 'zadanie', 'zadání', 'feladvány', 'πρόβλημα']],
  ['exercise', ['exercise', 'ex', 'aufgabe', 'übung', 'exercice', 'ejercicio', 'esercizio', 'exercício', 'opgave', 'oefening', 'alıştırma', 'egzersiz', 'упражнение', 'ćwiczenie', 'cvičení', 'feladat', 'övning', 'άσκηση']],
  ['diagram', ['diagram', 'diagramm', 'diagramme', 'diagrama', 'diagramma', 'diyagram', 'диаграмма', 'fig', 'figure', 'διάγραμμα', 'стр']],
  ['position', ['position', 'stellung', 'posición', 'posizione', 'posição', 'stelling', 'konum', 'pozisyon', 'позиция', 'pozycja', 'pozice', 'állás']],
  ['puzzle', ['puzzle', 'bulmaca', 'rätsel', 'головоломка']],
  ['example', ['example', 'beispiel', 'exemple', 'ejemplo', 'esempio', 'exemplo', 'voorbeeld', 'örnek', 'пример', 'przykład', 'příklad', 'példa']],
  ['test', ['test', 'тест', 'quiz', 'question', 'frage', 'soru', 'вопрос']],
];

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const current = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
}

function labelKind(text: string): string | null {
  const lower = text.toLowerCase().replace(/[.:#]+$/, '');
  for (const [kind, words] of LABELS) if (words.includes(lower)) return kind;
  // OCR damages headings too. Short words are too alike to forgive anything in them.
  if (lower.length < 6) return lower.length >= 4 ? (LABELS.find(([, words]) => words.some((word) => word.length >= 4 && word.length < 6 && editDistance(lower, word) <= 1))?.[0] ?? null) : null;
  return LABELS.find(([, words]) => words.some((word) => word.length >= 6 && Math.abs(word.length - lower.length) <= 2 && editDistance(lower, word) <= 2))?.[0] ?? null;
}

const LABEL_NUMBER = /^(?:#|No\.?|Nr\.?|№)?\s*(\d{1,4})(?:[-.](\d{1,3}))?(?!\S*[a-h][1-8])(?=$|[^\p{L}\p{N}])/iu;
/** Fonts for signs leave odd characters around a word, such as the arrows in `▷ Ex. 1-4 ◁`. */
const withoutSigns = (text: string) => text.replace(/^[^\p{L}\p{N}#№]+/u, '');

/** A name like `Problem #17`, `Aufgabe 17` or `17. Diyagram` that starts at one word. OCR often damages the word. */
export function labelAt(words: readonly Word[], index: number): string | null {
  const [one, two] = [words[index], words[index + 1]];
  if (!one || !two || two.page !== one.page) return null;
  const height = Math.max(one.box.y1 - one.box.y0, two.box.y1 - two.box.y0);
  if (Math.min(one.box.y1, two.box.y1) - Math.max(one.box.y0, two.box.y0) < height * 0.3) return null;
  const [first, second] = [withoutSigns(one.text), withoutSigns(two.text)];
  const after = second.match(LABEL_NUMBER);
  const kind = after && labelKind(first);
  if (kind) return `${kind} ${Number(after[1])}${after[2] ? `-${Number(after[2])}` : ''}`;
  const before = first.match(/^(\d{1,4})\.?$/);
  const later = before && labelKind(second);
  // `17. Diyagram` has nothing after it. In `Diagram 3` after a page's number, the number belongs to the page.
  return later && !words[index + 2]?.text.match(LABEL_NUMBER) ? `${later} ${Number(before[1])}` : null;
}

/** The first name of a diagram among some words. */
export function labelFromWords(words: readonly Word[]): string | null {
  for (let i = 0; i + 1 < words.length; i++) {
    const label = labelAt(words, i);
    if (label) return label;
  }
  return null;
}

const WHITE = 'white|weiß|weiss|wit|blancs?|blancas?|bianc[oi]|brancas?|beyaz(?:ın|da|lar)?|бел(?:ые|ых)|biał[ey](?:ch)?|bílý|világos|vit|hvid|hvit|albul|λευκ\\S*|λευκά';
const BLACK = 'black|schwarz|zwart|noirs?|negras?|ner[oi]|pretas?|negras?|siyah(?:ın|ta|da|lar)?|ч[её]рн(?:ые|ых)|czarn[ey](?:ch)?|černý|sötét|svart|sort|negrul|μαύρ\\S*';
const TURN_WORDS =
  'to move|to play|moves?|plays?|on (?:the )?move|am zug|zieht|ist am zug|beginnt|gewinnt|aan zet|speelt|trait aux|au trait|jouent|ont le trait|juegan?|mueven?|al turno|muovono|muove|tocca al|gioca|jogam?|a jogar|oynar|oynuyor|hamlede|sıra|ход|ходят|начинают|na ruchu|zaczynają|na tahu|indul|lép|vid draget|trækker|παίζ\\S*';
const TURN = new RegExp(`(?:\\b|^)(?:(?:${TURN_WORDS})\\s+(?:the\\s+|les\\s+|las\\s+|il\\s+|as\\s+|o\\s+)?(${WHITE}|${BLACK})|(${WHITE}|${BLACK})\\s+(?:is\\s+|ist\\s+|has\\s+|a\\s+|al\\s+)?(?:${TURN_WORDS}))(?=$|[^\\p{L}])`, 'iu');
const IS_WHITE = new RegExp(`^(?:${WHITE})$`, 'iu');

/** Reads whose turn a caption gives it, such as `Black to move`, `Weiß am Zug` or `Siyah oynar`. */
export function sideToMoveFromWords(words: readonly Word[]): Color | null {
  const text = words.map((w) => w.text).join(' ').replace(/[()[\]]/g, ' ');
  const match = text.match(TURN);
  if (!match) return null;
  return IS_WHITE.test((match[1] ?? match[2])!) ? 'w' : 'b';
}

const RESULT_WORDS =
  'wins?|draws?|to win|to draw|mates?|gewinnt|hält remis|gagnent|font nulle|ganan|hacen tablas|vincono|vince|pattano|wint|remise|ganham|empatam|kazanır|berabere yapar|выигрывают|делают ничью|wygrywają|remisują|vyhraje|nyer|vinder|vinner';
/** `White wins` under a study says who begins. In the middle of a sentence it says how a game ended. */
const RESULT = new RegExp(`^(${WHITE}|${BLACK})\\s+(?:${RESULT_WORDS})(?=$|[^\\p{L}])`, 'iu');
const COLOR_ALONE = new RegExp(`^(${WHITE}|${BLACK})$`, 'iu');
/** The number of a move that the reader is to find: `1.?` for White, and `1...?` for Black. */
const ASKED = /^\d{1,3}(\.|\.{3}|\u2026)\?+$/;

/** How far above and below a board its caption can be, in points or in squares, whichever is more, and how far beside it. */
const CAPTION_POINTS = 24;
const CAPTION_SQUARES = 1.9;
const CAPTION_BESIDE = 4;
/** A caption is short. With more words than this it is a sentence, which may speak of something else. */
const MAX_CAPTION_WORDS = 6;

interface Caption {
  text: string;
  words: Word[];
  where: 'below' | 'above' | 'beside';
  /** How far its middle is from the middle of the board, in squares. */
  offCentre: number;
}

/** The lines of text that stand by one board and nearer to it than to any other. */
function captionsOf(lines: readonly Segment[], index: number, boards: readonly Box[]): Caption[] {
  const placeBy = (line: Segment, board: Box) => {
    const square = (board.x1 - board.x0) / 8;
    const reach = Math.max(CAPTION_POINTS, square * CAPTION_SQUARES);
    const across = Math.max(board.x0 - line.box.x1, line.box.x0 - board.x1, 0);
    const middle = (line.box.y0 + line.box.y1) / 2;
    if (across === 0 && line.box.y0 >= board.y1 - 2 && line.box.y1 <= board.y1 + reach) return { where: 'below' as const, distance: line.box.y0 - board.y1 };
    if (across === 0 && line.box.y1 <= board.y0 + 2 && line.box.y0 >= board.y0 - reach) return { where: 'above' as const, distance: board.y0 - line.box.y1 };
    if (across > 0 && across <= square * CAPTION_BESIDE && middle > board.y0 && middle < board.y1) return { where: 'beside' as const, distance: across };
    return null;
  };
  const board = boards[index]!;
  return lines.flatMap((line) => {
    const own = placeBy(line, board);
    if (!own || boards.some((other, i) => i !== index && (placeBy(line, other)?.distance ?? Infinity) < own.distance)) return [];
    return [{ text: line.words.map((word) => word.text).join(' '), words: line.words, where: own.where, offCentre: Math.abs((line.box.x0 + line.box.x1) / 2 - (board.x0 + board.x1) / 2) / ((board.x1 - board.x0) / 8) }];
  });
}

const colorOf = (name: string): Color => (IS_WHITE.test(name) ? 'w' : 'b');

/**
 * Whose move the words by a board say it is. They can stand under it, over it or beside it, and some
 * books have them beneath the picture, where only a computer finds them.
 */
export function sideByBoard(words: readonly Word[], beneath: readonly Word[], index: number, boards: readonly Box[]): Color | null {
  const captions = captionsOf(segmentsOf(words), index, boards);
  const ordered = [...captions.filter(({ where }) => where === 'below'), ...captions.filter(({ where }) => where === 'beside'), ...captions.filter(({ where }) => where === 'above')];
  const first = (test: (caption: Caption) => Color | null) => ordered.map(test).find((side) => side !== null) ?? null;
  const isShort = ({ words: own }: Caption) => own.length <= MAX_CAPTION_WORDS;

  const stated = sideToMoveFromWords(beneath) ?? first((caption) => (caption.where === 'beside' && !isShort(caption) ? null : sideToMoveFromWords(caption.words)));
  if (stated) return stated;
  // A caption can go over two lines.
  for (const where of ['below', 'beside', 'above'] as const) {
    const side = sideToMoveFromWords(captions.filter((caption) => caption.where === where && (where !== 'beside' || isShort(caption))).flatMap(({ words: own }) => own));
    if (side) return side;
  }
  const asked = first(({ text }) => {
    const dots = text.replace(/\s/g, '').match(ASKED)?.[1];
    return dots ? (dots === '.' ? 'w' : 'b') : null;
  });
  if (asked) return asked;
  const result = first((caption) => {
    const name = isShort(caption) && (caption.where === 'beside' || (caption.where === 'below' && caption.offCentre < 1.3)) ? caption.text.match(RESULT)?.[1] : undefined;
    return name ? colorOf(name) : null;
  });
  if (result) return result;
  // Both colors by one board name its players, or its sides.
  const alone = new Set(captions.flatMap(({ text }) => text.replace(/[():.]/g, '').trim().match(COLOR_ALONE)?.[1] ?? []).map(colorOf));
  return alone.size === 1 ? [...alone][0]! : null;
}

const AFTER = /^\(?(?:after|nach|après|apres|después|despues|dopo|após|na|efter|sonra|sonrası|после|po|μετά)$/i;

/** A caption that names the move before a position, as `after 14...Nd7` does. */
export const isAfterCaption = (words: readonly Word[]): boolean => words.some((word) => AFTER.test(word.text));

/** How near a board, in its squares, a word must be to belong to it. */
const NEAR = 1.7;

/** A letter by a board that says whose move it is, such as the W and B of some publishers. */
export interface TurnLetter {
  board: number;
  letter: string;
}

const LETTER = /^[(]?(\p{Lu})[)?!:.]*$/u;
/** The letters that stand for White or Black in one language or another. */
const COLOR_LETTERS = 'WBNSZPCБЧ';
/** With this share of other capitals by its boards, a book names them A, B, C and D. A stray initial does not matter. */
const MAX_OTHER_LETTERS = 0.2;

/** Single capitals standing on their own beside boards. */
export function turnLetters(words: readonly Word[], boards: readonly Box[]): TurnLetter[] {
  return words.flatMap((word) => {
    const letter = word.text.match(LETTER)?.[1];
    if (!letter) return [];
    const board = nearestBoard(word.box, boards);
    if (board === null) return [];
    // A letter inside a line of text is an initial or a piece.
    const height = word.box.y1 - word.box.y0;
    const isAlone = !words.some((other) => other !== word && Math.min(other.box.y1, word.box.y1) - Math.max(other.box.y0, word.box.y0) > height * 0.4 && other.box.x0 < word.box.x1 + height * 0.9 && other.box.x1 > word.box.x0 - height * 0.9);
    return isAlone ? [{ board, letter }] : [];
  });
}

const DIAGRAM_NUMBER = /^[(#\u25b7\u25ba>]*(\d{1,4}(?:[-.]\d{1,3})?)[.):\u25c1<]*$/;
/** Numbers must be found by this share of a book's diagrams to be theirs, and not page numbers or years. */
const MIN_NUMBERED = 0.5;
const MIN_NUMBERED_BOARDS = 3;
/** Many that count up without a fault are surely numbers of diagrams, though solutions may print as many without. */
const MIN_SURELY_NUMBERED = 0.15;
const MIN_SURELY_BOARDS = 8;
/** How far from the same place by each board a number may stand, in squares. With a title after it, the two are centred together. */
const NUMBER_SPREAD = 0.95;
const TITLE_SPREAD = 2.6;
const NUMBER_DRIFT = 0.55;

interface NumberNear {
  board: number;
  text: string;
  x: number;
  y: number;
  hasTitle: boolean;
}

/** The numbers around each board, and where they stand by it. */
function numbersNear(pages: readonly (readonly Word[])[], boards: readonly { page: number; box: Box }[]): NumberNear[] {
  return pages.flatMap((words, page) => {
    const here = boards.flatMap((board, index) => (board.page === page ? [index] : []));
    if (!here.length) return [];
    return words.flatMap((word) => {
      const text = word.text.match(DIAGRAM_NUMBER)?.[1];
      if (!text) return [];
      const height = word.box.y1 - word.box.y0;
      const after = words.find((other) => other !== word && Math.min(other.box.y1, word.box.y1) - Math.max(other.box.y0, word.box.y0) > height * 0.4 && other.box.x0 >= word.box.x1 - 1 && other.box.x0 < word.box.x1 + height * 1.2);
      // One with a move after it, or a question, counts the move.
      if (after && (/^[?!]/.test(after.text) || parseToken(after.text))) return [];
      return here.flatMap((index) => {
        const { box } = boards[index]!;
        const square = (box.x1 - box.x0) / 8;
        const x = (word.box.x0 - box.x0) / square;
        const y = ((word.box.y0 + word.box.y1) / 2 - box.y0) / square;
        const isNear = x > -3.2 && x < 9.6 && y > -3.2 && y < 10.4 && !(x > 0 && x < 8 && y > 0 && y < 8);
        return isNear ? [{ board: index, text, x, y, hasTitle: after !== undefined }] : [];
      });
    });
  });
}

/** A break between two pages says less than one within a page: chapters end there, and solutions begin. */
const BREAK_BETWEEN_PAGES = 0.35;
/** When this share of numbers grows with the pages, they are the numbers of the pages. */
const MAX_PAGE_NUMBERS = 0.6;

/** How well numbers count up through a book, whatever order the boards of one page are in. */
function countsUp(found: ReadonlyMap<number, string>, boards: readonly { page: number }[]): number {
  const byPage = new Map<number, number[]>();
  const shifts = new Map<number, number>();
  for (const [board, text] of found) {
    const { page } = boards[board]!;
    const value = Number(text.split(/[-.]/).at(-1));
    byPage.set(page, [...(byPage.get(page) ?? []), value]);
    shifts.set(value - page, (shifts.get(value - page) ?? 0) + 1);
  }
  if (byPage.size > 3 && Math.max(...shifts.values()) > found.size * MAX_PAGE_NUMBERS) return 0;
  let good = 0;
  let bad = 0;
  let before: number | null = null;
  for (const [, values] of [...byPage].sort((a, b) => a[0] - b[0])) {
    values.sort((a, b) => a - b).forEach((value, i) => {
      // Chapters may count from one again.
      if (before !== null && ((value > before && value <= before + 3) || value === 1)) good++;
      else if (before !== null) bad += i === 0 ? BREAK_BETWEEN_PAGES : 1;
      before = value;
    });
  }
  return good / Math.max(1, good + bad);
}

/**
 * The numbers printed by diagrams on their own, as in books of exercises. A number counts only if
 * many diagrams have one in the same place and they go up through the book, which move numbers,
 * years and page numbers do not. Exercises and their solutions may each have a place of their own.
 */
export function diagramNumbers(pages: readonly (readonly Word[])[], boards: readonly { page: number; box: Box }[]): (string | null)[] {
  const near = numbersNear(pages, boards);
  const result: (string | null)[] = boards.map(() => null);
  for (;;) {
    const left = near.filter(({ board }) => result[board] === null);
    const seeds = new Map(left.map((number) => [`${Math.round(number.x)} ${Math.round(number.y * 2)} ${number.hasTitle}`, number]));
    let best: Map<number, string> | null = null;
    for (const seed of seeds.values()) {
      const chosen = new Map<number, { text: string; distance: number }>();
      for (const { board, text, x, y, hasTitle } of left) {
        if (hasTitle !== seed.hasTitle || Math.abs(y - seed.y) > NUMBER_DRIFT || Math.abs(x - seed.x) > (hasTitle ? TITLE_SPREAD : NUMBER_SPREAD)) continue;
        const distance = Math.abs(y - seed.y) + Math.abs(x - seed.x) * 0.2;
        if (distance < (chosen.get(board)?.distance ?? Infinity)) chosen.set(board, { text, distance });
      }
      const found = new Map([...chosen].map(([board, { text }]) => [board, text]));
      if (found.size < MIN_NUMBERED_BOARDS || found.size <= (best?.size ?? 0)) continue;
      const share = found.size / boards.length;
      const order = countsUp(found, boards);
      if ((share >= MIN_NUMBERED && order >= 0.75) || (found.size >= MIN_SURELY_BOARDS && share >= MIN_SURELY_NUMBERED && order >= 0.9)) best = found;
    }
    if (!best) return result;
    for (const [board, text] of best) result[board] = text;
  }
}

/** Pages with this many diagrams are pages of exercises. */
const EXERCISES_ON_PAGE = 4;

/**
 * Some books say once, where a chapter of exercises begins, that White is to move in all of them. That
 * holds for the pages of exercises right after it.
 */
export function sidesOfChapters(pages: readonly (readonly Word[])[], boards: readonly { page: number; box: Box }[], known: readonly (Color | null)[]): (Color | null)[] {
  const sides = boards.map((): Color | null => null);
  let stated: Color | null = null;
  pages.forEach((words, page) => {
    const here = boards.flatMap((board, index) => (board.page === page ? [index] : []));
    const boxes = here.map((index) => boards[index]!.box);
    const { outside, beneath } = takeBoardsOut(words, boxes);
    const covered = new Set(beneath.flat());
    const lines = segmentsOf(outside.filter((word) => !covered.has(word))).filter((line) => line.words.length <= MAX_CAPTION_WORDS && !boxes.some((_, i) => captionsOf([line], i, boxes).length));
    const said = new Set(lines.flatMap((line) => sideToMoveFromWords(line.words) ?? []));
    const open = here.filter((index) => known[index] === null);
    if (said.size) stated = said.size === 1 ? [...said][0]! : null;
    else if (open.length < EXERCISES_ON_PAGE) stated = null;
    if (stated && open.length >= EXERCISES_ON_PAGE) for (const index of open) sides[index] = stated;
  });
  return sides;
}

/** The board a small thing stands beside, above or below, if it is near enough to one. */
export function nearestBoard(box: Box, boards: readonly Box[]): number | null {
  const x = (box.x0 + box.x1) / 2;
  const y = (box.y0 + box.y1) / 2;
  let best: number | null = null;
  let distance = Infinity;
  boards.forEach((board, index) => {
    const square = (board.x1 - board.x0) / 8;
    const dx = Math.max(board.x0 - x, 0, x - board.x1) / square;
    const dy = Math.max(board.y0 - y, 0, y - board.y1) / square;
    if (dx <= NEAR && dy <= NEAR && dx + dy < distance && !(dx === 0 && dy === 0)) {
      best = index;
      distance = dx + dy;
    }
  });
  return best;
}

/**
 * What a book's letters mean. B is Black in English, White in French, Spanish and Turkish, so the
 * letter it is used with decides. A book that shows only one of the two is taken for English.
 */
export function colorsOfLetters(letters: Iterable<string>): Map<string, Color> {
  const all = [...letters];
  const seen = new Set(all.filter((letter) => COLOR_LETTERS.includes(letter)));
  const colors = new Map<string, Color>();
  if (all.filter((letter) => !seen.has(letter)).length > all.length * MAX_OTHER_LETTERS) return colors;
  if (seen.has('W')) {
    for (const letter of seen) colors.set(letter, letter === 'W' ? 'w' : 'b');
  } else if (seen.has('Б') || seen.has('Ч')) {
    colors.set('Б', 'w').set('Ч', 'b');
  } else if (seen.has('B') && [...seen].some((letter) => 'NSPC'.includes(letter))) {
    for (const letter of seen) colors.set(letter, letter === 'B' ? 'w' : 'b');
  } else if (seen.has('B')) colors.set('B', 'b');
  return colors;
}
