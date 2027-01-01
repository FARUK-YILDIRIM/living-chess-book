import type { GrayImage, PixelBox } from './gray';

/**
 * Where a board's 64 squares are on a page, in pixels. Its frame is left out. A scan can be a little
 * crooked, so the box is turned about its middle by `angle`, in radians and clockwise.
 */
export interface BoardGrid extends PixelBox {
  angle: number;
}

const MIN_BOARD_FRACTION = 0.1;
const MAX_BOARD_FRACTION = 0.95;
/** Boards are looked for on a smaller copy of the page, and measured on the page itself. */
const SHRINK = 2;
/** How much darker than paper something must be to count, as a share of the page's whole range. */
const INK_SHARE = 0.07;
const MIN_INK_STEP = 14;
/** And how much more than the paper's own grain, which a blur of this radius first evens out. */
const GRAIN_STEPS = 3.2;
const GRAIN_WORTH_BLURRING = 2.5;
const GRAIN_BLUR = 2;
/** Paper is judged in blocks this wide, in pixels of the smaller copy, since light seldom falls evenly on a scan. */
const PAPER_BLOCK = 64;
/** Lines this close, in pixels of the smaller copy, are one shaded square. */
const CLOSE_RADIUS = 2;
/** A board with its frame and coordinates can be this much larger than its squares. */
const MAX_SURROUNDINGS = 1.32;
/** In a blurred scan its letters run into the line of text below, which makes it larger still. */
const MAX_ATTACHED = 1.9;
/**
 * Corners of squares, of the 256 there are, that must be as light or dark as a chessboard's. Pieces
 * cover some of them. Text and pictures agree with half, give or take a few.
 */
const MIN_AGREEING = 188;
const MIN_CONTRAST = 9;
const MAX_ANGLE = 0.06;

/** Sums of a picture's brightness, so that the mean of any box takes four lookups. */
class BoxMeans {
  private readonly sums: Float64Array;
  constructor(
    readonly width: number,
    readonly height: number,
    data: ArrayLike<number>,
  ) {
    const stride = width + 1;
    this.sums = new Float64Array(stride * (height + 1));
    for (let y = 0; y < height; y++) {
      let row = 0;
      for (let x = 0; x < width; x++) {
        row += data[y * width + x]!;
        this.sums[(y + 1) * stride + x + 1] = this.sums[y * stride + x + 1]! + row;
      }
    }
  }

  /** The mean of a square of side `2 * half` around a point, or of what of it is on the page. */
  around(cx: number, cy: number, half: number): number {
    const x0 = Math.max(0, Math.min(this.width - 1, Math.round(cx - half)));
    const y0 = Math.max(0, Math.min(this.height - 1, Math.round(cy - half)));
    const x1 = Math.min(this.width, Math.max(x0 + 1, Math.round(cx + half)));
    const y1 = Math.min(this.height, Math.max(y0 + 1, Math.round(cy + half)));
    const stride = this.width + 1;
    const total = this.sums[y1 * stride + x1]! - this.sums[y0 * stride + x1]! - this.sums[y1 * stride + x0]! + this.sums[y0 * stride + x0]!;
    return total / ((x1 - x0) * (y1 - y0));
  }
}

function shrink(image: GrayImage): GrayImage {
  const width = Math.floor(image.width / SHRINK);
  const height = Math.floor(image.height / SHRINK);
  const data = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let dy = 0; dy < SHRINK; dy++) for (let dx = 0; dx < SHRINK; dx++) sum += image.data[(y * SHRINK + dy) * image.width + x * SHRINK + dx]!;
      data[y * width + x] = sum / (SHRINK * SHRINK);
    }
  }
  return { width, height, data };
}

/** The brightness that a share of the page is darker than. */
function levelAt(image: GrayImage, share: number): number {
  const counts = new Uint32Array(256);
  for (const value of image.data) counts[value]!++;
  let left = image.data.length * share;
  for (let level = 0; level < 256; level++) {
    left -= counts[level]!;
    if (left <= 0) return level;
  }
  return 255;
}

