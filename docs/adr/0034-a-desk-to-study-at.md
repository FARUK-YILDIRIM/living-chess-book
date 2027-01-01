# ADR-0034: A desk to study at

Status: Accepted (2027-01-01, asked for and tried by the project owner).
Changes the screen of [ADR-0018](0018-side-notebook-and-coach-window.md), and adds to what a note holds in
[ADR-0013](0013-living-book-study-workspace.md).

## Context

The owner tried the app and asked to be able to close the board as well as the notebook, for better notes, and for a
screen a professional would study at every day and recommend. A game was then studied that way. What got in the way:

- Moves tried on the board were listed nowhere. One press of the left arrow threw all of them away.
- Notes stood apart from the moves they were about, in the order of writing, and the box for them was far below.
- Once a move had been clicked, a note could no longer be about the page as a whole.
- In a long game the list of moves did not follow the board. No column could be made larger, and keys were one line at
  the foot of a menu.

## Decision

- **The page stays, and everything beside it can be closed.** The board and the notebook each close with a cross, a
  button in the bar or a key. The lines between the columns can be dragged, or moved with the arrow keys. The app
  remembers all of it.
- **A closed board is not a missing one.** A click on a move then shows its position on a small board over the page,
  unless a diagram on the page already does. Guessing, practice and fixing the reading need the board, so they bring
  it back for as long as they last. The engine rests while the board is closed.
- **A page stands in the middle of its room at every size**, and gives way to the small board only as far as that
  needs, and not each time it comes and goes. Where it is too wide, it shows its middle until the reader scrolls it.
- **What the reader is at stays where it is on the screen** when the page is enlarged or a column opens: the current
  move while it is in view, and otherwise the top of what they see, and from side to side the part they scrolled to.
- **The list of moves is an annotated game.** The reader's notes, their own lines and the book's other moves stand
  where such a game has them: after their move, or after the move they are instead of.
- **What the reader tries is kept beside the book until the book is closed**, the last five lines at one place, so that
  an idea can be left and come back to. It is written down the way a note is, so it finds its place again after a
  correction or a new analysis. **Keep** puts a line into the notebook. A kept line that is played on grows.
- **Playing the book's own move is reading on**, and not leaving the book. The page stays, since the book can print that
  move anywhere, also among its solutions. At a diagram whose line has not been looked at, such a move counts as the
  reader's own, as following it would show the rest of the answer.
- **Notes are pencil marks in a margin.** They follow the book, page by page, and the page being read comes into view.
  A note can carry one of three marks (important, question, idea), with or without words, and the page shows it. The
  box is at the top, beside the board. Enter saves and gives the keys back to the pieces.
- **Arrows and circles drawn on the board go with a note**, and come back with its position. They are kept, and
  written into PGN files, the way other chess programs write them.
- **While the reader guesses, all of this is out of sight**, as in practice: notes, marks on the page, own lines and
  arrows can each hold the answer. Before, only the coach's answers were hidden.
- **Green is the book's, and blue is the reader's**, on the page, in the list and in the notebook.
- **Scrolling on at the end of a page turns it.** The push that reached the end does not count.

What is stored grows only by optional fields: `line` and `drawn` where an entry was written, and `mark`. Entries from
before are shown as they were, and an older version of the app passes over what it does not know.

## Alternatives

- Closing the page too: the app is there to read a book, and a board without one is what other programs are for. A
  narrow page beside a large board does the same.
- Saving every move tried: a notebook full of accidents helps nobody.
- Writing notes inside the list of moves: there is no room for them there once the engine is on.

## Consequences

- Two keys are new: T for the board and M for the notebook. N still opens the notebook to write, as it did.
- An exported PGN file now has the reader's own lines as variations. Each begins with a comment that says so. Where the
  book gives no moves, as at an exercise, what the reader wrote and tried is a game by itself.
- An own line does not reach the coach. What goes there is as in [ADR-0015](0015-coach.md).
