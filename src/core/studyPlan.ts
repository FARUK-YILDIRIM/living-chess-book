/** What the reader wants to do each day. */
export interface PlanSettings {
  /** The books new diagrams come from, or null for whichever was opened last. */
  books: readonly string[] | null;
  newPerDay: number;
}

export interface BookStudy {
  hash: string;
  name: string;
  /** Saved positions that are due. */
  due: number;
  /** Diagrams with moves that are not solved yet. */
  unsolved: number;
}

export interface StudyStep {
  hash: string;
  name: string;
  kind: 'practice' | 'solve';
  count: number;
}

export const DEFAULT_PLAN: PlanSettings = { books: null, newPerDay: 5 };
export const NEW_PER_DAY = [0, 3, 5, 10, 20] as const;

/** The books of a plan among those of the library, which are given with the last opened first. */
export function booksInPlan<T extends { hash: string }>(books: readonly T[], { books: chosen }: PlanSettings): T[] {
  return chosen === null ? books.slice(0, 1) : books.filter((book) => chosen.includes(book.hash));
}

/**
 * What is left to do today, step by step: first what would otherwise be forgotten, and then something
 * new. A book that has both comes last among the repeats, so that the reader need not go back to it.
 */
export function stepsForToday(books: readonly BookStudy[], settings: PlanSettings, solvedToday: number): StudyStep[] {
  let left = Math.max(0, settings.newPerDay - solvedToday);
  const fresh = booksInPlan(books, settings).flatMap((book): StudyStep[] => {
    const count = Math.min(left, book.unsolved);
    left -= count;
    return count ? [{ hash: book.hash, name: book.name, kind: 'solve', count }] : [];
  });
  const next = fresh[0]?.hash;
  const repeats = books
    .filter((book) => book.due > 0)
    .map((book): StudyStep => ({ hash: book.hash, name: book.name, kind: 'practice', count: book.due }))
    .sort((a, b) => Number(a.hash === next) - Number(b.hash === next));
  return [...repeats, ...fresh];
}

/** Adds a book to a plan or takes it out, starting from what the plan stands for now. */
export function withBook(settings: PlanSettings, books: readonly { hash: string }[], hash: string, isIn: boolean): PlanSettings {
  const now = booksInPlan(books, settings).map((book) => book.hash).filter((other) => other !== hash);
  return { ...settings, books: isIn ? [...now, hash] : now };
}

/** What is left of a plan when a book is removed. With no book of its own, it goes by whichever was opened last again. */
export function withoutBook(settings: PlanSettings, hash: string): PlanSettings {
  if (!settings.books?.includes(hash)) return settings;
  const books = settings.books.filter((other) => other !== hash);
  return { ...settings, books: books.length ? books : null };
}

export function planFrom(text: string | null): PlanSettings {
  try {
    const stored = JSON.parse(text ?? 'null') as Partial<PlanSettings> | null;
    const books = Array.isArray(stored?.books) ? stored.books.filter((hash): hash is string => typeof hash === 'string') : null;
    const newPerDay = NEW_PER_DAY.find((count) => count === stored?.newPerDay) ?? DEFAULT_PLAN.newPerDay;
    return { books, newPerDay };
  } catch {
    return DEFAULT_PLAN;
  }
}
