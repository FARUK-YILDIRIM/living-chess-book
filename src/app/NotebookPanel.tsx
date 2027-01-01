import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { nodeOfEntry, ownLineText } from '../core/annotatedLine';
import { hasBadMove, parseCoachReply, type ReplyPart } from '../core/coach';
import { numberedLine } from '../core/engineView';
import type { Chapter } from '../core/guess';
import { MARKS, samePosition, type Anchor, type NotebookEntry } from '../core/notebook';
import { countMarks, entriesByPage, hasWords, isShown, type NotebookFilter } from '../core/notebookView';
import { asNumbered, INITIAL_FEN, numberOffsetAt } from '../core/overlay';
import { ownLineOf } from '../core/ownLine';
import type { BookOverlay } from '../core/types';
import { priceOf } from '../llm/estimate';
import { diagramName } from './diagramName';
import { Icon } from './Icon';
import { useI18n } from './I18nContext';
import { scrollWithin } from './scrollWithin';
import { MARK_NAMES, MarkPicker, MarkSign } from './Marks';
import type { EditInProgress, NotebookState } from './useNotebook';

const PIECE_NAMES: Readonly<Record<string, string>> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const SELECTION_SHOWN = 60;

export type PlayedMove = Extract<ReplyPart, { kind: 'move' }>;

/**
 * A small picture of a position, in the same pieces as the live board. Those styles need the board's
 * own `piece` tag, which React does not know, so this is written as markup. Everything in it comes
 * from the list above and from numbers, and nothing from the stored position is copied into it.
 */
function MiniBoard({ fen }: { fen: string }) {
  let pieces = '';
  (fen.split(' ')[0] ?? '').split('/').forEach((rank, row) => {
    let column = 0;
    for (const symbol of rank) {
      const empty = Number(symbol);
      if (empty) {
        column += empty;
        continue;
      }
      const name = PIECE_NAMES[symbol.toLowerCase()];
      const color = symbol === symbol.toLowerCase() ? 'black' : 'white';
      if (name) pieces += `<piece class="${name} ${color}" style="left:${column * 12.5}%;top:${row * 12.5}%"></piece>`;
      column += 1;
    }
  });
  return <span className="mini-board cg-wrap" aria-hidden="true" dangerouslySetInnerHTML={{ __html: pieces }} />;
}

export function useAnchorText() {
  const { t } = useI18n();
  return (anchor: Anchor) => {
    const isOwn = Boolean(anchor.fen) && !samePosition(anchor.fen, anchor.bookFen);
    return [t('Page {page}', { page: anchor.page + 1 }), anchor.label, isOwn ? t('Your own moves') : null].filter(Boolean).join(' · ');
  };
}

/** Saves on Enter like a chat, with Shift+Enter for a new line, and leaves on Escape if asked. */
export function submitKeys(onSubmit: () => void, onCancel?: () => void) {
  return (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape' && onCancel) {
      event.preventDefault();
      onCancel();
      // Key code 229 is the Enter that finishes composing a character, which some browsers do not flag.
    } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      onSubmit();
    }
  };
}

/** Answers run long, and the coach's window is their home. In the notebook they start short. */
const LONG_ANSWER = 240;