/**
 * How bright the paper is around each block of a page: most of what is brightest there, next to its
 * neighbors, so that a block inside a dark square does not count as dark paper.
 */
function paperOf(image: GrayImage): { at: (x: number, y: number) => number } {
  const columns = Math.max(1, Math.ceil(image.width / PAPER_BLOCK));
  const rows = Math.max(1, Math.ceil(image.height / PAPER_BLOCK));
  const own = new Float64Array(columns * rows);
  const counts = new Uint32Array(256);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      counts.fill(0);
      let left = 0;
      for (let y = row * PAPER_BLOCK; y < Math.min(image.height, (row + 1) * PAPER_BLOCK); y++) {
        for (let x = column * PAPER_BLOCK; x < Math.min(image.width, (column + 1) * PAPER_BLOCK); x++) {
          counts[image.data[y * image.width + x]!]!++;
          left++;
        }
      }
      left *= 0.8;
      let level = 0;
      while (level < 255 && (left -= counts[level]!) > 0) level++;
      own[row * columns + column] = level;
    }
  }
  const around = own.map((_, i) => {
    const [row, column] = [Math.floor(i / columns), i % columns];
    const near: number[] = [];
    for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) for (let c = Math.max(0, column - 1); c <= Math.min(columns - 1, column + 1); c++) near.push(own[r * columns + c]!);
    near.sort((a, b) => a - b);
    return Math.max(own[i]!, near[Math.floor(near.length * 0.6)]!);
  });
  const block = (row: number, column: number) => around[Math.min(rows - 1, Math.max(0, row)) * columns + Math.min(columns - 1, Math.max(0, column))]!;
  return {
    at: (x, y) => {
      const [u, v] = [x / PAPER_BLOCK - 0.5, y / PAPER_BLOCK - 0.5];
      const [c, r] = [Math.floor(u), Math.floor(v)];
      const top = block(r, c) + (block(r, c + 1) - block(r, c)) * (u - c);
      const bottom = block(r + 1, c) + (block(r + 1, c + 1) - block(r + 1, c)) * (u - c);
      return top + (bottom - top) * (v - r);
    },
  };
}

/** How much the paper itself varies from one pixel to the next, by the middle of the differences between neighbors. */
function grainOf(image: GrayImage): number {
  const counts = new Uint32Array(256);
  let left = 0;
  for (let y = 0; y < image.height; y += 3) {
    for (let x = 2; x < image.width; x += 3) {
      counts[Math.abs(image.data[y * image.width + x]! - image.data[y * image.width + x - 2]!)]!++;
      left++;
    }
  }
  left /= 2;
  let level = 0;
  while (level < 255 && (left -= counts[level]!) > 0) level++;
  // Half of the differences between two such pixels are within this many times what one of them varies.
  return level / 0.954;
}

/** Grows what is marked by `radius` in both directions, or shrinks it when `to` is 0. */
function spread(mask: Uint8Array, width: number, height: number, radius: number, to: 0 | 1): Uint8Array {
  const across = new Uint8Array(mask.length).fill(1 - to);
  for (let y = 0; y < height; y++) {
    let last = -Infinity;
    for (let x = 0; x < width + radius; x++) {
      if (x < width && mask[y * width + x] === to) last = x;
      const at = x - radius;
      if (at >= 0 && last >= at - radius) across[y * width + at] = to;
    }
  }
  const result = new Uint8Array(mask.length).fill(1 - to);
  for (let x = 0; x < width; x++) {
    let last = -Infinity;
    for (let y = 0; y < height + radius; y++) {
      if (y < height && across[y * width + x] === to) last = y;
      const at = y - radius;
      if (at >= 0 && last >= at - radius) result[at * width + x] = to;
    }
  }
  return result;
}

