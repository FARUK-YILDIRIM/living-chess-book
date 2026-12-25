# ADR-0027: How others take part

Status: Accepted (2026-12-25, asked for by the project owner)

## Context

The app has readers now, in two stores and as a download, and the owner wants to make it easy for them to
help. Until now only `AGENTS.md` said how work is done. It is written for whoever builds the project every
day, and asks more than a first small fix needs.

Reports have a trap of their own. The natural way to show a misread diagram is a picture of the page, which
is what [ADR-0008](0008-test-data.md) keeps out of the project.

## Decision

- **`CONTRIBUTING.md` is the way in**, and `AGENTS.md` stays the full account. Where they meet, the first is
  short and links to the second.
- **ADR-0008 holds for issues and pull requests too.** Each form says so before its first
  question, and the one for a misread asks for a position in FEN and the reader's own words. Titles and files exported
  from the app stay out as well, since an analysis holds a book's moves. The sample book may be shown.
- **A small fix comes straight as a pull request.** A change of behaviour, a new package or a new place to send
  something starts with an issue. A newcomer does not have to write an ADR or a row in PLAN,
  and `CONTRIBUTING.md` says which other parts of `AGENTS.md` are about the owner's own work.
- **Contributions are under GPL-3.0-or-later, with nothing to sign.** The licence is set by chessground and
  Stockfish ([ADR-0007](0007-gpl-license.md)), so an agreement that lets the owner change it later would gain
  little and put people off.
- **Work done with an AI agent is welcome**, as the project itself is made that way. The person who sends it
  answers for it.
- **The code of conduct is the Contributor Covenant 2.1**, unchanged. Reports go to the address the owner
  commits with, which was public already.
- **Security problems go through GitHub's private form**, and not by email or in an issue.
- **Every pull request is checked by itself**, on Linux: the types, the tests, the three builds, and the desktop app
  opened and tried. The sender's code runs there, so that workflow may only read the repository and gets no
  secrets. It must never use GitHub's `pull_request_target`, which has the project's own rights and secrets.

## Alternatives

- **One form for every report:** simpler, but a misread book needs other questions than a crash does.
- **No blank issues:** it would turn away whatever fits no form.
- **A code of conduct of our own:** people know the common one, and it has a translation in many languages.

## Consequences

- The private form works only while **Private vulnerability reporting** is on in the repository's settings.
- GitHub waits for the owner to allow the checks for someone who has had nothing merged yet, and for others too
  if the repository's settings say so. Read the whole change before that: the tests, the scripts and the app's own code
  all run, and not only what is in `.github` and `package.json`.
- Nothing runs while a pull request conflicts with `main`.
- The checks do not cover Windows and macOS. The **Desktop app** workflow does, once a change is on `main`.
- A misread that shows only on one real book may be hard to repeat without it.
