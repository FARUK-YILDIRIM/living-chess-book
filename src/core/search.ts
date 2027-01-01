import type { BookOverlay, Box, Diagram, MoveNode, Word } from './types';

/** The text of a page made ready for searching. Kept in memory only, and never saved. */
export interface PageText {
  words: readonly Word[];
  /** All of it as it is compared: see `fold`. */
  text: string;
  /** Where each word starts in it. */
  starts: number[];
}

export interface TextHit {
  page: number;
  /** One for each line it stands on. */
  boxes: Box[];
  before: string;
  match: string;
  after: string;
}

export interface SearchResult {
  diagrams: Diagram[];
  moves: MoveNode[];
  text: TextHit[];
  /** How many there are in all, though only so many are given. */
  total: number;
}

const OTHER_LETTERS: Readonly<Record<string, string>> = { ı: 'i', ß: 'ss', ø: 'o', ł: 'l', đ: 'd', æ: 'ae', œ: 'oe', '’': "'", '‘': "'", '“': '"', '”': '"' };

/** Letters as they are compared: whatever their case, accents and ligatures. A Turkish ı counts as an i. */
export function fold(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ıßøłđæœ’‘“”]/g, (letter) => OTHER_LETTERS[letter]!)
    .replace(/[\u00ad\u2010\u2011]/g, '-')
    .replace(/[\u2012-\u2015\u2212]/g, '-');
}

/** Joins a page's words, and puts back together those cut at the end of a line. */
export function indexPage(words: readonly Word[]): PageText {
  let text = '';
  const starts = words.map((word, i) => {
    const before = words[i - 1];
    const isNewLine = before && word.box.y0 > before.box.y1 - (before.box.y1 - before.box.y0) * 0.5;
    if (isNewLine && /[a-z]-$/.test(text) && /^\p{Ll}/u.test(word.text)) text = text.slice(0, -1);
    else if (before) text += ' ';
    const start = text.length;
    text += fold(word.text);
    return start;
  });
  return { words, text, starts };
}

const MAX_HITS = 200;
const WORDS_AROUND = 6;

/** The words a found stretch of text belongs to, as boxes line by line. */
function boxesOf(words: readonly Word[]): Box[] {
  const boxes: Box[] = [];
  for (const { box } of words) {
    const last = boxes.at(-1);
    if (last && box.x0 >= last.x0 && Math.abs(box.y0 - last.y0) < (box.y1 - box.y0) * 0.5) {
      last.x1 = Math.max(last.x1, box.x1);
      last.y0 = Math.min(last.y0, box.y0);
      last.y1 = Math.max(last.y1, box.y1);
    } else boxes.push({ ...box });
  }
  return boxes;
}

const textOf = (words: readonly Word[]) => words.map((word) => word.text).join(' ');

function hitAt({ words, starts }: PageText, page: number, from: number, to: number): TextHit {
  let first = 0;
  while (first + 1 < starts.length && starts[first + 1]! <= from) first++;
  let last = first;
  while (last + 1 < starts.length && starts[last + 1]! < to) last++;
  return {
    page,
    boxes: boxesOf(words.slice(first, last + 1)),
    before: textOf(words.slice(Math.max(0, first - WORDS_AROUND), first)),
    match: textOf(words.slice(first, last + 1)),
    after: textOf(words.slice(last + 1, last + 1 + WORDS_AROUND)),
  };
}

/** Finds words wherever one of them begins, or within words when none does. A number must stand alone. */
function searchText(pages: readonly PageText[], query: string): { hits: TextHit[]; total: number } {
  const wanted = fold(query).trim().replace(/\s+/g, ' ');
  const isNumber = /^[\d.]+$/.test(wanted);
  const run = (fits: (text: string, at: number) => boolean) => {
    const hits: TextHit[] = [];
    let total = 0;
    pages.forEach((page, number) => {
      for (let at = page.text.indexOf(wanted); at >= 0; at = page.text.indexOf(wanted, at + wanted.length)) {
        if (!fits(page.text, at)) continue;
        total++;
        if (hits.length < MAX_HITS) hits.push(hitAt(page, number, at, at + wanted.length));
      }
    });
    return { hits, total };
  };
  const startsWord = (text: string, at: number) => at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1]!);
  if (isNumber) return run((text, at) => startsWord(text, at) && !/[\p{L}\p{N}]/u.test(text[at + wanted.length] ?? ' '));
  const atStart = run(startsWord);
  return atStart.total ? atStart : run(() => true);
}

const FIGURES: Readonly<Record<string, string>> = { '♔': 'k', '♚': 'k', '♕': 'q', '♛': 'q', '♖': 'r', '♜': 'r', '♗': 'b', '♝': 'b', '♘': 'n', '♞': 'n', '♙': '', '♟': '' };
const MOVE = /^(?:[kqrbn]?[a-h]?[1-8]?[a-h][1-8](?:=?[qrbn])?|o-o(?:-o)?)$/;

/** A move without what a reader may leave out: its number, `x`, `+` and signs, and the case of its letters. */
function plainMove(text: string): string {
  return text
    .replace(/[♔-♟]/g, (figure) => FIGURES[figure] ?? '')
    .toLowerCase()
    .replace(/^\d+\.+/, '')
    .replace(/0/g, 'o')
    .replace(/[x+#!?=]/g, '');
}

/** The moves in a query such as `1.e4 c5 2.Nf3`, or null when it holds anything else. */
function movesIn(query: string): string[] | null {
  const words = query.trim().split(/\s+/).filter((word) => !/^\d+\.+$/.test(word)).map(plainMove);
  return words.length && words.every((word) => MOVE.test(word)) ? words : null;
}

/** `Nd7` finds `Nbd7` as well, since a reader need not know that the book had to tell two knights apart. */
const isMove = (san: string, wanted: string) => {
  const plain = plainMove(san);
  return plain === wanted || (/^[kqrbn][a-h1-8]{3,4}$/.test(plain) && plain[0] + plain.slice(-2) === wanted);
};

/** Finds a move, or several moves in a row, wherever the book has them. */
function searchMoves(overlay: BookOverlay, wanted: readonly string[]): MoveNode[] {
  const byId = new Map(overlay.moves.map((move) => [move.id, move]));
  const found = overlay.moves.filter((last) => {
    let move: MoveNode | undefined = last;
    for (let i = wanted.length - 1; i >= 0; i--) {
      if (!move || !isMove(move.san, wanted[i]!)) return false;
      move = move.parentId ? byId.get(move.parentId) : undefined;
    }
    return true;
  });
  return found.sort((a, b) => a.page - b.page || a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0);
}

/**
 * Searches a book for a diagram's number, for moves, or for words. Moves are looked up in what the app
 * read, so they are found whatever letters or figures the book prints them with.
 */
export function searchBook(pages: readonly PageText[], overlay: BookOverlay, query: string): SearchResult {
  const number = query.match(/(?:^|\s)#?(\d{1,4}(?:[-.]\d{1,3})?)\s*$/)?.[1];
  const diagrams = number ? overlay.diagrams.filter((diagram) => diagram.label?.split(' ')[1] === number) : [];
  const wanted = movesIn(query);
  const moves = wanted ? searchMoves(overlay, wanted) : [];
  // The page prints the same moves, and each would then be listed twice.
  const { hits, total } = moves.length || fold(query).trim().length < 2 ? { hits: [], total: 0 } : searchText(pages, query);
  return { diagrams, moves: moves.slice(0, MAX_HITS), text: hits, total: diagrams.length + moves.length + total };
}
