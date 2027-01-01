import { Chess, type Square } from 'chess.js';
import { Chessground } from 'chessground';
import type { Api } from 'chessground/api';
import type { DrawShape } from 'chessground/draw';
import type { Key } from 'chessground/types';
import { useEffect, useRef, useState } from 'react';
import { readDrawn, writeDrawn } from '../core/drawn';
import type { MessageKey } from './i18n';
import { useI18n } from './I18nContext';

/** What a pawn can become, in the letters moves are written with. */
export type Promotion = 'q' | 'r' | 'b' | 'n';

const PROMOTIONS: readonly { piece: Promotion; role: string; name: MessageKey }[] = [
  { piece: 'q', role: 'queen', name: 'Promote to a queen' },
  { piece: 'n', role: 'knight', name: 'Promote to a knight' },
  { piece: 'r', role: 'rook', name: 'Promote to a rook' },
  { piece: 'b', role: 'bishop', name: 'Promote to a bishop' },
];

interface BoardProps {
  fen: string;
  lastMove?: [string, string] | undefined;
  /** A pawn that reaches the last rank comes with what the reader makes of it. */
  onUserMove: (from: string, to: string, promotion?: Promotion) => void;
  /** A change puts the board back on `fen`, after a move that did not count. */
  resetKey?: number;
  orientation?: 'white' | 'black';
  /** Arrows the app draws, such as the engine's best moves. */
  arrows?: readonly DrawShape[];
  /** Arrows and circles of the reader's own, made with the right mouse button. See `Anchor.drawn`. */
  drawn?: readonly string[];
  onDraw?: (drawn: string[]) => void;
  /** A position only looked at, as while a line is pointed at. Nothing can be moved then. */
  isPreview?: boolean;
  /** The letters and numbers at its edges, which a small board has no room for. */
  hasCoordinates?: boolean;
  /** Hides the pieces, for a reader who follows them in their head. */
  isBlindfold?: boolean;
}

function legalDestinations(fen: string): Map<Key, Key[]> {
  const destinations = new Map<Key, Key[]>();
  try {
    const chess = new Chess(fen);
    for (const move of chess.moves({ verbose: true })) {
      const list = destinations.get(move.from as Square as Key) ?? [];
      list.push(move.to as Square as Key);
      destinations.set(move.from as Square as Key, list);
    }
  } catch {
    // An unreadable diagram can be shown, but no moves can be tried on it.
  }
  return destinations;
}

/** The live board. Readers can try their own moves on it from any position. */
export function Board({ fen, lastMove, onUserMove, resetKey = 0, orientation = 'white', arrows = NO_ARROWS, drawn = NOTHING_DRAWN, onDraw, isPreview = false, hasCoordinates = true, isBlindfold = false }: BoardProps) {
  const { t } = useI18n();
  const element = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  /** A pawn on the last rank, waiting for the reader to say what it becomes. */
  const [promoting, setPromoting] = useState<{ from: string; to: string; size: number } | null>(null);
  const onMoveRef = useRef<BoardProps['onUserMove']>(onUserMove);
  onMoveRef.current = (from, to) => {
    // The squares are whole pixels, so the board can be a little smaller than the room it has.
    if (isPromotion(fen, from, to)) setPromoting({ from, to, size: element.current?.querySelector('cg-container')?.clientWidth ?? 0 });
    else onUserMove(from, to);
  };

  const onDrawRef = useRef(onDraw);
  onDrawRef.current = onDraw;

  useEffect(() => {
    if (!element.current) return;
    api.current = Chessground(element.current, {
      coordinates: hasCoordinates,
      drawable: { onChange: (shapes) => onDrawRef.current?.(writeDrawn(shapes)) },
      movable: {
        free: false,
        showDests: true,
        events: { after: (from, to) => onMoveRef.current(from, to) },
      },
      animation: { enabled: true, duration: 150 },
    });
    return () => {
      api.current?.destroy();
      api.current = null;
    };
  }, []);

  useEffect(() => {
    setPromoting(null);
    const side = fen.split(' ')[1] === 'b' ? 'black' : 'white';
    api.current?.set({
      fen: fen.split(' ')[0]!,
      turnColor: side,
      orientation,
      check: isInCheck(fen),
      lastMove: lastMove as [Key, Key] | undefined,
      movable: { color: isPreview ? undefined : side, dests: isPreview ? new Map() : legalDestinations(fen) },
    });
  }, [fen, lastMove, resetKey, orientation, isPreview]);

  useEffect(() => {
    api.current?.setAutoShapes([...arrows]);
  }, [arrows]);

  // Below the position, as setting that wipes the board clean.
  useEffect(() => {
    api.current?.setShapes(readDrawn(drawn) as DrawShape[]);
  }, [drawn, fen, lastMove, resetKey, orientation, isPreview]);

  // Chessground puts classes of its own on this element, which a className from here would wipe out.
  // why: W-00C9B8
  useEffect(() => {
    element.current?.classList.toggle('previewing', isPreview);
    element.current?.classList.toggle('blindfold', isBlindfold);
  }, [isPreview, isBlindfold]);

  // Chessground remembers where it is on the screen, and hears of scrolling and of a new size, but not
  // of a page that moved aside when the notebook opened. A press then lands on another square.
  const board = <div className="board" ref={element} onPointerDownCapture={() => api.current?.state.dom.bounds.clear()} />;
  const color = fen.split(' ')[1] === 'b' ? 'black' : 'white';
  const column = promoting ? promoting.to.charCodeAt(0) - 97 : 0;
  const takeBack = () => {
    setPromoting(null);
    api.current?.set({ fen: fen.split(' ')[0]!, turnColor: color, lastMove: lastMove as [Key, Key] | undefined, movable: { color, dests: legalDestinations(fen) } });
  };
  return (
    <div className="board-frame">
      {board}
      {promoting && (
        <div
          className="promotion"
          style={{ width: promoting.size, height: promoting.size }}
          // Anywhere else on the board takes the move back.
          onClick={takeBack}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            // Escape means only this move, and not the practice it is part of.
            event.stopPropagation();
            takeBack();
          }}
        >
          <div className="promotion-choices cg-wrap" role="group" aria-label={t('What the pawn becomes')} style={{ left: `${(orientation === 'black' ? 7 - column : column) * 12.5}%`, ...(color === orientation ? { top: 0 } : { bottom: 0, flexDirection: 'column-reverse' }) }}>
            {PROMOTIONS.map(({ piece, role, name }) => (
              <button
                key={piece}
                type="button"
                autoFocus={piece === 'q'}
                aria-label={t(name)}
                title={t(name)}
                onClick={(event) => {
                  event.stopPropagation();
                  const { from, to } = promoting;
                  setPromoting(null);
                  onUserMove(from, to, piece);
                }}
                dangerouslySetInnerHTML={{ __html: `<piece class="${role} ${color}"></piece>` }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function isPromotion(fen: string, from: string, to: string): boolean {
  if (!/[18]$/.test(to)) return false;
  try {
    return new Chess(fen).get(from as Square)?.type === 'p';
  } catch {
    return false;
  }
}

const NO_ARROWS: readonly DrawShape[] = [];
const NOTHING_DRAWN: readonly string[] = [];

function isInCheck(fen: string): boolean {
  try {
    return new Chess(fen).inCheck();
  } catch {
    return false;
  }
}