/** The boxes around things on a page that touch each other, corners included. */
function connectedBoxes(mask: Uint8Array, width: number, height: number, minSize: number): PixelBox[] {
  const boxes: PixelBox[] = [];
  const stack: number[] = [];
  const left = mask.slice();
  for (let start = 0; start < left.length; start++) {
    if (!left[start]) continue;
    left[start] = 0;
    stack.push(start);
    const box = { x0: width, y0: height, x1: 0, y1: 0 };
    while (stack.length) {
      const index = stack.pop()!;
      const x = index % width;
      const y = (index - x) / width;
      if (x < box.x0) box.x0 = x;
      if (x >= box.x1) box.x1 = x + 1;
      if (y < box.y0) box.y0 = y;
      if (y >= box.y1) box.y1 = y + 1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const next = ny * width + nx;
          if (left[next]) {
            left[next] = 0;
            stack.push(next);
          }
        }
      }
    }
    if (box.x1 - box.x0 >= minSize && box.y1 - box.y0 >= minSize) boxes.push(box);
  }
  return boxes;
}

interface Fit {
  cx: number;
  cy: number;
  width: number;
  height: number;
  angle: number;
}

const levels = new Float64Array(64);
const allCorners = new Float64Array(256);
const sorted = new Float64Array(32);

const isDarkSquare = (index: number) => ((index >> 3) + (index & 7)) % 2 === 1;

/**
 * Reads how light the 64 squares are that a board at a place would have, into `levels`. Each is judged by its
 * corners, which a piece seldom reaches, and by the middle two of the four, so that one covered corner does
 * not matter.
 */
function readLevels(means: BoxMeans, fit: Fit, reach: number): void {
  const cos = Math.cos(fit.angle);
  const sin = Math.sin(fit.angle);
  const half = (Math.min(fit.width, fit.height) / 8) * (0.46 - reach);
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      let corner = (row * 8 + col) * 4;
      let sum = 0;
      let low = Infinity;
      let high = -Infinity;
      for (let v = -1; v <= 1; v += 2) {
        for (let h = -1; h <= 1; h += 2) {
          const x = ((col + 0.5 + h * reach) / 8 - 0.5) * fit.width;
          const y = ((row + 0.5 + v * reach) / 8 - 0.5) * fit.height;
          const level = means.around(fit.cx + x * cos - y * sin, fit.cy + x * sin + y * cos, half);
          allCorners[corner++] = level;
          sum += level;
          if (level < low) low = level;
          if (level > high) high = level;
        }
      }
      levels[row * 8 + col] = (sum - low - high) / 2;
    }
  }
}

/** The level that a third of the 32 squares of one color are above. Pieces and a frame darken many of them, but never so many. */
function levelOf(isDark: 0 | 1): number {
  for (let i = 0; i < 32; i++) {
    const row = i >> 2;
    sorted[i] = levels[row * 8 + (i & 3) * 2 + ((row & 1) ^ isDark)]!;
  }
  sorted.sort();
  return (sorted[20]! + sorted[21]!) / 2;
}

interface Likeness {
  /** How much lighter the light squares are, less how much squares of one color differ. */
  score: number;
  contrast: number;
  /** How many of the squares' corners are on the right side of the middle between light and dark. */
  agreeing: number;
}

/**
 * How like a chessboard the page looks at a place. What light and dark are is told from the squares that nothing
 * stands on, since a faint print is hardly darker than paper, and pieces are far darker than both.
 */
function likeness(means: BoxMeans, fit: Fit): Likeness {
  readLevels(means, fit, WIDE);
  const light = levelOf(0);
  const dark = levelOf(1);
  const contrast = light - dark;
  if (contrast <= 0) return { score: contrast, contrast, agreeing: 0 };
  const middle = (light + dark) / 2;
  let apart = 0;
  let agreeing = 0;
  for (let i = 0; i < 64; i++) {
    const isDark = isDarkSquare(i);
    // A black piece is no worse than a square of the wrong color, however faint the squares are.
    apart += Math.min(contrast, Math.abs(levels[i]! - (isDark ? dark : light)));
    for (let c = i * 4; c < i * 4 + 4; c++) if (isDark ? allCorners[c]! < middle : allCorners[c]! > middle) agreeing++;
  }
  return { score: contrast - apart / 64, contrast, agreeing };
}

