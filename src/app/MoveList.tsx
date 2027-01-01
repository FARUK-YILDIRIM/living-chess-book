import { Fragment, useEffect, useRef } from 'react';
import { nodeAt, type AnnotatedLine, type Beside, type OwnBeside } from '../core/annotatedLine';
import { numberedLine } from '../core/engineView';
import { signsOf } from '../core/nags';
import { moveLabel, type NotebookEntry } from '../core/notebook';
import { moveNumber } from '../core/overlay';
import { goesOn, type Trial } from '../core/ownLine';
import type { BookOverlay, MoveNode } from '../core/types';
import type { BoardState } from './boardState';
import { Icon } from './Icon';
import { scrollWithin } from './scrollWithin';
import { useI18n } from './I18nContext';
import { MarkSign } from './Marks';

interface MoveListProps {
  overlay: BookOverlay;
  line: readonly MoveNode[];
  board: BoardState;
  currentId: string | null;
  /** The moves the book gives from the board's position, when there are several. */
  choices: readonly MoveNode[];
  /** What the reader wrote and tried, or null while it could give an answer away. */
  annotated: AnnotatedLine | null;
  onSelect: (id: string) => void;
  onOwn: (line: OwnBeside, at: number) => void;
  onKeep: (trial: Trial) => void;
  onDrop: (trial: Trial) => void;
  onNote: (entry: NotebookEntry) => void;
}

/** The line on the board as an annotated game: the book's moves, with the reader's notes and own lines among them. */
export function MoveList(props: MoveListProps) {
  const { overlay, line, board, currentId, choices, annotated, onSelect } = props;
  const { t } = useI18n();
  const list = useRef<HTMLDivElement>(null);

  // A game can be longer than the list, and the move on the board stays in sight, also when the engine takes some of the room.
  const showCurrent = () => {
    const box = list.current?.parentElement;
    const current = list.current?.querySelector<HTMLElement>('.san.current:not(.left)');
    if (box && current) scrollWithin(box, current, { heading: list.current?.querySelector('.move-choices')?.getBoundingClientRect().height ?? 0 });
  };
  const ownAt = board.own?.at;
  useEffect(showCurrent, [currentId, ownAt, board.own?.moves]);
  const isDrawn = Boolean(line.length || annotated?.top.own.length);
  useEffect(() => {
    const box = list.current?.parentElement;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(showCurrent);
    observer.observe(box);
    return () => observer.disconnect();
  }, [isDrawn]);

  const top = annotated?.top;
  const isEmpty = !line.length && choices.length < 2 && !top?.notes.length && !top?.own.length;
  if (isEmpty) return <p className="hint">{t('Click a move on the page to follow its line here.')}</p>;

  let isAfterBlock = true;
  return (
    <div className="notation" ref={list}>
      {/* Moving forward follows the main line, so the others would otherwise be found only on the page. */}
      {choices.length > 1 && (
        <div className="move-choices">
          <span>{t('The book looks at:')}</span>
          {choices.map((move, i) => (
            <button key={move.id} type="button" className={`san${move.confidence === 'low' ? ' doubtful' : ''}`} onClick={() => onSelect(move.id)}>
              {i < 9 && <kbd aria-hidden="true">{i + 1}</kbd>}
              {moveLabel(move)}
              {signsOf(move.nags)}
            </button>
          ))}
        </div>
      )}
      {top && <BesideMove {...props} beside={top} />}
      <ol className="moves">
        {line.map((move) => {
          const { number, movedWhite } = moveNumber(move);
          const beside = annotated?.after.get(move.id);
          const isCurrent = move.id === currentId;
          const isSaved = beside?.notes.some((entry) => entry.kind === 'position');
          // As a book does it: the number comes again where something stood between the moves.
          const showsNumber = movedWhite || isAfterBlock;
          isAfterBlock = Boolean(beside && hasBlock(beside));
          return (
            <Fragment key={move.id}>
              <li>
                {showsNumber && (
                  <span className="number">
                    {number}
                    {movedWhite ? '.' : '...'}
                  </span>
                )}
                <button
                  type="button"
                  className={`san${isCurrent ? ' current' : ''}${isCurrent && board.own ? ' left' : ''}${move.confidence === 'low' ? ' doubtful' : ''}`}
                  aria-current={isCurrent && !board.own ? 'true' : undefined}
                  onClick={() => onSelect(move.id)}
                >
                  {move.san}
                  {signsOf(move.nags)}
                </button>
                {isSaved && (
                  <span className="move-saved" title={t('Saved position')}>
                    <Icon name="starred" size={11} />
                  </span>
                )}
              </li>
              {beside && isAfterBlock && (
                <li className="beside-item">
                  <BesideMove {...props} beside={beside} />
                </li>
              )}
            </Fragment>
          );
        })}
      </ol>
      {/* Read out as it changes, since the board itself says nothing. */}
      <span className="visually-hidden" role="status">
        {board.own && board.own.at > 0 ? t('Your own move: {move}', { move: board.own.moves[board.own.at - 1]!.san }) : (line.find((move) => move.id === currentId)?.san ?? '')}
      </span>
      {/* Its place in the book, for a line that is not among those shown. */}
      {board.own && !isListed(annotated, board, overlay) && <p className="hint">{t('This position is not in the book.')}</p>}
    </div>
  );
}

