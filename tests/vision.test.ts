import { describe, expect, it } from 'vitest';
import { detectBoards } from '../src/vision/detectBoards';
import { checkPlacement, labelsFromPlacement, placementFromLabels } from '../src/vision/placement';
import { printBoard, type PrintOptions } from './helpers/printedBoard';
import { createGray, drawBoard, fillRect } from './helpers/syntheticBoard';

describe('detectBoards', () => {
  it('finds a framed board', () => {
    const page = createGray(800, 1000);
    drawBoard(page, 200, 150, 320);
    const boards = detectBoards(page);
    expect(boards).toHaveLength(1);
    // The squares alone, within the frame that is three pixels wide.
    expect(Math.abs(boards[0]!.x0 - 203)).toBeLessThanOrEqual(1);
    expect(Math.abs(boards[0]!.y0 - 153)).toBeLessThanOrEqual(1);
    expect(Math.abs(boards[0]!.x1 - 515)).toBeLessThanOrEqual(1);
    expect(Math.abs(boards[0]!.y1 - 465)).toBeLessThanOrEqual(1);
  });

  it('finds boards stacked in one column', () => {
    const page = createGray(800, 1400);
    drawBoard(page, 200, 100, 320);
    drawBoard(page, 200, 600, 320);
    expect(detectBoards(page)).toHaveLength(2);
  });

  it('finds boards side by side', () => {
    const page = createGray(1000, 600);
    drawBoard(page, 60, 100, 320);
    drawBoard(page, 560, 100, 320);
    expect(detectBoards(page)).toHaveLength(2);
  });

  it('ignores a page with only text-like marks', () => {
    const page = createGray(800, 1000);
    for (let y = 50; y < 950; y += 30) fillRect(page, 80, y, 640, 8, 40);
    expect(detectBoards(page)).toHaveLength(0);
  });

  it('ignores a wide table frame that is not square', () => {
    const page = createGray(800, 1000);
    fillRect(page, 100, 100, 600, 3, 0);
    fillRect(page, 100, 300, 600, 3, 0);
    fillRect(page, 100, 100, 3, 203, 0);
    fillRect(page, 697, 100, 3, 203, 0);
    expect(detectBoards(page)).toHaveLength(0);
  });
});

