import type { Box, MoveToken, Word } from './types';

const COMMON_SHORT_WORDS = new Set(
  'a i an to if is of in on or by so at as it he be no we up do go and the for but his has was not'.split(' '),
);

const SQUARE = /[a-h][1-8]/;
const ONLY_PUNCTUATION = /^[•*·.,\uFFFD]+$/;
/** OCR can leave a replacement character where a space was: `e5!□Best,` or `□8.Nf3`. */
const LOST_SPACE = /(?<=[!?+#\w.])\uFFFD(?=\d{1,3}\.|[A-Za-z]{3})|^\uFFFD(?=\d{1,3}\.)/;
const RESULT = /^(1-0|0-1|1\/2-1\/2|½-½)$/;
/** The number of an exercise within its chapter. */
const CHAPTER_NUMBER = /^\d{1,3}-\d{1,3}$/;
const MAX_PREFIX_LENGTH = 7;
/** Two words share a line when their boxes overlap by this share of the shorter one. */
const SAME_LINE_OVERLAP = 0.3;
/** A number with no dot only counts as a move number when a move comes next. */
const BARE_NUMBER = /^[(\[]*\d{1,3}$/;
/** A number with its dots, left at the end of a line when the move wrapped to the next. */
const DOTTED_NUMBER = /^\d{1,3}[.\u2026]+$/;
const NUMBERED = /^\d{1,3}[.\u2026]/;
const LOOKS_LIKE_MOVE = /^(?:[(\[]*)(?:[\p{Lu}♔-♟]\p{Ll}?)?[a-h]?[1-8]?[-xX\u00d7:]?[a-h][1-8]|^[0OoО]-[0OoО]/u;

/** What books print after a move. None of it says which move it is. */
const REMARK = /(?:[!?+#†‡±∓=∞⩲⩱□⊙⊕∆△⌓⟳⇄⇆↑→○◻⯹—–+-]|\+\+|ch\.?|dbl|dis|mate|e\.?\s?p\.?|TN|N)$/u;
const EVALUATION = /[±∓∞⩲⩱⊙⊕⟳⇄⇆↑→○⯹]/u;
/** Signs that what follows was not played: an idea behind a move, or a better one instead of it. */
const NOT_PLAYED = /^[(\[]*([△∆Δ▵⌓⌂])/u;

/** Letters of other alphabets that look like the ones chess uses, and that OCR and typesetters mix up. */
const LOOKALIKES: Readonly<Record<string, string>> = { а: 'a', с: 'c', е: 'e', о: 'o', О: 'O', х: 'x', Х: 'x', ο: 'o', Ο: 'O', χ: 'x' };

/** Fonts for chess books map a capture sign to `X` or `×`, three dots to `…`, and hyphens to dashes. */
const normalizeSigns = (text: string) =>
  text
    .replace(/\u2026/g, '...')
    .replace(/\u00d7/g, 'x')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[асеобх](?=[1-8])/g, (letter) => ({ б: 'b' })[letter] ?? LOOKALIKES[letter] ?? letter)
    .replace(/(?<=[a-h1-8\p{Lu}♔-♟]|Кр)[хХχ](?=[a-hасе])/gu, 'x')
    .replace(/(?<=[KQRBNa-h1-8])X(?=[a-h][1-8])/g, 'x');

/** Repairs common OCR damage in a move number. */
function repairMoveNumber(text: string): string {
  return text
    .replace(/^[•*·.,]+(?=\d)/, '')
    .replace(/^[sS](\.+)/, '5$1')
    .replace(/^[lI](\.+)/, '1$1')
    .replace(/^[lI](\d)(\.+)/, '1$1$2')
    .replace(/^(\d{1,3})\s*[•·]\s*/, '$1.');
}

/** Splits a word where OCR lost a space, sharing its box out by length. */
function splitLostSpaces(word: Word): Word[] {
  const match = word.text.match(LOST_SPACE);
  if (match?.index === undefined) return [word];
  const { box, text } = word;
  const cut = box.x0 + ((box.x1 - box.x0) * match.index) / text.length;
  const left = text.slice(0, match.index);
  const right = text.slice(match.index + 1);
  return [
    ...(left ? [{ ...word, text: left, box: { ...box, x1: cut } }] : []),
    ...splitLostSpaces({ ...word, text: right, box: { ...box, x0: cut } }),
  ];
}

/** Two moves set with no space between them, as in `1.e4e5` or `12.Nf3Nc6`. */
const RUN_TOGETHER = /^(\d{1,3}\.+)?((?:[\p{Lu}♔-♟]?[a-h]?x?[a-h][1-8]|O-O(?:-O)?)[+#!?]*)((?:[\p{Lu}♔-♟][a-h]?x?[a-h][1-8]|(?:[a-h]x)?[a-h][1-8]|O-O(?:-O)?)[+#!?]*)$/u;
/** The first half of a move written in full, broken off at the end of a line: `Ng1-` or `e4x`. */
const HALF_MOVE = /^(?:\d{1,3}\.*)?(?:[\p{Lu}♔-♟]\p{Ll}?)?[a-h][1-8][-x:\u00d7\u2010-\u2015\u2212]$/u;
/** `12.Nf3` and `Nc6` caught in one word, or a move and the number of the next, as in `Nc6.13.Bb5`. */
const NEXT_NUMBER = /(?<=[a-h1-8O][+#!?]*[,;.]?)(?=\d{1,3}\.+[\p{L}♔-♟])/u;

/** A piece's move with both squares in full, as in `Nb8d7`. */
const IN_FULL = /^[\p{Lu}♔-♟¢£¦¥¤®©]([a-h])([1-8])x?([a-h])([1-8])[+#!?]*$/u;

/**
 * Whether a piece and two squares are one move in full, and not a move and a pawn's reply to it, as `Nf3d5` is.
 * Black's pawns never go to the seventh or eighth rank, nor to the first without becoming something, and only
 * a knight goes from its first square to one that a pawn of the other side could have come to.
 */
function isInFull(text: string): boolean {
  const squares = text.replace(/^\d+\.+/, '').match(IN_FULL);
  if (!squares) return false;
  const [, fromFile, fromRank, toFile, toRank] = squares as unknown as [string, string, string, string, string];
  const across = Math.abs(fromFile.charCodeAt(0) - toFile.charCodeAt(0));
  const up = Math.abs(Number(fromRank) - Number(toRank));
  const isJump = across * up === 2;
  if ('178'.includes(toRank)) return isJump || across === 0 || up === 0 || across === up;
  return isJump && /^(?:[bg][18]|[c-f]1)$/.test(fromFile + fromRank);
}

function splitRunTogether(word: Word): Word[] {
  const { box, text } = word;
  const cutAt = (at: number): Word[] => {
    const x = box.x0 + ((box.x1 - box.x0) * at) / text.length;
    return [{ ...word, text: text.slice(0, at), box: { ...box, x1: x } }, ...splitRunTogether({ ...word, text: text.slice(at), box: { ...box, x0: x } })];
  };
  if (text.length > 40) return [word];
  const next = text.slice(3).search(NEXT_NUMBER);
  if (next > 0 && SQUARE.test(text.slice(0, next + 3))) return cutAt(next + 3);
  const pair = text.match(RUN_TOGETHER);
  // `Nbd7e5` and `1.e4e5` are two moves, but `e2e4` is one move written in full: no pawn has just come to e2.
  if (pair && !/^[a-h][27][a-h][1-8]$/.test(text.replace(/^\d+\.+/, '')) && !isInFull(text)) return cutAt((pair[1] ?? '').length + pair[2]!.length);
  return [word];
}

/** True when a word is only part of a move, and needs the next word to complete it. */
function isFragment(text: string): boolean {
  if (/^[0O]-[0O]/.test(text)) return false;
  if (/^[([]*\d{1,3}[.•· ]*$/.test(text) || /^[.•·\s]+$/.test(text) || HALF_MOVE.test(text)) return true;
  if (text.length > 4 || SQUARE.test(text)) return false;
  // `Кр` is the king in Russian. Other words of two letters or more stand on their own.
  const bare = text.replace(/^[([{'"\u201c\u201e\u00ab]+/, '');
  if ((/^\p{L}{2,}\.?$/u.test(bare) && bare !== 'Кр') || /^[A-Z]\.?$/.test(bare)) return false;
  if (COMMON_SHORT_WORDS.has(bare.toLowerCase()) || RESULT.test(text) || CHAPTER_NUMBER.test(text)) return false;
  // An evaluation belongs to the move before it, and a bracket to neither.
  if (EVALUATION.test(text) || /^[()[\]+=!?\-\u2010-\u2015\u2212]+$/.test(text)) return false;
  return !/[,;:)\]]$/.test(text);
}

const boxArea = (box: Box) => Math.max(0, box.x1 - box.x0) * Math.max(0, box.y1 - box.y0);

/** OCR gives symbols odd heights, so comparing the tops of two boxes is not enough. */
export function isSameLine(a: Box, b: Box): boolean {
  const overlap = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return overlap > SAME_LINE_OVERLAP * Math.min(a.y1 - a.y0, b.y1 - b.y0);
}

/**
 * OCR splits moves into pieces, like `2`, `...` and `fxe6`. This puts them back
 * together, staying on the same line of the same page.
 */
export function mergeWords(words: readonly Word[]): Word[] {
  const repaired = words
    .flatMap(splitLostSpaces)
    .flatMap(splitRunTogether)
    .map((w) => ({ ...w, text: repairMoveNumber(w.text) }));
  const kept: Word[] = [];
  for (let i = repaired.length - 1; i >= 0; i--) {
    const word = repaired[i]!;
    const next = kept.at(-1);
    if (ONLY_PUNCTUATION.test(word.text) && next && /^\d/.test(next.text)) continue;
    kept.push(word);
  }
  kept.reverse();

  const merged: Word[] = [];
  for (let i = 0; i < kept.length; i++) {
    const current = { ...kept[i]!, box: { ...kept[i]!.box } };
    let next = kept[i + 1];
    while (
      next &&
      isFragment(current.text) &&
      // A number before a numbered move counts something else, such as the exercise it solves.
      !(NUMBERED.test(next.text) && /^\d/.test(current.text)) &&
      next.page === current.page &&
      (isSameLine(current.box, next.box) || (DOTTED_NUMBER.test(current.text) && LOOKS_LIKE_MOVE.test(next.text)) || (HALF_MOVE.test(current.text) && /^[a-h][1-8]/.test(next.text)))
    ) {
      // A move wrapped to the next line is clicked there, and not across both lines.
      if (!isSameLine(current.box, next.box)) current.box = { ...next.box };
      if (current.text.endsWith('.') && /^x?[a-h][1-8]/.test(next.text)) current.glyphLost = true;
      // Tables often print `1  d4  d5` with the number in a column of its own.
      if (BARE_NUMBER.test(current.text) && LOOKS_LIKE_MOVE.test(next.text)) current.text += '.';
      // Only the move should be clickable, and not a wide gap in front of it.
      if (next.box.x0 - current.box.x1 > current.box.y1 - current.box.y0) current.box.x0 = next.box.x0;
      // Weigh ink by area: a tiny dot is often solid black and says nothing about weight.
      const currentArea = boxArea(current.box);
      const nextArea = boxArea(next.box);
      const totalArea = currentArea + nextArea;
      if (totalArea > 0) current.ink = (current.ink * currentArea + next.ink * nextArea) / totalArea;
      if (next.breaks) current.breaks = [...(current.breaks ?? []), ...next.breaks.map((at) => at + current.text.length)];
      current.text += next.text;
      if (next.font) current.font = next.font;
      if (next.isBold !== undefined) current.isBold = next.isBold;
      current.box.x1 = next.box.x1;
      current.box.y1 = Math.max(current.box.y1, next.box.y1);
      i++;
      next = kept[i + 1];
    }
    merged.push(current);
  }
  return merged;
}

const repairSquare = (text: string) =>
  text
    .replace(/([a-h])S/g, '$15')
    .replace(/([a-h])[lI]/g, '$11')
    .replace(/([a-h])O/g, '$10')
    // Only after a symbol, because `at` on its own is an English word.
    .replace(/([^a-zA-Z\d.][a-h])t(?![a-zA-Z])/g, '$11');

/** Takes what is printed after a move off its end. */
function withoutRemarks(text: string): { move: string; remarks: string } {
  let move = text.replace(/[)\]}.,;:'"\u201d\u2019»]+$/, '');
  let remarks = '';
  for (;;) {
    const found = move.match(REMARK)?.[0];
    // `O-O-O` ends in a sign and a letter too, and `e8=Q` in a piece.
    if (!found || /^[0OoО]-[0OoО]-$/.test(move) || !(SQUARE.test(move.slice(0, -found.length)) || /[0OoО]-[0OoО]/.test(move.slice(0, -found.length)))) return { move, remarks };
    remarks = found + remarks;
    move = move.slice(0, -found.length).replace(/[).,;:]+$/, '');
  }
}

/** Reads one merged word as a move. Returns null when it is not a move. */
export function parseToken(text: string, glyphLost = false): MoveToken | null {
  const signs = normalizeSigns(text.replace(/\s/g, ''));
  const notPlayed = signs.match(NOT_PLAYED);
  let rest = repairSquare(signs.replace(NOT_PLAYED, '').replace(/^[([{'"\u201c\u201e«]+/, ''));
  let moveNumber: number | null = null;
  let dots = 0;

  const numbered = rest.match(/^(\d{1,3})([.•·]+)(.*)$/);
  if (numbered) {
    moveNumber = Number(numbered[1]);
    dots = numbered[2]!.length;
    rest = numbered[3]!;
    // Numbers take one dot or three. Any other dot belongs to a damaged piece symbol,
    // and can be the only thing telling a bishop from a rook.
    if (dots === 2 || dots >= 4) {
      dots -= 1;
      rest = `.${rest}`;
    }
  } else {
    // `...Rxf7` is Black's, and `4Rd1` has lost the dot after its number.
    const unnumbered = rest.match(/^\.{3}(?=[^.])(.*)$/);
    const undotted = rest.match(/^(\d{1,3})(?=[\p{Lu}♔-♟¢£¦¥¤®©][a-h1-8x])(.*)$/u);
    if (unnumbered) [dots, rest] = [3, unnumbered[1]!];
    else if (undotted) [moveNumber, dots, rest] = [Number(undotted[1]), 1, undotted[2]!];
  }

  const base: MoveToken = { moveNumber, dots, key: '', fromFile: null, capture: false, to: null, promotion: false, castle: null };
  if (notPlayed) base.isIdea = true;
  if (/^\p{L}{3,}[.,;:!?]?$/u.test(text)) base.isWord = true;

  const castling = rest.match(/^[0OoО]-[0OoО](-[0OoО])?(?![-\d])/);
  if (castling) return { ...base, castle: castling[1] ? 'q' : 'k', ...remarksOf(rest.slice(castling[0].length)) };

  const { move: bare, remarks } = withoutRemarks(rest);

  // Both squares in full, as in `e2-e4`, `Ng1-f3` and `e4xd5`, or `e2e4` and `Ng1f3`.
  const full = bare.match(/^(.{0,4}?)([a-h])([1-8])([-x:]?)([a-h][1-8])(?:[=(/]?(\p{Lu}|[♔-♟])\)?)?$/u);
  if (full && (full[4] || full[1]!.length === 1 || (!full[1] && '27'.includes(full[3]!)))) {
    return { ...base, key: full[1]!, fromFile: full[2]!, fromRank: full[3]!, isFull: true, capture: full[4] === 'x' || full[4] === ':', to: full[5]!, promotion: Boolean(full[6]), ...(full[6] ? { promotionKey: full[6] } : {}), ...remarksOf(remarks) };
  }

  // A pawn's capture can leave out the rank: `exd`, or `ed` right after its number.
  const files = bare.match(/^([a-h])([x:]?)([a-h])$/);
  if (files && Math.abs(files[1]!.charCodeAt(0) - files[3]!.charCodeAt(0)) === 1 && (files[2] || moveNumber !== null)) {
    return { ...base, fromFile: files[1]!, capture: true, toFile: files[3]!, ...remarksOf(remarks) };
  }

  const move = rest.match(/^(.*?)([x:]?)([a-h][1-8])(:)?(?:(=[^\p{L}\p{N}]{0,2}\p{Lu}|=[^\p{L}\p{N}+#!?†‡)\]-]{1,2}|(?<=[18])=|[(/]\p{Lu}\)?|(?<=[18])[♕♖♗♘♛♜♝♞£¦¥¤©])|(\p{Lu})(?=[+#!?]*$))?(.*)$/u);
  if (!move) return null;
  const [, start, before, to, after, sign, letter, tail] = move as unknown as [string, string, string, string, string | undefined, string | undefined, string | undefined, string];
  // Letters after a move are a remark, or this is a word that only holds a square.
  const isNovelty = letter !== undefined && (!/[18]$/.test(to) || letter === 'N');
  if (tail && !isRemark(tail)) return null;

  // A promotion's leftovers can stick to the next move, as in `=+.Q.xg8`.
  let prefix = start.replace(/^[=+#]+/, '').replace(/^\.+/, '.');
  if (prefix.length > MAX_PREFIX_LENGTH || prefix.includes('-')) return null;
  // Four letters or more are a word, whatever comes after them.
  if (/\p{Ll}{3}/u.test(prefix)) return null;

  let fromFile: string | null = null;
  let fromRank: string | null = null;
  const withRank = prefix.match(/^(.+?)([1-8])$/);
  if (withRank && /[\p{L}♔-♟¢£¦¥¤®©]$/u.test(withRank[1]!)) {
    fromRank = withRank[2]!;
    prefix = withRank[1]!;
  }
  const withFile = prefix.match(/^(.*?)([a-h])$/);
  if (withFile) {
    fromFile = withFile[2]!;
    prefix = withFile[1]!;
  }
  // `Rd8=` says that the game is even, and only a pawn becomes something else.
  const isEven = sign === '=' && prefix !== '';
  const promoted = isNovelty || isEven ? undefined : (sign?.replace(/[=(/)+.]/g, '') ?? letter);

  return {
    ...base,
    key: glyphLost && !prefix ? '_lost' : prefix,
    fromFile,
    ...(fromRank ? { fromRank } : {}),
    // `ed5` leaves the capture sign out: a pawn changes files only to capture.
    capture: Boolean(before) || Boolean(after) || (!prefix && fromFile !== null && fromFile !== to[0]),
    to,
    promotion: promoted !== undefined,
    ...(promoted ? { promotionKey: promoted } : {}),
    ...remarksOf((isNovelty ? 'N' : '') + tail),
  };
}

/**
 * Reads a word as a move. A sign from a font of its own, such as an evaluation, comes out of a PDF as
 * any letter at all, so when the whole word is no move, what comes before a change of font is tried.
 */
export function readMove(word: Word): MoveToken | null {
  const whole = parseToken(word.text, word.glyphLost);
  if (whole || !word.breaks) return whole;
  for (const at of word.breaks.slice().reverse()) {
    const before = parseToken(word.text.slice(0, at), word.glyphLost);
    if (before) return before;
  }
  return null;
}

/** What may follow a move in the same word: signs, a check, a novelty, and closing brackets. */
function isRemark(text: string): boolean {
  return /^(?:[^\p{L}\p{N}]|ch|dbl|dis|mate|e\.?p|TN|N)*$/u.test(text);
}

const NAGS: readonly (readonly [RegExp, number])[] = [
  [/!!/, 3], [/\?\?/, 4], [/!\?/, 5], [/\?!/, 6], [/!/, 1], [/\?/, 2],
  [/±/, 16], [/∓/, 17], [/⩲/, 14], [/⩱/, 15], [/∞/, 13], [/□/, 7],
]; // prettier-ignore

/** The standard numbers of a move's marks, for showing and for PGN files. */
export function nagsOf(remarks: string): number[] {
  const nags: number[] = [];
  let left = remarks;
  for (const [sign, nag] of NAGS) {
    if (!sign.test(left)) continue;
    nags.push(nag);
    left = left.replace(sign, '');
  }
  return nags;
}

function remarksOf(remarks: string): { nags?: number[]; isCheck?: boolean } {
  const nags = nagsOf(remarks);
  return { ...(nags.length ? { nags } : {}), ...(/^[!?]*(?:[+†‡#]|ch|mate)(?![-±])/.test(remarks) ? { isCheck: true } : {}) };
}
