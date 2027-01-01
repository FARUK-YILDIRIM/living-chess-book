import { PIECE_NET, type PackedLayer } from './pieceNetWeights';

/** The side of the small picture of a square that the network reads. */
export const TILE = 24;
/** What a square can hold, in the network's order. */
export const LABELS = '.PNBRQKpnbrqk';
export const EMPTY = '.';

/**
 * Names the piece on a square. A small convolutional network, trained for this project on diagrams
 * drawn from free piece sets as books print and scan them, so that a book's own design need not be
 * known. It runs here, in plain arithmetic, and sends nothing anywhere. See ADR-0028.
 */
class PieceNet {
  private readonly layers = Object.fromEntries(Object.entries(PIECE_NET).map(([name, packed]) => [name, unpack(packed)])) as Record<keyof typeof PIECE_NET, Float32Array>;

  /** How likely each label is, as unscaled logarithms. `tile` runs from 0 for ink to 1 for paper. */
  read(tile: ArrayLike<number>): Float32Array {
    const ink = new Float32Array(TILE * TILE);
    for (let i = 0; i < ink.length; i++) ink[i] = 1 - tile[i]!;
    const { c1, b1, c2, b2, c3, b3, d1, e1, d2, e2 } = this.layers;
    let picture = pool(convolve(ink, TILE, c1, b1), TILE, b1.length);
    picture = pool(convolve(picture, TILE / 2, c2, b2), TILE / 2, b2.length);
    picture = pool(convolve(picture, TILE / 4, c3, b3), TILE / 4, b3.length);
    return connect(rectify(connect(picture, d1, e1)), d2, e2);
  }
}

/** Weights are kept as single bytes, which costs no measurable accuracy and a quarter of the space. */
function unpack({ data, scale }: PackedLayer): Float32Array {
  const text = atob(data);
  const values = new Float32Array(text.length);
  for (let i = 0; i < text.length; i++) values[i] = ((text.charCodeAt(i) << 24) >> 24) * scale;
  return values;
}

function rectify(values: Float32Array): Float32Array {
  for (let i = 0; i < values.length; i++) if (values[i]! < 0) values[i] = 0;
  return values;
}

/** A 3 by 3 convolution, spread out from each value that is not zero, as most of them are. */
function convolve(input: Float32Array, size: number, weights: Float32Array, bias: Float32Array): Float32Array {
  const inputs = input.length / (size * size);
  const outputs = bias.length;
  const result = new Float32Array(size * size * outputs);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const from = (y * size + x) * inputs;
      for (let i = 0; i < inputs; i++) {
        const value = input[from + i]!;
        if (value === 0) continue;
        for (let ky = 0; ky < 3; ky++) {
          const toY = y + 1 - ky;
          if (toY < 0 || toY >= size) continue;
          for (let kx = 0; kx < 3; kx++) {
            const toX = x + 1 - kx;
            if (toX < 0 || toX >= size) continue;
            const to = (toY * size + toX) * outputs;
            const at = ((ky * 3 + kx) * inputs + i) * outputs;
            for (let o = 0; o < outputs; o++) result[to + o]! += value * weights[at + o]!;
          }
        }
      }
    }
  }
  for (let at = 0; at < result.length; at += outputs) for (let o = 0; o < outputs; o++) result[at + o] = Math.max(0, result[at + o]! + bias[o]!);
  return result;
}

/** Keeps the largest of every 2 by 2 values. */
function pool(input: Float32Array, size: number, channels: number): Float32Array {
  const half = size / 2;
  const result = new Float32Array(half * half * channels);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const at = (y * 2 * size + x * 2) * channels;
      const below = at + size * channels;
      const to = (y * half + x) * channels;
      for (let c = 0; c < channels; c++) result[to + c] = Math.max(input[at + c]!, input[at + channels + c]!, input[below + c]!, input[below + channels + c]!);
    }
  }
  return result;
}

function connect(input: Float32Array, weights: Float32Array, bias: Float32Array): Float32Array {
  const result = bias.slice();
  const outputs = bias.length;
  for (let i = 0; i < input.length; i++) {
    const value = input[i]!;
    if (value === 0) continue;
    for (let o = 0; o < outputs; o++) result[o]! += value * weights[i * outputs + o]!;
  }
  return result;
}

let net: PieceNet | null = null;

/** Logarithms of how likely each of `LABELS` is, which add up to one before the logarithm. */
export function readTile(tile: ArrayLike<number>): Float32Array {
  net ??= new PieceNet();
  const scores = net.read(tile);
  const top = Math.max(...scores);
  let sum = 0;
  for (const score of scores) sum += Math.exp(score - top);
  const base = top + Math.log(sum);
  for (let i = 0; i < scores.length; i++) scores[i]! -= base;
  return scores;
}
