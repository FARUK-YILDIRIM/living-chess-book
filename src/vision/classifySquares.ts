import type { GrayImage, PixelBox } from './gray';
import { EMPTY, LABELS, readTile, TILE } from './pieceNet';

/** A small picture of one square: 0 for ink, 255 for paper. */
export type Tile = Uint8ClampedArray;
export type BoardTiles = Tile[];

export interface BoardResult {
  labels: string[];
  /** How sure the least certain square is, from 0 to 1. */
  confidence: number;
  /** How sure each square is, a8 first. */
  sureness: number[];
}

/** One printed piece shape found in a book, with the app's guess at what it is. */
export interface PieceCluster {
  id: number;
  template: Tile;
  count: number;
  /** The app's guess, which the reader can correct on the calibration screen. */
  label: string;
  /** Set once the reader has named it, so that nothing the app works out changes it back. */
  isFixed?: boolean;
}

export interface Calibration {
  clusters: PieceCluster[];
  /** For every square of every board, in order: the shape printed there, or -1. */
  shapes: Int16Array;
  /** For every square, the logarithm of how likely each label is by its picture alone. */
  evidence: Float32Array;
}

const KINDS = LABELS.length;
const BLANK = 0;
const [WHITE_PAWN, WHITE_KING, BLACK_PAWN, BLACK_KING] = ['P', 'K', 'p', 'k'].map((label) => LABELS.indexOf(label)) as [number, number, number, number];
/** Knights, bishops, rooks and queens, with how many of each a side starts with. */
const OFFICERS = [
  [2, 3, 4, 5].map((kind, i) => [kind, [2, 2, 2, 1][i]!] as const),
  [8, 9, 10, 11].map((kind, i) => [kind, [2, 2, 2, 1][i]!] as const),
];

/** No picture is trusted beyond this, since a strange design can mislead the network completely. */
const FLOOR = -7;
/** A square this like an empty one holds nothing. Differences are of brightness from 0 to 1, squared. */
const BLANK_DIFFERENCE = 0.0022;
/** Squares this alike are the same print, and need reading only once. */
const TWIN_DIFFERENCE = 0.0006;
const MAX_TWINS = 500;
/** The same shape printed twice differs by about this many times what its nearest likeness does. */
const SHAPE_SPREAD = 3;
const MIN_SHAPE_DIFFERENCE = 0.004;
const MAX_SHAPE_DIFFERENCE = 0.026;
/** A lesson on pawns or bishops may have no kings. One is only looked for among pieces that could be it. */
const MAX_KING_COST = 5;
/** Where either of two pieces could be the king, the one nearer to an edge is likelier, by this for each rank. */
const KING_RANK_COST = 0.5;
/** How much the rest of a book's squares say about one, next to its own picture. */
const MAX_SHAPE_WEIGHT = 3;
/** A square this much likelier to be something else than its shape's name does not look like the rest of them. */
const ODD_ONE_OUT = 2;
/** How much the rest of a shape's squares say about whether there is a piece at all, which each square shows best itself. */
const OCCUPIED_WEIGHT = 0.15;
/** The share of a shape's squares the network must name alike before the odd ones among them count for themselves. */
const KNOWN_DESIGN = [0.5, 0.7] as const;
const MIN_SHOWN = 2;
const THUMB = TILE / 2;

const isDarkSquare = (index: number) => ((index >> 3) + (index & 7)) % 2 === 1;
const isBackRank = (index: number) => index < 8 || index >= 56;