/** A coach's answer, with its moves checked again each time it is shown. */
export function CoachAnswer({ entry, onPlay, startsShort = false }: { entry: NotebookEntry; onPlay: (entry: NotebookEntry, move: PlayedMove) => void; startsShort?: boolean }) {
  const { t } = useI18n();
  const [isOpened, setIsOpened] = useState(false);
  const isShort = startsShort && !isOpened && entry.text.length > LONG_ANSWER;
  const parts = parseCoachReply(entry.text, entry.anchor.fen);
  const cost = entry.usage && entry.model ? priceOf(entry.model, entry.usage.input, entry.usage.output) : null;
  return (
    <>
      <p className="entry-question">{entry.question}</p>
      <p className={`entry-text coach-text${isShort ? ' short' : ''}`}>
        {parts.map((part, index) =>
          part.kind === 'text' ? (
            part.text
          ) : part.kind === 'move' ? (
            <button key={index} type="button" className="san coach-move" title={t('Show this move on the board')} onClick={() => onPlay(entry, part)}>
              {part.san}
            </button>
          ) : part.kind === 'idea' ? (
            <span key={index} className="idea-move" title={t('This cannot be played from this position. It may be meant for later in a plan.')}>
              {part.text}
            </span>
          ) : (
            <span key={index} className="bad-move" title={t('This does not fit the rules from this position, so the app cannot show it.')}>
              {part.text}
            </span>
          ),
        )}
      </p>
      {startsShort && entry.text.length > LONG_ANSWER && (
        <button type="button" className="quiet entry-more" aria-expanded={isOpened} onClick={() => setIsOpened(!isOpened)}>
          {isOpened ? t('Show less') : t('Show more')}
        </button>
      )}
      {!isShort && hasBadMove(parts) && <p className="fix-problem">{t('The moves marked here do not fit the rules from this position. The coach may be wrong about them.')}</p>}
      {!isShort && entry.usage && (
        <p className="entry-usage">
          {cost !== null
            ? t('{input} tokens in, {output} out, about {cost}', { input: entry.usage.input, output: entry.usage.output, cost: cost < 0.01 ? t('under $0.01') : `$${cost.toFixed(2)}` })
            : t('{input} tokens in, {output} out', { input: entry.usage.input, output: entry.usage.output })}
        </p>
      )}
    </>
  );
}

/** What an entry is about, within its page: a move, a diagram, some words, or the page as a whole. */
function usePlaceName(overlay: BookOverlay) {
  const { t } = useI18n();
  return (anchor: Anchor, hasMarkedWords = false) => {
    if (anchor.label) return anchor.label;
    if (!anchor.fen) return hasMarkedWords ? t('Words on the page') : t('The page as a whole');
    // Where it is now: another analysis can have given the name this diagram had to another one.
    const place = nodeOfEntry(overlay, anchor)?.place;
    const diagram = place && overlay.diagrams.find((d) => d.id === place.diagramId);
    if (diagram) return diagramName(diagram.label, t);
    if (samePosition(anchor.bookFen, INITIAL_FEN)) return t('Start of the game');
    return anchor.diagramId ? t('Diagram') : t('A position');
  };
}

/** The reader's own moves that an entry holds, each of which leads to its position. */
function OwnMoves({ entry, overlay, onOwn }: { entry: NotebookEntry; overlay: BookOverlay; onOwn: (entry: NotebookEntry, at: number) => void }) {
  const { t } = useI18n();
  const line = useMemo(() => {
    const found = nodeOfEntry(overlay, entry.anchor);
    const { start, moves } = found?.own ?? ownLineOf(entry.anchor);
    return numberedLine(asNumbered(start, found ? numberOffsetAt(overlay, found.place) : 0), moves);
  }, [entry.anchor, overlay]);
  if (!line.length) return <span className="entry-own-note">{t('Your own moves')}</span>;
  return (
    <span className="own-moves" role="group" aria-label={t('Your own line')}>
      {line.map(({ number, move, index }) => (
        <span key={`${index}-${move.uci}`} className="own-move">
          {number && <span className="number">{number}</span>}
          <button type="button" className="san" onClick={() => onOwn(entry, index + 1)}>
            {move.san}
          </button>
        </span>
      ))}
    </span>
  );
}

interface EntryProps {
  entry: NotebookEntry;
  overlay: BookOverlay;
  isHere: boolean;
  /** What is being changed in this very entry. */
  editing: EditInProgress | null;
  /** What can be done with it. None of these change from one move to the next. */
  notebook: Pick<NotebookState, 'startEdit' | 'setEditText' | 'setEditMark' | 'cancelEdit' | 'saveEdit' | 'remove'>;
  onGoTo: (entry: NotebookEntry) => void;
  onPlay: (entry: NotebookEntry, move: PlayedMove) => void;
  onOwn: (entry: NotebookEntry, at: number) => void;
}

