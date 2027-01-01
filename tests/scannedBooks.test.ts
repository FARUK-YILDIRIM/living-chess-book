import { describe, expect, it } from 'vitest';
import { analyzeWords, type DiagramReading } from '../src/core/book';
import { readText } from '../src/core/bookText';
import { decodeLine, GlyphModel } from '../src/core/decoder';
import { takeBoardsOut } from '../src/core/layout';
import { parseToken } from '../src/core/tokens';
import type { Box, Word } from '../src/core/types';
import { detectBoards } from '../src/vision/detectBoards';
import { played } from './helpers/game';
import { printBoard } from './helpers/printedBoard';

const INITIAL = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

function line(text: string, x: number, y: number, extra: Partial<Word> = {}): Word[] {
  return text.split(' ').map((word) => {
    const box = { x0: x, y0: y, x1: x + word.length * 5, y1: y + 10 };
    x = box.x1 + 4;
    return { text: word, page: 0, ink: 0.2, box, ...extra };
  });
}
const tokens = (text: string) => text.split(' ').map((word) => parseToken(word)!);

describe('the hidden text of a scan', () => {
  const board: Box = { x0: 100, y0: 100, x1: 260, y1: 260 };
  const scanned = { font: 'hidden' };

  it('has one font for all, which is then not the one its diagrams are typed in', () => {
    // What a scan's reader made of the pieces, in letters as high as a square.
    const junk = Array.from({ length: 6 }, (_, i): Word => ({ text: 'EgXa', page: 0, ink: 0.3, ...scanned, box: { x0: 110, y0: 102 + i * 20, x1: 200, y1: 121 + i * 20 } }));
    const text = [...line('12.Rxe5 dxe5 13.Qh5', 110, 266, scanned), ...line('and here are some words of the book that stand by themselves', 100, 400, scanned)];
    const { outside } = takeBoardsOut([...junk, ...text], [board]);
    expect(outside.map((word) => word.text).slice(0, 3)).toEqual(['12.Rxe5', 'dxe5', '13.Qh5']);
    expect(outside).toHaveLength(text.length);
  });

  it('can lose the end of a bracket, which then ends with its page', () => {
    const pages = [
      [...line('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7', 40, 100), ...line('(5...Nxe4 6.d4 b5', 40, 112)],
      [...line('6.Re1 b5 7.Bb3 d6 8.c3 O-O 9.h3 Nb8', 40, 40, { page: 1 })],
    ];
    const { tokens } = readText({ pages, diagrams: [] });
    expect(tokens.filter(({ depth }) => depth > 0).map(({ word }) => word.text).join(' ')).toBe('(5...Nxe4 6.d4 b5');
    expect(tokens).toHaveLength(21);
  });
});

describe('a figure that a scan took for many signs', () => {
  const model = new GlyphModel();
  model.observe('4', 'n', 40);
  model.observe('4', 'b', 3);
  const last = (text: string) => decodeLine(INITIAL, tokens(text), { model }).steps.at(-1);

  it('is not doubted when no other piece can go there', () => {
    expect(last('1.e4 e5 2.Nf3 Nc6 3.4b5')).toMatchObject({ kind: 'move', san: 'Bb5', lowConfidence: false });
  });

  it('is when another can, or when it never stood for that piece', () => {
    expect(last('1.e4 e5 2.Nf3 Nc6 3.4c4')).toMatchObject({ kind: 'move', lowConfidence: true });
    expect(last('1.e4 e5 2.4h5')).toMatchObject({ kind: 'move', san: 'Qh5', lowConfidence: true });
  });
});

describe('a board that ran into the text around it', () => {
  it('is found within what it touches', async () => {
    const { page, box } = await printBoard('r1bqk2r/pppp1ppp/2n2n2/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R', {
      around: (context, square) => {
        // A smear from the frame into lines of text below, which are much wider than the board.
        context.fillStyle = '#000';
        context.fillRect(square * 2, square * 8, square * 0.2, square * 1.2);
        for (const y of [9, 9.8]) for (let x = -2; x < 9.6; x += 0.5) context.fillRect(square * x, square * y, square * 0.42, square * 0.5);
        for (const y of [9.4, 10.2]) context.fillRect(square * -2, square * y, square * 12, square * 0.1);
        context.fillRect(square * -2, square * 9, square * 0.1, square * 1.3);
      },
    });
    const [found, ...others] = detectBoards(page);
    expect(others).toEqual([]);
    for (const edge of ['x0', 'y0', 'x1', 'y1'] as const) expect(Math.abs(found![edge] - box[edge])).toBeLessThan((box.x1 - box.x0) / 64);
  });
});

describe('a diagram that starts a game and was misread', () => {
  // White has a bishop on b2, which the first of the diagrams shows as a pawn.
  const before = played('b3 e5 Bb2 Nc6 e3 Nf6');
  const after = played('Nf3 e4 Nd4 Nxd4 exd4 d5 Be2 Bd6', { from: before.at(-1)!.fen });
  const at = (moves: typeof before, index: number) => moves[index]!.fen.split(' ')[0]!;
  const misread = (placement: string) => placement.replace('PBPP1PPP', 'PPPP1PPP');
  const boxAt = (y: number): Box => ({ x0: 40, y0: y, x1: 200, y1: y + 160 });
  const diagram = (id: string, placement: string, y: number): DiagramReading => ({ id, page: 0, box: boxAt(y), placement, sideToMove: null, label: null, issues: [], confidence: 1 });
  const words = [...line('4.Nf3 e4 5.Nd4', 40, 220), ...line('Nxd4 6.exd4 d5', 40, 420), ...line('7.Be2 Bd6', 40, 620)];
  const read = (placements: string[]) => analyzeWords({ pages: [words], diagrams: placements.map((placement, i) => diagram(`d${i}`, placement, 40 + i * 200)) });
  const start = at(before, 5);
  const [second, third] = [at(after, 2), at(after, 5)];

  it('is put right by two later ones that agree', () => {
    expect(misread(start)).not.toBe(start);
    const { diagrams, moves } = read([misread(start), second, third]);
    expect(diagrams[0]!.placement).toBe(start);
    expect(moves[0]!.fen.split(' ')[0]).toBe(at(after, 0));
  });

  it('is left as it is when only one speaks against it', () => {
    expect(read([misread(start), second]).diagrams[0]!.placement).toBe(misread(start));
  });
});
