# Plan

Each task is one commit or more, with tests first where the logic is pure.

| # | Task | Status |
|---|---|---|
| 1 | Scaffold, licence, docs | Done |
| 2 | Word merging and token parsing | Done |
| 3 | Line decoder with learned glyphs | Done, accuracy below target |
| 4 | Board detection and square classification | Done |
| 5 | Linking lines to start positions | Done, accuracy below target |
| 6 | Overlay model and move tree | Done |
| 7 | PDF adapter and pipeline | Done |
| 8 | Local evaluation script | Done |
| 9 | Reader UI | Done, tried in a browser |
| 10 | Review queue and persistence | Done, the Check tab is too long on a real book |
| 11 | Tauri shell | Written, and replaced by row 38 |
| 12 | Independent review and fixes | Done, open items below |
| 13 | Status report | Done, see [spike-results.md](spike-results.md) |
| 14 | Optional AI reading ([ADR-0010](adr/0010-optional-llm-line-repair.md)) | Done, not yet run against a real API |
| 15 | Library and settings ([ADR-0011](adr/0011-library-and-saved-settings.md)) | Done, tried in a browser |
| 16 | ChatGPT plan through a local helper ([ADR-0012](adr/0012-chatgpt-plan-through-a-local-helper.md)) | Done, not yet run with a real account |
| 17 | Reading digital books | Done, measured on one book |
| 18 | First steps for a reader: Turkish, visible moves, hint, simple top bar, sample book | Done, tried in a browser |
| 19 | One progress bar with time left, a leave warning and a clear result | Done, tried in a browser |
| 20 | Study notebook and saved positions ([ADR-0013](adr/0013-living-book-study-workspace.md)) | Done, tried in a browser |
| 21 | Local engine and guessing ([ADR-0014](adr/0014-local-engine-and-guessing.md)) | Done, tried in a browser |
| 22 | Coach, and selecting text on a page ([ADR-0015](adr/0015-coach.md)) | Done, tried with DeepSeek |
| 23 | Practice of saved positions ([ADR-0016](adr/0016-practice-of-saved-positions.md)) | Done, tried in a browser |
| 25 | DeepSeek, and fixes to the coach from reading its real answers | Done, tried with DeepSeek's API |
| 26 | Study loop: engine view of moves, covering what follows, solving diagrams, missed moves in practice, progress ([ADR-0017](adr/0017-active-study-loop.md)) | Done, tried in a browser |
| 24 | Simpler reader: one row of controls, reading fixes moved aside, a question at each doubtful move, flip, zoom, keys, a library that says where to continue | Done, tried in a browser |
| 27 | Notebook only at the side, a window for the coach that can be moved, a simpler top bar, a way out of practice at the top, fixing the reading at the side one place at a time, and selecting one line of a page without running to its end ([ADR-0018](adr/0018-side-notebook-and-coach-window.md)) | Done, tried in a browser with a stand-in for the provider |
| 28 | A card that says what to do next, a book that opens with the board where it was left, and the whole page in view by default | Done, tried in a browser on the sample book |
| 29 | Engine panel: words, a bar, arrows, preview, numbered lines, the book's move against the engine's, threats, a graph of the line, hint mode, asking the coach about a line, and a choice of lines and of the full engine ([ADR-0014](adr/0014-local-engine-and-guessing.md)) | Done, tried in a browser on the sample book |
| 30 | Choosing AI reading when a book is added, an estimate of time, importing an analysis or a notebook from a file ([ADR-0019](adr/0019-sharing-analyses-and-choosing-ai-at-start.md)) | Done, tried in a browser on the sample book, with nothing sent |
| 31 | Name the project Living Chess Book, keeping the names that hold saved data ([ADR-0020](adr/0020-living-chess-book-name.md)) | Done, tested, and seen in a browser |
| 32 | A Chrome and Edge extension that opens the app in a tab, with only unlimited storage, both engines, and no ChatGPT plan ([ADR-0021](adr/0021-browser-extension.md)) | Built, and loaded into Chrome 157 and Edge 157 without a window, with throwaway profiles |
| 33 | Ready for the Chrome Web Store: a link to the source in Settings, the notices of every bundled package in the package, a privacy policy, the store listing, screenshots of the sample book and a promo tile ([ADR-0021](adr/0021-browser-extension.md)) | Done, sent for review on 2026-11-08, and published in the Chrome Web Store on 2026-11-09 |
| 34 | Fix any diagram from the board, not only those in the Check list ([ADR-0004](adr/0004-deterministic-first.md)) | Tested, and tried in a browser on the sample book |
| 35 | Version 0.1.2 for the Chrome Web Store, with row 34 ([ADR-0021](adr/0021-browser-extension.md)) | Built, and loaded into Chrome without a window: the button, the editor and the version in Settings. Sent to the Chrome Web Store for review on 2026-11-12 |
| 36 | A Firefox package with Firefox's data consent beside the app's own, for AI reading and the coach ([ADR-0022](adr/0022-firefox-extension.md)) | Tested. Loaded into Firefox 142 without a window: the sample book, the fix editor, and the coach's consent, granted from a real click and refused from a scripted one. Not tried: AI reading's box, a question sent, Firefox's own prompt seen by a person, the build on Linux |
| 37 | Version 0.1.3, with rows 36 and the engine kept from impossible material, for the Chrome Web Store and Firefox Add-ons ([ADR-0022](adr/0022-firefox-extension.md)) | Both packages built and loaded without a window, in Chrome and in Firefox 160: the sample book's misread first diagram says it cannot occur, and the engine runs from its moves. Listed on Firefox Add-ons by 2026-11-16. The owner kept 0.1.2 in the Chrome Web Store, to send the next version there |
| 38 | A desktop app in Electron, with the ChatGPT helper inside it and no port ([ADR-0023](adr/0023-electron-desktop-app.md)) | Tested, and tried on Linux in a real window: the sample book, the engine, a note kept over a restart, an analysis saved to a file, the question before closing, a page that crashes, stopping a request, a wide and a narrow window, and that nothing on the network is reached. Not tried: Windows, macOS, a real ChatGPT account |
| 39 | A GitHub Copilot plan for AI reading and the coach, in the desktop app and `npm run dev` ([ADR-0024](adr/0024-github-copilot-plan.md)) | Tested. GitHub's own runtime was run against a stand-in for GitHub: an answer, a cut-off one, a reached limit, an ended sign-in, stopping at any moment, three at once, after a crash, and closing the app in the middle, with nothing of the book left on disk. Settings tried in a wide and a narrow window, and the runtime started from the built app. Not tried: a real account, which needs the project's app registered at GitHub first |
| 40 | Installers of the desktop app for Windows, macOS and Linux, made and tried on GitHub's machines, and published by no one but the owner ([ADR-0025](adr/0025-packaging-the-desktop-app.md)) | The workflow passed on Windows, macOS with Apple's and with Intel's chips, and Linux: the smoke test passed on the app as installed on Windows, without its window, and from the `.deb`, on the AppImage, and on the app opened from the macOS disk image. Not tried: signing, a real ChatGPT or Copilot account, and the installers by hand |
| 41 | GitHub's program for a Copilot plan is in no installer, and is downloaded from npm when the reader asks for it, on all three systems ([ADR-0026](adr/0026-downloading-the-copilot-runtime.md)) | Tested, with archives cut short, changed, too long, stalled and cancelled. On Windows, both kinds of Mac and Linux, the installed app downloaded the real package, checked and unpacked it, started the program and deleted it on signing out. Settings tried in a wide and a narrow window, in English and Turkish. Not tried: a real account, and the settings by hand on Windows and macOS |
| 42 | Version 0.2.0, the first with the desktop app: downloads in the README, and a workflow that makes a draft release for the owner to publish ([ADR-0025](adr/0025-packaging-the-desktop-app.md)) | The workflow passed on all four and made the draft, with the five installers and the extension's zip. The Linux package and the zip were then taken from the draft and tried: the sample book opens and the engine runs in both. The step that makes the draft was also run against a stand-in for GitHub: a second draft, a published version and a missing file. The owner published it on 2026-12-25, and every link in the README then gave the file that was in the draft. Not tried: the installers by hand, and a real ChatGPT account |
| 43 | A guide for contributors, a security policy, a code of conduct, and forms for issues and pull requests ([ADR-0027](adr/0027-contributions.md)) | The guide's steps were followed in a clean copy: install, type check, 695 tests, build, and the app opens. The forms were checked against GitHub's rules for them, and every link inside the repository leads somewhere. Not tried: the forms on GitHub, which shows them only from `main`, and the private form for security, which the owner has to turn on |
| 44 | Checks that run on every pull request, those from forks too, with no secrets and no right to write ([ADR-0027](adr/0027-contributions.md)) | Checked with actionlint, and every step was run in order in a clean copy. Not tried: on GitHub, where it first runs on the pull request that adds it, and on one from a fork |
| 45 | Reading diagrams with a small network of our own, and finding boards without a frame ([ADR-0028](adr/0028-reading-diagrams-with-a-small-network.md)) | Tested, and measured on twelve books made for it, on thirteen samples publishers give away, on one book from 1921 with scanned diagrams, and on three of the test books turned into scans: see [spike-results.md](spike-results.md). Not tried: a whole book by one of today's publishers, and a real scan with the hidden text of another program |
| 46 | Reading moves as whole games, in over 20 languages and the old English notation, with whose move it is from printed marks and diagrams from Black's side ([ADR-0029](adr/0029-reading-moves-as-whole-games.md)) | Tested, and measured on the same books. Every move read from the samples was compared with the word it was read from |
| 47 | A live board in the place of a diagram, a choice of piece for promotions, and letters on the edge in their own squares ([ADR-0030](adr/0030-a-live-board-on-the-page.md)) | Tried in a browser, in wide and narrow windows and in the dark theme |
| 48 | FSRS, a day's study, a log of it and blindfold ([ADR-0031](adr/0031-repeating-and-studying-day-by-day.md)) | Tested, compared with the FSRS library, and tried in a browser with the clock moved on |
| 49 | PGN, FEN, a link to Lichess, search, and the same position in other books ([ADR-0032](adr/0032-taking-moves-out-and-finding-things.md)) | Tested, every exported game played again, and tried in a browser |
| 50 | A first screen with where the reader left off, today's study and a shelf of covers, and names for books ([ADR-0033](adr/0033-a-library-that-looks-like-one.md)) | Tested, and tried in a browser with ten books: at 1280, 760 and 390 pixels, in both themes, by keyboard, and with a file dragged over it |
| 51 | Pages drawn and read in workers, several at a time, with a progress bar and a time left that go by the pages ([ADR-0028](adr/0028-reading-diagrams-with-a-small-network.md)) | Tested, and timed in a browser on books of 105 and 230 pages, in the extension and in the desktop app |
| 52 | A desk to study at: columns that close and change size, own lines that stay beside the book's, notes in the order of the book with marks and arrows, every key in one place, and an enlarged page that stays where it is read ([ADR-0034](adr/0034-a-desk-to-study-at.md)) | Tested, and tried in a browser: a study session with own lines, notes, the engine and practice, from 1440 to 360 pixels, in both themes and languages, and with 12,000 moves and 400 notes. The page's place at ten window sizes, at every size of the page and with each column open and closed |
| 53 | Version 0.3.0: tasks 45 to 52 in one release, with notes for readers, new pictures of the sample book and a new text for the stores | Every check of the workflows was run on Linux from a clean install. Books and notes made with 0.2.0 were opened with it, in the extension and in the desktop app. Everything added was compared with the text and the diagrams of the books it was measured on, and holds nothing of them but the first moves of common openings. Not tried: Windows, macOS and Firefox by hand, and a touch screen |