/** Drawn again only when something in it changes, since a notebook can hold hundreds and every move asks. */
const Entry = memo(function Entry({ entry, overlay, isHere, editing, notebook, onGoTo, onPlay, onOwn }: EntryProps) {
  const { t, language } = useI18n();
  const placeName = usePlaceName(overlay);
  const isPosition = entry.kind === 'position';
  const isCoach = entry.kind === 'coach';
  const { anchor } = entry;
  const isOwn = Boolean(anchor.fen) && !samePosition(anchor.fen, anchor.bookFen);
  // A line kept as it was tried says enough without words, and so does a mark.
  const canBeEmpty = isPosition || isOwn || Boolean(editing?.mark);
  const canSave = Boolean(editing && (canBeEmpty || editing.text.trim()));

  const save = () => {
    if (canSave) void notebook.saveEdit();
  };
  // Escape is easy to press by accident, so it gives up nothing that was changed. Cancel does.
  const leave = () => {
    if (editing?.text === entry.text && editing.mark === (entry.mark ?? null)) notebook.cancelEdit();
  };
  const due = isPosition ? entry.review?.dueAt : undefined;
  const day = (time: number) => new Date(time).toLocaleDateString(language, { day: 'numeric', month: 'short', ...(new Date(time).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });

  return (
    <li
      className={`entry${isHere ? ' here' : ''}${isCoach ? ' coach' : ''}${editing ? ' editing' : ''}`}
      data-entry={entry.id}
      aria-current={isHere ? 'true' : undefined}
      // The whole card leads there with the mouse, as the button in it does. Words can still be selected.
      onClick={(event) => {
        if ((event.target as Element).closest('button, textarea') || editing || window.getSelection()?.toString()) return;
        onGoTo(entry);
      }}
    >
      {isPosition && anchor.fen && <MiniBoard fen={anchor.fen} />}
      <div className="entry-body">
        <div className="entry-head">
          <MarkSign mark={entry.mark} />
          <button type="button" className="entry-go" title={anchor.fen ? t('Go back to this page and position') : t('Go back to this page')} onClick={() => onGoTo(entry)}>
            {placeName(anchor, Boolean(entry.highlight?.length))}
          </button>
          {isPosition && (
            <span className="entry-saved" role="img" aria-label={t('Saved position')} title={t('Saved position')}>
              <Icon name="starred" size={13} />
            </span>
          )}
          {entry.wasMissed && <span className="entry-kind">{t('A move you missed')}</span>}
          {isCoach && <span className="entry-kind">{t('Coach')}</span>}
          <time dateTime={new Date(entry.createdAt).toISOString()} title={new Date(entry.createdAt).toLocaleString(language)}>
            {day(entry.createdAt)}
          </time>
          {!editing && (
            <span className="entry-actions">
              {!isCoach && (
                <button type="button" className="quiet icon-button" aria-label={entry.text ? t('Edit') : t('Add a note')} title={entry.text ? t('Edit') : t('Add a note')} onClick={() => notebook.startEdit(entry)}>
                  <Icon name="pencil" size={14} />
                </button>
              )}
              <button type="button" className="quiet icon-button" aria-label={t('Delete')} title={t('Delete')} onClick={() => void notebook.remove(entry)}>
                <Icon name="bin" size={14} />
              </button>
            </span>
          )}
        </div>

        {isOwn && !isCoach && <OwnMoves entry={entry} overlay={overlay} onOwn={onOwn} />}

        {isCoach ? (
          <CoachAnswer entry={entry} onPlay={onPlay} startsShort />
        ) : editing === null ? (
          entry.text && <p className="entry-text">{entry.text}</p>
        ) : (
          <div className="entry-edit">
            <textarea
              autoFocus
              rows={3}
              value={editing.text}
              aria-label={t('Your note')}
              onChange={(event) => notebook.setEditText(event.target.value)}
              onKeyDown={submitKeys(save, leave)}
            />
            <div className="entry-edit-actions">
              <MarkPicker mark={editing.mark} onChange={notebook.setEditMark} />
              <button type="button" className="quiet" onClick={notebook.cancelEdit}>
                {t('Cancel')}
              </button>
              <button type="button" className="composer-save" disabled={!canSave} onClick={save}>
                {t('Save')}
              </button>
            </div>
          </div>
        )}
        {due !== undefined && !editing && <p className="entry-due">{due <= Date.now() ? t('Time to practise it') : t('Comes back on {date}', { date: day(due) })}</p>}
      </div>
    </li>
  );
});

/** Where the reader writes. At the top, beside the board, with what they write going in under it. */
function Composer({ notebook, overlay, anchor }: { notebook: NotebookState; overlay: BookOverlay; anchor: Anchor }) {
  const { t } = useI18n();
  const placeName = usePlaceName(overlay);
  const box = useRef<HTMLTextAreaElement>(null);
  const { draft, draftMark, pendingSelection, composerFocus, clearComposerFocus } = notebook;
  const canSave = Boolean(draft.trim() || draftMark);
  /** The place at which the reader chose to write about the page. The next move or page is another place. */
  const [pageChosenAt, setPageChosenAt] = useState<string | null>(null);
  const here = `${anchor.page} ${anchor.fen}`;
  const isAboutPage = !anchor.fen || pageChosenAt === here;
  const target: Anchor = isAboutPage ? { page: anchor.page, fen: null, bookFen: null, moveId: null, diagramId: null, bookPage: null, label: null } : anchor;

  useEffect(() => {
    if (!composerFocus) return;
    box.current?.focus();
    clearComposerFocus();
  }, [composerFocus, clearComposerFocus]);

  const save = async () => {
    // The keys go back to the pieces, so that a reader can write, press Enter and read on.
    if (!(await notebook.addNote(target))) return;
    box.current?.blur();
    setPageChosenAt(null);
  };
  const ownText = useMemo(() => ownLineText(overlay, anchor), [overlay, anchor]);
  const extras = [ownText, anchor.drawn?.length ? t('with your arrows') : null].filter(Boolean).join(' · ');
  const choose = (isPage: boolean) => {
    setPageChosenAt(isPage ? here : null);
    box.current?.focus();
  };

  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {/* Once a move has been clicked the board always stands somewhere, and a note can still be on the page as a whole. */}
      <div className="composer-where" role="group" aria-label={t('What the note is about')}>
        {anchor.fen && (
          <button type="button" aria-pressed={!isAboutPage} title={t('The note goes with this position')} onClick={() => choose(false)}>
            {placeName(anchor)}
            {extras && <span className="composer-own">{extras}</span>}
          </button>
        )}
        <button type="button" aria-pressed={isAboutPage} title={t('The note is about the page as a whole')} onClick={() => choose(true)}>
          {t('Page {page}', { page: anchor.page + 1 })}
        </button>
      </div>
      {pendingSelection && (
        <span className="composer-selection">
          <span>
            {t('Selected: {text}', {
              text: pendingSelection.text.length > SELECTION_SHOWN ? `${pendingSelection.text.slice(0, SELECTION_SHOWN)}…` : pendingSelection.text,
            })}
          </span>
          <button type="button" className="quiet icon-button" aria-label={t('Dismiss')} title={t('Dismiss')} onClick={() => notebook.setPendingSelection(null)}>
            <Icon name="close" size={13} />
          </button>
        </span>
      )}
      <textarea
        ref={box}
        rows={2}
        value={draft}
        placeholder={t('Write a note')}
        aria-label={t('Your note')}
        title={t('Enter saves, Shift+Enter starts a new line.')}
        onChange={(event) => notebook.setDraft(event.target.value)}
        onKeyDown={(event) => {
          // Nothing typed is lost. Where the notebook lies over the page, the same key then closes it.
          if (event.key === 'Escape') box.current?.blur();
          else submitKeys(() => void save())(event);
        }}
      />
      <div className="composer-actions">
        <MarkPicker mark={draftMark} onChange={notebook.setDraftMark} />
        <kbd title={t('Write a note on this position')}>N</kbd>
        <button type="submit" className="composer-save" disabled={!canSave}>
          {t('Take note')}
        </button>
      </div>
    </form>
  );
}

