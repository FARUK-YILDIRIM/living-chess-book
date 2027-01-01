import { clothOf } from '../core/library';
import { squaresOf } from '../core/orientation';
import { bookTitle, type LibraryBook } from './store';

const ROLES: Readonly<Record<string, string>> = { k: 'king', q: 'queen', r: 'rook', b: 'bishop', n: 'knight', p: 'pawn' };
/** A long title is set smaller, so that all of it can be read. */
const sizeOf = (title: string) => (title.length <= 16 ? 'short' : title.length <= 42 ? 'medium' : 'long');

/**
 * A book as it stands on the shelf. One whose first pages hold only words gets a cover drawn from its
 * name and its first diagram, since a picture of a page of text says little at this size.
 */
export function BookCover({ book }: { book: LibraryBook }) {
  if (book.cover && !book.isCoverPlain) return <img className="cover" src={book.cover} alt="" draggable={false} />;
  const title = bookTitle(book);
  const pieces = [...squaresOf(book.coverPosition ?? '')].map((piece, square) => {
    const role = ROLES[piece.toLowerCase()];
    return role ? `<piece class="${piece === piece.toUpperCase() ? 'white' : 'black'} ${role}" style="left:${(square % 8) * 12.5}%;top:${Math.floor(square / 8) * 12.5}%"></piece>` : '';
  });
  return (
    <span className={`cover cover-drawn cloth-${clothOf(book.hash)}`} aria-hidden="true">
      <span className={`cover-title ${sizeOf(title)}`}>{title}</span>
      <span className="cover-board cg-wrap" dangerouslySetInnerHTML={{ __html: pieces.join('') }} />
    </span>
  );
}
