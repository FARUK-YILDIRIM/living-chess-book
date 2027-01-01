/**
 * What the reader did on each day, as plain counts, so that they can see that they keep at it. It is
 * about no book in particular, and names none. See ADR-0031.
 */
export interface StudyDay {
  /** Diagrams solved for the first time. */
  solved: number;
  /** Saved positions that came back, and how many of them were known. */
  practised: number;
  known: number;
  /** Moves of the book the reader was asked for, and how many they found at the first try. */
  asked: number;
  found: number;
}

/** By day, as `2026-12-30` in the reader's own time. */
export type StudyLog = Readonly<Record<string, StudyDay>>;

export const NO_STUDY: StudyDay = { solved: 0, practised: 0, known: 0, asked: 0, found: 0 };
const FIELDS = Object.keys(NO_STUDY) as (keyof StudyDay)[];
/** Older days say nothing the app shows. */
const DAYS_KEPT = 400;

const pad = (value: number) => String(value).padStart(2, '0');
export const dayOf = (time: number | Date): string => {
  const date = new Date(time);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
};

/** A day some days away from another. Noon keeps clear of the hour that clocks skip or repeat. */
function dayBefore(day: string, days = 1): string {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  return dayOf(new Date(year, month - 1, date - days, 12));
}

export function addToLog(log: StudyLog, day: string, change: Partial<StudyDay>): StudyLog {
  const before = log[day] ?? NO_STUDY;
  const after = Object.fromEntries(FIELDS.map((field) => [field, before[field] + (change[field] ?? 0)])) as unknown as StudyDay;
  const days = Object.entries({ ...log, [day]: after }).sort(([a], [b]) => (a < b ? 1 : -1));
  return Object.fromEntries(days.slice(0, DAYS_KEPT));
}

/** How much was done, whatever it was: a solved diagram, a position practised, a move looked for. */
export const effortOf = (day: StudyDay | undefined): number => (day ? day.practised + Math.max(day.solved, day.asked) : 0);

/** Days in a row up to today. A day that has only begun does not break them yet. */
export function streakOf(log: StudyLog, today: string): number {
  let day = effortOf(log[today]) ? today : dayBefore(today);
  let count = 0;
  while (effortOf(log[day])) {
    count++;
    day = dayBefore(day);
  }
  return count;
}

/** The last days up to today, the oldest first. */
export const recentDays = (log: StudyLog, today: string, count: number): { day: string; effort: number }[] =>
  Array.from({ length: count }, (_, i) => dayBefore(today, count - 1 - i)).map((day) => ({ day, effort: effortOf(log[day]) }));

/** Adds up the last days, for how well things went lately. */
export function totalOf(log: StudyLog, today: string, count: number): StudyDay {
  let total = NO_STUDY;
  for (const { day } of recentDays(log, today, count)) {
    const own = log[day];
    if (own) total = Object.fromEntries(FIELDS.map((field) => [field, total[field] + own[field]])) as unknown as StudyDay;
  }
  return total;
}

/** Reads a saved log. Anything in it that is no count is left out. */
export function logFrom(text: string | null): StudyLog {
  try {
    const parsed: unknown = JSON.parse(text ?? '{}');
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).flatMap(([day, value]) => {
        if (!/^\d{4}-\d\d-\d\d$/.test(day) || typeof value !== 'object' || value === null) return [];
        const counts = value as Partial<Record<keyof StudyDay, unknown>>;
        return [[day, Object.fromEntries(FIELDS.map((field) => [field, Number.isInteger(counts[field]) && (counts[field] as number) > 0 ? counts[field] : 0])) as unknown as StudyDay]];
      }),
    );
  } catch {
    return {};
  }
}
