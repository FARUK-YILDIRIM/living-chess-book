import { isStructure } from '../vision/placement';
import type { BookOverlay } from './types';

/** A file's name as a reader would write the title: `My_Chess_Book` and `my-first-chess-book` have lost their spaces. */
export function titleFromFile(name: string): string {
  const spaced = name.replace(/_+/g, ' ');
  const isHyphened = !/\s/.test(spaced.trim()) && (spaced.match(/[^\s-]-(?=[^\s-])/g) ?? []).length >= 2;
  return (isHyphened ? spaced.replace(/-+/g, ' ') : spaced).replace(/\s+/g, ' ').trim() || name;
}

/** How many colors there are for the covers the app draws. */
export const CLOTHS = 6;

/** Which color a book's drawn cover has. It is the same each time, and has nothing to do with its place on the shelf. */
export function clothOf(hash: string): number {
  let sum = 0;
  for (let i = 0; i < hash.length; i++) sum = (sum * 31 + hash.charCodeAt(i)) >>> 0;
  return sum % CLOTHS;
}

/** Paper is at least this bright, varies this much, and has no more color than this. */
const MIN_PAPER = 175;
const PAPER_SPREAD = 22;
const MAX_COLOR = 42;

/**
 * How much of a page is bare paper, from 0 to 1: a lot for a page of words, and little for a cover with a
 * picture. `pixels` has red, green, blue and opacity in turn. Old paper is yellow, so it is the most common
 * brightness that counts as paper.
 */
export function shareOfPaper(pixels: Uint8ClampedArray): number {
  const levels = new Uint32Array(256);
  const count = pixels.length / 4;
  const lightOf = (at: number) => Math.round((pixels[at]! + pixels[at + 1]! + pixels[at + 2]!) / 3);
  const colorOf = (at: number) => Math.max(pixels[at]!, pixels[at + 1]!, pixels[at + 2]!) - Math.min(pixels[at]!, pixels[at + 1]!, pixels[at + 2]!);
  for (let at = 0; at < pixels.length; at += 4) if (colorOf(at) <= MAX_COLOR) levels[lightOf(at)]!++;
  let paper = MIN_PAPER;
  for (let level = MIN_PAPER; level < 256; level++) if (levels[level]! > levels[paper]!) paper = level;
  let bare = 0;
  for (let level = Math.max(0, paper - PAPER_SPREAD); level <= Math.min(255, paper + PAPER_SPREAD); level++) bare += levels[level]!;
  return bare / Math.max(1, count);
}

/** A diagram with fewer pieces than this says little about a book. */
const MIN_PIECES_ON_COVER = 8;

/** The position for a cover the app draws: the book's first good diagram with something on it, or its first good one. */
export function coverPositionOf(overlay: BookOverlay): string | null {
  // How sure a reading is was reckoned otherwise by earlier versions, but what they were unsure of is on the list to check.
  const doubtful = new Set(overlay.review.map(({ targetId }) => targetId));
  const good = overlay.diagrams.filter(({ id, issues, placement }) => issues.length === 0 && !doubtful.has(id) && !isStructure(placement));
  const full = good.find(({ placement }) => placement.replace(/[^a-z]/gi, '').length >= MIN_PIECES_ON_COVER);
  return (full ?? good[0])?.placement ?? null;
}

const DAY = 24 * 60 * 60 * 1000;

/** Whole days from one time to another by the calendar, so that late yesterday is one day ago. */
export function daysBetween(from: number, to: number): number {
  const noon = (time: number) => new Date(time).setHours(12, 0, 0, 0);
  return Math.round((noon(to) - noon(from)) / DAY);
}
