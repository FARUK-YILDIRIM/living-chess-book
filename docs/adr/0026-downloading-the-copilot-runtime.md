# ADR-0026: Download GitHub Copilot's runtime when a reader chooses the plan

Status: Accepted (2026-12-25, decided with the project owner). Changes
[ADR-0024](0024-github-copilot-plan.md) and [ADR-0025](0025-packaging-the-desktop-app.md), which packed the
runtime into the app for Linux and left the plan out for Windows and macOS.

## Context

A GitHub Copilot plan needs GitHub's own runtime. Its packages for Windows and macOS hold a library of
Microsoft's whose licence does not allow passing it on, so the app cannot bring it along. It is also large, up to
300 MB, for a plan that many readers will not use.

## Decision

- **No copy of the app holds the runtime.** A reader who chooses the plan in Settings downloads it, from
  npm, where GitHub publishes it. So each reader has it from GitHub and not from this project.
- **It is the same on all three systems**, Linux too, where the runtime could be packed. One way is tried
  once, and the installers are smaller.
- **Nothing is downloaded before the reader says so.** Settings says what it is, where it comes from and how
  large it is, and links to its page at npm. The request holds nothing of the reader's.
- **Only the very package the app was built with is accepted.** The app knows its version, size and SHA-512, the
  one `package-lock.json` holds, and a test keeps the two the same. The archive is checked before anything in
  it is unpacked or run. A new version comes only with a new version of the app, which then asks again.
- **It is kept in the helper's folder**, `copilot-program` in `~/.config/chess-coach/`, readable only by the
  reader. Signing out deletes it, as it deletes all else of the plan. What a crash or an earlier version left
  is deleted as the app opens.
- **`npm run dev` uses the installed package**, as before.

## Alternatives

- **Asking GitHub to allow packing it:** slow, and may end in a no. It would save the reader one click.
- **Leaving the library out of our copy:** GitHub allows only unmodified copies.
- **Running `npm` for the reader:** most readers do not have it.
- **A package to unpack the archive with:** npm's archives hold only plain files, which takes few lines to read,
  and needs no licence to check.

## Consequences

- The plan can be used on all three systems, once the project has registered its app at GitHub.
- A reader needs about 100 MB of download, and 400 MB of free space while it is unpacked.
- npm sees the reader's network address, as any site does.
- If npm ever took this version away, readers could not start with the plan until a new version of the app.
- Whether this use is within the licences is the project's own reading of them, and not a lawyer's.
