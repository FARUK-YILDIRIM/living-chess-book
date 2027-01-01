# ADR-0031: When positions come back, and studying day by day

Status: Accepted (2027-01-01, asked for and tried by the project owner).
Replaces the waits of [ADR-0016](0016-practice-of-saved-positions.md), and builds on
[ADR-0017](0017-active-study-loop.md).

## Context

Every saved position came back after the same fixed waits, whether it was easy or hard. Practice belonged to one
book at a time, and nothing showed a reader how they were doing.

## Decision

- **FSRS-6 sets the waits**, with its usual parameters. It is written out in `src/core/repetition.ts`, and gives what
  the project's own library gives, compared over 96,000 values. The reader answers in four grades and sees what each means for the wait. The
  grade that fits how it went is offered first. No position waits longer than a year.
- **Old schedules go on.** A wait from before counts as what the reader's memory had come to. `step` is still written,
  so that a version before this one can read the notebook.
- **A day's study goes over all books**: first what is due, and then a few new diagrams from the books the reader
  chose. This is what we built of a personal course.
- **A log of counts by day**, kept in this browser only, under `chess-coach.study-log`. It holds no names of books.
  From it come the days in a row, the last week, and how much was remembered.
- **A day begins at midnight.** What was put off by days is due from the start of its day, and not from the minute it
  was last seen at, so that a day's study is there all day.
- **Blindfold** hides the pieces, and moves are played by clicking squares.

## Alternatives

- **The library for FSRS:** it brings steps, fuzz and dates we do not use, for some sixty lines of formulas.
- **Fitting the parameters to the reader:** it needs hundreds of answers, and is something for later.
- **A log in the database:** a new version of the database for a few numbers a day.