/** Cuts a board into 64 small pictures, a8 first, turning a crooked one straight. */
export function sliceBoard(image: GrayImage, grid: PixelBox & { angle?: number }): BoardTiles {
  const width = grid.x1 - grid.x0;
  const height = grid.y1 - grid.y0;
  const cx = (grid.x0 + grid.x1) / 2;
  const cy = (grid.y0 + grid.y1) / 2;
  const cos = Math.cos(grid.angle ?? 0);
  const sin = Math.sin(grid.angle ?? 0);
  // Enough looks at the page for each small pixel to miss nothing in between.
  const looks = Math.max(1, Math.min(5, Math.ceil(width / 8 / TILE)));
  const across = new Float64Array(8 * TILE * looks);
  for (let i = 0; i < across.length; i++) across[i] = (i + 0.5) / across.length - 0.5;

  const tiles: BoardTiles = Array.from({ length: 64 }, () => new Uint8ClampedArray(TILE * TILE));
  for (let y = 0; y < 8 * TILE; y++) {
    for (let x = 0; x < 8 * TILE; x++) {
      let sum = 0;
      for (let v = 0; v < looks; v++) {
        const down = across[y * looks + v]! * height;
        for (let h = 0; h < looks; h++) {
          const along = across[x * looks + h]! * width;
          const px = Math.min(image.width - 1, Math.max(0, Math.floor(cx + along * cos - down * sin)));
          const py = Math.min(image.height - 1, Math.max(0, Math.floor(cy + along * sin + down * cos)));
          sum += image.data[py * image.width + px]!;
        }
      }
      tiles[Math.floor(y / TILE) * 8 + Math.floor(x / TILE)]![(y % TILE) * TILE + (x % TILE)] = sum / (looks * looks);
    }
  }
  return tiles;
}

/** Stretches a board's brightness so that its paper is 1 and its ink 0, however faint the scan. */
function normalize(board: BoardTiles): Float32Array[] {
  const counts = new Uint32Array(256);
  for (const tile of board) for (const value of tile) counts[value]!++;
  const levelAt = (share: number) => {
    let left = 64 * TILE * TILE * share;
    for (let level = 0; level < 256; level++) {
      left -= counts[level]!;
      if (left <= 0) return level;
    }
    return 255;
  };
  const ink = levelAt(0.015);
  const range = Math.max(levelAt(0.97) - ink, 38);
  return board.map((tile) => Float32Array.from(tile, (value) => Math.min(1, Math.max(0, (value - ink) / range))));
}

/** How an empty square of one color looks: what most squares show at each point. */
function blankSquare(boards: readonly Float32Array[][], dark: boolean): Float32Array {
  const step = Math.max(1, Math.floor((boards.length * 32) / 1500));
  const counts = new Uint16Array(TILE * TILE * 32);
  let seen = 0;
  let index = 0;
  for (const board of boards) {
    for (let square = 0; square < 64; square++) {
      if (isDarkSquare(square) !== dark || index++ % step) continue;
      seen++;
      const tile = board[square]!;
      for (let i = 0; i < tile.length; i++) counts[i * 32 + Math.min(31, Math.floor(tile[i]! * 32))]!++;
    }
  }
  const blank = new Float32Array(TILE * TILE).fill(1);
  if (!seen) return blank;
  for (let i = 0; i < blank.length; i++) {
    let left = seen / 2;
    let level = 0;
    while (level < 31 && (left -= counts[i * 32 + level]!) > 0) level++;
    blank[i] = (level + 0.5) / 32;
  }
  return blank;
}

/** A square at half its size, for quick comparing. */
function thumbOf(tile: Float32Array): Float32Array {
  const thumb = new Float32Array(THUMB * THUMB);
  for (let y = 0; y < THUMB; y++) {
    for (let x = 0; x < THUMB; x++) {
      const at = y * 2 * TILE + x * 2;
      thumb[y * THUMB + x] = (tile[at]! + tile[at + 1]! + tile[at + TILE]! + tile[at + TILE + 1]!) / 4;
    }
  }
  return thumb;
}

function difference(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += (a[i]! - b[i]!) ** 2;
  return sum / a.length;
}

/** The difference at the best of nine small shifts, as a print can sit a little to one side. */
function nearestDifference(a: Float32Array, b: Float32Array, limit: number): number {
  let best = Infinity;
  const count = (THUMB - 2) ** 2;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      let sum = 0;
      const stop = Math.min(best, limit) * count;
      for (let y = 1; y < THUMB - 1 && sum < stop; y++) {
        for (let x = 1; x < THUMB - 1; x++) sum += (a[y * THUMB + x]! - b[(y + dy) * THUMB + x + dx]!) ** 2;
      }
      best = Math.min(best, sum / count);
    }
  }
  return best;
}