describe('boards as books print them', () => {
  const PLACEMENT = 'r1bqk2r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R';
  it.each<[string, PrintOptions]>([
    ['with a frame', {}],
    ['without one', { hasFrame: false }],
    ['with grey squares', { dark: 'grey', hasFrame: false }],
    ['with squares that hardly show', { dark: 'pale' }],
    ['very small', { square: 18 }],
    ['turned a little', { angle: 0.02 }],
    ['in a poor scan', { angle: -0.01, noise: 40, paper: 240, ink: 60 }],
  ])('are found %s, to within a small part of a square', async (_, options) => {
    const { page, box } = await printBoard(PLACEMENT, options);
    const [found, ...others] = detectBoards(page);
    expect(others).toEqual([]);
    const near = (box.x1 - box.x0) / 8 / 8;
    for (const edge of ['x0', 'y0', 'x1', 'y1'] as const) expect(Math.abs(found![edge] - box[edge])).toBeLessThan(near);
    expect(Math.abs(found!.angle - (options.angle ?? 0))).toBeLessThan(0.008);
  });

  it('are found where they are, though thin lines hardly shade their squares and letters stand close by', async () => {
    const wrong: string[] = [];
    for (const placement of ['1r1r2k1/q4pbp/4b1p1/2pN4/2P1p1Q1/1P4P1/P4PBP/3RR1K1', 'r3k2r/pppb1ppp/2n1pn2/q7/1bBP4/2N2N2/PPPB1PPP/R2QK2R']) {
      for (let square = 30; square <= 42; square += 1.5) {
        const { page, box } = await printBoard(placement, {
          square,
          line: 1 / 100,
          around: (context, side) => {
            context.fillStyle = '#000';
            for (let i = 0; i < 8; i++) {
              context.fillRect(side * 8.13, side * (i + 0.35), side * 0.3, side * 0.3);
              context.fillRect(side * (i + 0.35), side * 8.13, side * 0.3, side * 0.3);
            }
          },
        });
        const found = detectBoards(page);
        // A place a square further on looks much like a board as well.
        if (found.length !== 1 || (['x0', 'y0', 'x1', 'y1'] as const).some((edge) => Math.abs(found[0]![edge] - box[edge]) > square / 4)) wrong.push(`${square} ${found.length}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('come from left to right, though one may be printed a hair higher', () => {
    const page = createGray(1000, 600);
    drawBoard(page, 60, 102, 320);
    drawBoard(page, 560, 100, 320);
    expect(detectBoards(page).map((board) => Math.round(board.x0 / 100))).toEqual([1, 6]);
  });

  it('are not confused with a grid that is no chessboard', () => {
    const page = createGray(700, 700);
    // A crossword: black squares here and there.
    for (let i = 0; i < 100; i++) if ((i * 7 + (i >> 3)) % 5 === 0) fillRect(page, 100 + (i % 10) * 40, 100 + Math.floor(i / 10) * 40, 40, 40, 0);
    for (let i = 0; i <= 10; i++) {
      fillRect(page, 100 + i * 40, 100, 2, 400, 0);
      fillRect(page, 100, 100 + i * 40, 400, 2, 0);
    }
    expect(detectBoards(page)).toEqual([]);
  });
});

describe('placementFromLabels', () => {
  it('builds the piece placement field of a FEN', () => {
    const labels = [
      ...'....k...'.split(''),
      ...'........'.split(''),
      ...'........'.split(''),
      ...'........'.split(''),
      ...'........'.split(''),
      ...'........'.split(''),
      ...'PP......'.split(''),
      ...'....K..R'.split(''),
    ];
    expect(placementFromLabels(labels)).toBe('4k3/8/8/8/8/8/PP6/4K2R');
  });
});

describe('checkPlacement', () => {
  it('accepts a legal placement', () => {
    expect(checkPlacement('4k3/8/8/8/8/8/PP6/4K2R')).toEqual([]);
  });

  it('reports missing or extra kings', () => {
    expect(checkPlacement('8/8/8/8/8/8/PP6/4K2R')).toContain('black king count is 0');
    expect(checkPlacement('4k2k/8/8/8/8/8/8/4K3')).toContain('black king count is 2');
  });

  it('reports pawns on the first and last ranks', () => {
    expect(checkPlacement('P3k3/8/8/8/8/8/8/4K3')).toContain('pawn on the first or last rank');
  });

  it('reports ranks that do not have 8 squares', () => {
    expect(checkPlacement('4k4/8/8/8/8/8/8/4K3')).toContain('rank 8 does not have 8 squares');
    expect(checkPlacement('4k3/8/4K3')).toContain('a position needs 8 ranks');
  });

  it('reports too many pawns', () => {
    expect(checkPlacement('4k3/8/8/8/8/PPPPPPPP/P7/4K3')).toContain('more than 8 white pawns');
  });
});

describe('labelsFromPlacement', () => {
  const start = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

  it('undoes placementFromLabels', () => {
    expect(placementFromLabels(labelsFromPlacement(start))).toBe(start);
  });

  it('puts a8 first', () => {
    const labels = labelsFromPlacement('k7/8/8/8/8/8/8/7K');
    expect(labels[0]).toBe('k');
    expect(labels[63]).toBe('K');
    expect(labels).toHaveLength(64);
  });

  it('copes with a misread position', () => {
    expect(placementFromLabels(labelsFromPlacement('k8/ppppppppp/4'))).toBe('k7/pppppppp/8/8/8/8/8/8');
  });
});