/** How exactly a board lies at a place. Unlike its likeness, this falls with every square that is not quite met. */
function closeness(means: BoxMeans, fit: Fit, reach: number): number {
  readLevels(means, fit, reach);
  let light = 0;
  let dark = 0;
  for (let i = 0; i < 64; i++) {
    if (isDarkSquare(i)) dark += levels[i]! / 32;
    else light += levels[i]! / 32;
  }
  if (light <= dark) return light - dark;
  let apart = 0;
  for (let i = 0; i < 64; i++) apart += Math.abs(levels[i]! - (isDarkSquare(i) ? dark : light));
  return light - dark - apart / 64;
}

const WIDE = 0.3;
const NEAR_EDGE = 0.39;

/** Steps from one place and size to the next, in squares, and the longest that still do not step over a board. */
const FINE = { place: 0.2, size: 0.982 };
const COARSE = { place: 0.34, size: 0.965 };

/** The best place for a board in a box, tried at steps small enough not to step over it. */
function search(box: PixelBox, largest: number, smallest: number, worth: (fit: Fit) => number, steps = FINE): Fit | null {
  let best: Fit | null = null;
  let bestScore = 0;
  for (let size = largest; size >= smallest; size *= steps.size) {
    const step = Math.max(1, (size / 8) * steps.place);
    const slackX = Math.max(0, box.x1 - box.x0 - size);
    const slackY = Math.max(0, box.y1 - box.y0 - size);
    for (let dy = 0; dy <= slackY + step / 2; dy += step) {
      for (let dx = 0; dx <= slackX + step / 2; dx += step) {
        const fit = { cx: box.x0 + Math.min(dx, slackX) + size / 2, cy: box.y0 + Math.min(dy, slackY) + size / 2, width: size, height: size, angle: 0 };
        const score = worth(fit);
        if (score > bestScore) {
          bestScore = score;
          best = fit;
        }
      }
    }
  }
  return best;
}

const PARTS = ['cx', 'cy', 'width', 'height', 'angle'] as const;

/** Moves, stretches and turns a fit for as long as that makes it better. */
function refine(from: Fit, worth: (fit: Fit) => number): Fit {
  let fit = from;
  let score = worth(fit);
  const square = from.width / 8;
  const steps: Record<(typeof PARTS)[number], number> = { cx: square * 0.12, cy: square * 0.12, width: square * 0.2, height: square * 0.2, angle: 0.008 };
  while (steps.cx > 0.2) {
    let hasMoved = false;
    for (const part of PARTS) {
      for (const sign of [1, -1]) {
        const tried = { ...fit, [part]: fit[part] + sign * steps[part] };
        if (Math.abs(tried.angle) > MAX_ANGLE) continue;
        const found = worth(tried);
        if (found > score + 0.01) {
          fit = tried;
          score = found;
          hasMoved = true;
          break;
        }
      }
    }
    if (!hasMoved) for (const part of PARTS) steps[part] /= 2;
  }
  return fit;
}

/** Where a board still looks much like one: moved by a square both ways, or by two one way. */
const BESIDE = [[1, 1], [1, -1], [-1, 1], [-1, -1], [2, 0], [-2, 0], [0, 2], [0, -2]] as const; // prettier-ignore
/** Off by a row, a board loses about sixteen corners. A few more or less are chance. */
const MIN_BETTER = 6;

/**
 * Goes over from a place that only looks like a board to the board beside it. Only its edge tells them apart, so
 * this goes by how many squares are as they should be: a row of pieces makes a board look worse than bare paper does.
 */
function notBeside(means: BoxMeans, from: Fit, worth: (fit: Fit) => number): Fit {
  let fit = from;
  for (let moves = 0; moves < 8; moves++) {
    const { width, height } = fit;
    const places = BESIDE.map(([right, down]) => ({ ...fit, cx: fit.cx + (right * width) / 8, cy: fit.cy + (down * height) / 8 }));
    const [best] = places.map((place) => ({ place, agreeing: likeness(means, place).agreeing })).sort((a, b) => b.agreeing - a.agreeing);
    if (best!.agreeing < likeness(means, fit).agreeing + MIN_BETTER) break;
    fit = refine(best!.place, worth);
  }
  return fit;
}

