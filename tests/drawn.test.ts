import { describe, expect, it } from 'vitest';
import { drawnInPgn, readDrawn, writeDrawn } from '../src/core/drawn';

describe('what the reader draws on the board', () => {
  it('is written as PGN files have it, and drawn again from that', () => {
    const shapes = [{ orig: 'e2', dest: 'e4', brush: 'green' }, { orig: 'd5', brush: 'red' }];
    expect(writeDrawn(shapes)).toEqual(['Ge2e4', 'Rd5']);
    expect(readDrawn(['Ge2e4', 'Rd5'])).toEqual(shapes);
  });

  it('leaves out what is no square or color', () => {
    expect(writeDrawn([{ orig: 'a0', brush: 'green' }, { orig: 'e2', brush: 'paleGrey' }, { orig: 'e2', dest: 'e2' }])).toEqual(['Ge2']);
    expect(readDrawn(['Xe2', 'Ge9', '<b>', 'Yh1a8'])).toEqual([{ orig: 'h1', dest: 'a8', brush: 'yellow' }]);
    expect(readDrawn(undefined)).toEqual([]);
  });

  it('goes into the comment of a move', () => {
    expect(drawnInPgn(['Ge2e4', 'Rd5', 'Yd4', 'Bb1c3', 'no'])).toBe('[%csl Rd5,Yd4][%cal Ge2e4,Bb1c3]');
    expect(drawnInPgn([])).toBe('');
  });
});
