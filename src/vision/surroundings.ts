import type { BoardGrid } from './detectBoards';
import type { GrayImage } from './gray';

/** A small shape printed by a board, of the kind books use to say whose move it is. */
export interface PrintedMark {
  shape: 'triangle' | 'square' | 'circle';
  isFilled: boolean;
  /** Where its middle is, in squares from the board's top left corner. */
  x: number;
  y: number;
}

export interface Surroundings {
  marks: PrintedMark[];
  /** True if the letters and numbers on the board's edge put Black at the bottom. Null if there are none to read. */
  turned: boolean | null;
}

/** How far around a board to look, in squares. */
const REACH = 2.1;
/** A frame can stand this far from the squares, and is no mark. */
const FRAME = 0.06;
const MIN_SIZE = 0.09;
const MAX_SIZE = 1.15;
const MIN_PIXELS = 24;
/** How well a shape must cover an ideal one. */
const MIN_LIKENESS = 0.84;
const MIN_CIRCLE_LIKENESS = 0.9;
const FILLED = 0.82;
const HOLLOW = 0.68;

interface Blob {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Its own pixels, by index into the window. */
  pixels: number[];
}

interface Outline {
  /** Everything the outside cannot reach. */
  solid: Uint8Array;
  width: number;
  height: number;
  holes: number;
  /** Ink as a share of the whole shape, holes and all. */
  inked: number;
  area: number;
}

/** Finds what is printed around a board, and what it says about the position. */
export function readSurroundings(image: GrayImage, grid: BoardGrid): Surroundings {
  const square = (grid.x1 - grid.x0) / 8;
  const x0 = Math.max(0, Math.round(grid.x0 - REACH * square));
  const y0 = Math.max(0, Math.round(grid.y0 - REACH * square));
  const width = Math.min(image.width, Math.round(grid.x1 + REACH * square)) - x0;
  const height = Math.min(image.height, Math.round(grid.y1 + REACH * square)) - y0;
  if (width <= 0 || height <= 0) return { marks: [], turned: null };

  const counts = new Uint32Array(256);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) counts[image.data[(y0 + y) * image.width + x0 + x]!]!++;
  const levelAt = (share: number) => {
    let left = width * height * share;
    for (let level = 0; level < 256; level++) if ((left -= counts[level]!) <= 0) return level;
    return 255;
  };
  const paper = levelAt(0.8);
  const limit = paper - (paper - levelAt(0.01)) * 0.42;

  const mask = new Uint8Array(width * height);
  const inside = { x0: grid.x0 - x0 - FRAME * square, y0: grid.y0 - y0 - FRAME * square, x1: grid.x1 - x0 + FRAME * square, y1: grid.y1 - y0 + FRAME * square };
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (x > inside.x0 && x < inside.x1 && y > inside.y0 && y < inside.y1) continue;
      if (image.data[(y0 + y) * image.width + x0 + x]! < limit) mask[y * width + x] = 1;
    }
  }

  const blobs = findBlobs(mask, width, height, square);
  const place = (blob: Blob) => ({ x: ((blob.x0 + blob.x1) / 2 - (grid.x0 - x0)) / square, y: ((blob.y0 + blob.y1) / 2 - (grid.y0 - y0)) / square });
  const outlines = new Map(blobs.map((blob) => [blob, outlineOf(blob, width)]));
  const edges = findEdges(blobs, place);

  const marks: { blob: Blob; mark: PrintedMark }[] = [];
  for (const blob of blobs) {
    if (edges.has(blob)) continue;
    const found = nameShape(outlines.get(blob)!);
    if (found) marks.push({ blob, mark: { ...found, ...place(blob) } });
  }
  // A shape in a line of text is a letter or a sign of its own. Two marks may stand together: either side may move.
  const isMark = new Set(marks.map(({ blob }) => blob));
  const alone = marks.filter(({ blob }) => {
    const size = blob.y1 - blob.y0;
    return !blobs.some((other) => other !== blob && !isMark.has(other) && Math.min(other.y1, blob.y1) - Math.max(other.y0, blob.y0) > size * 0.3 && other.x0 < blob.x1 + size * 0.7 && other.x1 > blob.x0 - size * 0.7);
  });
  return { marks: alone.map(({ mark }) => mark), turned: readEdges(edges, outlines, place) };
}

