/** An arrow the reader drew on the board, or a circle when it leads nowhere. */
export interface DrawnShape {
  orig: string;
  dest?: string | undefined;
  brush?: string | undefined;
}

/** The colors PGN files have letters for, which are also those the board draws with. */
const COLORS: Readonly<Record<string, string>> = { G: 'green', R: 'red', B: 'blue', Y: 'yellow' };
const LETTERS = Object.fromEntries(Object.entries(COLORS).map(([letter, color]) => [color, letter]));
const WRITTEN = /^([GRBY])([a-h][1-8])([a-h][1-8])?$/;
const SQUARE = /^[a-h][1-8]$/;

/** Arrows and circles as PGN files write them, such as `Ge2e4` and `Rd5`. */
export function writeDrawn(shapes: readonly DrawnShape[]): string[] {
  return shapes.flatMap(({ orig, dest, brush }) => {
    const letter = LETTERS[brush ?? 'green'];
    return letter && SQUARE.test(orig) && (!dest || SQUARE.test(dest)) ? [`${letter}${orig}${dest && dest !== orig ? dest : ''}`] : [];
  });
}

/** What was written, to be drawn again. Anything else in it is left out. */
export function readDrawn(written: readonly string[] | undefined): DrawnShape[] {
  return (written ?? []).flatMap((text) => {
    const [, letter, orig, dest] = WRITTEN.exec(text) ?? [];
    return letter && orig ? [{ orig, brush: COLORS[letter]!, ...(dest ? { dest } : {}) }] : [];
  });
}

/** For the comment on a move in a PGN file, where other programs draw them too. */
export function drawnInPgn(written: readonly string[] | undefined): string {
  const known = (written ?? []).filter((text) => WRITTEN.test(text));
  const part = (name: string, shapes: string[]) => (shapes.length ? `[%${name} ${shapes.join(',')}]` : '');
  return part('csl', known.filter((text) => text.length === 3)) + part('cal', known.filter((text) => text.length === 5));
}
