# Security policy

## Reporting a problem

Please **do not open an issue** for a security problem, because anyone can read it. Use GitHub's private form
instead: [Report a vulnerability](https://github.com/FARUK-YILDIRIM/living-chess-book/security/advisories/new).
You need a GitHub account, and only the project's owner sees the report.

Say what someone could do with it, how to repeat it, and which version and system you used. Leave out your own
API keys, your sign-in files, and anything from your books. The sample book is enough for most reports.

One person looks after the project, so an answer can take some days. Please leave time for a fix to reach
readers before you write about it in public. You are named in the release notes if you wish.

## Which versions are fixed

Only the latest: the newest [release](https://github.com/FARUK-YILDIRIM/living-chess-book/releases) of the desktop
app, and the extension in the Chrome Web Store and Firefox Add-ons. The desktop app does not look for new
versions by itself, so check there now and then.

## What matters most

- A PDF or a shared analysis or notebook file that runs code, or reaches other files, when it is opened.
- Another web page or program that can use the app's local helper, or read a sign-in to a ChatGPT or GitHub
  Copilot plan.
- An API key, a sign-in, a note or anything from a book that goes somewhere the reader did not agree to.
- A changed copy of GitHub's Copilot program that passes the app's check.

## What is known already

- The desktop app is not signed, so Windows and macOS warn before it opens. Download it only from the releases
  page.
- Someone who can use your computer account can read keys that you asked the app to remember, and the
  sign-in to a plan. [PRIVACY.md](PRIVACY.md) says how each is kept.

If a package the app uses has a known problem that cannot reach a reader through the app, an ordinary issue is fine.
