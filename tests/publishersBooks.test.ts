import { describe, expect, it } from 'vitest';
import { analyzeWords, type DiagramReading } from '../src/core/book';
import { diagramNumbers, labelAt, sideByBoard, sidesOfChapters } from '../src/core/captions';
import { layOut, takeBoardsOut } from '../src/core/layout';
import { findNotation } from '../src/core/notation';
import { mergeWords, parseToken } from '../src/core/tokens';
import type { Box, Word } from '../src/core/types';

/** A line of words from a place on, with letters five points wide. */
function line(text: string, x: number, y: number, extra: Partial<Word> = {}): Word[] {
  return text.split(' ').map((word) => {
    const box = { x0: x, y0: y, x1: x + word.length * 5, y1: y + 10 };
    x = box.x1 + 4;
    return { text: word, page: 0, ink: 0.2, box, ...extra };
  });
}
const squareBox = (x0: number, y0: number, size = 160): Box => ({ x0, y0, x1: x0 + size, y1: y0 + size });
const diagram = (id: string, placement: string, box: Box, extra: Partial<DiagramReading> = {}): DiagramReading => ({ id, page: 0, box, placement, sideToMove: null, label: null, issues: [], confidence: 1, ...extra });
const sansFrom = (result: ReturnType<typeof analyzeWords>, id: string | null) => result.moves.filter((move) => move.diagramId === id && move.isMainLine).map((move) => move.san).join(' ');
const FULL = 'some words that fill a whole line of the column here';

/** White mates on the back rank with 1.Re8, and Black with 1...Re1. */
const WHITE_MATES = '6k1/5ppp/8/8/8/8/5PPP/4R1K1';
const BLACK_MATES = '4r1k1/5ppp/8/8/8/8/5PPP/6K1';

describe('fonts that keep figures where other signs belong', () => {
  it('are known from a few moves', () => {
    expect(findNotation(['¤', '¥', '', '£', '¦'])?.letters).toEqual(['¢', '£', '¦', '¥', '¤']);
    expect(findNotation(['Ì', 'Í', 'Î', ''])?.letters).toEqual(['Ê', 'Ë', 'Î', 'Í', 'Ì']);
    expect(findNotation(['À', 'Ã', '©'])?.letters).toEqual(['®', '©', 'Õ', 'Ã', 'À']);
  });

  it('do not turn a book of letters into one of figures', () => {
    expect(findNotation([...'NNBBRQKNB', '¤', '¥', '£'])?.name).toBe('English');
  });

  it('name what a pawn becomes, and stand before a rank', () => {
    expect(parseToken('f1¤+!')).toMatchObject({ to: 'f1', promotionKey: '¤', isCheck: true });
    expect(parseToken('6.g8¦!!')).toMatchObject({ moveNumber: 6, promotionKey: '¦' });
    expect(parseToken('¦5b7')).toMatchObject({ key: '¦', fromRank: '5', to: 'b7' });
  });

  it('read a short book right from its first move', () => {
    const words = [...line('1.e4 e5 2.¤f3 ¤c6 3.¥b5 a6 4.¥a4 ¤f6 5.0-0 ¥e7', 40, 100)];
    expect(sansFrom(analyzeWords({ pages: [words], diagrams: [] }), null)).toBe('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7');
  });
});

describe('a move', () => {
  it('is even with an equals sign, unless it is a pawn on the last rank', () => {
    expect(parseToken('Rd8=')).toMatchObject({ key: 'R', promotion: false });
    expect(parseToken('18.¢g2=')).toMatchObject({ to: 'g2', promotion: false });
    expect(parseToken('e8=')).toMatchObject({ promotion: true });
  });

  it('has a number after a bracket too, with or without its dot', () => {
    expect(mergeWords(line('(36 Ëg2', 40, 100)).map((word) => parseToken(word.text))).toMatchObject([{ moveNumber: 36, key: 'Ë', to: 'g2' }]);
    expect(parseToken('4¦d1')).toMatchObject({ moveNumber: 4, key: '¦', to: 'd1' });
    expect(parseToken('...Rxf7+')).toMatchObject({ moveNumber: null, dots: 3, key: 'R', to: 'f7' });
  });

  it('is no word that only looks like a misread one', () => {
    const words = [...line('Level 4 is what Tal liked', 40, 80), ...line('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7', 40, 100)];
    expect(sansFrom(analyzeWords({ pages: [words], diagrams: [] }), null)).toBe('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7');
  });

  it('does not take the number of an exercise, or a word in a bracket, with it', () => {
    expect(mergeWords(line('1-1 Q. Alder', 40, 100)).map((word) => word.text)).toContain('1-1');
    expect(mergeWords(line('(or 13.Kxd2', 40, 100)).map((word) => word.text)).toEqual(['(or', '13.Kxd2']);
  });
});

