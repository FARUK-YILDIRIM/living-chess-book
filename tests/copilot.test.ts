import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CopilotClient } from '@microsoft/copilot-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitHubAccountManager } from '../server/copilot/account';
import { copilotErrorFrom } from '../server/copilot/errors';
import { createCopilotApi } from '../server/copilot/helper';
import { gitHubClientId } from '../server/copilot/registration';
import { CopilotRuntime } from '../server/copilot/runtime';
import { createReader } from '../src/llm/providers';
import { COPILOT_API, type CopilotSignIn } from '../src/llm/copilotProtocol';
import { COPILOT_PLAN, DEFAULT_SETTINGS, resolveProvider, settingsFromStorage } from '../src/llm/settings';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const CODE = { device_code: 'device-1', user_code: 'ABCD-1234', verification_uri: 'https://github.com/login/device', expires_in: 900, interval: 5 };
const TOKEN = { access_token: 'ghu_first', refresh_token: 'ghr_first', expires_in: 28_800, token_type: 'bearer', scope: '' };

let dir: string;
let forms: { url: string; form: URLSearchParams }[];
let onCode: () => Response | Promise<Response>;
let onToken: (form: URLSearchParams) => Response | Promise<Response>;
let onUser: () => Response;

const fetchFromGitHub = (async (input: string | URL, init?: RequestInit) => {
  const url = String(input);
  expect(init?.redirect).toBe('error');
  if (url === 'https://api.github.com/user') return onUser();
  const form = new URLSearchParams(String(init?.body));
  forms.push({ url, form });
  if (url === 'https://github.com/login/device/code') return onCode();
  if (url === 'https://github.com/login/oauth/access_token') return onToken(form);
  throw new Error(`Unexpected request to ${url}`);
}) as typeof globalThis.fetch;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  dir = await mkdtemp(path.join(os.tmpdir(), 'living-chess-book-copilot-'));
  forms = [];
  onCode = () => json(CODE);
  onToken = () => json(TOKEN);
  onUser = () => json({ login: 'reader' });
});

afterEach(async () => {
  vi.useRealTimers();
  await rm(dir, { recursive: true, force: true });
});

const manager = (clientId = 'Iv1.test') => new GitHubAccountManager({ dir, clientId, fetch: fetchFromGitHub });

/** Lets one wait for the reader pass, with the requests and the file writes that follow it. */
async function wait(ms: number, account: GitHubAccountManager): Promise<CopilotSignIn> {
  await vi.advanceTimersByTimeAsync(ms);
  // Files are real, so their work ends outside the pretended time.
  for (let i = 0; i < 40; i += 1) await new Promise((resolve) => setImmediate(resolve));
  return account.status();
}

async function signedIn(): Promise<GitHubAccountManager> {
  const account = manager();
  await account.signIn();
  expect(await wait(5000, account)).toMatchObject({ isSignedIn: true, login: 'reader', code: null, problem: null });
  return account;
}