interface Shape {
  /** Where it is printed: 64 times the board, plus the square. */
  places: number[];
  thumb: Float32Array;
  /** The network's view of all of them, added up. */
  votes: Float64Array;
}

/** Groups the squares of one color by the shape printed on them. */
function groupShapes(places: readonly number[], thumbs: ReadonlyMap<number, Float32Array>, evidence: Float32Array): Shape[] {
  if (!places.length) return [];
  // A clean print repeats a shape exactly, and a worn scan never does, so the book itself sets how alike is alike.
  const sample = places.filter((_, i) => i % Math.max(1, Math.floor(places.length / 240)) === 0);
  const nearest = sample.map((place) => Math.min(...sample.map((other) => (other === place ? Infinity : nearestDifference(thumbs.get(place)!, thumbs.get(other)!, 0.1)))));
  nearest.sort((a, b) => a - b);
  const usual = nearest[Math.floor(nearest.length / 2)] ?? 0;
  const limit = Math.min(MAX_SHAPE_DIFFERENCE, Math.max(MIN_SHAPE_DIFFERENCE, (Number.isFinite(usual) ? usual : 0) * SHAPE_SPREAD));

  const shapes: Shape[] = [];
  const join = (shape: Shape, thumb: Float32Array, count: number) => {
    const total = Math.min(shape.places.length, 60);
    for (let i = 0; i < thumb.length; i++) shape.thumb[i] = (shape.thumb[i]! * total + thumb[i]! * count) / (total + count);
  };
  for (const place of places) {
    const thumb = thumbs.get(place)!;
    let closest: Shape | null = null;
    let distance = limit;
    for (const shape of shapes) {
      const found = nearestDifference(shape.thumb, thumb, distance);
      if (found < distance) {
        distance = found;
        closest = shape;
      }
    }
    if (closest) join(closest, thumb, 1);
    else shapes.push((closest = { places: [], thumb: thumb.slice(), votes: new Float64Array(KINDS) }));
    closest.places.push(place);
  }

  // Averages are cleaner than single prints, so groups that began apart can turn out to be one.
  shapes.sort((a, b) => b.places.length - a.places.length);
  const merged: Shape[] = [];
  for (const shape of shapes) {
    const twin = merged.find((other) => nearestDifference(other.thumb, shape.thumb, limit * 0.5) < limit * 0.5);
    if (twin) {
      join(twin, shape.thumb, shape.places.length);
      twin.places.push(...shape.places);
    } else merged.push(shape);
  }
  for (const shape of merged) for (const place of shape.places) for (let kind = 0; kind < KINDS; kind++) shape.votes[kind]! += Math.max(FLOOR, evidence[place * KINDS + kind]!);
  return merged;
}

/** A third rook or a second queen means a promotion, which few diagrams show. */
const SURPLUS_COST = 2.5;

/** How far a position is from one that can occur, by its counts of each kind. */
function strangeness(counts: Int16Array, at: number, backRankPawns: number): number {
  let cost = backRankPawns * 5;
  for (const [king, pawn, officers] of [
    [WHITE_KING, WHITE_PAWN, OFFICERS[0]!],
    [BLACK_KING, BLACK_PAWN, OFFICERS[1]!],
  ] as const) {
    cost += Math.abs(counts[at + king]! - 1) * 4;
    const pawns = counts[at + pawn]!;
    let total = pawns + counts[at + king]!;
    let promoted = 0;
    for (const [kind, usual] of officers) {
      total += counts[at + kind]!;
      promoted += Math.max(0, counts[at + kind]! - usual);
    }
    cost += Math.max(0, pawns - 8) * 3 + Math.max(0, promoted - Math.max(0, 8 - pawns)) * 3 + promoted * SURPLUS_COST + Math.max(0, total - 16) * 3;
  }
  return cost;
}