describe('the words by a board', () => {
  const board = squareBox(100, 100);
  const side = (words: Word[], beneath: Word[] = [], boards = [board]) => sideByBoard(words, beneath, 0, boards);

  it('say whose move it is under it, over it and beside it', () => {
    expect(side(line('White to Play', 150, 275))).toBe('w');
    expect(side(line('Black to move', 150, 80))).toBe('b');
    expect(side([...line('White to play', 290, 170), ...line('Level 4', 290, 184)])).toBe('w');
  });

  it('can be a move to find', () => {
    expect(side(line('1. ?', 105, 272))).toBe('w');
    expect(side(line('1... ?', 105, 272))).toBe('b');
    expect(side(line('23...?', 105, 272))).toBe('b');
  });

  it('can say how it ends, under a study but not in a sentence', () => {
    expect(side(line('White wins', 155, 275))).toBe('w');
    expect(side(line('White wins a pawn and later the whole game', 100, 275))).toBeNull();
  });

  it('can be hidden beneath the picture', () => {
    const { beneath } = takeBoardsOut(line('Black to play', 85, 230), [board]);
    expect(side([], beneath[0]!)).toBe('b');
  });

  it('can be one color alone, and not both, which are the players', () => {
    expect(side(line('Black', 60, 105))).toBe('b');
    expect(side([...line('Black', 165, 84), ...line('White', 165, 270)])).toBeNull();
  });

  it('belong to the nearer of two boards', () => {
    const boards = [board, squareBox(100, 310)];
    const words = line('Black to move', 150, 296);
    expect(sideByBoard(words, [], 0, boards)).toBeNull();
    expect(sideByBoard(words, [], 1, boards)).toBe('b');
  });

  it('are not the letters of the font that it is typed in', () => {
    const tall = (text: string, y: number): Word => ({ text, page: 0, ink: 0.3, font: 'chess', box: { x0: 80, y0: y, x1: 280, y1: y + 20 } });
    const typed = [tall('W________W', 80), ...Array.from({ length: 8 }, (_, i) => tall('[WDWDWDWD]', 100 + i * 20)), tall('W--------W', 260)];
    const { outside, beneath } = takeBoardsOut([...typed, ...line('White to play', 150, 284, { font: 'text' })], [board]);
    expect(outside.map((word) => word.text)).toEqual(['White', 'to', 'play']);
    expect(beneath[0]).toEqual([]);
  });
});

describe('a statement for a whole chapter', () => {
  const boards = [40, 220].flatMap((y) => [40, 230].map((x) => ({ page: 1, box: squareBox(x, y, 140) })));

  it('holds for the exercises right after it', () => {
    expect(sidesOfChapters([line('White to move', 40, 60), []], boards, [null, 'b', null, null, null].slice(0, 4) as never)).toEqual([null, null, null, null]);
    expect(sidesOfChapters([line('White to move', 40, 60), []], boards, [null, null, null, null])).toEqual(['w', 'w', 'w', 'w']);
  });

  it('ends with them', () => {
    const later = boards.map((board) => ({ ...board, page: 3 }));
    expect(sidesOfChapters([line('White to move', 40, 60), [], line(FULL, 40, 60), []], later, [null, null, null, null])).toEqual([null, null, null, null]);
  });
});

