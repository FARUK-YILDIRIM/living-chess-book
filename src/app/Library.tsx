import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type ReactNode } from 'react';
import { diagramKey, solvableDiagrams } from '../core/guess';
import { dueEntries, isLearned, nextRepeatAt } from '../core/repetition';
import { fold } from '../core/search';
import { booksInPlan, stepsForToday, withBook, withoutBook, type StudyStep } from '../core/studyPlan';
import { AnalysisChoice } from './AnalysisChoice';
import { useI18n } from './I18nContext';
import { Icon } from './Icon';
import { BookTile, ContinueCard, RemoveDialog, RenameDialog, type StudyFacts } from './LibraryBooks';
import { bookTitle, listBooks, loadNotebook, loadOverlay, type LibraryBook } from './store';
import { StudyToday } from './StudyToday';
import type { StudyPlan } from './useStudyPlan';

interface Props {
  /** While a book is opening, cards wait, so that a book cannot be removed as it opens. */
  isBusy: boolean;
  error: string | null;
  progress: ReactNode;
  onFile: (file: File, wantsAi: boolean) => void;
  /** Where AI reading would send a book, or null if no provider is set up. */
  aiDestination: string | null;
  onOpen: (hash: string, name: string) => void;
  onSample: () => void;
  onSettings: () => void;
  plan: StudyPlan;
  /** Starts what is left to do today, which goes from book to book. */
  onStudy: (steps: readonly StudyStep[]) => void;
}

/** With more books than this, a shelf needs a way to look one up. */
const MANY_BOOKS = 8;
type Order = 'opened' | 'name' | 'added';

function FilePicker({ className, onChange, children }: { className: string; onChange: (event: ChangeEvent<HTMLInputElement>) => void; children: ReactNode }) {
  return (
    <label className={`file-picker ${className}`}>
      {children}
      <input type="file" accept="application/pdf,.pdf" onChange={onChange} />
    </label>
  );
}

/** What a reader sees before the first book: what the app does, and two ways to begin. */
function Welcome({ isBusy, onChange, onSample }: { isBusy: boolean; onChange: (event: ChangeEvent<HTMLInputElement>) => void; onSample: () => void }) {
  const { t } = useI18n();
  return (
    <div className="welcome">
      <div className="welcome-text">
        <h2>{t('Bring your chess book to life')}</h2>
        <p>{t('Choose a PDF you own. Click any move or diagram on its pages to see it on a live board.')}</p>
        <div className="welcome-actions">
          <FilePicker className="primary" onChange={onChange}>
            {t('Choose a PDF')}
          </FilePicker>
          <button type="button" className="secondary" disabled={isBusy} onClick={onSample}>
            {t('Try the sample book')}
          </button>
        </div>
        <p className="facts">{t('You can also drop a PDF anywhere on this page.')}</p>
      </div>
      <ul className="welcome-points">
        <li>
          <Icon name="click" size={22} />
          <strong>{t('The pages come alive')}</strong>
          <span>{t('Diagrams become boards in their own place, and every move can be clicked.')}</span>
        </li>
        <li>
          <Icon name="board" size={22} />
          <strong>{t('Solve before you look')}</strong>
          <span>{t('The answer stays covered until you have found it.')}</span>
        </li>
        <li>
          <Icon name="repeat" size={22} />
          <strong>{t('Remember what you read')}</strong>
          <span>{t('Saved positions come back just before you would forget them.')}</span>
        </li>
      </ul>
    </div>
  );
}

