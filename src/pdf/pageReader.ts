import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { labelFromWords, sideByBoard } from '../core/captions';
import { takeBoardsOut } from '../core/layout';
import type { Box, Color, Word } from '../core/types';
import { sliceBoard, type BoardTiles } from '../vision/classifySquares';
import { detectBoards } from '../vision/detectBoards';
import { inkInBox, type GrayImage } from '../vision/gray';
import { readSurroundings, type PrintedMark } from '../vision/surroundings';
import type { FontKind } from './charWidths';
import { fitToInk, wordsFromRuns, type TextRun } from './textItems';

/** Analysis resolution. Enough for diagrams and for telling bold from regular text. */
export const ANALYSIS_DPI = 200;
const POINTS_PER_INCH = 72;
/** How far above and below a board its caption can be, in points or in squares of the board, whichever is more. */
const CAPTION_REACH = 24;
const CAPTION_SQUARES = 1.6;
const CAPTION_MARGIN = 40;

/** What is needed from a canvas, which differs between the browser and tests. */
export interface CanvasLike {
  width: number;
  height: number;
  getContext(type: '2d'): CanvasContext | null;
}

interface CanvasContext {
  fillStyle: unknown;
  fillRect(x: number, y: number, width: number, height: number): void;
  getImageData(x: number, y: number, width: number, height: number): { data: Uint8ClampedArray };
}

export type CreateCanvas = (width: number, height: number) => CanvasLike;

export interface FoundBoard {
  page: number;
  box: Box;
  tiles: BoardTiles;
  label: string | null;
  sideToMove: Color | null;
  /** Small shapes printed around it, which may say whose move it is. */
  marks: PrintedMark[];
  /** True if its printed edge puts Black at the bottom, and null if there is no edge to read. */
  turned: boolean | null;
}

export interface ReadPage {
  words: Word[];
  boards: FoundBoard[];
}

async function renderGray(page: PDFPageProxy, scale: number, createCanvas: CreateCanvas): Promise<GrayImage> {
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not create a canvas for rendering');

  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({
    // The display intent waits for animation frames, which stop while the window is hidden,
    // and work that takes minutes must not stall because a reader looked away.
    intent: 'print',
    // Given no context of ours, pdf.js draws in a worker where it can.
    canvas: canvas as unknown as HTMLCanvasElement,
    viewport,
  }).promise;

  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const gray = new Uint8ClampedArray(canvas.width * canvas.height);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]!) / 3;
  }
  return { width: canvas.width, height: canvas.height, data: gray };
}

const BOLD_NAME = /bold|black|heavy|demi(?!light)|semibd/i;

/**
 * Whether a font is bold, by its own name. Books set their main lines in bold, and a name is surer than a
 * picture. Names are there once a page is drawn, for a document opened with `fontExtraProperties`.
 */
function isBoldFont(page: PDFPageProxy, font: string): boolean | undefined {
  if (!page.commonObjs.has(font)) return undefined;
  const { name } = page.commonObjs.get(font) as { name?: string };
  return name ? BOLD_NAME.test(name) : undefined;
}

async function readRuns(page: PDFPageProxy): Promise<TextRun[]> {
  const viewport = page.getViewport({ scale: 1 });
  const content = await page.getTextContent();
  const weights = new Map([...new Set(content.items.flatMap((item) => ('str' in item ? [item.fontName] : [])))].map((font) => [font, isBoldFont(page, font)]));
  const [a, b, c, d, e, f] = viewport.transform as [number, number, number, number, number, number];

  const runs: TextRun[] = [];
  for (const item of content.items) {
    if (!('str' in item) || !item.str) continue;
    const [, , ic, id, ie, ig] = item.transform as [number, number, number, number, number, number];
    // Combine the page's transform with the item's, as pdf.js does for its text layer.
    const tc = a * ic + c * id;
    const td = b * ic + d * id;
    const x = a * ie + c * ig + e;
    const baseline = b * ie + d * ig + f;
    const height = Math.hypot(tc, td) || item.height;
    const kind = content.styles[item.fontName]?.fontFamily as FontKind | undefined;
    const isBold = weights.get(item.fontName);
    runs.push({ text: item.str, x, baseline, width: item.width, height, font: item.fontName, ...(kind ? { kind } : {}), ...(isBold === undefined ? {} : { isBold }) });
  }
  return runs;
}

