import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { callHelper } from '../src/app/callHelper';
import { APP_CSP, APP_ORIGIN, DATA_FOLDER, fileForAddress, isAppPage, isWebLink } from '../desktop/appAddress';
import { answerAppRequest, type AppRequest, type LocalApi, type LocalRequest } from '../server/localApi';
import { LOCAL_API_HEADER } from '../src/llm/planProtocol';

const ROOT = path.resolve('/opt/app');

describe('names that hold saved data', () => {
  /** Chromium keeps books and notes under both, so a change would leave them behind. */
  it('stay as they were first released', () => {
    expect(APP_ORIGIN).toBe('app://living-chess-book');
    expect(DATA_FOLDER).toBe('org.livingchessbook.app');
  });
});

describe('files of the app', () => {
  it('opens the page and what it loads', () => {
    expect(fileForAddress(`${APP_ORIGIN}/`, ROOT)).toBe(path.join(ROOT, 'index.html'));
    expect(fileForAddress(APP_ORIGIN, ROOT)).toBe(path.join(ROOT, 'index.html'));
    expect(fileForAddress(`${APP_ORIGIN}/assets/index-1.js?v=2#x`, ROOT)).toBe(path.join(ROOT, 'assets', 'index-1.js'));
    expect(fileForAddress(`${APP_ORIGIN}/a%20b.txt`, ROOT)).toBe(path.join(ROOT, 'a b.txt'));
  });

  it.each([
    ['a folder above', `${APP_ORIGIN}/../secret.txt`],
    ['an encoded folder above', `${APP_ORIGIN}/%2e%2e%2fsecret.txt`],
    ['an encoded folder above, further in', `${APP_ORIGIN}/assets/..%2f..%2f..%2fsecret.txt`],
    ['a name cut short', `${APP_ORIGIN}/index.html%00.png`],
    ['an address that cannot be read', `${APP_ORIGIN}/%E0%A4%A`],
    ['another host', 'app://elsewhere/index.html'],
    ['a host that starts the same', `${APP_ORIGIN}.example.com/index.html`],
    ['a web address', 'https://living-chess-book/index.html'],
  ])('never leaves the folder for %s', (_name, address) => {
    const file = fileForAddress(address, ROOT);
    expect(file === null || file.startsWith(ROOT + path.sep)).toBe(true);
    expect(file ?? '').not.toBe(path.resolve(ROOT, '..', 'secret.txt'));
  });

  it('refuses what is not its own', () => {
    expect(fileForAddress('app://elsewhere/index.html', ROOT)).toBeNull();
    expect(fileForAddress(`${APP_ORIGIN}/assets/..%2f..%2fsecret.txt`, ROOT)).toBeNull();
    expect(isAppPage(`${APP_ORIGIN}.example.com/`)).toBe(false);
  });
});

describe('links', () => {
  it('opens only web pages outside', () => {
    expect(isWebLink('https://chatgpt.com/settings/usage')).toBe(true);
    for (const url of ['http://example.com', 'file:///etc/passwd', 'javascript:alert(1)', 'smb://host/share', 'ms-settings:', 'not a url']) {
      expect(isWebLink(url)).toBe(false);
    }
  });
});

describe('content security policy', () => {
  it('lets no script in from outside, and no key travel in the clear', () => {
    const rules = Object.fromEntries(APP_CSP.split('; ').map((rule) => [rule.split(' ')[0], rule.split(' ').slice(1).join(' ')]));
    expect(rules).toMatchObject({ 'default-src': "'self'", 'script-src': "'self' 'wasm-unsafe-eval'", 'object-src': "'none'", 'base-uri': "'none'" });
    expect(APP_CSP).not.toMatch(/http:(?!\/\/(localhost|127\.0\.0\.1):)/);
  });
});

describe('requests to a helper from the page', () => {
  const api = (answer = vi.fn(async (_request: LocalRequest) => ({ status: 200, body: { ok: true } }))) => ({ address: '/local-api/test', answer, close: async () => {} }) satisfies LocalApi;
  const ask = (url: string, init: RequestInit = {}, initiatorOrigin: string | null = APP_ORIGIN) =>
    Object.assign(new Request(url, { headers: { [LOCAL_API_HEADER]: '1' }, ...init }), { initiatorOrigin }) as AppRequest;

  it('passes on the route and the body', async () => {
    const helper = api();
    const response = await answerAppRequest([helper], ask(`${APP_ORIGIN}/local-api/test/read?x=1`, { method: 'POST', body: '{"a":1}' }), APP_ORIGIN);
    expect(await response!.json()).toEqual({ ok: true });
    const request = helper.answer.mock.calls[0]![0];
    expect(request).toMatchObject({ method: 'POST', route: '/read' });
    expect(await request.body()).toEqual({ a: 1 });
    expect(request.signal.aborted).toBe(false);
  });

  /** Electron cancels the reply when the page stops waiting, and says it in no other way. */
  it('stops the work when the page stops waiting for it', async () => {
    let signal: AbortSignal | null = null;
    const helper = api(vi.fn((request: LocalRequest) => {
      signal = request.signal;
      return new Promise<never>(() => {});
    }));
    const response = await answerAppRequest([helper], ask(`${APP_ORIGIN}/local-api/test/read`, { method: 'POST', body: '{}' }), APP_ORIGIN);
    expect(signal!.aborted).toBe(false);
    await response!.body!.cancel();
    expect(signal!.aborted).toBe(true);
  });

  it('gives an error as the page reads it', async () => {
    const error = { kind: 'plan-limit', message: 'Enough for now.', usage: null };
    const helper = api(vi.fn(async () => ({ status: 429, body: { error } })) as never);
    const response = await answerAppRequest([helper], ask(`${APP_ORIGIN}/local-api/test/read`, { method: 'POST', body: '{}' }), APP_ORIGIN);
    expect(await response!.json()).toEqual({ error });
  });

  /** The status is always 200 there, so an error has to be known by itself. */
  it('gives an error the page does not take for an answer', async () => {
    const helper = api(vi.fn(async () => ({ status: 502, body: { error: { kind: 'other', message: 'OpenAI could not be reached.', usage: null } } })) as never);
    const send = (async (url: string, init?: RequestInit) => answerAppRequest([helper], ask(`${APP_ORIGIN}${url}`, init), APP_ORIGIN)) as typeof globalThis.fetch;
    await expect(callHelper('/local-api/test', '/models', undefined, send)).rejects.toThrow('OpenAI could not be reached.');
  });

  it('leaves files to the app', async () => {
    expect(await answerAppRequest([api()], ask(`${APP_ORIGIN}/index.html`), APP_ORIGIN)).toBeNull();
    expect(await answerAppRequest([api()], ask(`${APP_ORIGIN}/local-api/testing/read`), APP_ORIGIN)).toBeNull();
  });

  it.each([
    ['another page', ask(`${APP_ORIGIN}/local-api/test/status`, {}, 'https://evil.example.com')],
    ['a page with no origin', ask(`${APP_ORIGIN}/local-api/test/status`, {}, null)],
    ['a request without the header', ask(`${APP_ORIGIN}/local-api/test/status`, { headers: {} })],
  ])('refuses %s', async (_name, request) => {
    const helper = api();
    expect((await answerAppRequest([helper], request, APP_ORIGIN))!.status).toBe(403);
    expect(helper.answer).not.toHaveBeenCalled();
  });
});