function findBlobs(mask: Uint8Array, width: number, height: number, square: number): Blob[] {
  const blobs: Blob[] = [];
  const stack: number[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue;
    mask[start] = 2;
    stack.push(start);
    const blob: Blob = { x0: width, y0: height, x1: 0, y1: 0, pixels: [] };
    while (stack.length) {
      const index = stack.pop()!;
      const x = index % width;
      const y = (index - x) / width;
      blob.pixels.push(index);
      blob.x0 = Math.min(blob.x0, x);
      blob.x1 = Math.max(blob.x1, x + 1);
      blob.y0 = Math.min(blob.y0, y);
      blob.y1 = Math.max(blob.y1, y + 1);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || mask[ny * width + nx] !== 1) continue;
          mask[ny * width + nx] = 2;
          stack.push(ny * width + nx);
        }
      }
    }
    const [w, h] = [blob.x1 - blob.x0, blob.y1 - blob.y0];
    const isCut = blob.x0 === 0 || blob.y0 === 0 || blob.x1 === width || blob.y1 === height;
    if (!isCut && blob.pixels.length >= MIN_PIXELS && Math.max(w, h) >= MIN_SIZE * square && Math.max(w, h) <= MAX_SIZE * square) blobs.push(blob);
  }
  return blobs;
}

function outlineOf(blob: Blob, windowWidth: number): Outline {
  const width = blob.x1 - blob.x0;
  const height = blob.y1 - blob.y0;
  const ink = new Uint8Array(width * height);
  for (const index of blob.pixels) {
    const x = index % windowWidth;
    ink[((index - x) / windowWidth - blob.y0) * width + x - blob.x0] = 1;
  }
  // What can be reached from the edge without crossing ink is outside, and the rest of the gaps are holes.
  const region = new Uint8Array(width * height);
  const stack: number[] = [];
  const fill = (start: number, name: number) => {
    if (ink[start] || region[start]) return 0;
    region[start] = name;
    stack.push(start);
    let size = 0;
    while (stack.length) {
      const index = stack.pop()!;
      size++;
      const x = index % width;
      for (const next of [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, index - width, index + width]) {
        if (next < 0 || next >= ink.length || ink[next] || region[next]) continue;
        region[next] = name;
        stack.push(next);
      }
    }
    return size;
  };
  for (let x = 0; x < width; x++) {
    fill(x, 1);
    fill((height - 1) * width + x, 1);
  }
  for (let y = 0; y < height; y++) {
    fill(y * width, 1);
    fill(y * width + width - 1, 1);
  }
  let holes = 0;
  for (let i = 0; i < ink.length; i++) if (fill(i, 2) >= Math.max(3, ink.length * 0.012)) holes++;
  const solid = region.map((name) => (name === 1 ? 0 : 1));
  const area = solid.reduce((sum, value) => sum + value, 0);
  return { solid, width, height, holes, area, inked: blob.pixels.length / area };
}

const IDEALS: readonly { shape: PrintedMark['shape']; covers: (x: number, y: number) => boolean }[] = [
  { shape: 'square', covers: () => true },
  { shape: 'circle', covers: (x, y) => (x - 0.5) ** 2 + (y - 0.5) ** 2 <= 0.25 },
  { shape: 'triangle', covers: (x, y) => Math.abs(x - 0.5) <= y / 2 },
  { shape: 'triangle', covers: (x, y) => Math.abs(x - 0.5) <= (1 - y) / 2 },
  { shape: 'triangle', covers: (x, y) => Math.abs(y - 0.5) <= x / 2 },
  { shape: 'triangle', covers: (x, y) => Math.abs(y - 0.5) <= (1 - x) / 2 },
];

