# Living Chess Book

**Study the chess books you own, on one screen.** Open a PDF, click its moves and diagrams to see them
on a live board, check lines with an engine, keep notes beside the page, and ask a coach. Everything
runs on your computer.

[![Licence: GPL-3.0-or-later](https://img.shields.io/badge/licence-GPL--3.0--or--later-blue)](LICENSE)
[![Chrome Web Store](https://img.shields.io/chrome-web-store/v/mlojkmfoodhbonbnnilidimdnddminkf?label=Chrome%20Web%20Store&color=4285F4)](https://chromewebstore.google.com/detail/living-chess-book/mlojkmfoodhbonbnnilidimdnddminkf)
[![Firefox Add-ons](https://img.shields.io/amo/v/living-chess-book?label=Firefox%20Add-ons&color=FF7139)](https://addons.mozilla.org/firefox/addon/living-chess-book/)

![Clicking the moves on a book's page plays them on the board. The reader tries a line, keeps it, writes a note and asks the engine](docs/images/demo.gif)

## What it does

The book's own pages stay as they are. Its moves and diagrams become clickable, and the board follows.

- **Read with a live board.** Click a move or diagram, step through lines with the arrow keys, and
  try your own moves, which stay beside the book's. The diagram on the page becomes a board as well.
- **Check with an engine.** Stockfish runs on your computer, with a bar, arrows, its best lines and
  how the book's move compares.
- **Study actively.** Solve diagrams and guess the book's moves, with what follows hidden on the page.
- **Keep a notebook.** Notes attach to the page and position by themselves, and stand among the moves.
  Saved positions come back for practice at growing intervals.
- **Ask a coach**, if you connect an AI provider of your choice.

<table>
  <tr>
    <td width="50%"><img src="docs/store/screenshot-1-book-and-notebook.png" alt="A book's page beside the board, with the reader's own moves and notes among the book's"><p align="center">Your own moves and notes beside the book's</p></td>
    <td width="50%"><img src="docs/store/screenshot-2-engine.png" alt="The engine panel, with a bar, arrows and the best line"><p align="center">The engine's view of the position</p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/store/screenshot-3-solve.png" alt="Solving a diagram, with the moves that follow hidden on the page"><p align="center">Solving a diagram from the book</p></td>
    <td width="50%"><img src="docs/store/screenshot-4-library.png" alt="The library, with where the reader left off, a day's study and a shelf of books"><p align="center">Your library, kept on your computer</p></td>
  </tr>
</table>

## Install

**Add it from your browser's store:**

- **Chrome and Edge:** [Chrome Web Store](https://chromewebstore.google.com/detail/living-chess-book/mlojkmfoodhbonbnnilidimdnddminkf).
  In Edge, the store page first asks you to allow extensions from other stores.
- **Firefox:** [Firefox Add-ons](https://addons.mozilla.org/firefox/addon/living-chess-book/), for Firefox 140 or later on a computer.

Then click its button in the toolbar, and try the sample book or open a PDF of your own.

**Without the store**, in Chrome or Edge, for example to try a version that is not there yet:

1. Download `living-chess-book-<version>.zip` from the
   [Releases](https://github.com/FARUK-YILDIRIM/living-chess-book/releases) page, and unzip it.
2. Open `chrome://extensions` (or `edge://extensions`) and turn on **Developer mode**.
3. Choose **Load unpacked**, and pick the unzipped folder.
4. Click the Living Chess Book button in the toolbar. Try the sample book, or open a PDF of your own.

An unpacked extension keeps its books and notes only while it is loaded from the same folder.

### Desktop app

The same app in a window of its own. Choose it to use AI reading and the coach with a ChatGPT plan you
already pay for, which an extension cannot do. It is still new, and nobody has signed in with a real
ChatGPT account yet.

| Your computer | Download |
|---|---|
| Windows 10 or later | [living-chess-book-win-x64.exe](https://github.com/FARUK-YILDIRIM/living-chess-book/releases/latest/download/living-chess-book-win-x64.exe) |
| Mac with an Apple chip (M1 or later), macOS 13 or later | [living-chess-book-mac-arm64.dmg](https://github.com/FARUK-YILDIRIM/living-chess-book/releases/latest/download/living-chess-book-mac-arm64.dmg) |
| Mac with an Intel chip, macOS 13 or later | [living-chess-book-mac-x64.dmg](https://github.com/FARUK-YILDIRIM/living-chess-book/releases/latest/download/living-chess-book-mac-x64.dmg) |
| Ubuntu or Debian | [living-chess-book-linux-amd64.deb](https://github.com/FARUK-YILDIRIM/living-chess-book/releases/latest/download/living-chess-book-linux-amd64.deb) |
| Another Linux | [living-chess-book-linux-x86_64.AppImage](https://github.com/FARUK-YILDIRIM/living-chess-book/releases/latest/download/living-chess-book-linux-x86_64.AppImage) |

The app is not signed yet, so Windows and macOS warn you the first time:

- **Windows:** Edge may hold the file back at first. Choose **Keep** for it in the list of downloads. Then open it,
  and in the blue window choose **More info**, then **Run anyway**.
- **macOS:** open the `.dmg` and drag the app into **Applications**. Try to open it once, then go to
  **System Settings, Privacy & Security** and choose **Open Anyway**.
- **Ubuntu or Debian:** open the `.deb` with your system's app for software, or run
  `sudo apt install ./living-chess-book-linux-amd64.deb` in the folder it is in.
- **The AppImage:** allow it to run as a program in the file's properties, then open it.

It keeps its books and notes apart from the extension's. It does not look for new versions by itself, so
come back to the [Releases](https://github.com/FARUK-YILDIRIM/living-chess-book/releases) page for them.

## Private by design

- Your books, notes and settings stay in your browser or the desktop app, on your computer. There are
  no accounts, no analytics and no servers of our own.
- The engine runs on your computer.
- AI reading and the coach are optional. They send only what they say they send, only after you
  agree, and only to the provider you chose, with your own API key or plan.
- The extension asks for no access to the websites you visit.

See [PRIVACY.md](PRIVACY.md).

## Status

**An early version.** It works best with digital PDFs whose text can be selected.

- On thirteen samples from publishers, it read all 304 diagrams right, and 97% of the numbered moves.
- On scans made from test books it got 91% to 98% of the main line moves. Real scans can be harder: an earlier
  version got about half of one, and AI reading 87% of a small sample of it.
- The coach has been tried with DeepSeek, but no strong player has judged its advice.

See [docs/spike-results.md](docs/spike-results.md). The app lists what it was unsure of, so that you
can check and correct it.

## Features in detail

- Shows the book's original pages, with clickable moves and diagrams.
- Reads diagrams into positions, and moves into a tree of main and side lines. It knows figures, the letters
  of over 20 languages and the old English notation, and the triangles, squares and circles that say whose move it is.
- Turns a diagram into a live board in its own place on the page, the way round it is printed.
- Lets you step through lines with the arrow keys, and try your own moves on the board. They stand in the list of moves
  beside the book's, and you can keep the lines worth keeping.
- Lets you close the board and the notebook, and make them larger or smaller. With the board closed, a click on a move
  still shows its position. The question mark key lists every other key.
- Lists what it is unsure about, so that you can check and correct it.
- Keeps your books in a library on the first screen, with where you left off and today's study, so that one click
  opens a book at the page you left it. For this it keeps a private copy of each PDF on your computer.
- Remembers its analysis and your corrections. An analysis or a notebook can be saved to a file and
  opened by someone with the very same PDF, or kept as a backup. Neither holds book text or page images.
- Can read doubtful lines again with an AI model, if you choose to.
- Keeps a study notebook beside the page, in the order of the book. Notes and saved positions attach to the page and
  position by themselves, and a click brings you back. A note can be marked as important, a question or an idea, and
  keeps the arrows you drew on the board. You can select text on the page to mark it.
- Runs Stockfish on your computer, and shows its best lines to click through.
- Lets you solve diagrams and guess the book's moves, with what follows covered on the page. A move
  that is not the book's gets the engine's view of it.
- Brings saved positions back for practice just before you would forget them, and moves you missed sooner.
- Sets out a day's study: what to repeat from all your books, and new diagrams from the ones you choose. It shows how
  many days in a row you kept at it.
- Finds words, moves, diagrams and your notes in a book, and the same position in your other books.
- Saves moves as PGN with your notes and own lines, copies positions as FEN, and opens one on Lichess if you ask it to.
- Shows how many diagrams you have solved, and leads to the next.
- Answers questions through an AI coach, if you connect one.

See [docs/SPEC.md](docs/SPEC.md) and the [decision records](docs/adr).

### The coach

This is optional, and uses the same provider as AI reading. Select **Ask the coach** on the page or
press C to open its window, or select text on the page and choose **Explain**.

- **What is sent:** your question, the page number, the position, the book's line, Stockfish's
  lines, your notes on this position, your last few exchanges and any text you selected. You agree to
  the place it goes, named in the coach's window, before anything is sent, and can read exactly what
  went. The text of the whole page goes only if you tick a second box.
- **How replies are checked:** every move must be legal from the position to be clickable. Others
  are struck through with a warning. This catches illegal moves, not bad advice, so treat the coach
  as a study partner. It is told to rely on the engine for calculation.
- **Limits:** only DeepSeek has been tried, on a small set of questions. A reply can take up to a
  minute.

### AI reading

This is optional and off until you start it. Choose a provider in Settings, then start it from
**Fix the reading** in a book's menu, or choose it when you add a book. There are four ways to pay
for it:

- **Your own API key**, from Anthropic, DeepSeek or any OpenAI-compatible service.
- **A model on your own computer**, such as through Ollama, with no account at all. In the extension,
  Ollama may need `OLLAMA_ORIGINS` set to let the extension in.
- **A ChatGPT Plus or Pro plan, with no API key**, in the [desktop app](#desktop-app) or with
  `npm run dev`, because a small local helper holds the sign-in, which an extension cannot do. Choose
  it in Settings and select **Continue with ChatGPT**. It uses what your plan includes, and a long book
  can reach a limit. It is an OpenAI preview. See
  [ADR-0012](docs/adr/0012-chatgpt-plan-through-a-local-helper.md).
- **A GitHub Copilot plan, with no API key**, in the same places. You type a short code at GitHub, and the
  app asks for no access to your repositories. A free plan includes little. The desktop app
  first downloads GitHub's own program from npm, about 100 MB, when you ask it to. It is offered once the
  project has registered its app at GitHub. See [ADR-0024](docs/adr/0024-github-copilot-plan.md) and
  [ADR-0026](docs/adr/0026-downloading-the-copilot-runtime.md).

Claude and Gemini subscriptions cannot be used this way, because their terms do not allow it.

What else to know:

- **What is sent:** images cropped to the lines being read, with the starting position. You
  see how many and an estimated cost, and tick a box for each run. The provider's terms apply,
  so only do this with a book you may share this way.
- **Your key:** kept in memory until you close the app, unless you tick the box to remember
  it. Then it is saved on this computer, encrypted, but someone with access to your account
  could still recover it, so do not use this on a shared computer. You can forget your keys at
  any time.
- **How replies are checked:** every move must be legal from the diagram, and is matched with
  the words on the page. A move with no match goes to the Check tab. Your own corrections are
  never replaced.
- **Your sign-in to a plan:** kept in `~/.config/chess-coach/` (named before the project was),
  readable only by you. The app's pages never see it. Signing out ends it at OpenAI. For GitHub it
  forgets the sign-in here, and Settings links to the page where you can end it there.
- **Limits:** it reads main lines only. Only DeepSeek's API has run it, on a sample, and not a real
  ChatGPT or GitHub Copilot account.

## Develop

Requires Node.js 22 (22.13 or newer) or 24.

```bash
npm install
npm run dev
```

Then open http://localhost:5183. `public/sample-book.pdf` is an original sample book to try it with.

### Build the extension

```bash
npm run build:extension
```

This builds `dist-extension/` for Chrome and Edge and `dist-extension-firefox/` for Firefox, and a zip
of each in `release/` for a store. Load the first as in [Install](#install). In Firefox, choose
**Load Temporary Add-on** in `about:debugging` and pick `dist-extension-firefox/manifest.json`. It
stays until Firefox closes. See [ADR-0022](docs/adr/0022-firefox-extension.md). `npm run preview:extension` serves the same pages with the
extension's security policy, to try them in any browser.

### Test

```bash
npm test
npm run typecheck
```

Automated tests use only original, generated books. To measure accuracy on a book you
own, keeping the book and your hand-checked lines outside the repository:

```bash
npm run eval:local -- /path/to/book.pdf /path/to/truth.json
```

It prints aggregate numbers only. `npm run eval:llm` does the same for AI reading, without
calling any API. See the top of [scripts/eval-llm.ts](scripts/eval-llm.ts).

### Build the desktop app

To build the [desktop app](#desktop-app) and open it:

```bash
npm run desktop
```

To make an installer for the system you are on, which goes into `release/desktop/`:

```bash
npm run package:desktop
```

It uses [Electron](https://www.electronjs.org), which is downloaded the first time. To check a build, `node scripts/smoke-desktop.mjs`
opens it with an empty profile and tries the sample book, the engine and the helper. See
[ADR-0023](docs/adr/0023-electron-desktop-app.md), and
[releasing-desktop.md](docs/releasing-desktop.md) for installers and certificates.

### Contributing

Help is welcome, with or without code. [CONTRIBUTING.md](CONTRIBUTING.md) says how to report a misread
page without posting anything from the book, and how to send a change. [AGENTS.md](AGENTS.md) has the full account
of how work is done here, for people and coding agents alike. Report a security problem
[privately](SECURITY.md).

## Licence

GPL-3.0-or-later. See [LICENSE](LICENSE). The extension carries the licences of the packages it
includes, such as Stockfish, chessground, chess.js and pdf.js, in `THIRD_PARTY_NOTICES.txt`.
