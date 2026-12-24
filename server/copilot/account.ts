import { randomUUID } from 'node:crypto';
import { PrivateFile } from '../privateFile.ts';
import type { CopilotStatus } from '../../src/llm/copilotProtocol.ts';
import { CopilotError } from './errors.ts';

const CODE_URL = 'https://github.com/login/device/code';
const TOKEN_URL = 'https://github.com/login/oauth/access_token';
const USER_URL = 'https://api.github.com/user';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const REFRESH_MARGIN_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_INTERVAL_S = 5;
const DEFAULT_LIFETIME_S = 900;
const FILE_NAME = 'copilot-credentials.json';

interface GitHubAccount {
  /** Made here for each sign-in, since the name can be missing. Consent is given for this. */
  id: string;
  login: string | null;
  accessToken: string;
  /** Milliseconds since 1970. Absent if the token does not run out. */
  expiresAt?: number;
  refreshToken?: string;
}

interface StoredAccount {
  account: GitHubAccount | null;
}

function isStored(value: unknown): value is StoredAccount {
  const account = (value as StoredAccount | null)?.account;
  return account === null || (typeof account === 'object' && typeof account.accessToken === 'string' && typeof account.id === 'string');
}

interface TokenReply {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: unknown;
  interval?: unknown;
  error?: unknown;
}

interface Attempt {
  deviceCode: string;
  userCode: string;
  intervalMs: number;
  endsAt: number;
  timer: NodeJS.Timeout | null;
}

export interface GitHubAccountOptions {
  dir: string;
  clientId: string;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

/**
 * Signs a reader in to GitHub with a code they type there, and keeps the token fresh. The app asks for
 * no scopes. Copilot's own runtime can sign in too, but asks for access to all of a reader's
 * repositories, private ones included, which a chess book has no use for. See ADR-0024.
 */
export class GitHubAccountManager {
  private readonly file: PrivateFile<StoredAccount>;
  private readonly clientId: string;
  private readonly send: typeof globalThis.fetch;
  private readonly now: () => number;
  private attempt: Attempt | null = null;
  private problem: string | null = null;
  /** Sign-ins start one at a time, so that two clicks cannot leave two codes waiting. */
  private signInQueue: Promise<unknown> = Promise.resolve();
  /** A refresh token can be spent only once, so refreshes run one at a time. */
  private refreshing: Promise<string> | null = null;
  private isClosed = false;
  /** Reads and writes of the file also run one at a time. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(options: GitHubAccountOptions) {
    this.file = new PrivateFile(options.dir, FILE_NAME, isStored);
    this.clientId = options.clientId;
    this.send = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.now = options.now ?? Date.now;
  }

  private inOrder<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => {});
    return next;
  }

  private stored(): Promise<GitHubAccount | null> {
    return this.inOrder(async () => (await this.file.read())?.account ?? null);
  }

  /** Replaces what is stored, if it is still what the caller expects. */
  private replace(next: GitHubAccount | null, isExpected: (current: GitHubAccount | null) => boolean): Promise<boolean> {
    return this.inOrder(async () => {
      const current = (await this.file.read())?.account ?? null;
      if (!isExpected(current)) return false;
      if (current || next) await this.file.write({ account: next });
      return true;
    });
  }

  async status(): Promise<CopilotStatus> {
    const account = this.clientId ? await this.stored() : null;
    return {
      isOffered: Boolean(this.clientId),
      isSignedIn: Boolean(account),
      account: account?.id ?? null,
      login: account?.login ?? null,
      code: this.attempt?.userCode ?? null,
      problem: this.problem,
    };
  }

