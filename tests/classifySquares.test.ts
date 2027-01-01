import { describe, expect, it } from 'vitest';
import { calibrate, classifyBook, learnFromPositions, relabelCluster, shownClusters, sliceBoard, type BoardTiles } from '../src/vision/classifySquares';
import { detectBoards } from '../src/vision/detectBoards';
import { LABELS } from '../src/vision/pieceNet';
import { isStructure, placementFromLabels } from '../src/vision/placement';
import { printBoard, type PrintOptions } from './helpers/printedBoard';

/** Positions made up for these tests. */
const PLACEMENTS = [
  'r1bqkb1r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R',
  '8/5k2/8/8/p7/8/1PK5/8',
  '2r3k1/5ppp/p7/1p6/3Q4/1P4P1/P4P1P/6K1',
  'r3k2r/ppq2ppp/2n1bn2/3p4/3P4/2N1BN2/PPQ2PPP/R3K2R',
  '6k1/8/8/8/8/8/8/4K2R',
  '5rk1/pp3ppp/2n1b3/3q4/4Q3/2N1BN2/PP3PPP/3R1K1R',
  '6k1/1n6/8/3q4/2B1Q3/5N2/8/5K1R',
];

/** Prints positions, finds the boards on the pages and cuts them up, all as the app does. */
async function printed(placements: readonly string[], options: PrintOptions = {}): Promise<BoardTiles[]> {
  const boards: BoardTiles[] = [];
  for (const placement of placements) {
    const { page } = await printBoard(placement, options);
    const [grid] = detectBoards(page);
    if (!grid) throw new Error('No board was found');
    boards.push(sliceBoard(page, grid));
  }
  return boards;
}
const read = (boards: BoardTiles[]) => classifyBook(boards, calibrate(boards)).map((result) => placementFromLabels(result.labels));

describe('reading the pieces of a book', () => {
  it.each<[string, PrintOptions]>([
    ['a clean print', {}],
    ['a small print', { square: 22 }],
    ['grey squares and no frame', { dark: 'grey', hasFrame: false }],
    ['very pale squares', { dark: 'pale' }],
    ['a crooked scan', { angle: 0.012, noise: 25 }],
    ['a faint scan', { paper: 235, ink: 110, noise: 12 }],
  ])('is exact in %s', async (_, options) => {
    expect(read(await printed(PLACEMENTS, options))).toEqual(PLACEMENTS);
  });

  // Seen one at a time such pieces look white, and only the rest of the book shows that they are the darker ones.
  it('knows black pieces that are filled with grey', async () => {
    expect(read(await printed(PLACEMENTS, { square: 44, blackFill: 95 }))).toEqual(PLACEMENTS);
  });

  it('puts no kings where a book shows only pawns', async () => {
    const pawns = '8/pp3ppp/4p3/3pP3/3P4/8/PP3PPP/8';
    const [placement] = read(await printed([pawns, ...PLACEMENTS]));
    expect(placement).toBe(pawns);
    expect(isStructure(placement!)).toBe(true);
    expect(isStructure('6k1/8/8/8/8/8/PP6/8')).toBe(false);
  });

  it('reads an empty board as empty', async () => {
    expect(read(await printed(['8/8/8/8/8/8/8/8', ...PLACEMENTS]))[0]).toBe('8/8/8/8/8/8/8/8');
  });

  it('says how sure it is, from 0 to 1', async () => {
    const boards = await printed(PLACEMENTS);
    for (const { confidence } of classifyBook(boards, calibrate(boards))) {
      expect(confidence).toBeGreaterThan(0.5);
      expect(confidence).toBeLessThanOrEqual(1);
    }
  });

  it('has nothing for a book without boards', () => {
    expect(classifyBook([], calibrate([]))).toEqual([]);
  });
});

describe('what a book prints', () => {
  it('is gathered by shape, for a reader to look over', async () => {
    const clusters = shownClusters(calibrate(await printed(PLACEMENTS)));
    const names = new Set(clusters.map((cluster) => cluster.label));
    for (const label of 'PNpn') expect(names).toContain(label);
    expect(clusters.every((cluster) => cluster.count > 1)).toBe(true);
  });

  it('goes by the name a reader gives a shape', async () => {
    const boards = await printed(PLACEMENTS);
    const calibration = calibrate(boards);
    const knights = calibration.clusters.filter((cluster) => cluster.label === 'N');
    const renamed = knights.reduce((so, cluster) => relabelCluster(so, cluster.id, 'B'), calibration);
    const labels = classifyBook(boards, renamed).flatMap((result) => result.labels);
    expect(labels.filter((label) => label === 'N')).toHaveLength(0);
  });

  it('can be learned from positions that are known', async () => {
    const chapters = [...PLACEMENTS, ...PLACEMENTS, ...PLACEMENTS];
    const boards = await printed(chapters);
    const calibration = calibrate(boards);
    // As in a design whose black rooks look like bishops.
    const evidence = calibration.evidence.slice();
    const [rook, bishop] = [LABELS.indexOf('r'), LABELS.indexOf('b')];
    for (let at = 0; at < evidence.length; at += LABELS.length) if (evidence[at + rook]! > -1) [evidence[at + rook], evidence[at + bishop]] = [evidence[at + bishop]!, evidence[at + rook]!];
    const wrong = { ...calibration, evidence, clusters: calibration.clusters.map((cluster) => (cluster.label === 'r' ? { ...cluster, label: 'b' } : cluster)) };
    const known = [0, 3, 5, 7, 10, 12, 14, 17, 19].map((board) => ({ board, labels: [...chapters[board]!.replace(/\//g, '').replace(/\d/g, (n) => '.'.repeat(Number(n)))] }));
    const learned = learnFromPositions(wrong, known);
    expect(learned!.clusters.filter((cluster) => cluster.isFixed).some((cluster) => cluster.label === 'r')).toBe(true);
    const rooks = (by: typeof calibration) => classifyBook(boards, by).flatMap((result) => result.labels).filter((label) => label === 'r').length;
    expect(rooks(wrong)).toBe(0);
    expect(rooks(learned!)).toBeGreaterThan(9);
  });

  it('is left as it is when the positions agree with it', async () => {
    const boards = await printed(PLACEMENTS);
    const known = [0, 3].map((board) => ({ board, labels: [...PLACEMENTS[board]!.replace(/\//g, '').replace(/\d/g, (n) => '.'.repeat(Number(n)))] }));
    expect(learnFromPositions(calibrate(boards), known)).toBeNull();
  });
});