/**
 * Names every shape of a book at once. The network's view of a design it never saw can be wrong in
 * the same way each time, but a wrong name then breaks the rules of chess on board after board: two
 * kings, pawns on the last rank. The names that fit both best win.
 */
function nameShapes(shapes: readonly Shape[], boardCount: number, fixed: ReadonlyMap<number, number>): number[] {
  const names = shapes.map((shape, i) => fixed.get(i) ?? shape.votes.indexOf(Math.max(...shape.votes)));
  const counts = new Int16Array(boardCount * KINDS);
  const edgePawns = new Int16Array(boardCount);
  const uses = shapes.map((shape) => {
    const perBoard = new Map<number, { count: number; edge: number }>();
    for (const place of shape.places) {
      const use = perBoard.get(place >> 6) ?? { count: 0, edge: 0 };
      use.count++;
      if (isBackRank(place & 63)) use.edge++;
      perBoard.set(place >> 6, use);
    }
    return perBoard;
  });
  const isPawn = (kind: number) => kind === WHITE_PAWN || kind === BLACK_PAWN;
  const put = (shape: number, kind: number, sign: 1 | -1) => {
    for (const [board, use] of uses[shape]!) {
      counts[board * KINDS + kind]! += sign * use.count;
      if (isPawn(kind)) edgePawns[board]! += sign * use.edge;
    }
  };
  names.forEach((kind, shape) => put(shape, kind, 1));
  const costOf = (boards: Iterable<number>) => {
    let cost = 0;
    for (const board of boards) cost += strangeness(counts, board * KINDS, edgePawns[board]!);
    return cost;
  };

  /** Renames some shapes if that is better all told. */
  const attempt = (changes: readonly (readonly [number, number])[]): boolean => {
    const real = changes.filter(([shape, kind]) => names[shape] !== kind && !fixed.has(shape));
    if (!real.length) return false;
    const boards = new Set(real.flatMap(([shape]) => [...uses[shape]!.keys()]));
    const before = costOf(boards);
    let gain = 0;
    for (const [shape, kind] of real) {
      gain += shapes[shape]!.votes[kind]! - shapes[shape]!.votes[names[shape]!]!;
      put(shape, names[shape]!, -1);
      put(shape, kind, 1);
    }
    gain += before - costOf(boards);
    if (gain > 1e-6) {
      for (const [shape, kind] of real) names[shape] = kind;
      return true;
    }
    for (const [shape, kind] of real) {
      put(shape, kind, -1);
      put(shape, names[shape]!, 1);
    }
    return false;
  };

  for (let round = 0; round < 6; round++) {
    let hasChanged = false;
    for (let shape = 0; shape < shapes.length; shape++) for (let kind = 0; kind < KINDS; kind++) hasChanged = attempt([[shape, kind]]) || hasChanged;
    // Two kinds that were taken for each other can only be put right together.
    for (let a = 1; a < KINDS; a++) {
      for (let b = a + 1; b < KINDS; b++) {
        hasChanged = attempt(names.flatMap((kind, shape): [number, number][] => (kind === a ? [[shape, b]] : kind === b ? [[shape, a]] : []))) || hasChanged;
      }
    }
    if (!hasChanged) break;
  }
  return names;
}

/** Each kind of piece in white and in black. */
const COLOR_PAIRS = [1, 2, 3, 4, 5, 6].map((white) => [white, white + 6] as const);
/** Two groups of one kind of piece are its two colors when they are this far apart in brightness, alone and next to how much each varies. */
const MIN_TONE_GAP = 0.05;
const MIN_TONE_SEPARATION = 4;
const MIN_TONES = 6;
/** How far the tone of a piece can outweigh what the network makes of its color. */
const TONE_WEIGHT = 8;
const OWN_COLOR_WEIGHT = 3;
/** The network is sure of a color from this difference on. A group with this share of sure whites and as many sure blacks is no color. */
const SURE_COLOR = 4;
const MIXED_SHARE = 0.12;
/** Where the network and the tones agree on this share, it knows the design, and single squares are best left to it. */
const AGREED_SHARE = 0.88;

