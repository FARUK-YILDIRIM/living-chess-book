# Contributing to Living Chess Book

Thank you for helping. You do not need to write code for it: a good report of a page the app misread is
worth as much. One person looks after the project, so an answer can take some days.

Everyone here follows the [code of conduct](CODE_OF_CONDUCT.md).

## The one thing to know first

**Never post anything from a real book**: no PDF, no picture or screenshot of a page, no text, no list of its
moves, and not its title. Do not attach an analysis or a notebook exported from the app either, since an
analysis holds the book's moves. This goes for issues, pull requests, tests and commits. Chess books are under
copyright, and the rule keeps the project safe ([ADR-0008](docs/adr/0008-test-data.md)). One position, a move or
two around the problem and a few words of your own are enough. The sample book in the app is ours, and you may
show all of it.

## Without writing code

- **Report a misread diagram or move**, or anything else that does not work, with one of the
  [forms](https://github.com/FARUK-YILDIRIM/living-chess-book/issues/new/choose).
- **Try the desktop app** on Windows or a Mac, and say how installing it went.
- **Judge the coach**, if you are a strong player. Say where its advice is wrong or misleading.
- **Use the app with a screen reader**, or with the keyboard only, and say where you got stuck.
- **Suggest an idea.** Say what you were trying to do in your study, before how the app should do it.

A security problem does not go in an issue. See [SECURITY.md](SECURITY.md).

## With code

1. **Find something to do.** Look at the issues marked
   [good first issue](https://github.com/FARUK-YILDIRIM/living-chess-book/labels/good%20first%20issue) or
   [help wanted](https://github.com/FARUK-YILDIRIM/living-chess-book/labels/help%20wanted), or at the open items
   at the end of [docs/PLAN.md](docs/PLAN.md).
2. **Ask before a large change.** A small fix can come straight as a pull request. For anything that changes
   what the app does, adds a package or sends something to a new place, open an issue first, so that you
   do not write what cannot be taken.
3. **Fork the repository and make a branch.** You need Node.js 22 (22.13 or newer) or 24.

   ```bash
   npm ci
   npm run dev
   ```

   The app is then at <http://localhost:5183>, and the sample book in it is enough to try most things.
4. **Check it.** All of these must pass:

   ```bash
   npm run typecheck
   npm test
   npm run build
   ```

   Add a test first where the logic is pure, which is most of `src/core`, `src/llm` and `src/vision`. Look at a
   change on screen in a wide and a narrow window.
5. **Open a pull request**, about one thing. Say what you checked and what you did not. The type check,
   the tests and the builds then run by themselves on Linux. Until something of yours has been
   merged, the owner has to allow that each time. These checks do not judge how the screen looks, and do not run on
   Windows or macOS, so say what you saw there.

[AGENTS.md](AGENTS.md) has the rest: every command, where things are, how commits are written, and the
[rules that are not negotiable](AGENTS.md#rules-that-are-not-negotiable). The ones a newcomer meets most:

- **Nothing leaves the reader's computer without their consent.** No analytics, and no new address without
  asking the reader first.
- **Names that hold saved data never change**, even those that still say `chess-coach`. Readers would lose
  their books and notes.
- **Every word on screen is in English and Turkish**, through `t()` and `src/app/i18n.ts`. If you do not write
  Turkish, put the English in its place and say so in the pull request. It is translated before it is merged. For a
  message from a provider or the helper, a test then fails on purpose. Say that too, and leave it.
- **A new package needs a licence that goes with GPL-3.0-or-later.**

Decisions about the project are recorded in [docs/adr](docs/adr), and rows in `docs/PLAN.md` say how each task was
checked. For a small fix you need neither. For a larger one, the issue settles who writes them.

### With an AI agent

That is welcome, and much of this project was written that way. You answer for what you send: read it, run it,
and be ready to explain it. Commit under your own name, not the owner's, and end the commit with a
`Co-Authored-By:` line for the agent.

`AGENTS.md` is written for agents as well, but parts of it are about the owner's own work. For yours, push to your own
fork as you like, and have the agent answer in your language, not in Turkish. A small fix needs no ADR, no row in
PLAN, no second agent and no Why Trail check.

## Licence

What you contribute is under the project's licence, [GPL-3.0-or-later](LICENSE), and stays yours. There is
nothing to sign. Send only what you wrote, or what its licence lets you pass on.
