# ADR-0029: Reading a book's moves as whole games

Status: Accepted (2027-01-01, asked for and tried by the project owner).
Builds on [ADR-0005](0005-line-decoding.md).

## Context

Every diagram began a section of its own, and the moves up to the next one were read from it. In a game with
diagrams along the way, one misread diagram lost the moves after it, and the game fell into pieces. Only English
letters and figures were read. Whose move it is came from a caption, or was taken to be White without saying so,
and a diagram printed from Black's side was read upside down.

## Decision

- **A game is one line, through its diagrams.** Which moves belong to the main line is settled over the whole book by how
  their numbers go on, by the weight of the print, by brackets, and by the lines a book gives them to
  themselves. The end of a paragraph ends a string of moves.
- **Diagrams are signposts.** One in the middle of a game names the move that leads to it (`afterMoveId`). Where the text
  leaves two moves open, the one that leads to the next diagram is right. A piece misread in a diagram is
  corrected by the moves, but a piece that has *moved* means that the diagram shows something else. Moves overrule
  a square that the picture is sure of only where the line goes on without trouble before and after the diagram.
- **A line that has lost its way starts again at the next diagram.** Books, and scans of them, leave out moves, and
  everything after one is then on a wrong board. Where the moves after a diagram fit it better than they fit the line,
  the line ends there.
- **What stays open is said.** A move is marked as doubtful when another fits as well and nothing further on settles
  it.
- **Books in over 20 languages, and the old English notation.** The letters are told from the book itself. Moves
  such as `P-QB4` and `Kt x B` depend on the side to move, so they are matched with the moves that can be played.
- **The fonts publishers keep figures in are known from the start.** Their knights come out of a PDF as `¤`, `Ì`
  or `À`. A short book has too few moves to learn that from.
- **The name of a font says whether it is bold**, and publishers set main lines in bold. The picture of the page
  decides only where fonts have no names, as in scans.
- **Whose move it is** comes from captions under, over or beside the diagram, or hidden beneath it, from a move to
  find such as `1...?`, from letters, from printed marks, from a sentence at the head of a chapter of exercises,
  and from the moves. Publishers use triangles, squares or circles on any side of the board, but an open shape is
  White's and a filled one Black's in all of them. Where nothing says it, the app shows that it is open, and a click
  changes it (`sideFrom`).
- **Solutions find their exercises by number**, in the order they are printed, also where each chapter counts from
  one. A diagram in the margin belongs where the text names it, and one beside its own text comes before that.
- **Diagrams of one game correct each other.** A piece misread in the diagram a game starts from is put right where
  two later ones agree against it.
- **Brackets are matched, over diagrams and pages.** A side line goes on from the brackets it is in, and not from
  one that is closed. A bracket that a scan has lost ends with its paragraph.
- **Which way a diagram is turned** comes from its edge, from where the pawns stand, and from the game. It is kept
  from White's side, and shown the way it is printed (`fromBlack`).
- **chessops plays the moves** while a book is read, in place of chess.js, because it is ten times as fast. It is under
  GPL-3.0-or-later, as the app is. chess.js stays for the rest.
- **A correction does not lose a game.** Where a corrected move makes later ones impossible, the line starts again
  from the next diagram. The same holds for what AI reading puts in the place of a line.
- **A diagram can have a line for each side.** Endgame books show what happens with White to move, and then with Black.
  The first line, or the print, says whose move it is there. The other is kept, comes last, and is never asked for.

## Consequences

- On the thirteen samples, 97% of the numbered moves printed in them were read, side lines included, and none of the
  4,293 moves read goes against what is printed. 40 are marked as doubtful.
- PDFs are opened with `fontExtraProperties`, which pdf.js needs to give the names of fonts. It takes some memory.
- New optional fields in the overlay: `fromBlack`, `afterMoveId` and `sideFrom` of a diagram, and `nags` of a move.
  Files without them are read as before. A version before this one turns a file with them down.
- A diagram's own line and the rest of its game can both follow it, so what follows a diagram is asked of
  `movesFromDiagram`, and not of the moves without a parent.
- Not read: notations without letters, such as `5254`, moves in the margin, and moves printed as pictures.
