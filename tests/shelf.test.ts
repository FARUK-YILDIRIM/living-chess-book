import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { whenOf } from '../src/app/LibraryBooks';
import { addBook, bookTitle, listBooks, refreshCover, renameBook, saveOverlay, storedTitle } from '../src/app/store';
import { CLOTHS, clothOf, coverPositionOf, daysBetween, shareOfPaper, titleFromFile } from '../src/core/library';
import { nextRepeatAt } from '../src/core/repetition';
import { bookOf, played, printedAfter } from './helpers/game';

const book = (hash: string, name = `Book ${hash}`) => ({ hash, name, pageCount: 3, cover: null });
const bytes = new Uint8Array([1]);

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

describe('a title from the name of a file', () => {
  it.each([
    ['my_first_book', 'my first book'],
    ['my-first-chess-book', 'my first chess book'],
    ['Najdorf-Sicilian', 'Najdorf-Sicilian'],
    ['Alder - My 40 Best', 'Alder - My 40 Best'],
    ['Endings  (2nd edition)', 'Endings (2nd edition)'],
    ['---', '---'],
  ])('writes %s as %s', (name, title) => {
    expect(titleFromFile(name)).toBe(title);
  });
});

describe('the name of a book', () => {
  it('is what the reader calls it, and goes back to the file when that is taken away', async () => {
    await addBook(book('a', 'scan_0042'), bytes);
    expect(await storedTitle('a')).toBe('scan 0042');
    await renameBook('a', '  Rook   endings ');
    expect((await listBooks())[0]).toMatchObject({ name: 'scan_0042', title: 'Rook endings' });
    expect(await storedTitle('a')).toBe('Rook endings');
    await renameBook('a', ' ');
    expect((await listBooks()).map(bookTitle)).toEqual(['scan 0042']);
    expect((await listBooks())[0]).not.toHaveProperty('title');
  });

  it('is unknown for a book that is not in the library', async () => {
    expect(await storedTitle('b')).toBeNull();
  });
});

describe('a cover', () => {
  /** A page of one color with a share of it in another. */
  const page = (paper: [number, number, number], ink: [number, number, number], share: number) => {
    const pixels = new Uint8ClampedArray(4000);
    for (let i = 0; i < 1000; i++) pixels.set([...(i < share * 1000 ? ink : paper), 255], i * 4);
    return pixels;
  };

  it('is told from a page of words by how much bare paper there is', () => {
    expect(shareOfPaper(page([255, 255, 255], [20, 20, 20], 0.1))).toBeCloseTo(0.9);
    // Old paper is yellow, and not all of it alike.
    expect(shareOfPaper(page([238, 228, 205], [225, 214, 190], 0.4))).toBeCloseTo(1);
    expect(shareOfPaper(page([30, 80, 140], [240, 200, 60], 0.4))).toBe(0);
    expect(shareOfPaper(page([255, 255, 255], [30, 80, 140], 0.6))).toBeCloseTo(0.4);
  });

  it('that is drawn has the first good diagram with enough on it', () => {
    const moves = played('e4 e5 Nf3');
    const ending = { ...printedAfter(moves[0]!, 'ending'), placement: '8/8/4k3/8/8/4K3/4P3/8' };
    const broken = { ...printedAfter(moves[0]!, 'broken'), issues: ['kings' as never] };
    const good = printedAfter(moves[2]!, 'good');
    expect(coverPositionOf(bookOf(moves, [broken, ending, good]))).toBe(good.placement);
    expect(coverPositionOf(bookOf(moves, [broken, ending]))).toBe(ending.placement);
    expect(coverPositionOf(bookOf(moves, [broken]))).toBeNull();
  });

  it('goes by what is on the list to check, whatever a version made of how sure it was', () => {
    const moves = played('e4 e5 Nf3');
    const first = { ...printedAfter(moves[1]!, 'first'), confidence: 0.2 };
    const second = printedAfter(moves[2]!, 'second');
    const book = bookOf(moves, [first, second]);
    expect(coverPositionOf(book)).toBe(first.placement);
    const review = [{ id: 'r', reason: 'low-confidence-diagram' as const, page: 0, box: first.box, targetId: 'first' }];
    expect(coverPositionOf({ ...book, review })).toBe(second.placement);
  });

  it('gets that position as soon as the book is analyzed', async () => {
    const moves = played('e4 e5');
    const diagram = printedAfter(moves[1]!, 'd');
    await addBook(book('hash'), bytes);
    await saveOverlay(bookOf(moves, [diagram]));
    expect((await listBooks())[0]!.coverPosition).toBe(diagram.placement);
  });

  it('of a book from an earlier version is drawn again once, and never lost', async () => {
    await addBook({ ...book('a'), cover: 'old' }, bytes);
    let drawn = 0;
    const draw = async () => {
      drawn++;
      return { cover: null, isCoverPlain: true };
    };
    await refreshCover('a', draw);
    await refreshCover('a', draw);
    expect(drawn).toBe(1);
    expect((await listBooks())[0]).toMatchObject({ cover: 'old', isCoverPlain: true });
  });

  it('keeps its color', () => {
    expect(clothOf('abc')).toBe(clothOf('abc'));
    expect(new Set(Array.from({ length: 60 }, (_, i) => clothOf(`book ${i}`))).size).toBe(CLOTHS);
  });
});

describe('days', () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

  it('are counted by the calendar, and not by hours', () => {
    expect(daysBetween(at(30, 1), at(29, 23))).toBe(-1);
    expect(daysBetween(at(30, 1), at(30, 23))).toBe(0);
    // The clocks may change in between.
    expect(daysBetween(new Date(2026, 2, 28, 12).getTime(), new Date(2026, 2, 30, 12).getTime())).toBe(2);
  });

  it('are said in words', () => {
    expect(whenOf(at(29, 23), at(30, 1), 'tr')).toBe('dün');
    expect(whenOf(at(30, 2), at(30, 1), 'en')).toBe('today');
    expect(whenOf(at(1, 12), at(30, 12), 'en')).toBe('4 weeks ago');
  });
});

describe('the next repeat', () => {
  it('is the first saved position that is not due yet', () => {
    const position = (dueAt: number) => ({ kind: 'position', createdAt: 0, review: { step: 1, dueAt, lastAt: 0 } });
    expect(nextRepeatAt([position(50), position(300), position(200), { kind: 'note', createdAt: 0 }], 100)).toBe(200);
    expect(nextRepeatAt([position(50)], 100)).toBeNull();
  });
});
