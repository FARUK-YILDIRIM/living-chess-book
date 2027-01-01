import { createCanvas, type Image, type SKRSContext2D } from '@napi-rs/canvas';
import type { GrayImage } from '../../src/vision/gray';
import { loadPieces } from './sampleBook';

export interface PrintOptions {
  square?: number;
  /** How dark squares are printed. */
  dark?: 'hatched' | 'grey' | 'pale';
  hasFrame?: boolean;
  /** How wide the lines of hatched squares are, in squares. */
  line?: number;
  /** Fills black pieces with this grey, and leaves them a black edge. */
  blackFill?: number;
  /** Turns the whole print, in radians, as a crooked scan does. */
  angle?: number;
  /** How far each pixel may be off, as in a poor scan. */
  noise?: number;
  /** Paper and ink that are not quite white and black. */
  paper?: number;
  ink?: number;
  /** Draws more around the board, in squares from its top left corner. */
  around?: (context: SKRSContext2D, square: number) => void;
}

const MARGIN = 2.6;
let pieces: Map<string, Image> | null = null;

/** Prints a position with real piece drawings, and gives the page with the place of its 64 squares. */
export async function printBoard(placement: string, options: PrintOptions = {}): Promise<{ page: GrayImage; box: { x0: number; y0: number; x1: number; y1: number } }> {
  const { square = 40, dark = 'hatched', hasFrame = true, line = 1 / 30, blackFill, angle = 0, noise = 0, paper = 255, ink = 0, around } = options;
  pieces ??= await loadPieces();
  const margin = Math.round(square * MARGIN);
  const size = square * 8 + margin * 2;
  const canvas = createCanvas(size, size);
  const context = canvas.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size, size);
  context.translate(size / 2, size / 2);
  context.rotate(angle);
  context.translate(-square * 4, -square * 4);

  for (let i = 0; i < 64; i++) {
    const [x, y] = [(i % 8) * square, (i >> 3) * square];
    if ((i + (i >> 3)) % 2 === 0) continue;
    if (dark !== 'hatched') {
      context.fillStyle = dark === 'grey' ? '#a0a0a0' : '#d8d8d8';
      context.fillRect(x, y, square, square);
      continue;
    }
    context.save();
    context.beginPath();
    context.rect(x, y, square, square);
    context.clip();
    context.strokeStyle = '#222';
    context.lineWidth = square * line;
    for (let offset = -square; offset < square; offset += square / 8) {
      context.beginPath();
      context.moveTo(x + offset, y + square);
      context.lineTo(x + offset + square, y);
      context.stroke();
    }
    context.restore();
  }
  if (hasFrame) {
    context.strokeStyle = '#000';
    context.lineWidth = Math.max(1, square / 20);
    context.strokeRect(-context.lineWidth / 2, -context.lineWidth / 2, square * 8 + context.lineWidth, square * 8 + context.lineWidth);
  }
  placement.split('/').forEach((rank, row) => {
    let file = 0;
    for (const char of rank) {
      if (/\d/.test(char)) {
        file += Number(char);
        continue;
      }
      const drawing = blackFill !== undefined && char === char.toLowerCase() ? greyed(pieces!.get(char)!, square, blackFill) : pieces!.get(char)!;
      context.drawImage(drawing, file * square, row * square, square, square);
      file++;
    }
  });
  around?.(context, square);

  const { data } = context.getImageData(0, 0, size, size);
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5;
  const page: GrayImage = { width: size, height: size, data: new Uint8ClampedArray(size * size) };
  for (let i = 0; i < page.data.length; i++) page.data[i] = ink + ((paper - ink) * data[i * 4]!) / 255 + random() * 2 * noise;
  const start = size / 2 - square * 4;
  return { page, box: { x0: start, y0: start, x1: start + square * 8, y1: start + square * 8 } };
}

/** A black piece with a grey body and a black edge. */
function greyed(piece: Image, square: number, fill: number) {
  const canvas = createCanvas(square, square);
  const context = canvas.getContext('2d');
  context.drawImage(piece, 0, 0, square, square);
  const image = context.getImageData(0, 0, square, square);
  const isInk = (x: number, y: number) => x >= 0 && y >= 0 && x < square && y < square && image.data[(y * square + x) * 4 + 3]! > 128;
  const edge = Math.max(1, Math.round(square / 22));
  const body: number[] = [];
  for (let y = 0; y < square; y++) {
    for (let x = 0; x < square; x++) {
      if ([-edge, 0, edge].every((dy) => [-edge, 0, edge].every((dx) => isInk(x + dx, y + dy)))) body.push((y * square + x) * 4);
    }
  }
  for (const at of body) for (let i = 0; i < 3; i++) image.data[at + i] = Math.max(fill, image.data[at + i]!);
  context.putImageData(image, 0, 0);
  return canvas;
}
