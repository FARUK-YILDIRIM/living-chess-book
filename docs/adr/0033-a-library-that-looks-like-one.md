# ADR-0033: A library that looks like one

Status: Accepted (2027-01-01, asked for and tried by the project owner).
Builds on [ADR-0011](0011-library-and-saved-settings.md), and gives
[ADR-0031](0031-repeating-and-studying-day-by-day.md) its place on the first screen.

## Context

The first screen had grown piece by piece. Books stood in two kinds of cards, their covers in grey boxes and often no
more than a page of text. Three buttons asked to be pressed first, and what is done to a book once took as much room
as opening it. The owner found that the books did not look right.

## Decision

- **Three things, in the order a reader needs them:** where they left off, with the one button that stands out,
  today's study, and the shelf.
- **Every book looks like a book.** All covers have one size. A first page with a picture is the cover. A page of
  words is not, so the app then draws one, from the book's name and its first good diagram. That picture and position
  are kept in the library only, never in an overlay.
- **What is seldom done waits in a menu:** renaming, removing, and whether new diagrams come from a book.
- **Books can be renamed**, since files are seldom called what the book is. The file's name is kept beside it, and an
  empty name goes back to it.
- **A week as seven marks**, and shares only after ten answers. One bar said nothing, and one right answer is not
  `100%`.
- **More than eight books** bring a field to look one up and a choice of order.

## Alternatives

- The title inside the PDF: too often it is the name of a template.
- Leaving the last book out of the shelf: fewer pictures, but a reader then looks for it there in vain.

## Consequences

- Covers from earlier versions are drawn again, once, when their book is opened.
- New optional fields of a book in the library: `title`, `isCoverPlain` and `coverPosition`.
