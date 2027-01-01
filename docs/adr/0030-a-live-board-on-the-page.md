# ADR-0030: A live board on the page itself

Status: Accepted (2027-01-01, asked for and tried by the project owner).
Builds on [ADR-0003](0003-page-overlay-not-reflow.md).

## Context

Readers asked for the drawing in the book itself to become the board, instead of only the board beside it.

## Decision

- **A click brings a diagram to life in its own place**, at its own size and turned as it is printed. One is alive at a
  time, and the board beside the page always shows the same position.
- **It follows the line.** Going on through a game moves the live board to the next diagram once the game gets there.
- **What it covers can be seen again.** A button shows the printed drawing, and another enlarges the board, upwards,
  since the moves are printed below. Its tools stand beside it for the same reason.
- **A doubtful diagram does not come alive.** The board would hide the only thing that shows the mistake, so its
  editor opens instead.
- **It can be turned off** in the menu.

## Consequences

- On a small page the board is small to play on with a finger, which is what enlarging is for.
- The board uses the pieces of the app, and not those of the book.
