/**
 * The client ID of this project's GitHub App, which names the app to GitHub and is not a secret.
 * It is empty until the owner registers the app, and until then the plan is not offered. The app needs
 * device flow turned on, and no access to repositories. See ADR-0024.
 */
const CLIENT_ID = '';

/** A developer can try another registration without changing the code. */
export function gitHubClientId(environment: NodeJS.ProcessEnv = process.env): string {
  return environment['LIVING_CHESS_BOOK_GITHUB_CLIENT_ID']?.trim() || CLIENT_ID;
}
