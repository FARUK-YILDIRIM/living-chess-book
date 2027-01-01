import type { SKRSContext2D } from '@napi-rs/canvas';
import { describe, expect, it } from 'vitest';
import { sidesFromMarks } from '../src/core/turnMarks';
import { detectBoards } from '../src/vision/detectBoards';
import { readSurroundings, type PrintedMark } from '../src/vision/surroundings';
import { printBoard } from './helpers/printedBoard';

const PLACEMENT = 'r1bqk2r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R';
type Draw = (context: SKRSContext2D, square: number) => void;

/** A shape around a place given in squares, open or filled. */
function shape(kind: PrintedMark['shape'], x: number, y: number, isFilled: boolean, size = 0.36): Draw {
  return (context, square) => {
    const half = (size * square) / 2;
    context.beginPath();
    if (kind === 'circle') context.arc(x * square, y * square, half, 0, Math.PI * 2);
    else if (kind === 'square') context.rect(x * square - half, y * square - half, half * 2, half * 2);
    else {
      const down = isFilled ? -1 : 1;
      context.moveTo(x * square, y * square - half * down);
      context.lineTo(x * square + half, y * square + half * down);
      context.lineTo(x * square - half, y * square + half * down);
      context.closePath();
    }
    context.fillStyle = context.strokeStyle = '#000';
    context.lineWidth = Math.max(1.5, square / 26);
    if (isFilled) context.fill();
    context.stroke();
  };
}

/** A letter or number with a given number of holes, which is all that is looked at. */
function sign(x: number, y: number, holes: number): Draw {
  return (context, square) => {
    const [w, h] = [square * 0.2, square * 0.34];
    context.fillStyle = '#000';
    context.fillRect(x * square - w / 2, y * square - h / 2, w, h);
    context.fillStyle = '#fff';
    for (let i = 0; i < holes; i++) context.fillRect(x * square - w * 0.22, y * square - h * 0.38 + (i * h) / 2, w * 0.44, h * 0.28);
  };
}
const HOLES = { files: [1, 1, 0, 1, 1, 0, 1, 0], ranks: [0, 0, 0, 1, 0, 1, 0, 2] };
const letters = (isTurned: boolean): Draw[] =>
  [0, 1, 2, 3, 4, 5, 6, 7].flatMap((i) => [sign(i + 0.5, 8.5, HOLES.files[isTurned ? 7 - i : i]!), sign(-0.5, i + 0.5, HOLES.ranks[isTurned ? i : 7 - i]!)]);

async function around(...draws: Draw[]) {
  const { page } = await printBoard(PLACEMENT, { square: 44, around: (context, square) => draws.forEach((draw) => draw(context, square)) });
  return readSurroundings(page, detectBoards(page)[0]!);
}

describe('marks printed by a board', () => {
  it.each<[string, PrintedMark['shape'], number, number, boolean]>([
    ['an open triangle by the bottom rank', 'triangle', 8.5, 7.6, false],
    ['a filled triangle by the top rank', 'triangle', 8.5, 0.4, true],
    ['an open square above', 'square', 7.7, -0.5, false],
    ['a filled square below', 'square', 4, 8.6, true],
    ['an open circle on the left', 'circle', -0.6, 7.5, false],
    ['a filled circle on the right', 'circle', 8.6, 0.5, true],
  ])('are seen: %s', async (_, kind, x, y, isFilled) => {
    const { marks } = await around(shape(kind, x, y, isFilled));
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ shape: kind, isFilled });
    expect(marks[0]!.x).toBeCloseTo(x, 0);
    expect(marks[0]!.y).toBeCloseTo(y, 0);
  });

  it('may be two, where either side can move', async () => {
    const { marks } = await around(shape('triangle', 8.5, 7.6, false), shape('triangle', 8.5, 0.4, true));
    expect(marks.map((mark) => mark.isFilled).sort()).toEqual([false, true]);
  });

  it('are not mistaken for a frame, nor for letters on the edge', async () => {
    expect((await around()).marks).toEqual([]);
    expect((await around(...letters(false))).marks).toEqual([]);
  });

  it('are not part of a line of text', async () => {
    const text = [0, 1, 2, 3, 4].map((i) => sign(3 + i * 0.3, 8.9, 0));
    expect((await around(...text, shape('square', 4.55, 8.9, true, 0.24))).marks).toEqual([]);
  });
});

describe('the letters and numbers on an edge', () => {
  it('tell which side is at the bottom', async () => {
    expect((await around(...letters(false))).turned).toBe(false);
    expect((await around(...letters(true))).turned).toBe(true);
  });

  it('tell nothing when there are none', async () => {
    expect((await around()).turned).toBeNull();
  });
});

describe('sidesFromMarks', () => {
  const mark = (isFilled: boolean, y = isFilled ? 0.4 : 7.6, x = 8.5, kind: PrintedMark['shape'] = 'triangle'): PrintedMark => ({ shape: kind, isFilled, x, y });
  const nothing = (count: number) => Array.from({ length: count }, () => null);

  it('gives an open mark to White, and a filled one to Black', () => {
    expect(sidesFromMarks([[mark(false)], [mark(true)], [mark(false)]], nothing(3), nothing(3))).toEqual(['w', 'b', 'w']);
  });

  it('leaves both sides open where a book prints both', () => {
    expect(sidesFromMarks([[mark(false)], [mark(false), mark(true)], [mark(true)]], nothing(3), nothing(3))).toEqual(['w', null, 'b']);
  });

  it('goes by the place of marks that are always filled', () => {
    const marks = [[mark(true, 7.6)], [mark(true, 0.4)], [mark(true, 7.6)], [mark(true, 0.4)]];
    expect(sidesFromMarks(marks, nothing(4), nothing(4))).toEqual(['w', 'b', 'w', 'b']);
    // The top row is White's on a board printed from Black's side.
    expect(sidesFromMarks(marks, nothing(4), [true, null, null, null])).toEqual(['b', 'b', 'w', 'b']);
  });

  it('takes a shape that is always the same for an ornament', () => {
    const marks = Array.from({ length: 8 }, () => [mark(true, 4)]);
    expect(sidesFromMarks(marks, nothing(8), nothing(8))).toEqual(nothing(8));
  });

  it('does not believe marks that go against what the captions say', () => {
    const marks = [[mark(false)], [mark(true)], [mark(false)], [mark(true)]];
    expect(sidesFromMarks(marks, ['b', 'w', 'b', null], nothing(4))).toEqual(nothing(4));
  });

  it('leaves out a mark by a few diagrams of many', () => {
    const marks = Array.from({ length: 20 }, (_, i) => (i < 2 ? [mark(true)] : []));
    expect(sidesFromMarks(marks, nothing(20), nothing(20))).toEqual(nothing(20));
  });
});
