/** What the page and the local helper say to each other about a ChatGPT plan. */
export const CHATGPT_API = '/local-api/chatgpt';
export const CHATGPT_USAGE_URL = 'https://chatgpt.com/settings/usage';

export interface ChatGptStatus {
  isSignedIn: boolean;
  isPlanEnabled: boolean;
  email: string | null;
  /** An account was connected here before, so signing in again will not register the app anew. */
  hasSavedAccount: boolean;
  /** True while a sign-in is waiting for the browser. */
  isWaiting: boolean;
  /** Why the last sign-in or refresh failed. */
  problem: string | null;
}

export interface ChatGptModel {
  slug: string;
  name: string;
}

export interface ChatGptSignInRequest {
  /** Register a different account, rather than signing back in to the saved one. */
  newAccount?: boolean;
  /** Ask again for permission to use the plan, after it was declined. */
  enablePlan?: boolean;
}