/** How bright the middle of a square is, where any piece has its body and little of the square shows. */
function toneOf(tile: Float32Array): number {
  let sum = 0;
  for (let y = 8; y < 21; y++) for (let x = 7; x < 17; x++) sum += tile[y * TILE + x]!;
  return sum / 130;
}

/** Splits values into a lower and a higher group, or gives null when they are really one. */
function twoGroups(values: readonly number[]): { middle: number; gap: number } | null {
  const sorted = values.slice().sort((a, b) => a - b);
  if (sorted.length < MIN_TONES) return null;
  const meanOf = (group: readonly number[]) => group.reduce((sum, value) => sum + value, 0) / group.length;
  const spreadOf = (group: readonly number[], mean: number) => Math.sqrt(group.reduce((sum, value) => sum + (value - mean) ** 2, 0) / group.length);
  let best: { at: number; worth: number } | null = null;
  const smallest = Math.max(2, Math.ceil(sorted.length * 0.1));
  for (let at = smallest; at <= sorted.length - smallest; at++) {
    const worth = at * (sorted.length - at) * (meanOf(sorted.slice(at)) - meanOf(sorted.slice(0, at))) ** 2;
    if (!best || worth > best.worth) best = { at, worth };
  }
  if (!best) return null;
  const [low, high] = [sorted.slice(0, best.at), sorted.slice(best.at)];
  const [darker, lighter] = [meanOf(low), meanOf(high)];
  const gap = lighter - darker;
  if (gap < MIN_TONE_GAP || gap < MIN_TONE_SEPARATION * Math.max(spreadOf(low, darker), spreadOf(high, lighter))) return null;
  return { middle: (low.at(-1)! + high[0]!) / 2, gap };
}

/**
 * Tells the two colors apart by how dark the pieces of one kind are next to each other. Some designs
 * fill black pieces with grey, which looks white to a network that sees one square at a time. In a whole
 * book the darker of the pawns are the black ones, whatever the design.
 */
function settleColors(boards: readonly Float32Array[][], evidence: Float32Array, places: readonly number[]): void {
  const together = (a: number, b: number) => Math.max(a, b) + Math.log1p(Math.exp(-Math.abs(a - b)));
  const kindOf = (place: number) => {
    const at = place * KINDS;
    let best = 0;
    let score = evidence[at + BLANK]!;
    for (const [white, black] of COLOR_PAIRS) {
      const both = together(evidence[at + white]!, evidence[at + black]!);
      if (both > score) [best, score] = [white, both];
    }
    return best;
  };
  const kinds = new Map(places.map((place) => [place, kindOf(place)]));
  for (const dark of [false, true]) {
    for (const [white, black] of COLOR_PAIRS) {
      const own = places.filter((place) => isDarkSquare(place & 63) === dark && kinds.get(place) === white);
      const tones = own.map((place) => toneOf(boards[place >> 6]![place & 63]!));
      const groups = twoGroups(tones);
      if (!groups) continue;
      const whiteness = own.map((place) => evidence[place * KINDS + white]! - evidence[place * KINDS + black]!);
      const isMixed = [true, false].some((isDarker) => {
        const group = whiteness.filter((_, i) => tones[i]! < groups.middle === isDarker);
        return Math.min(group.filter((value) => value > SURE_COLOR).length, group.filter((value) => value < -SURE_COLOR).length) > group.length * MIXED_SHARE;
      });
      const agreed = whiteness.filter((value, i) => value > 0 === tones[i]! > groups.middle).length;
      if (isMixed || agreed >= own.length * AGREED_SHARE) continue;
      own.forEach((place, i) => {
        const at = place * KINDS;
        const both = together(evidence[at + white]!, evidence[at + black]!);
        const limited = (value: number, limit: number) => Math.min(limit, Math.max(-limit, value));
        const whiter = limited(whiteness[i]!, OWN_COLOR_WEIGHT) + limited((tones[i]! - groups.middle) / (groups.gap / 2), 1) * TONE_WEIGHT;
        evidence[at + white] = both - Math.log1p(Math.exp(-whiter));
        evidence[at + black] = both - Math.log1p(Math.exp(whiter));
      });
    }
  }
}