describe('the numbers of diagrams', () => {
  const grid = (page: number) => [100, 330].flatMap((y) => [60, 260].map((x) => ({ page, box: squareBox(x, y, 120) })));
  const boards = [...grid(0), ...grid(1)];

  it('can have the names of the players after them', () => {
    const pages = [0, 1].map((page) => grid(page).flatMap(({ box }, i) => line(`${page * 4 + i + 1}) Alder - Birch`, box.x0 - 20, box.y0 - 22, { page })));
    expect(diagramNumbers(pages, boards)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8']);
  });

  it('are not those of the boards below, nor of the pages, nor of moves to find', () => {
    const pages = [0, 1].map((page) => [...grid(page).flatMap(({ box }) => line('1. ?', box.x0 + 4, box.y1 + 8, { page })), ...line(`${page + 21}`, 200, 480, { page })]);
    expect(diagramNumbers(pages, boards)).toEqual(boards.map(() => null));
  });

  it('stand in a line of their own or in words', () => {
    expect(labelAt(line('\u0086Ex. 1-4\u0085', 40, 100), 0)).toBe('exercise 1-4');
    expect(labelAt([...line('1', 40, 60), ...line('Diagram 1-2', 40, 100)], 0)).toBeNull();
    expect(labelAt([...line('1', 40, 60), ...line('Diagram 1-2', 40, 100)], 1)).toBe('diagram 1-2');
  });
});

describe('solutions at the back', () => {
  const pageOf = (y: number) => [
    diagram('a', WHITE_MATES, squareBox(60, y, 120), { sideToMove: 'w' }),
    diagram('b', BLACK_MATES, squareBox(260, y, 120), { sideToMove: 'b' }),
    diagram('c', WHITE_MATES.replace('4R1K1', '3R2K1'), squareBox(60, y + 180, 120), { sideToMove: 'w' }),
  ];
  const numbers = (values: number[]) => pageOf(100).flatMap(({ box }, i) => line(`${values[i]}) Alder - Birch`, box.x0, box.y0 - 20));
  const solutions = [...line('1) Alder - Birch', 40, 60), ...line('White mates on the back rank with a move that is easy to miss', 40, 74), ...line('1.Re8#', 40, 88), ...line('2) Alder - Birch', 40, 116), ...line('1...Re1#', 40, 130), ...line('3) Alder - Birch', 40, 158), ...line('1.Rd8#', 40, 172)].map((word) => ({ ...word, page: 1 }));

  it('find their exercises by number', () => {
    const result = analyzeWords({ pages: [numbers([1, 2, 3]), solutions], diagrams: pageOf(100) });
    expect(['a', 'b', 'c'].map((id) => sansFrom(result, id))).toEqual(['Re8#', 'Re1#', 'Rd8#']);
  });

  it('are told apart in a book that counts each chapter from one', () => {
    const second = pageOf(100).map((one, i) => ({ ...one, id: `${one.id}2`, page: 2, placement: [BLACK_MATES, WHITE_MATES, BLACK_MATES.replace('4r1k1', '3r2k1')][i]!, sideToMove: (['b', 'w', 'b'] as const)[i]! }));
    const later = [...line('1) Alder - Birch', 40, 60), ...line('1...Re1#', 40, 74), ...line('2) Alder - Birch', 40, 102), ...line('1.Re8#', 40, 116), ...line('3) Alder - Birch', 40, 144), ...line('1...Rd1#', 40, 158)].map((word) => ({ ...word, page: 3 }));
    const result = analyzeWords({ pages: [numbers([1, 2, 3]), solutions, numbers([1, 2, 3]).map((word) => ({ ...word, page: 2 })), later], diagrams: [...pageOf(100), ...second] });
    expect(['a', 'b', 'c', 'a2', 'b2', 'c2'].map((id) => sansFrom(result, id))).toEqual(['Re8#', 'Re1#', 'Rd8#', 'Re1#', 'Re8#', 'Rd1#']);
  });

  it('do not begin with the number of a page', () => {
    const pages = [numbers([1, 2, 3]), [...line('2', 300, 20), ...line('1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7', 40, 100), ...line(FULL, 40, 130)].map((word) => ({ ...word, page: 1 }))];
    expect(sansFrom(analyzeWords({ pages, diagrams: pageOf(100) }), null)).toContain('e4 e5 Nf3');
  });
});

describe('diagrams in the margin', () => {
  it('stand where the text names them', () => {
    const board = squareBox(330, 60, 120);
    const text = [...line(FULL, 40, 60), ...line('Diagram 7', 90, 90), ...line('1.Re8# and it is over at once now', 40, 104), ...line(FULL, 40, 118), ...line(FULL, 40, 132)];
    const result = analyzeWords({ pages: [[...line('Diagram 7', 350, 46), ...text]], diagrams: [diagram('d', WHITE_MATES, board, { label: 'diagram 7', sideToMove: 'w' })] });
    expect(sansFrom(result, 'd')).toBe('Re8#');
  });

  it('come before the text beside them', () => {
    const board = squareBox(60, 100, 120);
    const beside = [...line('Alder - Birch', 210, 96), ...line('Here White ends it at once with', 210, 110), ...line('the rook on the open file:', 210, 124), ...line('1.Re8#', 210, 138)];
    const { placeOfBoard, placeOf } = layOut(beside, [board]);
    expect(placeOfBoard(board)[2]).toBeLessThan(placeOf(beside[0]!.box)[2]);
    expect(sansFrom(analyzeWords({ pages: [beside], diagrams: [diagram('d', WHITE_MATES, board, { sideToMove: 'w' })] }), 'd')).toBe('Re8#');
  });
});

describe('the weight of print', () => {
  it('is what the names of the fonts say, when they say it', () => {
    const bold = { isBold: true };
    const plain = { isBold: false };
    const words = [
      ...line('1.e4 e5 2.Nf3', 40, 60, bold),
      ...line('Not 2.f4 exf4 3.Nf3 g5 4.h4 g4 5.Ne5 Nf6 6.Bc4 d5', 40, 74, plain),
      ...line('2...Nc6 3.Bb5 a6 4.Ba4 Nf6', 40, 88, bold),
    ];
    expect(sansFrom(analyzeWords({ pages: [words], diagrams: [] }), null)).toBe('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6');
  });
});

describe('side lines in brackets', () => {
  const read = (text: string[]) => analyzeWords({ pages: [text.flatMap((words, i) => line(words, 40, 60 + i * 14))], diagrams: [] });
  const parentOf = (result: ReturnType<typeof read>, san: string) => {
    const move = result.moves.find((one) => one.san === san && !one.isMainLine)!;
    return result.moves.find((one) => one.id === move.parentId)?.san;
  };

  it('do not go on from brackets that are closed', () => {
    const result = read(['1.e4 [1.d4 d5 2.c4 e6] 1...e5 [1...d6 2.Nf3 Nf6] 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7']);
    expect(sansFrom(result, null)).toBe('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7');
    expect(parentOf(result, 'd6')).toBe('e4');
  });

  it('go on over a diagram that is printed among them', () => {
    const board = squareBox(40, 78, 120);
    const words = [...line('1.e4 e5 2.Nf3 Nc6 3.Bb5 [3.Bc4 Bc5', 40, 60), ...line('4.c3 Nf6 5.d4 exd4] 3...a6 4.Ba4 Nf6 5.O-O Be7', 40, 210)];
    const result = analyzeWords({ pages: [words], diagrams: [diagram('d', WHITE_MATES, board)] });
    expect(sansFrom(result, null)).toBe('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7');
  });
});

describe('a diagram with nothing of its own', () => {
  it('gets the one move printed under it, when it is that side to move', () => {
    const boards = [squareBox(60, 100, 120), squareBox(260, 100, 120)];
    const words = [...line('1.Re8#', 60, 230), ...line('1...Re1#', 260, 230)];
    const read = (sides: ('w' | 'b' | null)[]) => analyzeWords({ pages: [words], diagrams: [diagram('a', WHITE_MATES, boards[0]!, { sideToMove: sides[0]! }), diagram('b', BLACK_MATES, boards[1]!, { sideToMove: sides[1]! })] });
    const result = read(['w', 'b']);
    expect([sansFrom(result, 'a'), sansFrom(result, 'b')]).toEqual(['Re8#', 'Re1#']);
  });

  it('starts no line with a move that was made up', () => {
    const words = line('White has to stop the threat of 1...Re1# at once', 60, 230);
    const result = analyzeWords({ pages: [words], diagrams: [diagram('a', BLACK_MATES, squareBox(60, 100, 120), { sideToMove: 'w' })] });
    expect(result.moves).toEqual([]);
    expect(result.diagrams[0]!.sideToMove).toBe('w');
  });
});