/** The first screen: where the reader left off, what there is to study today, and the shelf with all books. */
export function Library({ isBusy, error, progress, onFile, aiDestination, onOpen, onSample, onSettings, plan, onStudy }: Props) {
  const { t, tm, language } = useI18n();
  const [books, setBooks] = useState<LibraryBook[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isOver, setIsOver] = useState(false);
  const [study, setStudy] = useState<Readonly<Record<string, StudyFacts>> | null>(null);
  /** The diagrams of each book in the daily study that have moves to find, by their keys. */
  const [solvable, setSolvable] = useState<Readonly<Record<string, readonly string[]>>>({});
  /** A new PDF waits here while the reader chooses how to analyze it. */
  const [chosen, setChosen] = useState<File | null>(null);
  const [asking, setAsking] = useState<{ what: 'rename' | 'remove'; book: LibraryBook } | null>(null);
  const [wanted, setWanted] = useState('');
  const [order, setOrder] = useState<Order>('opened');

  const reload = useCallback(() => {
    listBooks().then(
      (found) => {
        setBooks(found);
        // Only extra facts, so a book whose notebook cannot be read still opens.
        void Promise.all(
          found.map(async (book) => {
            const { entries, solved = [] } = await loadNotebook(book.hash).catch(() => ({ entries: [], solved: [] }));
            const learned = entries.filter((entry) => entry.kind === 'position' && isLearned(entry.review)).length;
            return [book.hash, { entries: entries.length, due: dueEntries(entries, Date.now()).length, learned, solved, nextAt: nextRepeatAt(entries, Date.now()) }] as const;
          }),
        ).then((facts) => setStudy(Object.fromEntries(facts)));
      },
      () => {
        setBooks([]);
        setProblem('Your library could not be read.');
      },
    );
  }, []);

  // What is due changes with the day, and the library can stay open overnight.
  useEffect(reload, [reload, plan.today]);

  const readable = books?.filter((book) => book.moves) ?? [];
  const planned = booksInPlan(readable, plan.settings);
  const missing = planned.find((book) => !solvable[book.hash])?.hash;
  useEffect(() => {
    if (!missing) return;
    let isCurrent = true;
    const keep = (keys: readonly string[]) => isCurrent && setSolvable((known) => ({ ...known, [missing]: keys }));
    loadOverlay(missing).then((overlay) => keep(overlay ? solvableDiagrams(overlay).map(diagramKey) : []), () => keep([]));
    return () => {
      isCurrent = false;
    };
  }, [missing]);

  const steps =
    books && study && !missing
      ? stepsForToday(
          books.map((book) => ({ hash: book.hash, name: bookTitle(book), due: study[book.hash]?.due ?? 0, unsolved: (solvable[book.hash] ?? []).filter((key) => !study[book.hash]?.solved.includes(key)).length })),
          // Only books with moves can be in it, and the first of those stands for the plan when none is chosen.
          { ...plan.settings, books: planned.map((book) => book.hash) },
          plan.doneToday.solved,
        )
      : null;

  const setInPlan = (book: LibraryBook, isIn: boolean) => plan.setSettings(withBook(plan.settings, readable, book.hash, isIn));
  const open = (book: LibraryBook) => onOpen(book.hash, bookTitle(book));
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Choosing the same file twice must still count as a choice.
    event.target.value = '';
    if (file) setChosen(file);
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setIsOver(false);
    const file = event.dataTransfer.files[0];
    if (file) setChosen(file);
  };
  const hasFile = (event: DragEvent) => event.dataTransfer.types.includes('Files');
  const shelfTitle = useRef<HTMLHeadingElement>(null);
  const onAnswer = (failure: string | null) => {
    if (!failure && asking?.what === 'remove') {
      plan.setSettings(withoutBook(plan.settings, asking.book.hash));
      // The button that led here goes with its book, and the keyboard has to be somewhere.
      setTimeout(() => shelfTitle.current?.focus());
    }
    setAsking(null);
    setProblem(failure);
    reload();
  };

  const shownError = error ?? problem;
  const isMany = (books?.length ?? 0) > MANY_BOOKS;
  const shown = (books ?? [])
    .filter((book) => !wanted.trim() || fold(bookTitle(book)).includes(fold(wanted.trim())))
    .sort((a, b) => (order === 'name' ? bookTitle(a).localeCompare(bookTitle(b), language, { numeric: true }) : order === 'added' ? b.addedAt - a.addedAt : 0));
  const facts = Object.values(study ?? {});
  const repeats = facts.flatMap(({ nextAt }) => nextAt ?? []);

  return (
    <main
      className="library"
      onDragEnter={(event) => hasFile(event) && setIsOver(true)}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setIsOver(false);
      }}
      onDrop={onDrop}
    >
      {chosen && (
        <AnalysisChoice
          file={chosen}
          aiDestination={aiDestination}
          onChoose={(wantsAi) => {
            setChosen(null);
            onFile(chosen, wantsAi);
          }}
          onCancel={() => setChosen(null)}
          onSettings={onSettings}
        />
      )}
      {asking?.what === 'rename' && <RenameDialog book={asking.book} onDone={onAnswer} onCancel={() => setAsking(null)} />}
      {asking?.what === 'remove' && <RemoveDialog book={asking.book} study={study?.[asking.book.hash]} onDone={onAnswer} onCancel={() => setAsking(null)} />}
      {isOver && (
        <div className="drop-here" aria-hidden="true">
          <Icon name="plus" size={32} />
          {t('Drop the PDF to add it to your library')}
        </div>
      )}

      <header className="library-bar">
        <h1>{t('Living Chess Book')}</h1>
        {Boolean(books?.length) && (
          <FilePicker className="secondary" onChange={onChange}>
            <Icon name="plus" /> {t('Add a PDF')}
          </FilePicker>
        )}
        <button type="button" className="quiet with-icon" onClick={onSettings}>
          <Icon name="gear" /> {t('Settings')}
        </button>
      </header>

      <div className="library-page">
        {(progress || shownError) && (
          <div className="library-status">
            {progress}
            {shownError && (
              <p className="error" role="alert">
                {tm(shownError)}
              </p>
            )}
          </div>
        )}

        {books && books.length === 0 && <Welcome isBusy={isBusy} onChange={onChange} onSample={onSample} />}
        {books && books.length > 0 && (
          <>
            <div className="library-top">
              <ContinueCard book={books[0]!} study={study?.[books[0]!.hash]} isBusy={isBusy} onOpen={open} />
              <StudyToday
                plan={plan}
                steps={steps}
                learned={facts.reduce((sum, { learned }) => sum + learned, 0)}
                nextAt={repeats.length ? Math.min(...repeats) : null}
                books={readable}
                planned={planned}
                onPlan={setInPlan}
                isBusy={isBusy}
                onStart={onStudy}
              />
            </div>

            <section className="shelf" aria-labelledby="shelf-title">
              <div className="shelf-head">
                <h2 id="shelf-title" ref={shelfTitle} tabIndex={-1}>
                  {t('Your library')} <span className="facts">{t('{count} books', { count: books.length })}</span>
                </h2>
                {isMany && (
                  <div className="shelf-tools">
                    <input type="search" value={wanted} placeholder={t('Find a book')} aria-label={t('Find a book')} onChange={(event) => setWanted(event.target.value)} />
                    <select value={order} aria-label={t('Order of the books')} onChange={(event) => setOrder(event.target.value as Order)}>
                      <option value="opened">{t('Last opened first')}</option>
                      <option value="name">{t('By name')}</option>
                      <option value="added">{t('Last added first')}</option>
                    </select>
                  </div>
                )}
              </div>
              <ul className="tiles">
                {shown.map((book) => (
                  <BookTile
                    key={book.hash}
                    book={book}
                    study={study?.[book.hash]}
                    isBusy={isBusy}
                    isInPlan={planned.some((other) => other.hash === book.hash)}
                    onPlan={(isIn) => setInPlan(book, isIn)}
                    onOpen={open}
                    onRename={() => setAsking({ what: 'rename', book })}
                    onRemove={() => setAsking({ what: 'remove', book })}
                  />
                ))}
                {!wanted.trim() && (
                  <li className="tile">
                    <FilePicker className="tile-add" onChange={onChange}>
                      <Icon name="plus" size={26} />
                      <strong>{t('Add a PDF')}</strong>
                      <span>{t('or drop it here')}</span>
                    </FilePicker>
                  </li>
                )}
              </ul>
              {shown.length === 0 && <p className="facts">{t('No book has that name.')}</p>}
            </section>
          </>
        )}
        {books && (
          <p className="library-note">
            <Icon name="lock" size={15} />
            {t('Your books stay on this computer, where the app keeps a private copy. Parts of a book leave it only if you start AI reading.')}
          </p>
        )}
      </div>
    </main>
  );
}