/** Finds the shapes a book prints on its boards, and works out what each one is. */
export function calibrate(rawBoards: readonly BoardTiles[]): Calibration {
  const boards = rawBoards.map(normalize);
  const blanks = [blankSquare(boards, false), blankSquare(boards, true)];
  const evidence = new Float32Array(boards.length * 64 * KINDS).fill(FLOOR * 2);
  const thumbs = new Map<number, Float32Array>();
  const twins: { thumb: Float32Array; place: number }[][] = [[], []];

  boards.forEach((board, b) => {
    board.forEach((tile, square) => {
      const place = b * 64 + square;
      const color = isDarkSquare(square) ? 1 : 0;
      if (difference(tile, blanks[color]!) < BLANK_DIFFERENCE) {
        evidence[place * KINDS + BLANK] = 0;
        return;
      }
      const thumb = thumbOf(tile);
      thumbs.set(place, thumb);
      const twin = twins[color]!.find((other) => difference(other.thumb, thumb) < TWIN_DIFFERENCE);
      if (twin) {
        evidence.copyWithin(place * KINDS, twin.place * KINDS, (twin.place + 1) * KINDS);
        return;
      }
      evidence.set(readTile(tile), place * KINDS);
      if (twins[color]!.length < MAX_TWINS) twins[color]!.push({ thumb, place });
    });
  });

  settleColors(boards, evidence, [...thumbs.keys()]);
  const occupied = [...thumbs.keys()].filter((place) => {
    for (let kind = 1; kind < KINDS; kind++) if (evidence[place * KINDS + kind]! > -3) return true;
    return false;
  });
  const shapes = [false, true].flatMap((dark) => groupShapes(occupied.filter((place) => isDarkSquare(place & 63) === dark), thumbs, evidence)).sort((a, b) => b.places.length - a.places.length);
  const names = nameShapes(shapes, boards.length, new Map());

  const places = new Int16Array(boards.length * 64).fill(-1);
  const clusters = shapes.map((shape, id): PieceCluster => {
    for (const place of shape.places) places[place] = id;
    const sum = new Float64Array(TILE * TILE);
    const shown = shape.places.slice(0, 40);
    for (const place of shown) boards[place >> 6]![place & 63]!.forEach((value, i) => (sum[i]! += value));
    return { id, template: Uint8ClampedArray.from(sum, (value) => (value / shown.length) * 255), count: shape.places.length, label: LABELS[names[id]!]! };
  });
  return { clusters, shapes: places, evidence };
}

/** The shapes worth showing a reader. One seen once is a smudge, or a piece no other square repeats. */
export const shownClusters = (calibration: Calibration): PieceCluster[] => calibration.clusters.filter((cluster) => cluster.count >= MIN_SHOWN && cluster.label !== EMPTY);

/**
 * Settles one board. Where the likeliest reading of every square makes a position that cannot occur,
 * the change that costs the least is made, and how clear that choice was goes into the confidence.
 */
