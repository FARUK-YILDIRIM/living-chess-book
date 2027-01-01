import type { DrawShape } from 'chessground/draw';
import { useEffect } from 'react';
import { Board, type Promotion } from './Board';
import { Icon } from './Icon';
import { useI18n } from './I18nContext';
import { useFloating } from './useFloating';

const PLACE_KEY = 'chess-coach.small-board-place';

interface SmallBoardProps {
  name: string | null;
  /** The last of the reader's own moves, while the board shows them. */
  ownMove: string | null;
  fen: string;
  lastMove?: [string, string] | undefined;
  orientation: 'white' | 'black';
  arrows: readonly DrawShape[];
  drawn: readonly string[];
  onDraw: (drawn: string[]) => void;
  resetKey: number;
  isBlindfold: boolean;
  onUserMove: (from: string, to: string, promotion?: Promotion) => void;
  onStepBack: () => void;
  onStepForward: () => void;
  onBackToBook: (() => void) | null;
  onOpen: () => void;
  onClose: () => void;
  /** How far to the right of its usual place it rests, beside the page. */
  onPlaced: (x: number) => void;
}

/**
 * Shows the position while the board's own column is closed and no board on the page does. A reader who
 * wants the page alone can still click a move and see where it leads. See ADR-0034.
 */
export function SmallBoard(props: SmallBoardProps) {
  const { name, ownMove, fen, lastMove, orientation, arrows, drawn, onDraw, resetKey, isBlindfold, onUserMove, onStepBack, onStepForward, onBackToBook, onOpen, onClose, onPlaced } = props;
  const { t } = useI18n();
  const floating = useFloating<HTMLElement>(PLACE_KEY);
  useEffect(() => onPlaced(floating.restX), [floating.restX, onPlaced]);
  const isWhiteToMove = fen.split(' ')[1] !== 'b';
  return (
    <section ref={floating.box} className="small-board" style={floating.style} aria-label={t('Board')}>
      <header title={t('Drag to move. Double-click to put it back.')} {...floating.head}>
        <span className="turn" title={isWhiteToMove ? t('White to move') : t('Black to move')}>
          <span className={`turn-dot ${isWhiteToMove ? 'white' : 'black'}`} aria-hidden="true" />
          <span className="turn-name">{isWhiteToMove ? t('White') : t('Black')}</span>
        </span>
        <strong>{name ?? t('Board')}</strong>
        {ownMove && <span className="small-board-own">{ownMove}</span>}
        <span className="controls-gap" />
        <button type="button" className="quiet icon-button" aria-label={t('Show the board beside the page')} title={`${t('Show the board beside the page')} (T)`} onClick={onOpen}>
          <Icon name="enlarge" size={15} />
        </button>
        <button type="button" className="quiet icon-button" aria-label={t('Close')} title={t('Close')} onClick={onClose}>
          <Icon name="close" size={15} />
        </button>
      </header>
      <Board fen={fen} lastMove={lastMove} onUserMove={onUserMove} resetKey={resetKey} orientation={orientation} arrows={arrows} drawn={drawn} onDraw={onDraw} isBlindfold={isBlindfold} hasCoordinates={false} />
      <footer>
        <button type="button" onClick={onStepBack} aria-label={t('Previous move')} title={`${t('Previous move')} (←)`}>
          <Icon name="previous" size={16} />
        </button>
        <button type="button" onClick={onStepForward} aria-label={t('Next move')} title={`${t('Next move')} (→)`}>
          <Icon name="next" size={16} />
        </button>
        <span className="controls-gap" />
        {onBackToBook && (
          <button type="button" className="back-to-book" onClick={onBackToBook}>
            {t('Back to the book')}
          </button>
        )}
      </footer>
    </section>
  );
}
