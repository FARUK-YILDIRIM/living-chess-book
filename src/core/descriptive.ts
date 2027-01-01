import { isSameLine, nagsOf } from './tokens';
import type { MoveToken, Word } from './types';

/**
 * English books before about 1980 name squares from the mover's own side, by the piece that starts on
 * the file: `P-K4` is e4 for White and e5 for Black. Which move is meant then depends on the position,
 * so a token keeps what was printed, and the decoder tries it against the moves that can be played.
 */
export interface DescriptiveMove {
  piece: 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
  /** The wing the piece comes from, as in `QR` and `KKt`, or for a pawn the files it can be on. */
  wing?: 'k' | 'q';
  files?: string;
  /** The square it stands on, when the text gives it: `Kt(B3)`. */
  from?: DescriptiveSquare;
  to?: DescriptiveSquare;
  takes?: { piece: DescriptiveMove['piece']; files?: string; at?: DescriptiveSquare };
}

export interface DescriptiveSquare {
  files: string;
  /** Counted from the mover's own side, from 1. Null when only the file is given, as in `R(Kt)-B1`. */
  rank: number | null;
}

const KNIGHT = 'Kt|N';
const NAME = `(?:([KQ])\\s*)?(${KNIGHT}|B|R)`;
const PAWN = `(?:([KQ])\\s*)?(?:(${KNIGHT}|B|R)\\s*)?P`;
const FILE_NAME = `(?:([KQ])\\s*(${KNIGHT}|B|R)|(${KNIGHT}|B|R|K|Q))`;
const SQUARE = `${FILE_NAME}\\s*(?:([1-8])|sq\\.?)`;
const PIECE = `(?:${PAWN}|${NAME}|[KQ])`;
/** The square a piece comes from, or in brackets just its file. */
const ORIGIN = `(?:\\s*(?:\\(|at\\s|on\\s)\\s*${FILE_NAME}\\s*(?:([1-8])|sq\\.?|(?=\\s*\\)))\\s*\\)?)?`;
const PROMOTED = `(?:\\s*(?:\\(\\s*(?:=\\s*)?|=\\s*|/\\s*)(Q|R|B|${KNIGHT})\\s*\\)?)?`;
const REMARKS = '((?:\\s*(?:dis\\.?|disc\\.?|dbl\\.?|double)?\\s*(?:ch\\b\\.?|\\+\\+?|mate\\b|e\\.?\\s?p\\b\\.?|en pas(?:s\\.?|sant)))?\\s*[!?]*)';
/** What a castling move or a capture ends with may not be the start of the next move, as in `O - O Q - B 2`. */
const NOT_NEXT = '(?!\\s*[-xX(])';
const SIDE = `(?:\\s*\\(\\s*(?:K|Q)\\s*\\.?\\s*(?:R\\.?|side)?\\s*\\)|\\s*(?:K|Q)\\s*\\.?\\s*R\\b${NOT_NEXT}|\\s*(?:K|Q)(?:'s)?[\\s-]*side)?`;
const CASTLES = `(?:[Cc]astles?|[O0]\\s*-\\s*[O0](?:\\s*-\\s*[O0])?)${SIDE}`;
const STEP = `(?:${PIECE})${ORIGIN}\\s*(?:-\\s*(?:${SQUARE})|[xX]\\s*(?:${PIECE})${ORIGIN}${NOT_NEXT})`;
const NUMBER = '(?:(?<![\\d\\w])(\\d{1,3})\\s*((?:[.\\u2026]\\s*)*))?';
/** A number leaves no doubt that a move follows, though a scan lost its hyphen. */
const NUMBERED_STEP = `(?<=\\d\\s*[.\\u2026][.\\u2026\\s]*)(?:${PIECE})\\s+(?:${SQUARE})(?<=\\d)`;
const LINE_MOVE = new RegExp(`${NUMBER}(${CASTLES}|${STEP}${PROMOTED}|${NUMBERED_STEP})${REMARKS}(?![A-Za-z\\d])`, 'g');
const DASHES = /[\u2010-\u2015\u2212]/g;
const plain = (text: string) => text.replace(DASHES, '-').replace(/[\u00d7\u2715]/g, 'x').replace(/\u00a0/g, ' ');

const FILES: Readonly<Record<string, string>> = { K: 'e', Q: 'd', KB: 'f', QB: 'c', KN: 'g', QN: 'b', KR: 'h', QR: 'a', B: 'cf', N: 'bg', R: 'ah' };
const knight = (name: string) => name.replace('Kt', 'N');