## Open items

- Have a strong player judge the coach's answers. DeepSeek's have been read, but not by one.
- Try the coach with other providers. Only DeepSeek has run.
- Show the coach's answer as it arrives, instead of all at once.
- Check the page text and selected text on a scanned book. They come from its OCR layer, which can be poor.
- Run AI reading with Anthropic and with a ChatGPT account, and compare the bill with the estimate. DeepSeek has run on samples.
- Find out why a DeepSeek reply could not be read, and retry such a failure once.
- Sign in with a real ChatGPT account, and measure accuracy with its models.
- Read OpenAI's Sign in with ChatGPT terms, which could not be opened while building this, before anything is distributed.
- Register the project's GitHub App, with device flow on and no access to repositories, and put its client ID in
  `server/copilot/registration.ts`. Until then the GitHub Copilot plan is not offered. Then sign in with a
  real account, and measure accuracy with its models.
- Ask Anthropic in writing whether the desktop app may start a reader's own Claude Code.
- Tell two ChatGPT accounts apart for consent when OpenAI gives no email for them, as is done for GitHub.
- Leave out, or serve with fewer images, the Copilot models that take only one image in a request.
- Use OpenAI's approved button assets, after checking its brand rules.
- Let a reader choose among saved ChatGPT accounts, as OpenAI suggests. The helper keeps their registrations, but the app shows one.
- Have a person check a sample of the reference lines, which a model read.
- Read side lines with AI as well. Only main lines are read now.
- Stretches of text over more than three pages are left out of AI reading.
- Store keys and the sign-ins to plans in the operating system's keychain in the desktop app.
- Decide how a reader of the desktop app learns of a new version, since it does not look for one.
- Follow the computer's proxy settings in the desktop app's requests to OpenAI and GitHub.
- Tell readers of the extension that the desktop app can use their plan, now that it is released.
- Text printed sideways on an upright page gets a wrong crop.
- Score moves in the browser as well as on the command line, since the two draw pages differently.
- Ask about a doubtful diagram where the reader meets it too, as moves already are. Any diagram can be
  corrected from the board, but the app does not point out a doubtful one there.
