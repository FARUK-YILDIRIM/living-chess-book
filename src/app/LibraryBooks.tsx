import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { daysBetween } from '../core/library';
import { BookCover } from './BookCover';
import { useI18n } from './I18nContext';
import { PopoverButton } from './MoreMenu';
import { bookTitle, removeBook, renameBook, type LibraryBook } from './store';
import { forgetDraft } from './useNotebook';

/** What the reader has built up in a book. */
export interface StudyFacts {
  entries: number;
  due: number;
  learned: number;
  solved: readonly string[];
  /** When the next saved position comes back. */
  nextAt: number | null;
}

/** `today`, `yesterday`, `3 days ago`: how long ago something was, in the reader's language. */
export function whenOf(time: number, now: number, language: string): string {
  const days = daysBetween(now, time);
  const format = new Intl.RelativeTimeFormat(language, { numeric: 'auto' });
  if (Math.abs(days) < 14) return format.format(days, 'day');
  if (Math.abs(days) < 60) return format.format(Math.round(days / 7), 'week');
  return format.format(Math.round(days / 30.4), 'month');
}

/** How far into a book the reader is. A book that was only opened has not been begun. */
function PageProgress({ book }: { book: LibraryBook }) {
  const { t } = useI18n();
  if (book.lastPage === 0) return null;
  return <progress className="page-progress" value={book.lastPage + 1} max={book.pageCount} aria-label={t('Page {page} of {total}', { page: book.lastPage + 1, total: book.pageCount })} />;
}

function PageFacts({ book }: { book: LibraryBook }) {
  const { t } = useI18n();
  if (book.lastPage > 0) return <>{t('Page {page} of {total}', { page: book.lastPage + 1, total: book.pageCount })}</>;
  return <>{book.moves === null ? t('Not analyzed yet') : t('{pages} pages', { pages: book.pageCount })}</>;
}

/** The book that was open last, ready to go on in. */
export function ContinueCard({ book, study, isBusy, onOpen }: { book: LibraryBook; study: StudyFacts | undefined; isBusy: boolean; onOpen: (book: LibraryBook) => void }) {
  const { t, language } = useI18n();
  const title = bookTitle(book);
  const facts = [
    book.moves === null ? t('Not analyzed yet') : t('{count} moves', { count: book.moves.toLocaleString(language) }),
    Boolean(study?.entries) && t('{count} in your notebook', { count: study!.entries }),
  ].filter(Boolean);
  return (
    <section className="continue" aria-label={t('Where you left off')}>
      <BookCover book={book} />
      <div className="continue-text">
        <p className="eyebrow">
          {t('Where you left off')} · {whenOf(book.openedAt, Date.now(), language)}
        </p>
        <h2 title={book.name}>{title}</h2>
        <p className="facts">{facts.join(' · ')}</p>
        <div className="continue-place">
          <PageProgress book={book} />
          <span>
            <PageFacts book={book} />
          </span>
        </div>
        <button type="button" className="primary stretched" disabled={isBusy} onClick={() => onOpen(book)}>
          {book.lastPage > 0 ? t('Continue reading') : t('Start reading')}
        </button>
      </div>
    </section>
  );
}

/** One book on the shelf. All of it opens the book, and what is done to the book waits in its menu. */
export function BookTile(props: { book: LibraryBook; study: StudyFacts | undefined; isBusy: boolean; isInPlan: boolean; onPlan: (isIn: boolean) => void; onOpen: (book: LibraryBook) => void; onRename: () => void; onRemove: () => void }) {
  const { book, study, isBusy, isInPlan, onPlan, onOpen, onRename, onRemove } = props;
  const { t } = useI18n();
  const title = bookTitle(book);
  return (
    <li className="tile">
      <div className="tile-cover">
        <BookCover book={book} />
      </div>
      <button type="button" className="tile-title stretched" title={book.name} disabled={isBusy} onClick={() => onOpen(book)}>
        {title}
      </button>
      <span className="facts tile-facts">
        <span>
          <PageFacts book={book} />
        </span>
        {Boolean(study?.due) && <strong className="tile-due">{t('{count} to repeat', { count: study!.due })}</strong>}
      </span>
      <PageProgress book={book} />
      <PopoverButton label="⋯" ariaLabel={t('More about {name}', { name: title })} className="tile-more">
        {(close) => (
          <>
            {Boolean(book.moves) && (
              <label className="toggle" title={t('New diagrams of your daily study come from this book')}>
                <input type="checkbox" checked={isInPlan} onChange={(event) => onPlan(event.target.checked)} /> {t('In my daily study')}
              </label>
            )}
            <button
              type="button"
              className="quiet"
              onClick={() => {
                close();
                onRename();
              }}
            >
              {t('Rename')}
            </button>
            <button
              type="button"
              className="quiet"
              disabled={isBusy}
              onClick={() => {
                close();
                onRemove();
              }}
            >
              {t('Remove from the library')}
            </button>
          </>
        )}
      </PopoverButton>
    </li>
  );
}

function SmallDialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // Closed before it goes, so that the browser gives the keyboard back to where the reader was.
  useLayoutEffect(() => {
    const shown = dialog.current;
    shown?.showModal();
    return () => shown?.close();
  }, []);
  return (
    <dialog ref={dialog} className="settings small-dialog" aria-labelledby="small-dialog-title" onClose={() => !dialog.current?.open && onClose()}>
      <h2 id="small-dialog-title">{title}</h2>
      {children}
    </dialog>
  );
}

export function RenameDialog({ book, onDone, onCancel }: { book: LibraryBook; onDone: (problem: string | null) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [title, setTitle] = useState(bookTitle(book));
  return (
    <SmallDialog title={t('Rename')} onClose={onCancel}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          renameBook(book.hash, title).then(() => onDone(null), () => onDone('The new name could not be saved.'));
        }}
      >
        <label className="field">
          {t('Name of the book')}
          <input type="text" value={title} maxLength={160} autoFocus onFocus={(event) => event.target.select()} onChange={(event) => setTitle(event.target.value)} />
        </label>
        <p className="hint">{t('The file is called {name}. Leave the name empty to go back to it.', { name: book.name })}</p>
        <div className="dialog-actions">
          <button type="button" className="quiet" onClick={onCancel}>
            {t('Cancel')}
          </button>
          <button type="submit" className="primary">
            {t('Save the name')}
          </button>
        </div>
      </form>
    </SmallDialog>
  );
}

export function RemoveDialog({ book, study, onDone, onCancel }: { book: LibraryBook; study: StudyFacts | undefined; onDone: (problem: string | null) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const remove = async () => {
    try {
      await removeBook(book.hash);
      forgetDraft(book.hash);
      onDone(null);
    } catch {
      onDone('This book could not be removed.');
    }
  };
  return (
    <SmallDialog title={t('Remove {name}?', { name: bookTitle(book) })} onClose={onCancel}>
      <p>{t('The book, its analysis, your corrections and your notes go from the app. The file on your computer stays.')}</p>
      {Boolean(study?.entries) && <p className="warning">{t('{count} in your notebook', { count: study!.entries })}</p>}
      <div className="dialog-actions">
        <button type="button" className="quiet" autoFocus onClick={onCancel}>
          {t('Keep it')}
        </button>
        <button type="button" className="danger" onClick={() => void remove()}>
          {t('Remove')}
        </button>
      </div>
    </SmallDialog>
  );
}