function settleBoard(scores: readonly Float64Array[]): BoardResult {
  const kinds = scores.map((score) => score.indexOf(Math.max(...score)));
  const sureness = scores.map((score, square) => {
    const top = score[kinds[square]!]!;
    let others = 0;
    for (let kind = 0; kind < KINDS; kind++) if (kind !== kinds[square]) others += Math.exp(score[kind]! - top);
    return 1 / (1 + others);
  });

  /** Makes the cheapest of some changes. The nearer the next cheapest is, the less sure it was. */
  const changeCheapest = (options: { square: number; kind: number; extra?: number }[], limit = Infinity) => {
    const ranked = options.map((option) => ({ ...option, cost: scores[option.square]![kinds[option.square]!]! - scores[option.square]![option.kind]! + (option.extra ?? 0) })).sort((a, b) => a.cost - b.cost);
    const best = ranked[0];
    if (!best || best.cost > limit) return;
    kinds[best.square] = best.kind;
    sureness[best.square] = Math.min(ranked[1] ? 1 - Math.exp(best.cost - ranked[1].cost) : 1, Math.exp(-Math.max(0, best.cost - 5) / 3));
  };
  const nextBest = (square: number, not: (kind: number) => boolean) => {
    let best = BLANK;
    let score = -Infinity;
    for (let kind = 0; kind < KINDS; kind++) {
      if (kind !== kinds[square] && !not(kind) && scores[square]![kind]! > score) {
        best = kind;
        score = scores[square]![kind]!;
      }
    }
    return best;
  };
  const fromEdge = (square: number) => Math.min(square >> 3, 7 - (square >> 3)) * KING_RANK_COST;
  const squaresOf = (kind: number) => kinds.flatMap((found, square) => (found === kind ? [square] : []));
  const isPawn = (kind: number) => kind === WHITE_PAWN || kind === BLACK_PAWN;

  for (const square of kinds.flatMap((kind, i) => (isPawn(kind) && isBackRank(i) ? [i] : []))) changeCheapest([{ square, kind: nextBest(square, isPawn) }]);
  for (const king of [WHITE_KING, BLACK_KING]) {
    for (let kings = squaresOf(king); kings.length > 1; kings = squaresOf(king)) changeCheapest(kings.map((square) => ({ square, extra: -fromEdge(square), kind: nextBest(square, (kind) => kind === WHITE_KING || kind === BLACK_KING || (isPawn(kind) && isBackRank(square))) })));
    if (!squaresOf(king).length) changeCheapest(kinds.flatMap((kind, square) => (kind !== BLANK && kind !== WHITE_KING && kind !== BLACK_KING ? [{ square, kind: king, extra: fromEdge(square) }] : [])), MAX_KING_COST);
  }
  for (const pawn of [WHITE_PAWN, BLACK_PAWN]) {
    for (let pawns = squaresOf(pawn); pawns.length > 8; pawns = squaresOf(pawn)) changeCheapest(pawns.map((square) => ({ square, kind: nextBest(square, isPawn) })));
  }
  for (const officers of OFFICERS) {
    for (const [kind, usual] of officers) {
      for (let found = squaresOf(kind); found.length > usual; ) {
        const before = found.length;
        changeCheapest(found.map((square) => ({ square, kind: nextBest(square, (other) => other === WHITE_KING || other === BLACK_KING || (isPawn(other) && isBackRank(square))) })), SURPLUS_COST);
        found = squaresOf(kind);
        if (found.length === before) break;
      }
    }
  }
  return { labels: kinds.map((kind) => LABELS[kind]!), confidence: Math.min(...sureness), sureness };
}

/** The logarithm of the sum of some numbers given as logarithms. */
function sumOfLogs(logs: ArrayLike<number>): number {
  let top = -Infinity;
  for (let i = 0; i < logs.length; i++) top = Math.max(top, logs[i]!);
  if (top === -Infinity) return top;
  let sum = 0;
  for (let i = 0; i < logs.length; i++) sum += Math.exp(logs[i]! - top);
  return top + Math.log(sum);
}

