import { describe, expect, it } from 'vitest';
import { analyzeWords } from '../src/core/book';
import { decodeLine } from '../src/core/decoder';
import { isDescriptive, joinDescriptive, readDescriptive } from '../src/core/descriptive';
import type { Word } from '../src/core/types';

/** Words of one line, each a little after the one before it. A double space is the gap of a table. */
function line(text: string, y = 100, x = 40): Word[] {
  return text.split(' ').flatMap((word): Word[] => {
    if (!word) {
      x += 60;
      return [];
    }
    const box = { x0: x, y0: y, x1: x + word.length * 5, y1: y + 10 };
    x = box.x1 + 3;
    return [{ text: word, page: 0, ink: 0.2, box }];
  });
}
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const readLine = (text: string, fen = START) => {
  const tokens = joinDescriptive(line(text)).flatMap((word) => readDescriptive(word) ?? []);
  return decodeLine(fen, tokens, { offset: 0 }).steps.map((step) => (step.kind === 'move' ? step.san : step.kind)).join(' ');
};

describe('moves in the old English notation', () => {
  it.each([
    ['1. P-K4 P-K4 2. Kt-KB3 Kt-QB3 3. B-Kt5 P-QR3 4. B-R4 Kt-B3 5. O-O B-K2', 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7'],
    ['1. P - Q 4 P - Q 4 2. P - Q B 4 P - K 3 3. Kt - Q B 3 Kt - K B 3 4. B - Kt 5 B - K 2', 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7'],
    ['1 P-K4 P-K4 2 P-KB4 PxP 3 B-B4 Q-R5ch 4 K-B1 P-QKt4 5 BxKtP Kt-KB3', 'e4 e5 f4 exf4 Bc4 Qh4+ Kf1 b5 Bxb5 Nf6'],
    ['1. N-KB3 N-KB3 2. P-B4 P-KN3 3. P-KN3 B-N2 4. B-N2 O-O 5. O-O P-Q3', 'Nf3 Nf6 c4 g6 g3 Bg7 Bg2 O-O O-O d6'],
    ['1. P—K4 P—K4 2. Kt—KB3 P—Q3 3. B—B4 B—Kt5 4. Kt—B3 P—KR3 5. KtxP BxQ 6. BxPch K—K2 7. Kt—Q5 mate', 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 h6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#'],
  ])('are played from the side of whoever moves: %s', (text, moves) => {
    expect(readLine(text)).toBe(moves);
  });

  it('may name the piece by its wing, or by where it stands', () => {
    const rooks = '4k3/8/8/8/8/8/8/R3K2R w - - 0 1';
    expect(readLine('1. QR-Kt1', rooks)).toBe('Rb1');
    expect(readLine('1. KR-Kt1', rooks)).toBe('Rg1');
    const knights = '4k3/8/8/8/8/2N3N1/8/4K3 w - - 0 1';
    expect(readLine('1. Kt(B3)-K2', knights)).toBe('Nce2');
    expect(readLine('1. Kt (Kt) - K 2', knights)).toBe('Nge2');
    expect(readLine('1. Kt(Kt3)-K4', knights)).toBe('Nge4');
  });

  it('castle with words or signs, and do not take the next move for a side', () => {
    const open = 'r3k2r/pppq1ppp/8/8/8/8/PPPQ1PPP/R3K2R w KQkq - 0 1';
    expect(readLine('1. O - O Q - Q 3', open)).toBe('O-O Qd6');
    expect(readLine('1. Castles (Q) Castles K R', open)).toBe('O-O-O O-O');
    expect(readLine('1. O-O-O O-O', open)).toBe('O-O-O O-O');
  });

  it('take a piece, and not the pawn that the next move begins with', () => {
    const fen = '4k3/3p4/2b5/8/3N4/8/8/4K3 w - - 0 1';
    expect(readLine('1. Kt x B P x Kt', fen)).toBe('Nxc6 dxc6');
  });

  it('promote', () => {
    const fen = '8/P6k/8/8/8/8/8/K7 w - - 0 1';
    expect(readLine('1. P-R8(Q)', fen)).toBe('a8=Q');
    expect(readLine('1. P-R8=Kt', fen)).toBe('a8=N');
    expect(readLine('1. P-R8', fen)).toBe('a8=Q');
  });

  it('are read where a scan lost the hyphen after a number', () => {
    expect(readLine('1. P K 4 P-K4 2. Kt K B 3 Kt-QB3')).toBe('e4 e5 Nf3 Nc6');
  });
});

describe('putting such moves together', () => {
  const texts = (words: Word[]) => words.map((word) => word.text);

  it('leaves the words around them as they are', () => {
    expect(texts(joinDescriptive(line('Now 9 Kt - B 3 , O - O is best .')))).toEqual(['Now', '9.Kt - B 3', ',', 'O - O', 'is', 'best', '.']);
  });

  it('keeps the two sides of a table apart, and a number with its move', () => {
    expect(texts(joinDescriptive(line('11. Kt x B  P x Kt')))).toEqual(['11.Kt x B', 'P x Kt']);
    expect(texts(joinDescriptive(line('12. ........  R - Q 3')))).toEqual(['12...R - Q 3']);
  });

  it('makes only the move clickable, and not the number far to its left', () => {
    const [word] = joinDescriptive(line('12. ........  R - Q 3'));
    expect(word!.box.x0).toBeGreaterThan(100);
  });

  it('joins one that goes over the end of a line, and has it clicked where it ends', () => {
    const words = [...line('the best is 8 B -', 100), ...line('K Kt 4 , and wins', 114)];
    const joined = joinDescriptive(words, () => false);
    expect(texts(joined)).toEqual(['the', 'best', 'is', '8.B - K Kt 4', ',', 'and', 'wins']);
    expect(joined[3]!.box.y0).toBe(114);
    expect(texts(joinDescriptive(words, () => true))).toContain('Kt');
  });
});

describe('isDescriptive', () => {
  it('tells an old book from a new one', () => {
    const old = line(Array.from({ length: 10 }, (_, i) => `${i + 1}. P-K4 Kt-KB3`).join(' '));
    const modern = line(Array.from({ length: 10 }, (_, i) => `${i + 1}. e4 Nf6`).join(' '));
    expect(isDescriptive([old])).toBe(true);
    expect(isDescriptive([modern])).toBe(false);
    expect(isDescriptive([[...modern, ...line('once written P-K4')]])).toBe(false);
  });

  it('lets a whole book be read', () => {
    const pages = [[...line('1. P-K4  P-K4', 100), ...line('2. Kt-KB3  Kt-QB3', 114), ...line('3. B-Kt5  P-QR3', 128), ...line('4. B-R4  Kt-B3', 142), ...line('5. O-O  B-K2', 156), ...line('6. R-K1  P-QKt4', 170), ...line('7. B-Kt3  P-Q3', 184)]];
    const { moves, review } = analyzeWords({ pages, diagrams: [] });
    expect(moves.map((move) => move.san).join(' ')).toBe('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6');
    expect(review).toEqual([]);
  });
});