describe('signing in to GitHub', () => {
  it('shows a code, waits for the reader to type it, and keeps the sign-in where only they can read it', async () => {
    const answers = [{ error: 'authorization_pending' }, TOKEN];
    onToken = () => json(answers.shift());
    const account = manager();
    await account.signIn();
    expect(await account.status()).toEqual({ isOffered: true, isSignedIn: false, account: null, login: null, code: 'ABCD-1234', problem: null });
    expect(await wait(5000, account)).toMatchObject({ isSignedIn: false, code: 'ABCD-1234' });
    expect(await wait(5000, account)).toEqual({ isOffered: true, isSignedIn: true, account: expect.any(String), login: 'reader', code: null, problem: null });

    const file = path.join(dir, 'copilot-credentials.json');
    if (process.platform !== 'win32') {
      expect((await stat(file)).mode & 0o777).toBe(0o600);
      expect((await stat(dir)).mode & 0o777).toBe(0o700);
    }
    expect(await manager().accessToken()).toBe('ghu_first');
  });

  it('asks GitHub for no access beyond who the reader is', async () => {
    await signedIn();
    expect(forms.map(({ form }) => Object.fromEntries(form))).toEqual([
      { client_id: 'Iv1.test' },
      { client_id: 'Iv1.test', device_code: 'device-1', grant_type: 'urn:ietf:params:oauth:grant-type:device_code' },
    ]);
  });

  it('asks less often when GitHub says so', async () => {
    onToken = () => json({ error: 'slow_down', interval: 12 });
    const account = manager();
    await account.signIn();
    await wait(5000, account);
    const asked = forms.length;
    await wait(11_000, account);
    expect(forms.length).toBe(asked);
    await wait(1000, account);
    expect(forms.length).toBe(asked + 1);
    await account.close();
  });

  it.each([
    ['access_denied', 'The sign-in was declined, so your GitHub Copilot plan was not connected.'],
    ['expired_token', 'The sign-in took too long. Please try again.'],
    ['device_flow_disabled', 'GitHub could not complete the sign-in. Please try again.'],
  ])('ends at %s, and says why', async (error, problem) => {
    onToken = () => json({ error });
    const account = manager();
    await account.signIn();
    expect(await wait(5000, account)).toMatchObject({ isSignedIn: false, code: null, problem });
  });

  it('goes on waiting over a passing failure, but not for ever', async () => {
    onToken = () => {
      throw new TypeError('offline');
    };
    const account = manager();
    await account.signIn();
    expect(await wait(5000, account)).toMatchObject({ code: 'ABCD-1234', problem: null });
    expect(await wait(901_000, account)).toMatchObject({ code: null, problem: 'The sign-in took too long. Please try again.' });
  });

  it('goes on waiting when GitHub is asked too often', async () => {
    onToken = () => json({ message: 'You have exceeded a secondary rate limit.' }, 429);
    const account = manager();
    await account.signIn();
    expect(await wait(5000, account)).toMatchObject({ code: 'ABCD-1234', problem: null });
    onToken = () => json(TOKEN);
    expect(await wait(5000, account)).toMatchObject({ isSignedIn: true });
  });

  it('tells two sign-ins apart even when GitHub does not name the account', async () => {
    onUser = () => json({}, 503);
    const account = manager();
    const signIn = async () => {
      await account.signIn();
      return (await wait(5000, account)).account;
    };
    const first = await signIn();
    expect(first).toBeTruthy();
    expect(await signIn()).not.toBe(first);
  });

  it('says so when GitHub gives no code', async () => {
    onCode = () => json({ error: 'Not Found' }, 404);
    const account = manager();
    await account.signIn();
    expect(await account.status()).toMatchObject({ code: null, problem: 'GitHub did not give a sign-in code. Please try again.' });
  });

  it('keeps nothing of a sign-in cancelled while GitHub was answering', async () => {
    let release = () => {};
    onToken = () => new Promise((resolve) => (release = () => resolve(json(TOKEN))));
    const account = manager();
    await account.signIn();
    await wait(5000, account);
    account.cancelSignIn();
    release();
    expect(await wait(0, account)).toMatchObject({ isSignedIn: false, code: null });
  });

  it('is not offered before the app is registered', async () => {
    const account = manager('');
    await account.signIn();
    expect(await account.status()).toMatchObject({ isOffered: false, isSignedIn: false, code: null });
    expect(forms).toEqual([]);
    expect(gitHubClientId({ LIVING_CHESS_BOOK_GITHUB_CLIENT_ID: ' Iv1.mine ' })).toBe('Iv1.mine');
  });
});