/** Reads only the words of a page, which is quick. Print weight is left at zero. */
export async function readPageWords(document: PDFDocumentProxy, pageIndex: number): Promise<Word[]> {
  const page = await document.getPage(pageIndex + 1);
  const words = wordsFromRuns(await readRuns(page), pageIndex);
  page.cleanup();
  return words;
}

function wordsNear(words: readonly Word[], box: Box, boxes: readonly Box[]): { above: Word[]; below: Word[] } {
  const reach = Math.max(CAPTION_REACH, ((box.x1 - box.x0) / 8) * CAPTION_SQUARES);
  // What stands between two boards belongs to the nearer one.
  const distance = ({ box: word }: Word, to: Box) => (word.x1 > to.x0 && word.x0 < to.x1 ? Math.max(to.y0 - word.y1, word.y0 - to.y1) : Infinity);
  const isOwn = (word: Word) => boxes.every((other) => other === box || distance(word, other) >= distance(word, box));
  const isAcross = (word: Word) => word.box.x1 > box.x0 - CAPTION_MARGIN && word.box.x0 < box.x1 + CAPTION_MARGIN && isOwn(word);
  return {
    above: words.filter((w) => isAcross(w) && w.box.y1 <= box.y0 + 2 && w.box.y0 >= box.y0 - reach),
    below: words.filter((w) => isAcross(w) && w.box.y0 >= box.y1 - 2 && w.box.y1 <= box.y1 + reach),
  };
}

const SCALE = ANALYSIS_DPI / POINTS_PER_INCH;

/** A page as it is printed, and the text the PDF has for it. */
export interface DrawnPage {
  page: number;
  image: GrayImage;
  runs: TextRun[];
}

/** Draws a page. Only a window can do this, since pdf.js draws on a canvas. */
export async function drawPage(document: PDFDocumentProxy, pageIndex: number, createCanvas: CreateCanvas): Promise<DrawnPage> {
  const page = await document.getPage(pageIndex + 1);
  const image = await renderGray(page, SCALE, createCanvas);
  const runs = await readRuns(page);
  page.cleanup();
  return { page: pageIndex, image, runs };
}

/**
 * Reads a page that was drawn: its words, with how heavily each is printed, and its diagrams. This takes
 * longer than drawing it, and can be done in a worker.
 */
export function readDrawnPage({ page, image, runs }: DrawnPage): ReadPage {
  const words = wordsFromRuns(runs, page);
  fitToInk(words, image, SCALE);
  for (const word of words) {
    word.ink = inkInBox(image, {
      x0: word.box.x0 * SCALE,
      y0: word.box.y0 * SCALE,
      x1: word.box.x1 * SCALE,
      y1: word.box.y1 * SCALE,
    });
  }

  const grids = detectBoards(image);
  const boxes = grids.map((grid): Box => ({ x0: grid.x0 / SCALE, y0: grid.y0 / SCALE, x1: grid.x1 / SCALE, y1: grid.y1 / SCALE }));
  const { outside, beneath } = takeBoardsOut(words, boxes);
  const boards = grids.map((pixels, index): FoundBoard => {
    const box = boxes[index]!;
    const { above, below } = wordsNear(outside, box, boxes);
    const around = readSurroundings(image, pixels);
    return {
      page,
      box,
      tiles: sliceBoard(image, pixels),
      label: labelFromWords(above) ?? labelFromWords(below),
      sideToMove: sideByBoard(outside, beneath[index]!, index, boxes),
      marks: around.marks,
      turned: around.turned,
    };
  });
  return { words, boards };
}

/** Both in one, where there is no window to keep free. */
export async function readPage(document: PDFDocumentProxy, pageIndex: number, createCanvas: CreateCanvas): Promise<ReadPage> {
  return readDrawnPage(await drawPage(document, pageIndex, createCanvas));
}
