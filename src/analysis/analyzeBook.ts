import { analyzeWords, type DiagramReading } from '../core/book';
import { sidesFromMarks } from '../core/turnMarks';
import type { BookOverlay, Word } from '../core/types';
import type { FoundBoard } from '../pdf/pageReader';
import { agreement, squaresOf, turnedAround } from '../core/orientation';
import { calibrate, classifyBook, learnFromPositions, type Calibration } from '../vision/classifySquares';
import { checkPlacement, placementFromLabels } from '../vision/placement';

export interface RawBook {
  bookHash: string;
  pageWords: Word[][];
  boards: FoundBoard[];
}

export type AnalysisProgress = (stage: 'diagrams' | 'moves', done: number, total: number) => void;

export function diagramsFromBoards(boards: readonly FoundBoard[], calibration: Calibration): DiagramReading[] {
  const results = classifyBook(
    boards.map((b) => b.tiles),
    calibration,
  );
  const marked = sidesFromMarks(boards.map((b) => b.marks), boards.map((b) => b.sideToMove), boards.map((b) => b.turned)); // prettier-ignore
  return boards.map((board, index) => {
    const side = board.sideToMove ?? marked[index]!;
    const result = results[index]!;
    const placement = placementFromLabels(result.labels);
    return {
      id: `d${board.page}-${index}`,
      page: board.page,
      box: board.box,
      placement,
      sideToMove: side,
      ...(side ? { sideFrom: board.sideToMove ? ('caption' as const) : ('mark' as const) } : {}),
      turned: board.turned,
      label: board.label,
      issues: checkPlacement(placement),
      confidence: result.confidence,
      sureness: result.sureness,
    };
  });
}

/** A square or two may be misjudged, but no more, for a diagram to show the position it is taken for. */
const MIN_SAME_OCCUPIED = 63;

/** A placement with every piece made a pawn, so that only what is empty tells two apart. */
const occupied = (placement: string) => placement.replace(/[a-z]/gi, 'p');

/**
 * Turns a book's words and boards into an overlay. Pass a calibration to reuse a
 * reader's corrections, otherwise the app works one out itself.
 */
export function analyzeBook(
  raw: RawBook,
  givenCalibration?: Calibration,
  onProgress?: AnalysisProgress,
): { overlay: BookOverlay; calibration: Calibration } {
  onProgress?.('diagrams', 0, 2);
  let calibration = givenCalibration ?? calibrate(raw.boards.map((b) => b.tiles));
  onProgress?.('diagrams', 1, 2);
  let readings = diagramsFromBoards(raw.boards, calibration);
  onProgress?.('diagrams', 2, 2);

  const read = () => analyzeWords({ pages: raw.pageWords, diagrams: readings }, (done, total) => onProgress?.('moves', done, total));
  let words = read();
  // Games teach what the book's pieces look like, and a book in a strange type is then read again.
  const lessons = words.expected.flatMap(({ diagram, placements }) => {
    // Which squares are empty can be seen in any type, so that tells which position it is.
    const seen = occupied(readings[diagram]!.placement);
    const fit = placements.flatMap((placement) => [placement, turnedAround(placement)]).find((placement) => agreement(occupied(placement), seen) >= MIN_SAME_OCCUPIED);
    return fit ? [{ board: diagram, labels: [...squaresOf(fit)] }] : [];
  });
  const learned = givenCalibration ? null : learnFromPositions(calibration, lessons);
  if (learned) {
    calibration = learned;
    readings = diagramsFromBoards(raw.boards, calibration);
    words = read();
  }

  return {
    calibration,
    overlay: {
      schemaVersion: 1,
      bookHash: raw.bookHash,
      pageCount: raw.pageWords.length,
      diagrams: words.diagrams,
      moves: words.moves,
      review: words.review,
    },
  };
}