describe('keeping the GitHub sign-in', () => {
  it('renews a token that is about to run out, once for all who wait', async () => {
    const account = await signedIn();
    onToken = () => json({ ...TOKEN, access_token: 'ghu_second', refresh_token: 'ghr_second' });
    vi.setSystemTime(Date.now() + 28_700_000);
    forms = [];
    expect(await Promise.all([account.accessToken(), account.accessToken()])).toEqual(['ghu_second', 'ghu_second']);
    expect(forms.map(({ form }) => Object.fromEntries(form))).toEqual([{ client_id: 'Iv1.test', grant_type: 'refresh_token', refresh_token: 'ghr_first' }]);
    expect(await account.status()).toMatchObject({ login: 'reader' });
    expect(await account.accessToken()).toBe('ghu_second');
  });

  it('keeps the sign-in when renewing fails for now', async () => {
    const account = await signedIn();
    onToken = () => json({}, 503);
    vi.setSystemTime(Date.now() + 28_700_000);
    expect(await account.accessToken()).toBe('ghu_first');
    vi.setSystemTime(Date.now() + 200_000);
    await expect(account.accessToken()).rejects.toMatchObject({ kind: 'rate-limit' });
    expect(await account.status()).toMatchObject({ isSignedIn: true, problem: null });
  });

  /** The old refresh token is spent by then, so closing the app early would end the sign-in. */
  it('is not closed before a renewal under way is saved, and starts none after', async () => {
    const account = await signedIn();
    let release = () => {};
    onToken = () => new Promise((resolve) => (release = () => resolve(json({ ...TOKEN, access_token: 'ghu_second', refresh_token: 'ghr_second' }))));
    vi.setSystemTime(Date.now() + 28_900_000);
    void account.accessToken();
    await wait(0, account);
    let isClosed = false;
    const closing = account.close().then(() => (isClosed = true));
    await wait(0, account);
    expect(isClosed).toBe(false);
    release();
    await closing;
    expect(await readFile(path.join(dir, 'copilot-credentials.json'), 'utf8')).toContain('ghr_second');

    const late = manager();
    vi.setSystemTime(Date.now() + 28_900_000);
    forms = [];
    const asking = late.accessToken();
    asking.catch(() => {});
    await late.close();
    await expect(asking).rejects.toThrow('Cancelled');
    expect(forms).toEqual([]);
  });

  it('ends the sign-in when GitHub will not renew it', async () => {
    const account = await signedIn();
    onToken = () => json({ error: 'bad_refresh_token' });
    vi.setSystemTime(Date.now() + 28_900_000);
    await expect(account.accessToken()).rejects.toMatchObject({ kind: 'auth' });
    expect(await account.status()).toMatchObject({ isSignedIn: false, problem: 'Your GitHub sign-in has ended. Please sign in again.' });
  });

  it('forgets the tokens on signing out, even while one is being renewed', async () => {
    const account = await signedIn();
    let release = () => {};
    onToken = () => new Promise((resolve) => (release = () => resolve(json({ ...TOKEN, access_token: 'ghu_second' }))));
    vi.setSystemTime(Date.now() + 28_900_000);
    const renewing = account.accessToken();
    renewing.catch(() => {});
    await wait(0, account);
    await account.signOut();
    release();
    await expect(renewing).rejects.toMatchObject({ kind: 'auth' });
    expect(await account.status()).toMatchObject({ isSignedIn: false, login: null });
    expect(await readFile(path.join(dir, 'copilot-credentials.json'), 'utf8')).not.toContain('gh');
  });

  it('sets a damaged file aside, rather than writing over it', async () => {
    await writeFile(path.join(dir, 'copilot-credentials.json'), '{"account":{');
    expect(await manager().status()).toMatchObject({ isSignedIn: false });
    expect((await readdir(dir)).some((name) => name.startsWith('copilot-credentials.json.damaged-'))).toBe(true);
  });
});

