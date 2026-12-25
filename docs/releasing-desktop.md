# Releasing the desktop app

Only the owner publishes a release. See [ADR-0025](adr/0025-packaging-the-desktop-app.md).

## Before the first release

1. **Register the GitHub App** that lets readers use a GitHub Copilot plan, at
   <https://github.com/settings/apps/new>. Without it the app works, and does not offer that plan.
   - Name: `Living Chess Book`. Homepage: this repository's address.
   - Turn on **Enable Device Flow**. Leave **Expire user authorization tokens** on. Turn **Webhook** off.
   - Choose no repository or organization permissions, and **Any account** under where it can be installed.
   - Copy the **Client ID**, which is public, into `server/copilot/registration.ts`. Make no client secret.
   - Sign in from the app with a real account, and read a few lines. If GitHub refuses, the app may need an
     account permission for Copilot. Add only that, and note it in
     [ADR-0024](adr/0024-github-copilot-plan.md).
2. **Read OpenAI's terms and brand rules** for Sign in with ChatGPT, and sign in with a real account.
   They could not be opened while this was built.
3. **Decide on certificates**, below.

## Making the installers

Set the new version in `package.json`. Push it, and the **Desktop app** workflow packs and tries the app on
each system. The installers are at the bottom of the run's page. To make them for one system on its own
computer:

```bash
npm ci
npm run package:desktop
```

They are then in `release/desktop/`.

When `@microsoft/copilot-sdk` is updated, a test fails until `server/copilot/packages.ts` holds the new version and
its checksums from `package-lock.json`. The sizes are the `content-length` that npm gives for each address. The
workflow downloads the package on each system, and so tries all of them. A version of GitHub's program that npm
no longer had would leave readers without that plan, so see that it can be downloaded before a release.

## Certificates

A build without them works, but the reader is warned.

- **macOS:** a Developer ID Application certificate from an Apple developer account. Set `CSC_LINK` and
  `CSC_KEY_PASSWORD` for it. For Apple's check of the app, set `APPLE_API_KEY` to the path of the `.p8` file
  with the key, and `APPLE_API_KEY_ID` and `APPLE_API_ISSUER`. In the workflow, a step has to write that file
  from a secret first. The script then signs the app and has it checked.
- **Windows:** the keys of new certificates are kept in a device or a cloud service, and not in a file. The
  script needs a few lines for the one chosen, such as `azureSignOptions` of electron-builder for Microsoft's
  own service.

These are secrets. They belong in the workflow's repository secrets, and never in the repository. The
workflow does not pass them on yet, and signing has not been tried.

## Opening a build that is not signed

- **Windows:** in the blue window, choose **More info**, then **Run anyway**.
- **macOS:** try to open the app once, then go to **System Settings, Privacy & Security** and choose
  **Open Anyway**.
- **Linux:** on Ubuntu and Debian, install the `.deb`. Elsewhere, allow the `.AppImage` to run as a program in
  its properties, then open it.
