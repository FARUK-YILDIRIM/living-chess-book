import type { Word } from '../core/types';
import type { GrayImage } from '../vision/gray';
import { charWidth, type FontKind } from './charWidths';

/** A run of text from a PDF, in page points with the origin at the top left. */
export interface TextRun {
  text: string;
  x: number;
  baseline: number;
  width: number;
  height: number;
  /** The PDF's own name for the font, and which kind it is. */
  font?: string;
  kind?: FontKind;
  isBold?: boolean;
}

/** Runs closer than this share of the text height belong to one word. */
const WORD_GAP = 0.12;
const SAME_BASELINE = 0.3;
const ASCENT = 0.8;
const DESCENT = 0.2;

/** Where each character of a run starts, and where the last one ends. */
function charPositions(run: TextRun): number[] {
  const widths = Array.from(run.text, (char) => charWidth(char, run.kind));
  const total = widths.reduce((sum, width) => sum + width, 0) || 1;
  const positions = [run.x];
  let index = 0;
  for (const char of run.text) {
    const end = positions.at(-1)! + (widths[index++]! / total) * run.width;
    // A character outside the common range takes two places in a string.
    for (let i = 0; i < char.length; i++) positions.push(end);
  }
  return positions;
}

/**
 * Splits PDF text runs into words. Runs do not map to words: OCR layers often place
 * every piece of a word separately, and one run can also hold a whole line.
 */
export function wordsFromRuns(runs: readonly TextRun[], page: number): Word[] {
  const words: Word[] = [];
  let open: { word: Word; baseline: number; height: number; bold: number; known: number } | null = null;

  const close = () => {
    // A figure from another font can stand in the middle of a bold move, so most of its characters decide.
    if (open?.known) open.word.isBold = open.bold * 2 >= open.known;
    if (open) words.push(open.word);
    open = null;
  };

  for (const run of runs) {
    if (!run.text) continue;
    const positions = charPositions(run);

    for (const part of run.text.matchAll(/\S+|\s+/g)) {
      const text = part[0];
      if (/^\s/.test(text)) {
        close();
        continue;
      }
      const x0 = positions[part.index]!;
      const x1 = positions[part.index + text.length]!;
      const y0 = run.baseline - run.height * ASCENT;
      const y1 = run.baseline + run.height * DESCENT;

      const current = open as { word: Word; baseline: number; height: number; bold: number; known: number } | null;
      if (
        current &&
        Math.abs(current.baseline - run.baseline) < current.height * SAME_BASELINE &&
        x0 - current.word.box.x1 < current.height * WORD_GAP &&
        x0 - current.word.box.x1 > -current.height
      ) {
        const { word } = current;
        if (run.font && word.font && run.font !== word.font) word.breaks = [...(word.breaks ?? []), word.text.length];
        word.text += text;
        if (run.font) word.font = run.font;
        word.box.x1 = Math.max(word.box.x1, x1);
        word.box.y0 = Math.min(word.box.y0, y0);
        word.box.y1 = Math.max(word.box.y1, y1);
      } else {
        close();
        open = {
          word: { text, page, box: { x0, y0, x1, y1 }, ink: 0, ...(run.font ? { font: run.font } : {}) },
          baseline: run.baseline,
          height: run.height,
          bold: 0,
          known: 0,
        };
      }
      if (run.isBold !== undefined) {
        open!.known += text.length;
        if (run.isBold) open!.bold += text.length;
      }
    }
  }
  close();
  return words;
}

/** How far from where a space should be to look for it, and how wide it must be, in heights of the text. */
const SPACE_REACH = 0.55;
const MIN_SPACE = 0.09;
const MAX_SPACE = 1.6;

/**
 * Moves the edges of words to the white between them. Where a word starts is worked out from the
 * usual widths of letters, or by whatever read a scan, and both can be a few letters off by the end of
 * a line. The page itself shows where one word ends and the next begins. `scale` is pixels to a point.
 */
export function fitToInk(words: readonly Word[], image: GrayImage, scale: number, ink = 140): void {
  for (let i = 0; i + 1 < words.length; i++) {
    const [left, right] = [words[i]!.box, words[i + 1]!.box];
    const height = Math.min(left.y1 - left.y0, right.y1 - right.y0);
    const isSameLine = Math.abs(left.y1 - right.y1) < height * SAME_BASELINE;
    if (!isSameLine || right.x0 < left.x0 || right.x0 - left.x1 > height * MAX_SPACE) continue;

    const from = Math.max(Math.round((left.x0 + 0.3) * scale), Math.round((left.x1 - height * SPACE_REACH) * scale));
    const to = Math.min(image.width - 1, Math.round((right.x1 - 0.3) * scale), Math.round((right.x0 + height * SPACE_REACH) * scale));
    const top = Math.max(0, Math.round(Math.max(left.y0, right.y0) * scale));
    const bottom = Math.min(image.height, Math.round(Math.min(left.y1, right.y1) * scale));
    const isBlank = (x: number) => {
      for (let y = top; y < bottom; y++) if (image.data[y * image.width + x]! < ink) return false;
      return true;
    };
    const middle = ((left.x1 + right.x0) / 2) * scale;
    let best: { start: number; end: number; worth: number } | null = null;
    for (let x = from; x <= to; x++) {
      if (!isBlank(x)) continue;
      const start = x;
      while (x <= to && isBlank(x)) x++;
      // The widest gap nearby is the space. Between two alike, the one nearer to where it should be.
      const worth = x - start - Math.abs((start + x) / 2 - middle) * 0.15;
      if (x - start >= MIN_SPACE * height * scale && (!best || worth > best.worth)) best = { start, end: x, worth };
    }
    if (!best) continue;
    left.x1 = best.start / scale;
    right.x0 = best.end / scale;
  }
}