/** Descriptive moves a book must have, and how they must outnumber others, for it to be read that way. */
const MIN_MOVES = 12;
const SURE = /(?<![A-Za-z])(?:P|Kt|N|B|R|Q|K)\s*[-]\s*(?:[KQ]\s*)?(?:Kt|N|B|R|K|Q)\s*[1-8](?![\d])/g;
const ALGEBRAIC = /(?<![A-Za-z])(?:[KQRBN♔-♟]?[a-h]?x?[a-h][1-8]|O-O)(?![A-Za-z\d])/g;

/** Tells whether a book names squares in the old English way. */
export function isDescriptive(pages: readonly (readonly Word[])[]): boolean {
  let old = 0;
  let modern = 0;
  for (const words of pages) {
    const text = plain(words.map((word) => word.text).join(' '));
    old += text.match(SURE)?.length ?? 0;
    modern += text.match(ALGEBRAIC)?.length ?? 0;
  }
  return old >= MIN_MOVES && old > modern;
}

/** The number of a move of Black's stands in White's column, with dots for the move that is not repeated. */
const isNumbering = ({ text }: Word) => /^[\d.\u2026]+$/.test(text);

/** White's moves and Black's stand this far apart in a table, in heights of the text. */
const WIDE_GAP = 1.6;

/**
 * Puts each move back together. Old books space a move out, as in `P - Q B 4`, and a PDF then holds it
 * as five words, some of them on the next line. Everything else is passed on as it is. `isBreak` tells
 * whether a line, by the last word before it and the first word of the line above, begins something new.
 */
export function joinDescriptive(words: readonly Word[], isBreak: (before: Word, lineStart: Word, word: Word) => boolean = () => true): Word[] {
  const joined: Word[] = [];
  let flow: Word[] = [];
  let lineStart: Word | null = null;
  const flush = () => {
    if (flow.length) joined.push(...joinFlow(flow));
    flow = [];
  };
  for (const word of words) {
    const last = flow.at(-1);
    if (last && startsLine(last, word)) {
      if (last.page !== word.page || isBreak(last, lineStart ?? last, word)) flush();
      lineStart = word;
    } else if (last && word.box.x0 - last.box.x1 > (word.box.y1 - word.box.y0) * WIDE_GAP && !flow.slice(flow.indexOf(lineStart ?? last)).every(isNumbering)) flush();
    if (!last) lineStart = word;
    flow.push(word);
  }
  flush();
  return joined;
}

const startsLine = (before: Word, word: Word) => before.page !== word.page || !isSameLine(before.box, word.box) || word.box.x0 < before.box.x0;

/** The last of some rising numbers that is no more than a limit. */
function lastUpTo(numbers: readonly number[], limit: number): number {
  let last = -1;
  numbers.forEach((number, i) => {
    if (number <= limit) last = i;
  });
  return last;
}

function joinFlow(line: readonly Word[]): Word[] {
  let text = '';
  const starts = line.map((word) => {
    const start = text.length + (text ? 1 : 0);
    text += (text ? ' ' : '') + plain(word.text);
    return start;
  });
  const result: Word[] = [];
  let next = 0;
  for (const match of text.matchAll(LINE_MOVE)) {
    const start = match.index;
    const end = start + match[0].trimEnd().length;
    const first = lastUpTo(starts, start);
    const last = lastUpTo(starts, end - 1);
    if (first < next) continue;
    result.push(...line.slice(next, first));
    const own = line.slice(first, last + 1);
    const number = match[1] ? `${match[1]}${/[.\u2026]\s*[.\u2026]/.test(match[2]!) || match[2]!.includes('\u2026') ? '...' : '.'}` : '';
    // What stands before the move in its first word, such as a bracket, still opens it.
    const before = plain(own[0]!.text).slice(0, start - starts[first]!).replace(/[A-Za-z\d]/g, '');
    const after = plain(own.at(-1)!.text).slice(end - starts[last]!);
    const area = own.reduce((sum, word) => sum + (word.box.x1 - word.box.x0), 0) || 1;
    // The number stands well to the left in a table, and only the move should be clickable.
    const moveAt = start + match[0].indexOf(match[3]!);
    let box = own.slice(Math.max(0, lastUpTo(starts, moveAt) - first));
    // One that goes over the end of a line is clicked where it ends.
    for (let i = 1; i < box.length; i++) if (startsLine(box[i - 1]!, box[i]!)) [box, i] = [box.slice(i), 0];
    result.push({
      ...own[0]!,
      text: before + number + (withHyphen(match[3]!) + match[0].slice(match[0].indexOf(match[3]!) + match[3]!.length)).replace(/\s+/g, ' ').trim() + after,
      box: { x0: box[0]!.box.x0, y0: Math.min(...box.map((word) => word.box.y0)), x1: box.at(-1)!.box.x1, y1: Math.max(...box.map((word) => word.box.y1)) },
      ink: own.reduce((sum, word) => sum + word.ink * (word.box.x1 - word.box.x0), 0) / area,
    });
    next = last + 1;
  }
  result.push(...line.slice(next));
  return result;
}