  private async post(url: string, body: Record<string, string>): Promise<Record<string, unknown> & TokenReply> {
    const response = await this.send(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: this.clientId, ...body }).toString(),
    });
    const reply: unknown = await response.json().catch(() => null);
    // GitHub names its own errors, most often with a status of 200. Anything else is a failure to be tried again.
    if (typeof reply !== 'object' || reply === null || response.status >= 500 || (!response.ok && !('error' in reply))) throw new Error('GitHub did not answer as expected.');
    return reply as Record<string, unknown> & TokenReply;
  }

  /** Asks GitHub for a code, and then waits for the reader to type it there. The result shows up in `status`. */
  signIn(): Promise<void> {
    const next = this.signInQueue.then(() => this.startSignIn());
    this.signInQueue = next.catch(() => {});
    return next;
  }

  private async startSignIn(): Promise<void> {
    this.cancelSignIn();
    this.problem = null;
    if (!this.clientId) return;
    try {
      const reply = await this.post(CODE_URL, {});
      const { device_code: deviceCode, user_code: userCode, expires_in: lifetime, interval } = reply;
      if (typeof deviceCode !== 'string' || typeof userCode !== 'string') throw new Error('No code');
      const attempt: Attempt = {
        deviceCode,
        userCode,
        intervalMs: (typeof interval === 'number' ? interval : DEFAULT_INTERVAL_S) * 1000,
        endsAt: this.now() + (typeof lifetime === 'number' ? lifetime : DEFAULT_LIFETIME_S) * 1000,
        timer: null,
      };
      this.attempt = attempt;
      this.waitForReader(attempt);
    } catch {
      this.problem = 'GitHub did not give a sign-in code. Please try again.';
    }
  }

  private waitForReader(attempt: Attempt): void {
    attempt.timer = setTimeout(() => void this.askWhetherDone(attempt), attempt.intervalMs);
    attempt.timer.unref();
  }

  private endAttempt(attempt: Attempt, problem: string | null): void {
    if (this.attempt !== attempt) return;
    this.attempt = null;
    this.problem = problem;
  }

  private async askWhetherDone(attempt: Attempt): Promise<void> {
    if (this.attempt !== attempt) return;
    if (this.now() >= attempt.endsAt) {
      this.endAttempt(attempt, 'The sign-in took too long. Please try again.');
      return;
    }
    let reply: TokenReply;
    try {
      reply = await this.post(TOKEN_URL, { device_code: attempt.deviceCode, grant_type: DEVICE_GRANT });
    } catch {
      // A passing failure does not end the wait. The code runs out by itself.
      reply = { error: 'authorization_pending' };
    }
    if (this.attempt !== attempt) return;

    if (typeof reply.access_token === 'string') {
      try {
        await this.finishSignIn(attempt, reply, reply.access_token);
      } catch {
        this.endAttempt(attempt, 'The sign-in could not be completed. Please try again.');
      }
      return;
    }
    if (reply.error === 'slow_down') {
      attempt.intervalMs = typeof reply.interval === 'number' ? reply.interval * 1000 : attempt.intervalMs + 5000;
    } else if (reply.error === 'access_denied') {
      return this.endAttempt(attempt, 'The sign-in was declined, so your GitHub Copilot plan was not connected.');
    } else if (reply.error === 'expired_token') {
      return this.endAttempt(attempt, 'The sign-in took too long. Please try again.');
    } else if (reply.error !== 'authorization_pending') {
      return this.endAttempt(attempt, 'GitHub could not complete the sign-in. Please try again.');
    }
    this.waitForReader(attempt);
  }

  private accountFrom(reply: TokenReply, accessToken: string, { id, login }: Pick<GitHubAccount, 'id' | 'login'>): GitHubAccount {
    return {
      id,
      login,
      accessToken,
      ...(typeof reply.expires_in === 'number' ? { expiresAt: this.now() + reply.expires_in * 1000 } : {}),
      ...(typeof reply.refresh_token === 'string' ? { refreshToken: reply.refresh_token } : {}),
    };
  }

  private async finishSignIn(attempt: Attempt, reply: TokenReply, accessToken: string): Promise<void> {
    const login = await this.loginOf(accessToken);
    // Cancelled meanwhile, so the reader no longer wants this.
    const isKept = await this.replace(this.accountFrom(reply, accessToken, { id: randomUUID(), login }), () => this.attempt === attempt);
    if (isKept) this.endAttempt(attempt, null);
  }

  /** Only shows a reader which account they connected, so a failure is no reason to turn them away. */
  private async loginOf(accessToken: string): Promise<string | null> {
    try {
      const response = await this.send(USER_URL, {
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${accessToken}` },
      });
      const { login } = (await response.json()) as { login?: unknown };
      return typeof login === 'string' ? login : null;
    } catch {
      return null;
    }
  }

  cancelSignIn(): void {
    if (this.attempt?.timer) clearTimeout(this.attempt.timer);
    this.attempt = null;
  }

  /** A token being renewed is waited for: the old one is spent, so losing the new one would end the sign-in. */
  async close(): Promise<void> {
    this.isClosed = true;
    this.cancelSignIn();
    await this.refreshing?.catch(() => {});
    await this.queue;
  }

  /** An access token that is good for now, refreshed if it is close to running out. */
  async accessToken(): Promise<string> {
    if (this.refreshing) return this.refreshing;
    const account = await this.stored();
    if (!account) throw new CopilotError('auth', 'Please sign in with GitHub in Settings.');
    if (account.expiresAt === undefined || this.now() < account.expiresAt - REFRESH_MARGIN_MS) return account.accessToken;
    return this.renew(account, false);
  }

  /** The token to use once GitHub has turned `rejected` down: the one that replaced it, or a new one. */
  async tokenAfter(rejected: string): Promise<string> {
    if (this.refreshing) return this.refreshing;
    const account = await this.stored();
    if (!account) throw new CopilotError('auth', 'Please sign in with GitHub in Settings.');
    return account.accessToken === rejected ? this.renew(account, true) : account.accessToken;
  }

  private renew(account: GitHubAccount, isRejected: boolean): Promise<string> {
    // Closing waits for a renewal under way, and could not wait for one that starts after it.
    if (this.isClosed) return Promise.reject(new CopilotError('other', 'Cancelled'));
    this.refreshing ??= this.refresh(account, isRejected).finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async refresh(account: GitHubAccount, isRejected: boolean): Promise<string> {
    const isSame = (current: GitHubAccount | null) => current?.accessToken === account.accessToken;
    const reply: TokenReply = account.refreshToken
      ? await this.post(TOKEN_URL, { grant_type: 'refresh_token', refresh_token: account.refreshToken }).catch(() => ({ error: null }))
      : { error: 'bad_refresh_token' };
    if (typeof reply.access_token === 'string') {
      const isKept = await this.replace(this.accountFrom(reply, reply.access_token, account), isSame);
      if (!isKept) throw new CopilotError('auth', 'Please sign in with GitHub in Settings.');
      return reply.access_token;
    }
    if (reply.error === 'bad_refresh_token') {
      await this.endSignIn(account.accessToken);
      throw new CopilotError('auth', 'Your GitHub sign-in has ended. Please sign in again in Settings.');
    }
    // A passing failure must not cost a reader their sign-in, nor stop them while it still works.
    if (!isRejected && account.expiresAt !== undefined && this.now() < account.expiresAt) return account.accessToken;
    // A kind that the app waits for and tries again.
    throw new CopilotError('rate-limit', 'The GitHub sign-in could not be renewed just now. Please try again soon.');
  }

  /** Forgets a sign-in that GitHub no longer accepts, unless another has taken its place. */
  async endSignIn(rejected: string): Promise<void> {
    if (await this.replace(null, (current) => current?.accessToken === rejected)) this.problem = 'Your GitHub sign-in has ended. Please sign in again.';
  }

  /**
   * Forgets the sign-in here. GitHub lets only an app with a secret end it there, and an app that
   * readers run cannot keep one, so the page says where a reader can.
   */
  async signOut(): Promise<void> {
    this.cancelSignIn();
    this.problem = null;
    await this.replace(null, () => true);
  }
}