/** A saved position without words shows as a star at its move, and needs no line of its own. */
const isWritten = (entry: NotebookEntry) => Boolean(entry.text || entry.mark);
const hasBlock = ({ notes, own, others }: Beside) => notes.some(isWritten) || own.length > 0 || others.length > 0;

/** Which of the lines in the list the board stands in, if any. */
function isActive(line: OwnBeside, board: BoardState, overlay: BookOverlay): boolean {
  const { own } = board;
  return Boolean(own?.moves.length && line.node === nodeAt(overlay, board) && line.moves.length >= own.moves.length && goesOn(line.moves, own.moves));
}

const isListed = (annotated: AnnotatedLine | null, board: BoardState, overlay: BookOverlay) =>
  !annotated || [annotated.top, ...annotated.after.values()].some(({ own }) => own.some((line) => isActive(line, board, overlay)));

function BesideMove({ beside, overlay, board, onSelect, onOwn, onKeep, onDrop, onNote }: MoveListProps & { beside: Beside }) {
  const { t } = useI18n();
  const written = beside.notes.filter(isWritten);
  if (!written.length && !beside.own.length && !beside.others.length) return null;
  const active = beside.own.find((line) => isActive(line, board, overlay));
  return (
    <div className="beside">
      {written.map((entry) => (
        <NoteLine key={entry.id} entry={entry} onNote={onNote} />
      ))}
      {beside.others.length > 0 && (
        <p className="beside-others">
          {beside.others.map((move) => (
            <button key={move.id} type="button" className="san" title={t('The book looks at this as well')} onClick={() => onSelect(move.id)}>
              {moveLabel(move)}
              {signsOf(move.nags)}
            </button>
          ))}
        </p>
      )}
      {beside.own.map((line) => {
        const at = line === active ? board.own!.at : 0;
        return (
          <div key={line.entry?.id ?? line.moves.map((move) => move.uci).join(' ')} className={`beside-own${line === active ? ' active' : ''}`} role="group" aria-label={t('Your own line')}>
            <span className="own-moves">
              {numberedLine(line.numbered, line.moves).map(({ number, move, index }) => (
                <span key={`${index}-${move.uci}`} className="own-move">
                  {number && <span className="number">{number}</span>}
                  <button type="button" className={`san${index + 1 === at ? ' current' : ''}`} aria-current={index + 1 === at ? 'true' : undefined} onClick={() => onOwn(line, index + 1)}>
                    {move.san}
                  </button>
                </span>
              ))}
            </span>
            {line.trial ? (
              <span className="own-tools">
                <button type="button" onClick={() => onKeep(line.trial!)} title={t('Keep this line in your notebook. Otherwise it goes when you close the book.')}>
                  {t('Keep')}
                </button>
                <button type="button" className="quiet icon-button" aria-label={t('Remove this line')} title={t('Remove this line')} onClick={() => onDrop(line.trial!)}>
                  <Icon name="close" size={13} />
                </button>
              </span>
            ) : (
              line.entry && isWritten(line.entry) && <NoteLine entry={line.entry} onNote={onNote} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function NoteLine({ entry, onNote }: { entry: NotebookEntry; onNote: (entry: NotebookEntry) => void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="beside-note" title={t('Open this note')} onClick={() => onNote(entry)}>
      <MarkSign mark={entry.mark} />
      <span>{entry.text}</span>
    </button>
  );
}