/** From this many on, looking through them is slower than typing a word. */
const ENOUGH_TO_SEARCH = 6;

interface Props {
  notebook: NotebookState;
  overlay: BookOverlay;
  chapters: readonly Chapter[];
  anchor: Anchor;
  /** The entries can give away an answer, so they stay out of sight in practice and while the reader guesses. */
  isHidden: boolean;
  onGoTo: (entry: NotebookEntry) => void;
  onPlay: (entry: NotebookEntry, move: PlayedMove) => void;
  onOwn: (entry: NotebookEntry, at: number) => void;
}

/**
 * Everything the reader keeps, in the order of the book, like notes in its margin: the page being read
 * comes into view by itself. Questions are asked in the coach's window. See ADR-0018 and ADR-0034.
 */
export function NotebookPanel({ notebook, overlay, chapters, anchor, isHidden, onGoTo, onPlay, onOwn }: Props) {
  const { t } = useI18n();
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const { entries, reveal, removed, problem, setFilter, editing, clearReveal } = notebook;
  const { startEdit, setEditText, setEditMark, cancelEdit, saveEdit, remove } = notebook;
  const actions = useMemo(() => ({ startEdit, setEditText, setEditMark, cancelEdit, saveEdit, remove }), [startEdit, setEditText, setEditMark, cancelEdit, saveEdit, remove]);

  const counts = countMarks(entries);
  const chosen = notebook.filter;
  // The last entry with a mark can go while only those are shown.
  const filter: NotebookFilter = chosen !== 'all' && chosen !== 'page' && chosen !== 'positions' && !counts[chosen] ? 'all' : chosen;
  const onPage = entries.filter((e) => e.anchor.page === anchor.page);
  const positions = entries.filter((e) => e.kind === 'position');
  const canSearch = entries.length >= ENOUGH_TO_SEARCH;
  const wanted = canSearch ? query.trim() : '';
  const pages = useMemo(() => {
    // An entry being edited stays, so that turning a page cannot take away what is being typed.
    const shown = entries.filter(
      (e) => e.id === editing?.entryId || (isShown(e, filter, anchor.page) && (!wanted || hasWords(e, wanted, e.anchor.line ? ownLineText(overlay, e.anchor) : null))),
    );
    return entriesByPage(overlay, shown);
  }, [overlay, entries, filter, wanted, editing?.entryId, filter === 'page' ? anchor.page : 0]);

  const bringIntoView = (selector: string, toTop = false) => {
    const box = list.current;
    const item = box?.querySelector<HTMLElement>(selector);
    // What it is looked for by can be missing, as on a page without notes.
    if (box && item) scrollWithin(box, item, toTop ? { toTop } : { heading: box.querySelector('h3')?.getBoundingClientRect().height ?? 0 });
  };

  // An entry asked for must be seen, even if the filter or the search was hiding it.
  useEffect(() => {
    if (!reveal) return;
    const isDrawn = pages.some((group) => group.entries.some((e) => e.id === reveal.entryId));
    if (!isDrawn && entries.some((e) => e.id === reveal.entryId)) {
      setFilter('all');
      setQuery('');
    }
    // Waits for the entry to be drawn, or for the filter above to take effect.
    const frame = requestAnimationFrame(() => {
      bringIntoView(`[data-entry="${CSS.escape(reveal.entryId)}"]`);
      clearReveal();
    });
    return () => cancelAnimationFrame(frame);
    // Only a new request should move the list, and not every change of the entries.
  }, [reveal]);

  // The notes on the page being read come up with it, and those on the board's position with that. The notes
  // themselves come a moment after the book, and all of them when a filter is taken off.
  const { isLoaded } = notebook;
  useEffect(() => {
    if (!editing) bringIntoView(`[data-page="${anchor.page}"]`, true);
  }, [anchor.page, isLoaded, filter, isHidden]);
  useEffect(() => {
    if (anchor.fen && !editing) bringIntoView('.entry.here');
  }, [anchor.fen, isLoaded, filter, isHidden]);

  const filters: { id: NotebookFilter; name: string; count: number; sign: ReactNode }[] = [
    { id: 'all', name: t('All'), count: entries.length, sign: null },
    { id: 'page', name: t('This page'), count: onPage.length, sign: null },
    { id: 'positions', name: t('Saved positions'), count: positions.length, sign: <Icon name="starred" size={13} /> },
    ...MARKS.map((mark) => ({ id: mark, name: t(MARK_NAMES[mark]), count: counts[mark], sign: <MarkSign mark={mark} /> })),
  ];
  const chapterOf = (page: number) => chapters.filter((chapter) => chapter.page <= page).sort((a, b) => b.page - a.page)[0]?.title;

  return (
    <section className="notebook" aria-label={t('Study notebook')}>
      <Composer notebook={notebook} overlay={overlay} anchor={anchor} />

      {isHidden ? (
        <p className="hint entries-empty">{t('Your notes stay hidden until you are done, so that they give nothing away.')}</p>
      ) : (
        <>
          {entries.length > 0 && (
            <div className="notebook-filters" role="group" aria-label={t('Show')}>
              {filters
                .filter(({ count, sign }) => count > 0 || !sign)
                .map(({ id, name, count, sign }) => (
                  <button
                    key={id}
                    type="button"
                    className={filter === id ? 'active' : 'quiet'}
                    aria-pressed={filter === id}
                    aria-label={`${name} (${count})`}
                    title={name}
                    onClick={() => setFilter(filter === id ? 'all' : id)}
                  >
                    {sign ?? name} <span>{count}</span>
                  </button>
                ))}
            </div>
          )}
          {canSearch && (
            <label className="notebook-search">
              <Icon name="search" size={14} />
              <input type="search" value={query} placeholder={t('Search your notes')} aria-label={t('Search your notes')} spellCheck={false} onChange={(event) => setQuery(event.target.value)} />
            </label>
          )}

          {pages.length ? (
            <div className="entries" ref={list}>
              {pages.map((group) => (
                <section key={group.page} data-page={group.page} className={group.page === anchor.page ? 'now' : undefined}>
                  <h3>
                    {t('Page {page}', { page: group.page + 1 })}
                    {chapterOf(group.page) && <span>{chapterOf(group.page)}</span>}
                  </h3>
                  <ol>
                    {group.entries.map((entry) => (
                      <Entry
                        key={entry.id}
                        entry={entry}
                        overlay={overlay}
                        isHere={samePosition(entry.anchor.fen, anchor.fen)}
                        editing={editing?.entryId === entry.id ? editing : null}
                        notebook={actions}
                        onGoTo={onGoTo}
                        onPlay={onPlay}
                        onOwn={onOwn}
                      />
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          ) : entries.length ? (
            <p className="hint entries-empty">{wanted ? t('Nothing found.') : t('Nothing here yet.')}</p>
          ) : (
            <div className="hint entries-empty">
              <p>{t('Your notes gather here in the order of the book, like pencil marks in its margin. A click on one brings back its page and its position.')}</p>
              <ul>
                <li>
                  <kbd>N</kbd> {t('Write a note on this position')}
                </li>
                <li>
                  <kbd>S</kbd> {t('Save this position for practice')}
                </li>
                <li>{t('Try your own moves on the board, and keep the line from the list of moves.')}</li>
                <li>{t('Select words on the page to write a note about them.')}</li>
              </ul>
            </div>
          )}
        </>
      )}

      {removed && (
        <div className="notebook-undo" role="status">
          <span>{t('Deleted.')}</span>
          <button type="button" onClick={() => void notebook.undoRemove()}>
            {t('Undo')}
          </button>
          <button type="button" className="quiet icon-button" aria-label={t('Dismiss')} title={t('Dismiss')} onClick={notebook.dismissRemoved}>
            <Icon name="close" size={13} />
          </button>
        </div>
      )}

      {problem && (
        <p className="fix-problem" role="alert">
          {t(problem)}
        </p>
      )}
    </section>
  );
}