/** Stands in for the SDK's client. Each test says how its one session answers. */
function fakeClient(answer: (session: FakeSession) => Promise<unknown>, opening: () => Promise<unknown> = async () => {}) {
  const sessions: FakeSession[] = [];
  const deleted: string[] = [];
  const client = {
    rpc: {
      models: {
        list: async () => ({
          models: [
            { id: 'sees', name: 'Sees', capabilities: { supports: { vision: true } }, policy: { state: 'enabled' } },
            { id: 'blind', name: 'Blind', capabilities: { supports: { vision: false } } },
            { id: 'off', name: 'Off', capabilities: { supports: { vision: true } }, policy: { state: 'disabled' } },
          ],
        }),
      },
    },
    createSession: async (config: Record<string, unknown>) => {
      const session = new FakeSession(config, `session-${sessions.length}`, answer);
      sessions.push(session);
      await opening();
      return session;
    },
    deleteSession: async (id: string) => void deleted.push(id),
    stop: async () => [],
  };
  return { sessions, deleted, createClient: async () => client as unknown as CopilotClient };
}

class FakeSession {
  readonly sessionId: string;
  readonly config: Record<string, unknown>;
  sent: unknown = null;
  isAborted = false;
  private readonly answer: (session: FakeSession) => Promise<unknown>;
  private readonly handlers = new Map<string, ((event: { data: unknown }) => void)[]>();
  private stop: () => void = () => {};
  readonly stopped: Promise<never>;

  constructor(config: Record<string, unknown>, sessionId: string, answer: (session: FakeSession) => Promise<unknown>) {
    this.config = config;
    this.sessionId = sessionId;
    this.answer = answer;
    this.stopped = new Promise((_resolve, reject) => {
      this.stop = () => reject(new Error('The requested run was aborted before completion.'));
    });
    this.stopped.catch(() => {});
  }

  on(type: string, handler: (event: { data: unknown }) => void) {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
    return () => {};
  }

  tell(type: string, data: unknown) {
    for (const handler of this.handlers.get(type) ?? []) handler({ data });
  }

  sendAndWait(message: unknown) {
    this.sent = message;
    return this.answer(this);
  }

  async abort() {
    this.isAborted = true;
    this.stop();
  }
}

const REQUEST = { model: 'sees', system: 'Rules', prompt: 'Read this', images: ['aGk='] };

async function apiWith(answer: (session: FakeSession) => Promise<unknown>, timeoutMs?: number, opening?: () => Promise<unknown>) {
  await (await signedIn()).close();
  const fake = fakeClient(answer, opening);
  const api = createCopilotApi({ dir, clientId: 'Iv1.test', appVersion: '1.2.3', fetch: fetchFromGitHub, createClient: fake.createClient, ...(timeoutMs ? { timeoutMs } : {}) });
  const ask = (route: string, body?: unknown, signal = new AbortController().signal) =>
    api.answer({ method: body === undefined ? 'GET' : 'POST', route, body: async () => body, signal });
  return { ...fake, api, ask };
}

const reply = (content: string) => ({ data: { content } });

