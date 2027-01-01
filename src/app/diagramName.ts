import type { MessageKey, MessageParams } from './i18n';

const NAMES: Readonly<Record<string, MessageKey>> = {
  diagram: 'Diagram {number}',
  exercise: 'Exercise {number}',
  problem: 'Problem {number}',
  puzzle: 'Puzzle {number}',
  position: 'Position {number}',
  example: 'Example {number}',
  test: 'Test {number}',
  game: 'Game {number}',
};

/** A diagram by its own number, in the reader's language, or just as a diagram when it has none. */
export function diagramName(label: string | null, t: (key: MessageKey, params?: MessageParams) => string): string {
  const [kind = '', number] = label?.split(' ') ?? [];
  const key = NAMES[kind];
  if (key && number) return t(key, { number });
  return label ?? t('Diagram');
}
