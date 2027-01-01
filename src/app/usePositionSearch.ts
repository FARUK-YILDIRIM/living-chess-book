import { useEffect, useState } from 'react';
import { findPosition, type PositionHit } from '../core/positions';
import { bookTitle, listBooks, loadOverlay } from './store';

export interface BookHits {
  hash: string;
  name: string;
  hits: PositionHit[];
}

/** Stepping through moves changes the position many times a second, and only where it stops is worth looking up. */
const SETTLE_MS = 250;

/** Looks a position up in the reader's other books, one by one, for as long as it is asked for. */
export function usePositionSearch(fen: string | null, currentHash: string | null): { books: BookHits[]; isSearching: boolean } {
  const [state, setState] = useState<{ books: BookHits[]; isSearching: boolean }>({ books: [], isSearching: false });
  useEffect(() => {
    setState({ books: [], isSearching: fen !== null });
    if (fen === null) return;
    let isCurrent = true;
    const search = async () => {
      const found: BookHits[] = [];
      for (const book of await listBooks()) {
        if (book.hash === currentHash || book.moves === null) continue;
        const overlay = await loadOverlay(book.hash);
        if (!isCurrent) return;
        const hits = overlay ? findPosition(overlay, fen) : [];
        if (!hits.length) continue;
        found.push({ hash: book.hash, name: bookTitle(book), hits });
        setState({ books: found.slice(), isSearching: true });
      }
      if (isCurrent) setState({ books: found, isSearching: false });
    };
    const timer = setTimeout(() => {
      search().catch(() => {
        if (isCurrent) setState((so) => ({ ...so, isSearching: false }));
      });
    }, SETTLE_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [fen, currentHash]);
  return state;
}
