# Privacy policy

Living Chess Book, the browser extension for Chrome, Edge and Firefox, and the desktop app for Windows,
macOS and Linux. Effective 1 January 2027.

Living Chess Book is free software that runs on your computer. It has no servers and no accounts
of its own, and it collects nothing about you. The authors receive none of your data.

## What stays on your computer

These are kept in your browser's storage for this extension, or in the desktop app's own folder, and
never leave it on their own:

- A copy of each PDF you open, so that the library can open it again.
- What the app read from each book, and your corrections.
- Your notebook: notes, with the moves you tried and what you drew on the board, saved positions and practice history.
- How much you studied on each day, as numbers without the names of books.
- Your settings, such as the language and the engine's options.
- Your AI provider's API key, only if you tick **Remember my keys on this computer**. It is saved
  encrypted, but the key that unlocks it is kept on the same computer, so someone with access to
  your computer account could still recover it. Do not use this on a shared computer. Without the
  tick, the key is kept in memory until you close the app.

The chess engine, Stockfish, runs inside the app and sends nothing anywhere. The coach can
send positions to an AI provider, as described below.

## What leaves your computer, and only when you ask

Two features are optional and off until you set them up: **AI reading** and **the coach**. They
need an AI provider that you choose in Settings, such as Anthropic, DeepSeek, OpenAI, another
service that works like OpenAI's, or a model on your own computer. Before anything is sent, the app
names where it goes and asks you to agree: for AI reading before each run, and for the coach once
for each provider, until you close the app.

- **AI reading** sends images cropped to the lines of the book being read, with the position they
  start from. You see how many and the estimated cost, and agree to each run.
- **The coach** sends your question, the page number, the position, the book's line, the engine's
  lines, your notes on that position, your last few exchanges with the coach and any text you
  selected on the page. The text of the whole page goes only if you tick a second box.

In Firefox, Firefox also asks you in its own prompt, from the same click, and nothing is sent if you
decline. You can take that back at any time in Firefox's add-ons page, and the app then asks again.

This goes straight from your computer to the provider you chose, with your own API key or, in the
desktop app, your own plan. Nothing
passes through the authors. What the provider does with it is set by that provider's own terms and
privacy policy, so read them before you use one, and send a book only if you may share it this way.

**Open in Lichess** is a link that you open yourself. It takes your browser to lichess.org with the position on
the board and the side you see it from in its address, and with nothing else.

## What the app does not do

- No analytics, tracking, advertising or crash reports.
- No access to the websites you visit. The extension's only permission is `unlimitedStorage`, so
  that your books are not cleared to free space.
- No selling or sharing of data, because none is collected.

## Removing your data

Remove a book from the library to delete its copy, its analysis and your notes. **Forget all keys**
in Settings deletes saved keys. Uninstalling the extension deletes everything it stored. Files you
exported yourself, such as a backed-up notebook or a PGN file, stay where you saved them. For the desktop app, see
below.

## The desktop app

The desktop app can also use a ChatGPT plan instead of an API key, if you choose that in Settings.
You sign in with OpenAI in your own browser. The app keeps that sign-in, with your account's email, in
the folder `.config/chess-coach` in your home folder. On macOS and Linux only your computer account can
read that file, and on Windows the rights of your home folder protect it. The app sends what AI reading
and the coach need straight to OpenAI, after the same consent as above. When you sign in it also sends
a random number that stands for this computer, as OpenAI asks, and when you open Settings with the plan
chosen it asks OpenAI which models your plan has. Signing out ends the sign-in at OpenAI.

A GitHub Copilot plan works in the same way, where the app offers it. You type a code from the app on
GitHub's own page, and the app asks for no access to your repositories. It keeps the sign-in, with the
name of your GitHub account, in the same folder. What AI reading and the coach need goes straight to
GitHub, after the same consent, and with it the date and time, the app's name and version, and a random
number that stands for this computer. GitHub's own program, which the app runs for this, keeps each
question in a folder there while it is answered, and the app deletes it as soon as that ends. That
program does not come with the app. It is downloaded from npm (`registry.npmjs.org`), where GitHub
publishes it, when you select **Download GitHub's program** in Settings. npm sees your network address, as
any site does, and the request holds nothing about you or your books. Signing out deletes the sign-in, the
program and all it kept. To end the sign-in at GitHub as well, use the link in Settings, or GitHub's page of
[authorized apps](https://github.com/settings/apps/authorizations).

It keeps your books, notes and settings in a folder named `org.livingchessbook.app`, where your system
keeps the data of apps. Uninstalling the app can leave this folder and the sign-in behind, so sign out
first, and delete the folders if you want nothing left.

The app reaches nothing on the internet by itself, not even to look for updates. It does so only when
you sign in to a plan, look at its settings, download GitHub's program for one, or agree to send
something.

## The web app

Run from its source with `npm run dev`, the app can use these plans in the same way, and keeps the
sign-ins in the same place. The extension cannot.

## Changes and contact

A change to this policy is published here, with a new date, before a version that needs it. The
source code is at <https://github.com/FARUK-YILDIRIM/living-chess-book>. For questions, open an
issue there.
