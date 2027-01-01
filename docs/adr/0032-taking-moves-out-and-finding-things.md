# ADR-0032: Taking moves out, and finding things

Status: Accepted (2027-01-01, asked for and tried by the project owner).

## Context

What the app had read could not be used anywhere else, and in a long book nothing could be found again except by
turning pages.

## Decision

- **PGN and FEN.** A whole book, or the line on the board, as PGN with its side lines, the book's signs and the
  reader's notes. Games are named by their diagram and page. The words of the book are not in it. The file is
  saved on the reader's computer.
- **A link to Lichess**, with the position and the side it is seen from in its address, and nothing else. It is a plain link, so nothing is sent
  until the reader opens it.
- **Search in the open book** for words, for a diagram's number, and for one move or several in a row. Moves are
  looked up in what was read, so they are found whatever letters the book uses. The text of the book is kept in
  memory only, as [ADR-0006](0006-overlay-data-model.md) asks.
- **The same position in other books**, with what each goes on with. The stored analyses are looked through when the
  reader asks, one by one. There is no index to keep.
- **Pieces and side to move make a position the same.** Castling rights are left out, since a diagram does not show
  them.

## Consequences

- Finding a position reads every analysis in the library, which takes about a second for some twenty books.
- An exported PGN holds a book's moves. What may be shared of it is for the reader to judge.
