/** What the page and the local helper say to each other about a GitHub Copilot plan. */
export const COPILOT_API = '/local-api/copilot';
/** Where a reader types the code that connects this app. */
export const GITHUB_CODE_URL = 'https://github.com/login/device';
export const COPILOT_USAGE_URL = 'https://github.com/settings/copilot';
/** Where a reader can take back what they allowed. */
export const GITHUB_ACCESS_URL = 'https://github.com/settings/apps/authorizations';

/** GitHub's own program, which this plan needs and which the desktop app may not bring along. See ADR-0026. */
export interface CopilotProgramStatus {
  isHere: boolean;
  /** Where GitHub publishes it, for a reader who wants to see it first. */
  page: string;
  /** The size of the download. */
  bytes: number;
  /** How much of it has come, or null while nothing is being downloaded. */
  received: number | null;
  /** Why the last download failed. */
  problem: string | null;
}

export interface CopilotSignIn {
  /** False in a build that is not registered at GitHub, which then does not offer this plan. */
  isOffered: boolean;
  isSignedIn: boolean;
  /** Stands for this sign-in, so that consent for one account is not taken for another. */
  account: string | null;
  /** The name of the GitHub account, if GitHub gave it. */
  login: string | null;
  /** The code to type at GitHub, while a sign-in waits for it. */
  code: string | null;
  /** Why the last sign-in or refresh failed. */
  problem: string | null;
}

export interface CopilotStatus extends CopilotSignIn {
  /** Null where the program is installed already, as with `npm run dev`. */
  program: CopilotProgramStatus | null;
}

export interface CopilotModel {
  id: string;
  name: string;
}
