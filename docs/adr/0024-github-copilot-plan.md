# ADR-0024: Use a GitHub Copilot plan in the desktop app

Status: Accepted (2026-12-24, decided with the project owner). Extends
[ADR-0012](0012-chatgpt-plan-through-a-local-helper.md) and
[ADR-0023](0023-electron-desktop-app.md).

## Context

The owner wants readers to use the AI plans they already pay for. What each provider allows was read
again on 2026-12-24:

- **GitHub** publishes a [Copilot SDK](https://github.com/github/copilot-sdk) for this. An app signs
  a person in to GitHub, and requests count towards that person's own Copilot plan. Its models include
  ones from OpenAI, Anthropic and Google.
- **Anthropic** still does not let an app offer Claude login, or send requests through a reader's Claude
  plan ([its page](https://code.claude.com/docs/en/legal-and-compliance)). A reader may sign in to
  Claude Code itself, but the page does not say whether an app may then start it for them.
- **Google** calls use of Gemini CLI's sign-in by other software a violation of its terms.

## Decision

- **GitHub Copilot is a second plan**, beside ChatGPT, for AI reading and the coach, with the same
  consent. The local helper holds the sign-in, and the page never sees it.
- **Claude and Gemini plans stay out**, until their owners allow it in writing. The project will ask
  Anthropic whether the app may start a reader's own Claude Code. API keys for both work as before.
- **Our own sign-in, not the SDK's.** The SDK can sign a reader in, but asks GitHub for full access to
  all their repositories, private ones too. A chess book has no use for that. So the helper runs
  GitHub's documented [device flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app#using-the-device-flow-to-generate-a-user-access-token)
  for a GitHub App of this project that asks for no repository access, and gives the token to the SDK.
  The reader types a short code at GitHub, and no password or token passes through the app.
- **The plan is offered only once the project has registered that app.** Its client ID, which is public,
  goes in `server/copilot/registration.ts`. Until then the option does not show.
- **The runtime is kept to answering.** It is built for coding agents. It gets no tools, none of its own
  instructions, one turn for each question, a folder of its own, and none of the computer's
  environment but what it needs to run. It is stopped at the first failure, since it would otherwise ask
  again by itself. Each conversation is deleted as soon as it ends, also when the app closes, and signing
  out deletes the whole folder.
- **It runs as a separate, unmodified program**, so a fault in it does not take the app down. Its
  package says MIT, but holds no licence text, and the [licence of GitHub's own Copilot program](https://github.com/github/copilot-cli/blob/main/LICENSE.md)
  allows only unmodified copies inside a larger app. The app keeps to the stricter of the two.

## What is sent

The runtime was run against a stand-in for GitHub, to see it. The model gets the same text and images
as from any provider, and the runtime adds the date and time and a line that says an image follows. GitHub
also gets the app's name and version, and a random number that stands for this computer. Only
GitHub's own addresses were contacted, and none before the reader signs in. The models are asked for only
while Settings shows them.

## Alternatives

- **The SDK's own sign-in:** no app to register, but the access above.
- **A token the reader makes and pastes:** a long way round for a reader who does not write software.
- **Copilot's API without the SDK:** not a published interface.

## Consequences

- The runtime adds about 260 MB to the installed app, and for now only the Linux app has it, because of a
  licence in the packages for Windows and macOS ([ADR-0025](0025-packaging-the-desktop-app.md)).
- **It has not been run with a real account.** What a GitHub App must be allowed for Copilot to accept
  its tokens is not clear from GitHub's pages, and has to be tried when the app is registered.
- A free Copilot plan includes few requests. A long book needs many, and stops at the limit with what
  was read kept.
- Some models take only one image in a request, while a stretch of text over two pages needs two.
- Signing out forgets the sign-in here. GitHub ends it only for apps that hold a secret, which an app
  that readers run cannot, so Settings links to the page where a reader can end it.

## Later (2026-12-25)

The runtime does not come with the app. A reader who chooses the plan downloads it from npm
([ADR-0026](0026-downloading-the-copilot-runtime.md)). Signing out deletes it too.
