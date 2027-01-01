import { useState } from 'react';
import { signsOf } from '../core/nags';
import { moveLabel } from '../core/notebook';
import { lichessUrl } from '../core/pgn';
import { findPosition, isSamePlace, type PositionHit } from '../core/positions';
import type { BookPlace } from '../core/overlay';
import type { BookOverlay } from '../core/types';
import { copyText } from './copyText';
import { diagramName } from './diagramName';
import { useI18n } from './I18nContext';
import { usePositionSearch } from './usePositionSearch';

interface PositionToolsProps {
  fen: string;
  isFromBlack: boolean;
  /** The line on the board as a PGN file would have it, or null when there is none. */
  getPgn: (() => string) | null;
  isBlindfold: boolean;
  onBlindfold: (isOn: boolean) => void;
  isFinding: boolean;
  /** Not while the reader works out a move, which other books could give away. */
  canFind: boolean;
  onFinding: (isOn: boolean) => void;
}

/** What can be done with the position on the board, beside playing on it. */
export function PositionTools({ fen, isFromBlack, getPgn, isBlindfold, onBlindfold, isFinding, canFind, onFinding }: PositionToolsProps) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<{ text: string; isDone: boolean } | null>(null);
  const copy = (text: string) => void copyText(text).then((isDone) => setCopied({ text, isDone }));
  const nameOf = (text: string, name: string) => (copied?.text === text && copied.isDone ? `✓ ${t('Copied')}` : name);
  const pgn = getPgn?.() ?? null;

  return (
    <div className="position-tools" role="group" aria-label={t('This position')}>
      <button type="button" onClick={() => copy(fen)} title={fen}>
        {nameOf(fen, t('Copy FEN'))}
      </button>
      {pgn && (
        <button type="button" onClick={() => copy(pgn)} title={t('The line on the board, from its start to its end in the book')}>
          {nameOf(pgn, t('Copy PGN'))}
        </button>
      )}
      <a href={lichessUrl(fen, isFromBlack)} target="_blank" rel="noreferrer" title={t('Opens lichess.org in your browser, and tells it this position, which side you see it from, and nothing else')}>
        {t('Open in Lichess')} ↗
      </a>
      <button type="button" aria-pressed={isFinding && canFind} disabled={!canFind} onClick={() => onFinding(!isFinding)} title={t('Looks for this position in this book and in your others')}>
        {t('Find in my books')}
      </button>
      <button type="button" aria-pressed={isBlindfold} onClick={() => onBlindfold(!isBlindfold)} title={`${t('Hides the pieces, to work out moves in your head. Play by clicking the squares.')} (B)`}>
        {t('Blindfold')}
      </button>
      {copied && !copied.isDone && <span role="alert">{t('Your browser did not allow copying.')}</span>}
    </div>
  );
}

const SHOWN_HERE = 8;
const SHOWN_ELSEWHERE = 4;

function HitList({ hits, limit, onGoTo }: { hits: readonly PositionHit[]; limit: number; onGoTo: (hit: PositionHit) => void }) {
  const { t } = useI18n();
  const [isWhole, setIsWhole] = useState(false);
  const shown = isWhole ? hits : hits.slice(0, limit);
  return (
    <ul className="position-hits">
      {shown.map((hit) => (
        <li key={`${hit.place.moveId ?? ''}|${hit.place.diagramId ?? ''}`}>
          <button type="button" className="link" onClick={() => onGoTo(hit)}>
            <span className="position-page">{t('Page {page}', { page: hit.page + 1 })}</span>
            <span>{hit.move ? `${moveLabel(hit.move)}${signsOf(hit.move.nags)}` : diagramName(hit.diagram?.label ?? null, t)}</span>
            {hit.next[0] && (
              <span className="position-next" title={t('What the book plays next')}>
                → {hit.next.slice(0, 3).map((move) => `${move.san}${signsOf(move.nags)}`).join(', ')}
              </span>
            )}
          </button>
        </li>
      ))}
      {hits.length > shown.length && (
        <li>
          <button type="button" className="link" onClick={() => setIsWhole(true)}>
            {t('And {count} more', { count: hits.length - shown.length })}
          </button>
        </li>
      )}
    </ul>
  );
}

/** Where else the position on the board stands, with what each book goes on with, so that they can be compared. */
export function PositionFinder(props: {
  overlay: BookOverlay;
  bookHash: string;
  fen: string;
  place: BookPlace;
  onGoTo: (hit: PositionHit) => void;
  onOpenBook: (hash: string, name: string, hit: PositionHit) => void;
  onClose: () => void;
}) {
  const { overlay, bookHash, fen, place, onGoTo, onOpenBook, onClose } = props;
  const { t } = useI18n();
  const here = findPosition(overlay, fen).filter((hit) => !isSamePlace(hit.place, place));
  const { books, isSearching } = usePositionSearch(fen, bookHash);
  return (
    <section className="position-finder" aria-label={t('This position in your books')}>
      <div className="position-finder-head">
        <strong>{t('This position in your books')}</strong>
        <button type="button" className="quiet" aria-label={t('Close')} title={t('Close')} onClick={onClose}>
          ×
        </button>
      </div>
      {here.length > 0 && (
        <>
          <h3>{t('In this book')}</h3>
          <HitList key={fen} hits={here} limit={SHOWN_HERE} onGoTo={onGoTo} />
        </>
      )}
      {books.map((book) => (
        <div key={book.hash}>
          <h3>{book.name}</h3>
          <HitList key={fen} hits={book.hits} limit={SHOWN_ELSEWHERE} onGoTo={(hit) => onOpenBook(book.hash, book.name, hit)} />
        </div>
      ))}
      <p className="hint" role="status">
        {isSearching ? t('Looking in your other books…') : !here.length && !books.length ? t('It stands nowhere else in the books you have opened here.') : ''}
      </p>
    </section>
  );
}