/**
 * Settles a fit in the middle of the places that look equally good. The corners that are looked at
 * stop short of the edges of their squares, so a fit can sit a few pixels to one side unnoticed.
 */
function center(means: BoxMeans, from: Fit): Fit {
  const fit = { ...from };
  const limit = closeness(means, fit, NEAR_EDGE) * 0.96;
  const step = Math.max(0.5, from.width / 8 / 60);
  for (const part of ['angle', 'cx', 'cy', 'width', 'height', 'angle', 'cx', 'cy'] as const) {
    // An angle is told by how far it moves the edge of the board.
    const unit = part === 'angle' ? 2 / from.width : 1;
    const reachOf = (sign: number) => {
      let moved = 0;
      while (moved < (from.width / 16) * unit && closeness(means, { ...fit, [part]: fit[part] + sign * (moved + step * unit) }, NEAR_EDGE) >= limit) moved += step * unit;
      return moved;
    };
    fit[part] += (reachOf(1) - reachOf(-1)) / 2;
  }
  return fit;
}

/** The part of a page around a box, to measure a board in without summing up the whole page. */
function cutOut(image: GrayImage, box: PixelBox): { means: BoxMeans; x: number; y: number } {
  const x = Math.max(0, Math.floor(box.x0));
  const y = Math.max(0, Math.floor(box.y0));
  const width = Math.min(image.width, Math.ceil(box.x1)) - x;
  const height = Math.min(image.height, Math.ceil(box.y1)) - y;
  const data = new Uint8ClampedArray(width * height);
  for (let row = 0; row < height; row++) data.set(image.data.subarray((y + row) * image.width + x, (y + row) * image.width + x + width), row * width);
  return { means: new BoxMeans(width, height, data), x, y };
}

/** Square windows along something longer than a board, such as two boards joined by a line. */
function windowsOf(box: PixelBox, maxSize: number): PixelBox[] {
  const width = box.x1 - box.x0;
  const height = box.y1 - box.y0;
  if (Math.max(width, height) <= Math.min(width, height) * MAX_SURROUNDINGS) return width <= maxSize && height <= maxSize ? [box] : [];
  const side = Math.min(width, height);
  if (side > maxSize) return [];
  const windows: PixelBox[] = [];
  const length = Math.max(width, height) - side;
  const count = Math.max(1, Math.ceil(length / (side * 0.12)));
  for (let i = 0; i <= count; i++) {
    const offset = (length * i) / count;
    windows.push(
      width > height ? { x0: box.x0 + offset, y0: box.y0, x1: box.x0 + offset + side, y1: box.y1 } : { x0: box.x0, y0: box.y0 + offset, x1: box.x1, y1: box.y0 + offset + side },
    );
  }
  return windows;
}

function overlap(a: PixelBox, b: PixelBox): number {
  const width = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const height = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  if (width <= 0 || height <= 0) return 0;
  return (width * height) / Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0));
}

/**
 * Finds printed chess diagrams on a rendered page by what every one of them has: eight by eight
 * squares, light and dark in turn. It needs no frame, no knowledge of how the PDF stores its
 * pictures, and no straight scan.
 */
