import { Icon } from './Icon';
import { useI18n } from './I18nContext';

interface BoardHeadProps {
  /** The move or diagram of the book the board stands at, or left from. */
  name: string | null;
  /** Its page, and whether another one is on the screen. */
  page: number | null;
  isPageAway: boolean;
  isWhiteToMove: boolean;
  /** Gives the move to the other side, where the book does not say whose it is. */
  onSwitchSide: (() => void) | null;
  onGoToPage: () => void;
  /** While the board shows moves of the reader's own. */
  onBackToBook: (() => void) | null;
  /** Null while something needs the board, as guessing does. */
  onClose: (() => void) | null;
}

/** Says where in the book the board stands, and whose move it is. */
export function BoardHead({ name, page, isPageAway, isWhiteToMove, onSwitchSide, onGoToPage, onBackToBook, onClose }: BoardHeadProps) {
  const { t } = useI18n();
  const side = <span className="turn-name">{isWhiteToMove ? t('White') : t('Black')}</span>;
  const dot = <span className={`turn-dot ${isWhiteToMove ? 'white' : 'black'}`} aria-hidden="true" />;
  return (
    <header className="board-head">
      {onSwitchSide ? (
        <button type="button" className="turn unsure" onClick={onSwitchSide} title={t('The book does not say whose move it is. Click to give it to the other side.')}>
          {dot}
          {side}?
        </button>
      ) : (
        <span className="turn" title={isWhiteToMove ? t('White to move') : t('Black to move')}>
          {dot}
          {side}
        </span>
      )}
      {name && <strong className="board-name">{name}</strong>}
      {page !== null &&
        (isPageAway ? (
          <button type="button" className="board-page" title={t('Turn to the page of this position')} onClick={onGoToPage}>
            {t('Page {page}', { page: page + 1 })} ↗
          </button>
        ) : (
          <span className="board-page">{t('Page {page}', { page: page + 1 })}</span>
        ))}
      <span className="controls-gap" />
      {onBackToBook && (
        <button type="button" className="back-to-book" title={`${t('From your own moves back to the book')} (Esc)`} onClick={onBackToBook}>
          {t('Back to the book')}
        </button>
      )}
      {onClose && (
        <button type="button" className="quiet icon-button" aria-label={t('Close the board')} title={`${t('Close the board')} (T)`} onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      )}
    </header>
  );
}

interface BoardControlsProps {
  onFirst: () => void;
  onBack: () => void;
  onForward: () => void;
  onLast: () => void;
  isFlipped: boolean;
  onFlip: () => void;
  /** The parts that practice has no use for. A card is about its own position, so nor has it for the arrows. */
  study: {
    isEngineOn: boolean;
    canUseEngine: boolean;
    onEngine: () => void;
    isGuessing: boolean;
    canGuess: boolean;
    onGuess: () => void;
    isMoreOpen: boolean;
    onMore: () => void;
  } | null;
  isSaved: boolean;
  canSave: boolean;
  onSave: () => void;
}

/** What a reader reaches for all the time, in one row under the board. Each has a key of its own. */
export function BoardControls({ onFirst, onBack, onForward, onLast, isFlipped, onFlip, study, isSaved, canSave, onSave }: BoardControlsProps) {
  const { t } = useI18n();
  const saveLabel = isSaved ? t('Saved position') : t('Save position');
  return (
    <div className="controls" role="group" aria-label={t('At the board')}>
      {study && (
      <span className="step-buttons">
        <button type="button" className="step-far" onClick={onFirst} aria-label={t('Start of the line')} title={`${t('Start of the line')} (Home)`}>
          <Icon name="first" size={17} />
        </button>
        <button type="button" onClick={onBack} aria-label={t('Previous move')} title={`${t('Previous move')} (←)`}>
          <Icon name="previous" size={17} />
        </button>
        <button type="button" onClick={onForward} aria-label={t('Next move')} title={`${t('Next move')} (→)`}>
          <Icon name="next" size={17} />
        </button>
        <button type="button" className="step-far" onClick={onLast} aria-label={t('End of the line')} title={`${t('End of the line')} (End)`}>
          <Icon name="last" size={17} />
        </button>
      </span>
      )}
      <button type="button" onClick={onFlip} aria-label={t('Flip the board')} title={`${t('Flip the board')} (F)`} aria-pressed={isFlipped}>
        <Icon name="flip" size={17} />
      </button>
      <span className="controls-gap" />
      {study && (
        <>
          <button type="button" className="worded" aria-pressed={study.isEngineOn} disabled={!study.canUseEngine} onClick={study.onEngine} title={`${t('A chess engine that runs on this computer')} (E)`}>
            <Icon name="engine" size={16} />
            {t('Engine')}
          </button>
          <button
            type="button"
            className="worded"
            aria-pressed={study.isGuessing}
            aria-label={study.isGuessing ? t('Stop guessing') : t('Guess the move')}
            disabled={!study.canGuess}
            onClick={study.onGuess}
            title={`${t("Find the book's moves yourself, with those still to come covered on the page")} (G)`}
          >
            <Icon name="target" size={16} />
            {study.isGuessing ? t('Stop') : t('Guess')}
          </button>
        </>
      )}
      <button
        type="button"
        className={isSaved ? 'saved' : ''}
        disabled={!canSave}
        aria-label={saveLabel}
        title={canSave ? `${saveLabel} (S)` : t('Click a move or diagram first, or try a move on the board.')}
        onClick={onSave}
      >
        <Icon name={isSaved ? 'starred' : 'star'} size={17} />
      </button>
      {study && (
        <button type="button" aria-expanded={study.isMoreOpen} aria-pressed={study.isMoreOpen} aria-label={t('More for this position')} title={t('More for this position')} onClick={study.onMore}>
          <Icon name="more" size={17} />
        </button>
      )}
    </div>
  );
}
