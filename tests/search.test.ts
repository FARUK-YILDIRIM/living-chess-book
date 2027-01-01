import { describe, expect, it } from 'vitest';
import { fold, indexPage, searchBook } from '../src/core/search';
import type { Diagram, Word } from '../src/core/types';
import { bookOf, played } from './helpers/game';

/** A page of lines, with each word ten points for a letter. */
function page(number: number, ...lines: string[]): Word[] {
  return lines.flatMap((line, row) => {
    let x = 0;
    return line.split(' ').map((text): Word => {
      const word = { text, page: number, ink: 0.2, box: { x0: x, y0: row * 20, x1: x + text.length * 10, y1: row * 20 + 12 } };
      x = word.box.x1 + 5;
      return word;
    });
  });
}
const search = (query: string, pages: Word[][], book = bookOf([])) => searchBook(pages.map(indexPage), book, query);

describe('searching for words', () => {
  const pages = [page(0, 'The weak square on d5 is', 'a lasting advan-', 'tage for White.'), page(1, 'Making a plan', 'around the king side')];

  it('finds them whatever their case, with the words around them', () => {
    const { text, total } = search('WEAK square', pages);
    expect(total).toBe(1);
    expect(text[0]).toMatchObject({ page: 0, before: 'The', match: 'weak square', after: 'on d5 is a lasting advan-' });
    expect(text[0]!.boxes).toEqual([{ x0: 35, y0: 0, x1: 140, y1: 12 }]);
  });

  it('finds one that is cut at the end of a line, on both lines', () => {
    const [hit] = search('advantage', pages).text;
    expect(hit!.match).toBe('advan- tage');
    expect(hit!.boxes).toHaveLength(2);
  });

  it('looks for the start of a word first, and inside words only when none starts so', () => {
    expect(search('king', pages).text.map((hit) => hit.match)).toEqual(['king']);
    expect(search('aking', pages).text.map((hit) => hit.match)).toEqual(['Making']);
  });

  it('takes a number as a whole', () => {
    const years = [page(0, 'In 1921 and 21 more')];
    expect(search('21', years).text.map((hit) => hit.match)).toEqual(['21']);
  });

  it('has nothing for a letter alone', () => {
    expect(search('a', pages).total).toBe(0);
  });

  it('gives a limited number, and says how many there are', () => {
    const many = [page(0, Array.from({ length: 450 }, () => 'pawn').join(' '))];
    const { text, total } = search('pawn', many);
    expect(text).toHaveLength(200);
    expect(total).toBe(450);
  });
});

describe('fold', () => {
  it.each([
    ['ŞAH ÇEKER', 'sah ceker'],
    ['Kısa rok', 'kisa rok'],
    ['İSTANBUL', 'istanbul'],
    ['Réti – Grünfeld', 'reti - grunfeld'],
    ['ﬁanchetto', 'fianchetto'],
    ['Łódź', 'lodz'],
  ])('compares %s as %s', (text, folded) => {
    expect(fold(text)).toBe(folded);
  });
});

describe('searching for moves', () => {
  const book = bookOf([...played('e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6'), ...played('d4 Nf6 Nc3 d5 Bg5 Nbd7', { prefix: 'b', page: 3 })]);
  const found = (query: string) => search(query, [], book).moves.map((move) => move.id);

  it('finds a move wherever the book has it', () => {
    expect(found('Nc3')).toEqual(['m8', 'b2']);
    expect(found('♘c3')).toEqual(['m8', 'b2']);
    expect(found('nc3')).toEqual(['m8', 'b2']);
  });

  it('needs no capture sign, and no letter that only tells two pieces apart', () => {
    expect(found('Nd4')).toEqual(['m6']);
    expect(found('Nxd4')).toEqual(['m6']);
    expect(found('Nd7')).toEqual(['b5']);
  });

  it('finds moves in a row, with or without their numbers', () => {
    expect(found('1.e4 c5 2.Nf3')).toEqual(['m2']);
    expect(found('Nf6 Nc3')).toEqual(['m8', 'b2']);
    expect(found('1. d4 Nf6 2. Nc3')).toEqual(['b2']);
    expect(found('e4 e5')).toEqual([]);
  });

  it('looks for the words of the page when the book has no such move', () => {
    const { moves, text } = search('Qh5', [page(0, 'Now Qh5 mates')], book);
    expect(moves).toEqual([]);
    expect(text).toHaveLength(1);
  });
});

describe('searching for a diagram', () => {
  const diagram = (id: string, label: string | null): Diagram => ({ id, page: 2, box: { x0: 0, y0: 0, x1: 1, y1: 1 }, placement: '4k3/8/8/8/8/8/4P3/4K3', sideToMove: 'w', label, issues: [], confidence: 1 });
  const book = bookOf([], [diagram('a', 'diagram 17'), diagram('b', 'exercise 3-17'), diagram('c', null)]);

  it.each([['17', ['a']], ['diagram 17', ['a']], ['3-17', ['b']], ['#17', ['a']], ['7', []]])('finds %s by its number', (query, ids) => {
    expect(search(query, [], book).diagrams.map((d) => d.id)).toEqual(ids);
  });
});
