# ADR-0028: Reading diagrams with a small network of our own

Status: Accepted (2027-01-01, asked for and tried by the project owner).
Builds on [ADR-0004](0004-deterministic-first.md).

## Context

The first reader found boards by their frames, and told pieces apart by comparing them with one drawn set. It
learned the pieces of a book from its light squares only, and most positions have the white king on a dark
one. On twelve test books made for this it found 152 of 312 diagrams and read none of them without a mistake.
Books also print their boards without a frame, with grey, dotted or hardly visible dark squares, in colour,
and a little crooked in a scan.

## Decision

- **A board is what looks like a chessboard**: eight by eight squares, light and dark in turn, judged by the
  corners of the squares, which pieces seldom reach. It needs no frame, and a tilt of up to three degrees is
  measured and undone. Paper is judged by its own grain and light, block by block. What light and dark are is told
  from the squares that nothing stands on, because in some books the dark ones are a few hair lines, and the pieces
  are far darker than either.
- **Pages are read in workers**, up to four at a time, and pdf.js draws them in one of its own where the browser allows
  that. Looking closely takes longer than drawing, and in the window it made the app stand still for a second at a
  time.
- **A small network names each square.** It has about 80,000 weights, is 107 kB in the app, and runs in plain
  TypeScript in the worker that reads the book. Nothing is downloaded and nothing leaves the computer.
- **It learned from free piece sets only**, printed and scanned by a script in every way we could think of, and from
  half of the diagrams of a scanned book from 1921 that is in the public domain. Sets with licences that limit
  their use only tested it. [scripts/piece-net](../../scripts/piece-net/README.md) lists them all. Three are
  freeware fonts with no formal licence, and it can be trained again without them.
- **The rest of the book has a say in which piece it is, and not in whether there is one.** Squares that look
  alike are named together, so that they fit the rules of chess on every board: one king a side, no pawns on the
  last rank. Whether a square is empty is seen best on the square itself.
- **Black is the darker one.** Some designs fill black pieces with grey, which looks white on its own. Among all
  pawns of a book the darker half are the black ones.
- **Games teach.** Where a diagram stands in a game that was read without trouble, its position is known, and
  that corrects the name of a shape in the whole book.
- **No kings are made up.** Books print the pawns of an opening on their own. Such a drawing can be looked at, and is
  not listed as a mistake.

## Alternatives

- **A ready-made model:** those we found are many megabytes, trained on screenshots of websites, or have no
  licence.
- **An AI provider for diagrams:** it costs money, needs consent for each book, and is not better than this.
- **More weights:** twice as many did not read unseen designs better. More designs would.

## Consequences

- On thirteen samples that publishers give away, in designs the network had never seen, all 304 diagrams were found
  and all 19,456 squares read right (2026-12-31). The letters of the fonts they are typed in gave the answers. See
  [spike-results.md](../spike-results.md) for the rest.
- Very ornate designs still go wrong, more so in a scan, and a book of puzzles has no games to correct them. The
  Pieces tab and the diagram's editor remain for that.
- Analyses made before keep what they had, until the reader analyzes the book again.