describe('asking a Copilot model', () => {
  it('sends the words and images it was given, with nothing else turned on, and leaves no trace', async () => {
    const { ask, sessions, deleted } = await apiWith(async (session) => {
      session.tell('assistant.usage', { inputTokens: 20, outputTokens: 7 });
      return reply('{"lines":[]}');
    });
    expect(await ask('/read', REQUEST)).toEqual({ status: 200, body: { text: '{"lines":[]}', usage: { input: 20, output: 7 } } });
    expect(sessions[0]!.config).toEqual({
      model: 'sees',
      tools: { availableTools: [] },
      systemMessage: { mode: 'replace', content: 'Rules' },
      execution: { maxToolTurns: 1 },
      state: { infiniteSessions: { enabled: false }, enableCrossSessionStore: false },
      github: { token: 'ghu_first', telemetryEnabled: false },
    });
    expect(sessions[0]!.sent).toEqual({ prompt: 'Read this', attachments: [{ type: 'blob', data: 'aGk=', mimeType: 'image/png' }] });
    expect(deleted).toEqual(['session-0']);
  });

  it('lists the models that read images and that the account may use', async () => {
    const { ask } = await apiWith(async () => reply(''));
    expect(await ask('/models')).toEqual({ status: 200, body: { models: [{ id: 'sees', name: 'Sees' }] } });
  });

  it('stops the model when the reader stops, and deletes what was sent', async () => {
    const { ask, sessions, deleted } = await apiWith((session) => session.stopped);
    const controller = new AbortController();
    const waiting = ask('/read', REQUEST, controller.signal);
    await vi.waitFor(() => expect(sessions[0]?.sent).toBeTruthy());
    controller.abort();
    await waiting;
    expect(sessions[0]!.isAborted).toBe(true);
    expect(deleted).toEqual(['session-0']);
  });

  it('asks nothing if the reader stopped before it began', async () => {
    const { ask, sessions } = await apiWith(async () => reply('late'));
    const controller = new AbortController();
    controller.abort();
    await ask('/read', REQUEST, controller.signal);
    expect(sessions).toEqual([]);
  });

  it('sends nothing if the reader stops while the conversation opens, and deletes it', async () => {
    let open = () => {};
    const { ask, sessions, deleted } = await apiWith(async () => reply('late'), undefined, () => new Promise<void>((resolve) => (open = resolve)));
    const controller = new AbortController();
    const waiting = ask('/read', REQUEST, controller.signal);
    await vi.waitFor(() => expect(sessions).toHaveLength(1));
    controller.abort();
    expect(await waiting).toMatchObject({ body: { error: { message: 'Cancelled' } } });
    open();
    await vi.waitFor(() => expect(deleted).toEqual(['session-0']));
    expect(sessions[0]!.sent).toBeNull();
  });

  /** The runtime would ask again up to five times, and each time can count towards the plan. */
  it.each([
    [{ statusCode: 429 }, 'rate-limit'],
    [{ statusCode: 429, errorCode: 'user_weekly_rate_limited' }, 'plan-limit'],
    [{ statusCode: 402, errorCode: 'quota_exceeded' }, 'plan-limit'],
    [{ statusCode: 500 }, 'other'],
    [{}, 'other'],
  ])('stops at the first failure, %j, and gives it to the app as %s', async (data, kind) => {
    const { ask, sessions } = await apiWith((session) => {
      session.tell('assistant.usage', { inputTokens: 20, outputTokens: 0 });
      session.tell('model.call_failure', data);
      return session.stopped;
    });
    expect(await ask('/read', REQUEST)).toMatchObject({ body: { error: { kind, usage: { input: 20, output: 0 } } } });
    expect(sessions[0]!.isAborted).toBe(true);
  });

  it('does not wait for ever for a conversation to open', async () => {
    const { ask, sessions } = await apiWith(async () => reply('late'), 1000, () => new Promise(() => {}));
    const waiting = ask('/read', REQUEST);
    await vi.waitFor(() => expect(sessions).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(1000);
    expect(await waiting).toMatchObject({ body: { error: { message: 'The provider took too long.' } } });
  });

  it('leaves no conversation on disk when the runtime will not delete it', async () => {
    const left = path.join(dir, 'copilot-runtime', 'session-state');
    const { ask, api, sessions } = await apiWith(async (session) => {
      await mkdir(path.join(left, session.sessionId), { recursive: true });
      return session.stopped;
    });
    const waiting = ask('/read', REQUEST);
    await vi.waitFor(() => expect(existsSync(path.join(left, 'session-0'))).toBe(true));
    await api.close();
    expect(existsSync(left)).toBe(false);
    void sessions[0]!.abort();
    await waiting;
  });

  it('deletes everything the runtime kept on signing out', async () => {
    const { ask } = await apiWith(async () => reply('x'));
    await mkdir(path.join(dir, 'copilot-runtime', '.cache'), { recursive: true });
    await ask('/sign-out', {});
    expect(await readdir(dir)).toEqual(['copilot-credentials.json']);
  });

  it.skipIf(process.platform === 'win32')('ends a program that starts and never answers', async () => {
    vi.useRealTimers();
    const programPath = path.join(dir, 'silent');
    const pidFile = path.join(dir, 'pid');
    await writeFile(programPath, `#!/bin/sh\necho $$ > '${pidFile}'\nexec sleep 60\n`, { mode: 0o700 });
    const runtime = new CopilotRuntime({ dir: path.join(dir, 'runtime'), appVersion: '1', programPath, stopMs: 50 });
    const listing = runtime.listModels('token');
    listing.catch(() => {});
    await vi.waitFor(() => expect(existsSync(pidFile)).toBe(true), 10_000);
    const pid = Number(await vi.waitFor(async () => (await readFile(pidFile, 'utf8')).trim() || Promise.reject(new Error('Not yet'))));
    await runtime.forgetAll();
    expect(() => process.kill(pid, 0)).toThrow();
    expect(existsSync(path.join(dir, 'runtime'))).toBe(false);
    await expect(listing).rejects.toThrow();
  });

  it('stops a model that takes too long', async () => {
    const { ask, sessions } = await apiWith((session) => session.stopped, 1000);
    const waiting = ask('/read', REQUEST);
    await vi.waitFor(() => expect(sessions[0]?.sent).toBeTruthy());
    await vi.advanceTimersByTimeAsync(1000);
    expect(await waiting).toMatchObject({ body: { error: { kind: 'other', message: 'The provider took too long.' } } });
    expect(sessions[0]!.isAborted).toBe(true);
  });

  /** GitHub ends the old token at once when another request renews it. */
  it('asks once more with a new token when GitHub turned the old one down', async () => {
    const { ask, sessions } = await apiWith(async (session) => {
      if ((session.config['github'] as { token: string }).token === 'ghu_second') return reply('answer');
      session.tell('model.call_failure', { statusCode: 401 });
      return session.stopped;
    });
    onToken = () => json({ ...TOKEN, access_token: 'ghu_second', refresh_token: 'ghr_second' });
    expect(await ask('/read', REQUEST)).toMatchObject({ status: 200, body: { text: 'answer' } });
    expect(sessions).toHaveLength(2);
    expect((await ask('/status')).body).toMatchObject({ isSignedIn: true, problem: null });
  });

  it('forgets a sign-in that GitHub turned down, so that Settings asks for a new one', async () => {
    const { ask } = await apiWith(async () => {
      throw Object.assign(new Error('no'), { data: { errorType: 'authorization', statusCode: 401 } });
    });
    expect(await ask('/read', REQUEST)).toMatchObject({ status: 401, body: { error: { kind: 'auth' } } });
    expect((await ask('/status')).body).toMatchObject({ isSignedIn: false, problem: 'Your GitHub sign-in has ended. Please sign in again.' });
  });

  it('refuses a request it cannot read, and asks to sign in first', async () => {
    const { ask, api, sessions } = await apiWith(async () => reply('x'));
    expect(await ask('/read', { ...REQUEST, images: [] })).toMatchObject({ status: 400 });
    expect(await ask('/nowhere')).toMatchObject({ status: 404 });
    expect((await ask('/sign-out', {})).body).toMatchObject({ isSignedIn: false });
    expect(await ask('/read', REQUEST)).toMatchObject({ status: 401, body: { error: { message: 'Please sign in with GitHub in Settings.' } } });
    expect(sessions).toEqual([]);
    await api.close();
  });
});

describe('failures of the runtime', () => {
  const failure = (data: Record<string, unknown>, message = 'x') => copilotErrorFrom(Object.assign(new Error(message), { data }), { input: 1, output: 2 });

  it.each([
    [{ errorType: 'max_tool_turns' }, 'too-long', false],
    [{ errorType: 'quota', statusCode: 402 }, 'plan-limit', false],
    [{ errorType: 'rate_limit', statusCode: 429, errorCode: 'user_weekly_rate_limited' }, 'plan-limit', false],
    [{ errorType: 'rate_limit', statusCode: 429 }, 'rate-limit', false],
    [{ errorType: 'authorization', statusCode: 401 }, 'auth', true],
    [{ errorType: 'authorization', statusCode: 403 }, 'auth', false],
    [{ errorType: 'query', statusCode: 400, errorCode: 'cyber_policy' }, 'refused', false],
    [{ errorType: 'query', statusCode: 500 }, 'other', false],
  ])('reads %j as %s', (data, kind, endsSignIn) => {
    expect(failure(data)).toMatchObject({ kind, endsSignIn, usage: { input: 1, output: 2 } });
  });

  it('reads a refused list of models from its text', () => {
    const text = (status: number) => copilotErrorFrom(new Error(`Request models.list failed with message: {"kind":"http","status":${status}}`), null);
    expect(text(401)).toMatchObject({ kind: 'auth', endsSignIn: true });
    expect(text(403)).toMatchObject({ kind: 'auth', endsSignIn: false });
    expect(text(429)).toMatchObject({ kind: 'rate-limit' });
  });

  it('reads a failed check of the account from its text', () => {
    const text = (status: string) => copilotErrorFrom(new Error(`Request session.create failed with message: Failed to fetch Copilot user info: ${status}: {}`), null);
    expect(text('401 Unauthorized')).toMatchObject({ kind: 'auth', endsSignIn: true });
    expect(text('403 Forbidden')).toMatchObject({ kind: 'auth', endsSignIn: false });
    expect(text('500 Internal Server Error')).toMatchObject({ kind: 'other' });
  });
});

describe('the Copilot plan in the page', () => {
  const settings = { ...DEFAULT_SETTINGS, provider: COPILOT_PLAN, otherModels: { [COPILOT_PLAN]: 'sees' } };

  it('is ready once the reader has signed in and chosen a model', () => {
    expect(resolveProvider(settings, {}).problem).toBe('Sign in with your GitHub account.');
    expect(resolveProvider(settings, {}, { copilot: { needsProgram: true, isSignedIn: true, account: 'one' } })).toMatchObject({ problem: "Download GitHub's program for this plan.", config: null });
    const ready = resolveProvider(settings, {}, { copilot: { isSignedIn: true, account: 'one' } });
    expect(ready).toMatchObject({ problem: null, plan: 'copilot', needsKey: false, config: { kind: 'copilot-plan', apiKey: '', model: 'sees' } });
    expect(resolveProvider({ ...settings, otherModels: {} }, {}, { copilot: { isSignedIn: true, account: 'one' } }).problem).toBe('Choose a model.');
    expect(settingsFromStorage({ provider: COPILOT_PLAN }).provider).toBe(COPILOT_PLAN);
  });

  it('asks for consent again for another account', () => {
    const consentOf = (account: string) => resolveProvider(settings, {}, { copilot: { isSignedIn: true, account } }).consentKey;
    expect(consentOf('one')).not.toBe(consentOf('two'));
  });

  it('asks the helper, with no token', async () => {
    let asked: { url: string; init: RequestInit | undefined } | null = null;
    const read = createReader({
      kind: 'copilot-plan',
      apiKey: '',
      model: 'sees',
      fetch: (async (url: string, init?: RequestInit) => {
        asked = { url, init };
        return json({ text: 'answer', usage: null });
      }) as typeof globalThis.fetch,
    });
    expect(await read({ system: 'Rules', prompt: 'Read this', images: ['aGk='] })).toEqual({ text: 'answer', usage: null });
    expect(asked!.url).toBe(`${COPILOT_API}/read`);
    expect(JSON.parse(String(asked!.init?.body))).toEqual(REQUEST);
  });
});