export function detectBoards(image: GrayImage): BoardGrid[] {
  const small = shrink(image);
  const range = levelAt(small, 0.75) - levelAt(small, 0.005);
  const smallMeans = new BoxMeans(small.width, small.height, small.data);
  const grain = grainOf(small);
  const isGrainy = grain > GRAIN_WORTH_BLURRING;
  const step = Math.max(MIN_INK_STEP, range * INK_SHARE, (grain * GRAIN_STEPS) / (isGrainy ? GRAIN_BLUR * 2 : 1));
  const paper = paperOf(small);
  const mask = new Uint8Array(small.data.length);
  for (let y = 0, i = 0; y < small.height; y++) {
    for (let x = 0; x < small.width; x++, i++) {
      const level = isGrainy ? smallMeans.around(x + 0.5, y + 0.5, GRAIN_BLUR) : small.data[i]!;
      mask[i] = level < paper.at(x, y) - step ? 1 : 0;
    }
  }

  const shortSide = Math.min(small.width, small.height);
  const minSize = shortSide * MIN_BOARD_FRACTION;
  const maxSize = shortSide * MAX_BOARD_FRACTION;
  const closed = spread(spread(mask, small.width, small.height, CLOSE_RADIUS, 1), small.width, small.height, CLOSE_RADIUS, 0);

  const found: { grid: BoardGrid; score: number }[] = [];
  for (const thing of connectedBoxes(closed, small.width, small.height, minSize)) {
    const windows = windowsOf(thing, maxSize);
    for (const window of windows) {
      const long = Math.max(window.x1 - window.x0, window.y1 - window.y0);
      const short = Math.min(window.x1 - window.x0, window.y1 - window.y0);
      const exact = (fit: Fit) => closeness(smallMeans, fit, WIDE);
      const firm = (fit: Fit) => likeness(smallMeans, fit).score;
      // The steps of a search end up beside a board as often as on it, so a place that will not do is put right first.
      const likely = (fit: Fit | null, worth: (fit: Fit) => number) => {
        const isLikely = (tried: Fit) => likeness(smallMeans, tried).agreeing >= MIN_AGREEING - 20;
        if (!fit || isLikely(fit)) return fit;
        const better = refine(fit, worth);
        return isLikely(better) ? better : null;
      };
      const [largest, smallest] = [Math.min(short * 1.01, long), long / MAX_SURROUNDINGS];
      let rough = likely(search(window, largest, smallest, exact), exact) ?? likely(search(window, largest, smallest, firm), firm);
      // Text that hangs on below makes a board's box wider or higher. A long box is gone through in windows already.
      if (!rough && windows.length === 1) rough = likely(search(window, Math.min(short, smallest), Math.max(minSize, long / MAX_ATTACHED), firm, COARSE), firm);
      if (!rough) continue;
      const margin = rough.width * 0.3;
      const part = cutOut(image, {
        x0: (rough.cx - rough.width / 2 - margin) * SHRINK,
        y0: (rough.cy - rough.height / 2 - margin) * SHRINK,
        x1: (rough.cx + rough.width / 2 + margin) * SHRINK,
        y1: (rough.cy + rough.height / 2 + margin) * SHRINK,
      });
      const start = { cx: rough.cx * SHRINK - part.x, cy: rough.cy * SHRINK - part.y, width: rough.width * SHRINK, height: rough.height * SHRINK, angle: 0 };
      const isBoard = (fit: Fit) => {
        const { agreeing, contrast } = likeness(part.means, fit);
        return agreeing >= MIN_AGREEING && contrast >= MIN_CONTRAST && Math.abs(fit.width / fit.height - 1) <= 0.12;
      };
      const wide = (tried: Fit) => closeness(part.means, tried, WIDE);
      let fit = center(part.means, refine(notBeside(part.means, refine(start, wide), wide), (tried) => closeness(part.means, tried, NEAR_EDGE)));
      // On a faint print the pieces can pull a board out of its place.
      const faint = (tried: Fit) => likeness(part.means, tried).score;
      if (!isBoard(fit)) fit = notBeside(part.means, refine(start, faint), faint);
      if (!isBoard(fit)) continue;
      const score = wide(fit);
      const cx = fit.cx + part.x;
      const cy = fit.cy + part.y;
      found.push({ grid: { x0: cx - fit.width / 2, y0: cy - fit.height / 2, x1: cx + fit.width / 2, y1: cy + fit.height / 2, angle: fit.angle }, score });
    }
  }

  const boards: BoardGrid[] = [];
  for (const { grid } of found.sort((a, b) => b.score - a.score)) if (!boards.some((other) => overlap(grid, other) > 0.2)) boards.push(grid);
  // Of two boards side by side one is always a hair higher, and which one it is changes with how the page is drawn.
  const rows: BoardGrid[][] = [];
  for (const board of boards.sort((a, b) => a.y0 - b.y0)) {
    const row = rows.at(-1);
    if (row && board.y0 - row[0]!.y0 < (row[0]!.y1 - row[0]!.y0) / 4) row.push(board);
    else rows.push([board]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x0 - b.x0));
}
