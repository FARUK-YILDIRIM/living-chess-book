import { describe, expect, it } from 'vitest';
import { colorsOfLetters, diagramNumbers, isAfterCaption, labelFromWords, nearestBoard, sideToMoveFromWords, turnLetters } from '../src/core/captions';
import { diagramName } from '../src/app/diagramName';
import { translate } from '../src/app/i18n';
import type { Box, Word } from '../src/core/types';

const words = (text: string): Word[] => text.split(' ').map((word, i) => ({ text: word, page: 0, ink: 0.2, box: { x0: i * 40, y0: 0, x1: i * 40 + 30, y1: 10 } }));
const at = (text: string, x0: number, y0: number, page = 0): Word => ({ text, page, ink: 0.2, box: { x0, y0, x1: x0 + text.length * 6, y1: y0 + 10 } });
const board = (x0: number, y0: number, page = 0): { page: number; box: Box } => ({ page, box: { x0, y0, x1: x0 + 160, y1: y0 + 160 } });

describe('sideToMoveFromWords', () => {
  it.each([
    ['White to move', 'w'],
    ['Black to play and win', 'b'],
    ['Weiß am Zug', 'w'],
    ['Schwarz zieht', 'b'],
    ['Trait aux noirs', 'b'],
    ['Les blancs jouent', 'w'],
    ['Juegan negras', 'b'],
    ['Il nero muove', 'b'],
    ['Beyaz oynar', 'w'],
    ['Siyah oynar', 'b'],
    ['Sıra siyahta', 'b'],
    ['Ход белых', 'w'],
    ['Чёрные начинают', 'b'],
  ])('reads %s', (text, side) => {
    expect(sideToMoveFromWords(words(text))).toBe(side);
  });

  it('does not take a mention of a side for its turn', () => {
    expect(sideToMoveFromWords(words('White has a small advantage'))).toBeNull();
    expect(sideToMoveFromWords(words('the white bishop'))).toBeNull();
  });
});

describe('labelFromWords', () => {
  it.each([
    ['Diagram 17', 'diagram 17'],
    ['Problem #4', 'problem 4'],
    ['Aufgabe 12', 'exercise 12'],
    ['17. Diyagram', 'diagram 17'],
    ['Exercise 3-14', 'exercise 3-14'],
    ['Упражнение 8', 'exercise 8'],
    ['Diagrarn 9', 'diagram 9'],
  ])('reads %s', (text, label) => {
    expect(labelFromWords(words(text))).toBe(label);
  });

  it('does not take a move for a number', () => {
    expect(labelFromWords(words('Position 12.Nf3'))).toBeNull();
    expect(labelFromWords(words('In 1921'))).toBeNull();
  });
});

describe('numbers that stand by diagrams on their own', () => {
  const boards = [board(40, 60), board(260, 60), board(40, 300), board(260, 300)];

  it('name them when most have one in the same place, going up', () => {
    const page = [at('21', 110, 45), at('22', 330, 45), at('23', 110, 285), at('24', 330, 285), at('118', 200, 600)];
    expect(diagramNumbers([page], boards)).toEqual(['21', '22', '23', '24']);
  });

  it('may count within a chapter', () => {
    const page = [at('3-1', 110, 45), at('3-2', 330, 45), at('3-3', 110, 285), at('3-4', 330, 285)];
    expect(diagramNumbers([page], boards)).toEqual(['3-1', '3-2', '3-3', '3-4']);
  });

  it('are not years, nor the numbers of moves', () => {
    expect(diagramNumbers([[at('1921', 110, 45), at('1884', 330, 45), at('1950', 110, 285), at('1907', 330, 285)]], boards)).toEqual([null, null, null, null]);
    const moves = boards.flatMap(({ box }, i) => [at(`${i + 1}`, box.x0 + 4, box.y1 + 6), at('Nf3', box.x0 + 14, box.y1 + 6)]);
    expect(diagramNumbers([moves], boards)).toEqual([null, null, null, null]);
  });
});

describe('a letter by a board', () => {
  const box = board(40, 60).box;

  it('counts when it stands alone', () => {
    expect(turnLetters([at('W', 20, 200)], [box])).toEqual([{ board: 0, letter: 'W' }]);
    expect(turnLetters([at('B', 20, 70)], [box])).toEqual([{ board: 0, letter: 'B' }]);
  });

  it('does not count in a line of text, or far away', () => {
    expect(turnLetters([at('B', 40, 226), at('gives', 48, 226)], [box])).toEqual([]);
    expect(turnLetters([at('W', 400, 500)], [box])).toEqual([]);
  });

  it('means what the letters it is used with mean', () => {
    expect(colorsOfLetters(['W', 'B'])).toEqual(new Map([['W', 'w'], ['B', 'b']]));
    expect(colorsOfLetters(['B', 'N'])).toEqual(new Map([['B', 'w'], ['N', 'b']]));
    expect(colorsOfLetters(['B', 'S'])).toEqual(new Map([['B', 'w'], ['S', 'b']]));
    expect(colorsOfLetters(['Б', 'Ч'])).toEqual(new Map([['Б', 'w'], ['Ч', 'b']]));
    expect(colorsOfLetters(['B'])).toEqual(new Map([['B', 'b']]));
  });
});

describe('small things around boards', () => {
  it('belong to the nearest', () => {
    const boxes = [board(40, 60).box, board(260, 60).box];
    expect(nearestBoard({ x0: 205, y0: 100, x1: 211, y1: 110 }, boxes)).toBe(0);
    expect(nearestBoard({ x0: 246, y0: 100, x1: 252, y1: 110 }, boxes)).toBe(1);
    expect(nearestBoard({ x0: 100, y0: 500, x1: 106, y1: 510 }, boxes)).toBeNull();
  });

  it('may be a caption that names the move before', () => {
    expect(isAfterCaption(words('after 14...Nd7'))).toBe(true);
    expect(isAfterCaption(words('14.Bf4 hamlesinden sonra'))).toBe(true);
    expect(isAfterCaption(words('White to move'))).toBe(false);
  });
});

describe('diagramName', () => {
  const name = (label: string | null) => diagramName(label, (key, params) => translate('tr', key, params));

  it('names a diagram in the reader\'s language', () => {
    expect(name('diagram 17')).toBe('Diyagram 17');
    expect(name('exercise 3-14')).toBe('Alıştırma 3-14');
    expect(name(null)).toBe('Diyagram');
  });
});
