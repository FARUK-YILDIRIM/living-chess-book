# ADR-0023: A desktop app in Electron, so that readers can bring an AI plan

Status: Accepted (2026-12-24, decided with the project owner). Replaces the shell of
[ADR-0002](0002-tauri-with-typescript-core.md), whose TypeScript core stays. Extends
[ADR-0012](0012-chatgpt-plan-through-a-local-helper.md).

## Context

The extension ([ADR-0021](0021-browser-extension.md)) reaches readers well, but it cannot hold a
sign-in to an AI plan, since that needs a program on the reader's computer. A reader with a ChatGPT
plan has to run the app from its source. The owner wants a desktop app for Windows, macOS and Linux
in which readers can use the plans they already pay for.

The program that holds the sign-in is written in Node.js and tested. Tauri runs none of it: the helper
would need rewriting in Rust, or a Node.js program of its own beside the app. Both shells were tried
with the sample book, on Linux. Both opened it, and Tauri compiled for the first time.

## Decision

- **Electron.** It runs the helper as it is, and the same Chromium on all three systems, which is what
  the extension has been tried in. Tauri would use a different browser engine on each. The price is
  size: about 380 MB installed, of which about 100 MB is the full Stockfish build. The owner accepted it.
- **The same page as the extension's**, built the same way and with the same check that no book is
  shipped. `npm run build:desktop` writes `dist-desktop/`, and `npm run desktop` also opens it.
- **The helper has no port.** The page asks it at the app's own address, inside the program. So no
  web page or other computer can reach it, and it still refuses any request that is not from the app's
  page.
  Signing in to ChatGPT opens the reader's own browser, and listens on `127.0.0.1` only meanwhile.
- **Two names never change once a build is released**, since Chromium keeps the books and notes under
  them: the folder `org.livingchessbook.app`, and the page's address `app://living-chess-book`.
- **The page is kept in.** It runs in Chromium's sandbox with no access to Node.js, and is given
  nothing a browser would not give it. The window shows only the app, and `https` links open in the
  reader's browser. Its security policy is the extension's, but it names what
  the page may reach: any `https` address, since a reader can set their own provider, and this computer.
- **Nothing is fetched on its own.** Chromium downloads spelling dictionaries from Google as it starts,
  so spell checking is off. The app does not look for updates, and asks OpenAI for a plan's models only
  while Settings shows them, not each time it opens.
- **Closing waits a moment for the helper**, up to five seconds, since a sign-in cut short while it is
  renewed would be lost.
- **One window, one copy.** A second start brings the first to the front, since two would share one
  store and could undo each other's changes.

## Alternatives

- **Tauri with a Node.js helper beside it:** two runtimes to ship and sign, and three browser engines
  to test, to save about half the size.
- **Tauri with the helper in Rust:** a second version of code that handles tokens, in a language the
  owner does not work in.
- **A helper for the extension** (native messaging): a reader would install two things, and each
  browser registers the helper in its own way.

## Consequences

- The app keeps its own books and notes, apart from the extension's. They move with the analysis and
  notebook files of [ADR-0019](0019-sharing-analyses-and-choosing-ai-at-start.md).
- Electron carries Chromium, so its security fixes reach a reader only with a new version of the app.
  A reader has to look for one, until updates get a decision of their own.
- The ChatGPT sign-in stays in a file in `~/.config/chess-coach/` on every system, and API keys stay as
  they are in the extension. The file is made readable by its owner only, which Windows does not follow,
  so there it relies on the rights of the reader's own folder. The system's keychain is not used yet.
- Requests to OpenAI go from Node.js, which does not follow the computer's proxy settings.
- The desktop app and `npm run dev` share one sign-in, but not a lock. If both renew it at the same moment,
  the reader has to sign in again. Only a developer runs both.
- A model on this computer is reached as `localhost` or `127.0.0.1`. A security policy cannot name
  `[::1]`, so that address, which the web build allows, does not work here.
- A smoke test, `node scripts/smoke-desktop.mjs`, opens the real app with a throwaway profile. It
  checks the sample book, the engine, the helper, that stopping in the page stops the request to the
  model, and that neither Chromium nor the helper reached anything on the network.
- `src-tauri/` is removed. It stays in the history.
