import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DrawShape } from 'chessground/draw';
import { boardRect, enlargedRect, isSmallBoard, toolsPlace, type PixelRect } from '../core/pageBoard';
import { Board, type Promotion } from './Board';
import { useI18n } from './I18nContext';

/** As wide as a column of them, and as high as a row. */
const TOOLS_WIDTH = 30;
const TOOLS_GAP = 4;
const ENOUGH_IN_VIEW = 0.7;

/** What the board on the page shows, which is always what the board beside it shows. */
export interface LiveBoard {
  diagramId: string;
  fen: string;
  lastMove?: [string, string] | undefined;
  arrows: readonly DrawShape[];
  drawn: readonly string[];
  onDraw: (drawn: string[]) => void;
  /** Whether most of it is in view, which on an enlarged page it may not be. */
  onSeen: (isSeen: boolean) => void;
  resetKey: number;
  isPreview: boolean;
  onUserMove: (from: string, to: string, promotion?: Promotion) => void;
  onStepBack: () => void;
  onStepForward: () => void;
  /** While the reader looks for the moves, stepping would show them. */
  canStep: boolean;
  /** How the last guess went, in a few words. */
  note: string | null;
  /** The book prints this diagram with Black at the bottom, and so is the board in its place. */
  isFromBlack: boolean;
  isBlindfold: boolean;
  /** Gives the move to the other side, where the book does not say whose it is. */
  onSwitchSide: (() => void) | null;
}

interface PageBoardProps {
  board: LiveBoard;
  /** Where the diagram is drawn on the page. */
  place: PixelRect;
  page: { width: number; height: number };
  /** The printed diagram, shown again to compare it with. */
  isPrintShown: boolean;
  onPrintShown: (isShown: boolean) => void;
  /** Offers to solve the diagram, while its line has not been started. */
  onSolve: (() => void) | null;
}

/** A diagram of the book come to life: a board in the place of its drawing, with its tools beside it. */
export function PageBoard({ board, place, page, isPrintShown, onPrintShown, onSolve }: PageBoardProps) {
  const { t } = useI18n();
  const [isEnlarged, setIsEnlarged] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const { onSeen } = board;
  // Taken to be in view until the browser says it is not, as nothing should flash up while it is being drawn.
  useEffect(() => {
    if (isPrintShown) onSeen(false);
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((seen) => onSeen(seen[seen.length - 1]!.intersectionRatio >= ENOUGH_IN_VIEW), { threshold: [0, ENOUGH_IN_VIEW, 1] });
    if (frame.current) observer?.observe(frame.current);
    return () => {
      observer?.disconnect();
      onSeen(true);
    };
  }, [isPrintShown, onSeen]);
  const printed = boardRect(place);
  const rect = isEnlarged && !isPrintShown ? enlargedRect(printed, page) : printed;
  const isWhiteToMove = board.fen.split(' ')[1] !== 'b';
  const tools = toolsPlace(rect, page, { width: TOOLS_WIDTH, gap: TOOLS_GAP });

  return (
    // What is done here is no selection of the page's words.
    <div className="page-board-layer" onPointerUp={(event) => event.stopPropagation()}>
      {!isPrintShown && (
        <div ref={frame} className={`page-board${isEnlarged ? ' enlarged' : ''}`} style={rect}>
          {/* Turned as the book prints it, whichever way the board beside it is turned. */}
          <Board orientation={board.isFromBlack ? 'black' : 'white'} isBlindfold={board.isBlindfold} fen={board.fen} lastMove={board.lastMove} onUserMove={board.onUserMove} drawn={board.drawn} onDraw={board.onDraw} resetKey={board.resetKey} arrows={board.arrows} isPreview={board.isPreview} hasCoordinates={false} />
        </div>
      )}

      <div className={`page-board-tools${tools.isBelow ? ' row' : ''}`} style={{ left: tools.left, top: tools.top }} role="toolbar" aria-label={t('Board on the page')}>
        {!isPrintShown && (
          <>
            {/* Among the tools, since the moves to find are often printed right under the diagram. */}
            {onSolve && (
              <ToolButton label={t('Solve')} className="solve" onClick={onSolve}>
                <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3z" />
              </ToolButton>
            )}
            {board.onSwitchSide ? (
              <button type="button" className="unsure" onClick={board.onSwitchSide} aria-label={isWhiteToMove ? t('Give the move to Black') : t('Give the move to White')} title={t('The book does not say whose move it is. Click to give it to the other side.')}>
                <span className={`turn-dot ${isWhiteToMove ? 'white' : 'black'}`} aria-hidden="true" />
              </button>
            ) : (
              <span className="page-board-turn" title={isWhiteToMove ? t('White to move') : t('Black to move')}>
                <span className={`turn-dot ${isWhiteToMove ? 'white' : 'black'}`} aria-hidden="true" />
              </span>
            )}
            {board.canStep && (
              <>
                <ToolButton label={t('Previous move')} onClick={board.onStepBack}>
                  <path d="M19 12H5M11 6l-6 6 6 6" />
                </ToolButton>
                <ToolButton label={t('Next move')} onClick={board.onStepForward}>
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </ToolButton>
              </>
            )}
            {isSmallBoard(printed.width) && (
              <ToolButton label={isEnlarged ? t('Back to the size of the diagram') : t('Enlarge the board')} isPressed={isEnlarged} onClick={() => setIsEnlarged(!isEnlarged)}>
                {isEnlarged ? <path d="M20 4l-6 6M14 5v5h5M4 20l6-6M10 19v-5H5" /> : <path d="M14 10l6-6M15 4h5v5M10 14l-6 6M9 20H4v-5" />}
              </ToolButton>
            )}
          </>
        )}
        <ToolButton label={isPrintShown ? t('Show the live board') : t('Show the printed diagram')} isPressed={isPrintShown} onClick={() => onPrintShown(!isPrintShown)}>
          <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" />
          <circle cx="12" cy="12" r="2.8" />
        </ToolButton>
      </div>

      {board.note && (
        <div className="page-board-below" style={{ left: rect.left, top: rect.top + rect.height + TOOLS_GAP + (tools.isBelow ? TOOLS_WIDTH + TOOLS_GAP : 0) }}>
          <span className="page-board-note" aria-hidden="true">
            {board.note}
          </span>
        </div>
      )}
    </div>
  );
}

function ToolButton({ label, isPressed, className, onClick, children }: { label: string; isPressed?: boolean; className?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={className} aria-label={label} title={label} aria-pressed={isPressed} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}
