# ADR-0025: Pack the desktop app for Windows, macOS and Linux

Status: Accepted (2026-12-24). Extends [ADR-0023](0023-electron-desktop-app.md).

## Context

The desktop app has to reach readers who do not write software, on three systems. A build for one system
cannot be tried on another.

GitHub Copilot's runtime ([ADR-0024](0024-github-copilot-plan.md)) is not the same on each. For Windows and
macOS its package holds a library of Microsoft's for signing in to work accounts, with a licence of its own
beside it (`OneAuthInterop.LICENSE.txt`), which does not allow passing it on to anyone. The Linux package
does not have it. The app has no use for it, but GitHub allows only unmodified copies of the runtime.

## Decision

- **electron-builder** (MIT) packs the app. `npm run package:desktop` makes what suits the computer it runs
  on: an installer for Windows, a disk image for macOS, and an AppImage and a `.deb` for Linux.
- **GitHub Actions builds each system on a machine of its own**, for Windows and Linux on Intel processors and
  for macOS on both kinds. It runs the tests, packs the app, and then installs it as a reader would and tries it
  with `scripts/smoke-desktop.mjs`. It keeps the installers with the run for 14 days.
- **It publishes nothing.** The workflow can only read the repository. The owner makes a release by hand, as
  [releasing-desktop.md](../releasing-desktop.md) describes.
- **What Electron allows for developers is off** in a packed app: running other scripts with it, taking
  options from the environment, attaching a debugger to its main process, and loading code from anywhere but
  its own archive.
- **Copilot's runtime goes only into the Linux app**, as GitHub made it, beside the app's archive and with its
  licences. The apps for Windows and macOS come without it, and do not offer that plan, until the owner has
  settled this. The two ways seen are to ask GitHub, or to let the app fetch the runtime from npm when a
  reader chooses the plan, so that each reader has it from GitHub and not from us.
- **Every copy carries the licences** of the app, of the packages in it, of Electron and of Chromium.

## Alternatives

- **Electron Forge:** does the same, with more packages and a project layout of its own.
- **Building everything on one machine:** possible for some systems, but nothing could be tried.
- **App stores:** each has a review and a sandbox of its own, in which the runtime has not been tried. They
  can come later.
- **An app that updates itself:** it would ask a server for news without the reader's doing
  ([ADR-0023](0023-electron-desktop-app.md)).

## Consequences

- **Without certificates, Windows and macOS warn before the app opens**, and macOS sends the reader to System
  Settings to allow it. A certificate for each is the way out, and is the owner's to buy.
- A download is about 200 MB for Windows, 210 MB for macOS, and 270 to 300 MB for Linux, where Copilot's
  runtime is over a third of the 660 MB once installed.
- **A GitHub Copilot plan works only on Linux** and with `npm run dev`. A ChatGPT plan works on all three.
- The AppImage is made with a newer format that electron-builder still calls a beta. The older one needs a
  library that Linux systems no longer come with, and did not open here.
- On Ubuntu 23.10 and later, an AppImage runs without Chromium's sandbox, which Ubuntu lets only installed apps
  use. The `.deb` sets this up, so it is the one to offer there.
- Arm computers with Windows or Linux have no build yet.

## Later (2026-12-25)

The owner chose the second way: the runtime is in no installer, not for Linux either, and is downloaded by the
reader who wants it ([ADR-0026](0026-downloading-the-copilot-runtime.md)). So the plan is offered on all three
systems, and the Linux app is smaller than this record says: about 190 MB to download, and 380 MB installed.

## Later (2026-12-25), releases

The owner chose GitHub Releases as the place readers download the app from, beside the extension's zip that is
there already. It asks for no account and costs nothing. The workflow can put the installers in a **draft**
release, but only when started by hand and asked to, and only after every system passed. That one job may write to
the repository, and the rest still only read. It cannot publish: the owner does, after trying the draft.

The installers carry no version in their names, so that the README can link straight to those of the latest
release. A reader who does not write software then has one link to choose, and no page of files.