- Keep analyzing when a reader leaves a book, instead of starting over.
- Reduce the AI reading tab to one suggestion, with Settings only when needed.
- Keep focus in step with the menu and confirmation bars in all paths, and test with a screen reader.
- Move accuracy on scanned books without AI. See [spike-results.md](spike-results.md).
- Paste the listing's description from [docs/store](store/chrome-web-store.md) into the Chrome Web
  Store with the next submission. 0.1.2 went for review on 2026-11-12 with the older text, whose lines
  break mid-sentence.
- Send the next version to the Chrome Web Store. It brings 0.1.3's engine fix there, for the
  sample book's first diagram among others.
- Try each AI provider from the extension, and click its toolbar button in a real window. Edge
  readers install it from the Chrome Web Store, which has not been tried in Edge yet; the owner chose
  not to list it in Edge Add-ons.
- A Safari version of the extension.
- Try the installers by hand on Windows and macOS, with a real ChatGPT plan.
- Buy or set up certificates for Windows and macOS, so that the system does not warn before the app opens.
- Build the desktop app for Windows and Linux on Arm.
- A new analysis replaces a reader's corrections after asking first. It should carry them
  over instead.
- Piece names are not saved, so the Pieces tab is empty after reopening a book until it is
  analyzed again.
- Try the new reader on whole books, and on real scans. The publishers' samples are five to thirty-five pages long,
  and the scans were made from test books.
- In a scan of a book with figures, the hidden text takes one figure for many signs. Most moves then come out right,
  but many are marked for the reader to check.
- With the board's column closed in a window of about 850 to 1,100 pixels, the small board can lie over the move that was
  clicked. The reader has to drag it away.
- Analyses made by an earlier version stay as they were until the reader analyzes again. The app does not say that a
  new analysis would be better.
- `npm audit` reports a high advisory in `tar`, which electron-builder uses to pack the desktop app. Every version 26 of
  electron-builder asks for `tar` 7, and only version 8 is fixed. It is not in what ships. Look again when
  electron-builder moves on.