/** Reads every diagram of a book, weighing each square's own picture with what the book prints elsewhere. */
export function classifyBook(boards: readonly BoardTiles[], calibration: Calibration): BoardResult[] {
  const { clusters, shapes, evidence } = calibration;
  const views = clusters.map((cluster) => ({ votes: new Float64Array(KINDS), weight: cluster.isFixed ? MAX_SHAPE_WEIGHT : Math.min(MAX_SHAPE_WEIGHT, (cluster.count - 1) / 3), kind: LABELS.indexOf(cluster.label), known: 0 }));
  /** How much less likely a square's own picture makes a name than the best one. */
  const behind = (place: number, name: number) => Math.max(...evidence.subarray(place * KINDS, (place + 1) * KINDS)) - evidence[place * KINDS + name]!;
  shapes.forEach((shape, place) => {
    if (shape < 0) return;
    const view = views[shape]!;
    for (let kind = 0; kind < KINDS; kind++) view.votes[kind]! += Math.max(FLOOR, evidence[place * KINDS + kind]!) / clusters[shape]!.count;
    if (behind(place, view.kind) === 0) view.known += 1 / clusters[shape]!.count;
  });
  for (const [id, view] of views.entries()) {
    // The name was settled with the whole book in view, so it stands above what single pictures say.
    const top = Math.max(...view.votes);
    view.votes[view.kind] = clusters[id]!.isFixed ? 1000 : Math.max(view.votes[view.kind]!, top) + 1;
  }
  return boards.map((_, b) =>
    settleBoard(
      Array.from({ length: 64 }, (__, square) => {
        const place = b * 64 + square;
        const view = shapes[place]! >= 0 ? views[shapes[place]!]! : null;
        let weight = view?.weight ?? 0;
        // Smudges and faint prints get in among pieces. Where the network knows the design, it tells them apart.
        if (view && !clusters[shapes[place]!]!.isFixed && behind(place, view.kind) > ODD_ONE_OUT) {
          const [low, high] = KNOWN_DESIGN;
          weight *= Math.min(1, Math.max(0, (high - view.known) / (high - low)));
        }
        const own = Float64Array.from({ length: KINDS }, (___, kind) => Math.max(FLOOR, evidence[place * KINDS + kind]!));
        if (!view || view.kind === BLANK) return view && clusters[shapes[place]!]!.isFixed ? own.map((score, kind) => score + view.votes[kind]!) : own;
        // Which piece it is, going by all of its shape, and apart from that whether it is one.
        const pieces = own.map((score, kind) => (kind === BLANK ? -Infinity : score + view.votes[kind]! * weight));
        const isPiece = sumOfLogs(own.subarray(1)) - own[BLANK]! + (sumOfLogs(view.votes.subarray(1)) - view.votes[BLANK]!) * OCCUPIED_WEIGHT * Math.min(1, weight);
        const all = sumOfLogs(pieces.subarray(1));
        return pieces.map((score, kind) => (kind === BLANK ? -isPiece : score - all));
      }),
    ),
  );
}

/** Diagrams with a known position are only believed when they agree with each other this well. */
const MIN_LESSONS = 3;
const MIN_LESSON_SHARE = 0.8;

/**
 * Learns what a book's shapes are from diagrams whose position is known, because the moves around them
 * lead to it. A shape that stands where a rook should be, time after time, is a rook, whatever it looks
 * like. Returns null when that changes nothing.
 */
export function learnFromPositions(calibration: Calibration, known: readonly { board: number; labels: readonly string[] }[]): Calibration | null {
  const votes = calibration.clusters.map(() => new Map<string, number>());
  for (const { board, labels } of known) {
    labels.forEach((label, square) => {
      const shape = calibration.shapes[board * 64 + square]!;
      if (shape >= 0) votes[shape]!.set(label, (votes[shape]!.get(label) ?? 0) + 1);
    });
  }
  let hasChanged = false;
  const clusters = calibration.clusters.map((cluster, id) => {
    const ranked = [...votes[id]!].sort((a, b) => b[1] - a[1]);
    const total = ranked.reduce((sum, [, count]) => sum + count, 0);
    if (cluster.isFixed || total < MIN_LESSONS || ranked[0]![1] < total * MIN_LESSON_SHARE) return cluster;
    if (ranked[0]![0] !== cluster.label) hasChanged = true;
    return { ...cluster, label: ranked[0]![0], isFixed: true };
  });
  return hasChanged ? { ...calibration, clusters } : null;
}

/** Applies a reader's correction to the guess for one printed piece. */
export function relabelCluster(calibration: Calibration, clusterId: number, label: string): Calibration {
  return { ...calibration, clusters: calibration.clusters.map((c) => (c.id === clusterId ? { ...c, label, isFixed: true } : c)) };
}
