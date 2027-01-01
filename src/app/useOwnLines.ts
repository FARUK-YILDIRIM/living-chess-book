import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { bookAnchor, carryOver, nodeAt, type BoardPlace } from '../core/annotatedLine';
import { samePosition, type Anchor } from '../core/notebook';
import { moveAt } from '../core/overlay';
import { alongBook, findTrial, goesOn, isSameTrial, keepTrial, movesOf, ownFen, ownLineOf, playAlong, playOwn, type OwnLine, type Trial } from '../core/ownLine';
import type { BookOverlay, MoveNode } from '../core/types';
import type { LineMove } from '../core/uci';
import type { Promotion } from './Board';
import type { BoardState } from './boardState';

interface Options {
  bookHash: string | null;
  overlay: BookOverlay;
  board: BoardState;
  setBoard: Dispatch<SetStateAction<BoardState>>;
  /** The book's position where the board stands, under anything the reader tries. */
  bookFen: string;
  /** The page on the screen, which what is tried belongs to as a note does. */
  page: number;
  /** Practice is about one position, and what is tried there is not kept beside the book. */
  isRemembered: boolean;
  /** Puts the board on a move of the book, and leaves the page as it is. */
  followTo: (move: MoveNode) => void;
  resetBoard: () => void;
  keepLine: (anchor: Anchor) => Promise<boolean>;
}

/**
 * The moves a reader tries for themselves. They stand in the list beside the book's until the book is
 * closed, so that an idea can be left and come back to, and in the notebook once they are kept.
 */
export function useOwnLines({ bookHash, overlay, board, setBoard, bookFen, page, isRemembered, followTo, resetBoard, keepLine }: Options) {
  const [trials, setTrials] = useState<readonly Trial[]>([]);
  useEffect(() => setTrials([]), [bookHash]);

  // A correction can change the position under a line, and a new analysis the names of its place.
  useEffect(() => {
    setTrials((all) => {
      const carried = all.map((trial) => carryOver(overlay, trial));
      return carried.every((trial, i) => trial === all[i]) ? all : carried;
    });
  }, [overlay]);

  // And so for the line on the board, which goes back to the book when its moves no longer fit.
  const node = nodeAt(overlay, board);
  const before = useRef({ node, bookFen });
  useEffect(() => {
    const was = before.current;
    before.current = { node, bookFen };
    if (was.node !== node || samePosition(was.bookFen, bookFen)) return;
    setBoard((now) => {
      if (!now.own || !samePosition(now.own.start, was.bookFen)) return now;
      const moves = movesOf(
        bookFen,
        now.own.moves.map((move) => move.san),
      );
      return { ...now, own: moves && { start: bookFen, moves, at: now.own.at } };
    });
  }, [node, bookFen, setBoard]);

  /** Plays moves on the board, in the book for as long as they are the book's. `from` is another position than the board's. */
  const play = useCallback(
    (moves: readonly LineMove[], from?: string) => {
      const trialFrom = (place: BoardPlace, start: string, line: readonly LineMove[]): Trial => ({
        anchor: { ...bookAnchor(overlay, place, page), bookFen: start, fen: line[line.length - 1]!.fen, line: line.map((move) => move.san) },
      });
      if (!moves.length) return;
      let own: OwnLine | null = from ? { start: from, moves: [], at: 0 } : board.own;
      let rest = moves;
      let place: BoardPlace = board;
      if (!own) {
        // At a diagram whose line is not in sight yet, following the book would give its answer away.
        const isLineShown = Boolean(board.startOf || moveAt(overlay, board));
        const along = isLineShown ? alongBook(overlay, board, moves) : { last: null, rest: moves };
        rest = along.rest;
        if (along.last) {
          followTo(along.last);
          place = { moveId: along.last.id, diagramId: along.last.diagramId };
        }
        if (!rest.length) return;
        const start = along.last?.fen ?? bookFen;
        const known = findTrial(trials, trialFrom(place, start, rest));
        own = { start, moves: known ? ownLineOf(known.anchor).moves : [], at: 0 };
      }
      const next = playAlong(own, rest);
      setBoard((now) => ({ ...now, own: next }));
      // What starts from a threat has no place in the book.
      const isFromBook = !from && (!board.own || samePosition(board.own.start, bookFen));
      if (isFromBook && isRemembered) setTrials((all) => keepTrial(all, trialFrom(place, next.start, next.moves)));
    },
    [overlay, board, bookFen, page, trials, isRemembered, followTo, setBoard],
  );

  const tryMove = useCallback(
    (from: string, to: string, promotion?: Promotion) => {
      const here = board.own ? ownFen(board.own) : bookFen;
      const played = playOwn({ start: here, moves: [], at: 0 }, from, to, promotion);
      if (played) play(played.moves);
      else resetBoard();
    },
    [board.own, bookFen, play, resetBoard],
  );

  const drop = useCallback(
    (trial: Trial) => {
      setTrials((all) => all.filter((other) => !isSameTrial(other, trial)));
      const { start, moves } = ownLineOf(trial.anchor);
      setBoard((now) => (now.own && samePosition(now.own.start, start) && goesOn(moves, now.own.moves) ? { ...now, own: null } : now));
    },
    [setBoard],
  );

  /** Puts a line into the notebook. There it stays, and it no longer takes the place of another try. */
  const keep = useCallback(
    async (trial: Trial) => {
      if (await keepLine(trial.anchor)) setTrials((all) => all.filter((other) => !isSameTrial(other, trial)));
    },
    [keepLine],
  );

  return { trials, play, tryMove, drop, keep };
}

export type OwnLines = ReturnType<typeof useOwnLines>;