/** Puts back a hyphen that was lost between a piece and its square. */
const withHyphen = (move: string) => (/[-xX]|astle/.test(move) ? move : move.replace(new RegExp(`\\s+(${SQUARE})$`), '-$1'));

const squareOf = (wing: string | undefined, name: string | undefined, single: string | undefined, rank: string | undefined, isOwnFirst = true): DescriptiveSquare | undefined => {
  const key = wing && name ? wing + knight(name) : single ? knight(single) : undefined;
  return key ? { files: FILES[key]!, rank: rank ? Number(rank) : isOwnFirst ? 1 : null } : undefined;
};

const PIECE_PARTS = new RegExp(`^(?:${PAWN}|${NAME}|([KQ]))${ORIGIN}$`);
const STEP_PARTS = new RegExp(`^(?<mover>(?:${PIECE})${ORIGIN})\\s*(?:-\\s*(?<square>${SQUARE})|[xX]\\s*(?<target>(?:${PIECE})${ORIGIN}))$`);
const SQUARE_PARTS = new RegExp(`^${SQUARE}$`);

function pieceOf(text: string): Pick<DescriptiveMove, 'piece' | 'wing' | 'files'> & { at?: DescriptiveSquare } | null {
  const parts = text.trim().match(PIECE_PARTS);
  if (!parts) return null;
  const [, pawnWing, pawnFile, wing, name, royal, originWing, originName, originSingle, originRank] = parts;
  const at = squareOf(originWing, originName, originSingle, originRank, /sq/.test(text));
  const withAt = at ? { at } : {};
  if (royal) return { piece: royal === 'K' ? 'k' : 'q', ...withAt };
  if (name) return { piece: knight(name).toLowerCase() as 'n' | 'b' | 'r', ...(wing ? { wing: wing.toLowerCase() as 'k' | 'q' } : {}), ...withAt };
  const files = pawnFile ? FILES[(pawnWing ?? '') + knight(pawnFile)] : pawnWing ? FILES[pawnWing] : undefined;
  return { piece: 'p', ...(files ? { files } : {}), ...withAt };
}

const WORD_PARTS = new RegExp(`^[^A-Za-z\\d]*(?:(\\d{1,3})(\\.+))?(?:(${CASTLES})|(?<step>${STEP})${PROMOTED.replace('(Q|R|B|', '(?<promoted>Q|R|B|')})${REMARKS}[^A-Za-z\\d]*$`);

/** Reads one joined word as a move. Returns null when it is not one. */
export function readDescriptive({ text }: Pick<Word, 'text'>): MoveToken | null {
  const parts = plain(text).match(WORD_PARTS);
  if (!parts) return null;
  const remarks = parts.at(-1) ?? '';
  const castles = parts[3];
  const nags = nagsOf(remarks);
  const token: MoveToken = {
    moveNumber: parts[1] ? Number(parts[1]) : null,
    dots: parts[2]?.length ?? 0,
    key: '',
    fromFile: null,
    capture: false,
    to: null,
    promotion: false,
    castle: null,
    ...(nags.length ? { nags } : {}),
    ...(/ch|\+|mate/.test(remarks) ? { isCheck: true } : {}),
  };
  if (castles) {
    const isLong = /[O0]\s*-\s*[O0]\s*-\s*[O0]/.test(castles) || /\(?\s*Q/.test(castles.replace(/^[Cc]astles?/, ''));
    const isShort = /[O0]\s*-\s*[O0]/.test(castles) || /\(?\s*K/.test(castles.replace(/^[Cc]astles?/, ''));
    return { ...token, castle: isLong ? 'q' : 'k', ...(isLong || isShort ? {} : { isEitherCastle: true }) };
  }
  const step = parts.groups!.step!.match(STEP_PARTS)?.groups;
  const mover = step && pieceOf(step.mover!);
  if (!mover) return null;
  const isCapture = Boolean(step.target);
  const { at, ...piece } = mover;
  const move: DescriptiveMove = { ...piece, ...(at ? { from: at } : {}) };
  if (isCapture) {
    const taken = pieceOf(step.target!);
    if (!taken) return null;
    move.takes = { piece: taken.piece, ...(taken.files ? { files: taken.files } : {}), ...(taken.at ? { at: taken.at } : {}) };
  } else {
    const square = step.square!.match(SQUARE_PARTS);
    const to = square && squareOf(square[1], square[2], square[3], square[4]);
    if (!to) return null;
    move.to = to;
  }
  const promoted = parts.groups!.promoted;
  return { ...token, capture: isCapture, descriptive: move, ...(promoted ? { promotion: true, promotionKey: knight(promoted) } : {}) };
}