/** Tells a triangle, square or circle, filled or not, from letters and smudges. */
function nameShape({ solid, width, height, inked, area, holes }: Outline): Pick<PrintedMark, 'shape' | 'isFilled'> | null {
  if (width / height < 0.68 || width / height > 1.5 || Math.min(width, height) < 7) return null;
  // Between the two it is neither: a letter with thick strokes, or a blot.
  if (inked < FILLED && (inked > HOLLOW || holes !== 1)) return null;
  let best: { shape: PrintedMark['shape']; likeness: number } | null = null;
  for (const { shape, covers } of IDEALS) {
    let both = 0;
    let ideal = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (!covers((x + 0.5) / width, (y + 0.5) / height)) continue;
        ideal++;
        both += solid[y * width + x]!;
      }
    }
    const likeness = both / (ideal + area - both);
    if (!best || likeness > best.likeness) best = { shape, likeness };
  }
  if (!best || best.likeness < (best.shape === 'circle' ? MIN_CIRCLE_LIKENESS : MIN_LIKENESS)) return null;
  // A round letter fits a circle, but only a real one is as wide as it is high.
  if (best.shape === 'circle' && (width / height < 0.88 || width / height > 1.14)) return null;
  // `D` and `B` fill most of a square, but not its corners.
  if (best.shape === 'square') {
    const reach = Math.max(1, Math.round(Math.min(width, height) * 0.14));
    for (const [cx, cy] of [[0, 0], [width - reach, 0], [0, height - reach], [width - reach, height - reach]] as const) {
      let covered = 0;
      for (let y = 0; y < reach; y++) for (let x = 0; x < reach; x++) covered += solid[(cy + y) * width + cx + x]!;
      if (covered < reach * reach * 0.6) return null;
    } // prettier-ignore
  }
  return { shape: best.shape, isFilled: inked >= FILLED };
}

/** A line of text by a board has letters everywhere, and some of them happen to stand by the middle of a square. */
const MAX_BETWEEN = 2;

/** A board's edge has eight letters or numbers in a row, each by the middle of its square, and nothing between them. */
function findEdges(blobs: readonly Blob[], place: (blob: Blob) => { x: number; y: number }): Set<Blob> {
  const found = new Set<Blob>();
  for (const [along, across] of [
    ['x', 'y'],
    ['y', 'x'],
  ] as const) {
    for (const isFar of [false, true]) {
      const beside = blobs.flatMap((blob) => {
        const at = place(blob);
        const index = Math.round(at[along] - 0.5);
        const isOnEdge = isFar ? at[across] > 8 && at[across] < 9.4 : at[across] < 0 && at[across] > -1.4;
        return isOnEdge && at[along] > 0 && at[along] < 8 ? [{ blob, index, across: at[across], isMiddle: Math.abs(at[along] - 0.5 - index) < 0.24 }] : [];
      });
      // They stand in a line, at one distance from the board.
      for (const { across: line } of beside.filter(({ isMiddle }) => isMiddle)) {
        const all = beside.filter((other) => Math.abs(other.across - line) < 0.2);
        const row = all.filter(({ isMiddle }) => isMiddle);
        const squares = new Set(row.map(({ index }) => index)).size;
        if (squares < 6 || all.length > squares + MAX_BETWEEN) continue;
        for (const { blob } of row) found.add(blob);
        break;
      }
    }
  }
  return found;
}

/**
 * Tells which way a board is turned from its edge, without reading the characters: an 8 has two holes
 * and a 1 has none, and an `a` has one and an `h` none, whatever type they are set in.
 */
function readEdges(edges: ReadonlySet<Blob>, outlines: ReadonlyMap<Blob, Outline>, place: (blob: Blob) => { x: number; y: number }): boolean | null {
  let votes = 0;
  const compare = (first: Blob | undefined, last: Blob | undefined) => {
    if (!first || !last) return;
    const [a, b] = [outlines.get(first)!.holes, outlines.get(last)!.holes];
    if (a > b) votes--;
    else if (b > a) votes++;
  };
  const at = (test: (x: number, y: number) => boolean) => [...edges].find((blob) => test(place(blob).x, place(blob).y));
  for (const beside of [(x: number) => x < 0, (x: number) => x > 8]) compare(at((x, y) => beside(x) && y > 0 && y < 1), at((x, y) => beside(x) && y > 7 && y < 8));
  for (const over of [(y: number) => y < 0, (y: number) => y > 8]) compare(at((x, y) => over(y) && x > 0 && x < 1), at((x, y) => over(y) && x > 7 && x < 8));
  return votes === 0 ? null : votes > 0;
}
