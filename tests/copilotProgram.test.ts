import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import type { CopilotClient } from '@microsoft/copilot-sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCopilotApi } from '../server/copilot/helper';
import { packageFor, programFile, type ProgramPackage } from '../server/copilot/packages';
import { CopilotProgram } from '../server/copilot/program';
import { unpackPackage } from '../server/copilot/unpack';
import type { CopilotStatus } from '../src/llm/copilotProtocol';
import lock from '../package-lock.json';

interface Entry {
  name: string;
  content?: string | Buffer;
  mode?: number;
  type?: string;
  prefix?: string;
}

function header({ name, content = '', mode = 0o644, type = '0', prefix = '' }: Entry): Buffer {
  const block = Buffer.alloc(512);
  block.write(name, 0);
  block.write(`${mode.toString(8).padStart(7, '0')}\0`, 100);
  block.write(`${Buffer.byteLength(content).toString(8).padStart(11, '0')}\0`, 124);
  block.write(type, 156);
  block.write('ustar\0', 257);
  block.write(prefix, 345);
  return block;
}

/** An archive as npm makes them. */
function packed(entries: Entry[]): Buffer {
  const blocks = entries.flatMap((entry) => {
    const content = Buffer.from(entry.content ?? '');
    return [header(entry), content, Buffer.alloc((512 - (content.length % 512)) % 512)];
  });
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

const PLATFORM = `${process.platform}-${process.arch}`;
const PROGRAM = `package/prebuilds/${PLATFORM}/${process.platform === 'win32' ? 'copilot-runtime.exe' : 'copilot-runtime'}`;
const ARCHIVE = packed([
  { name: 'package/package.json', content: '{}' },
  { name: PROGRAM, content: 'the program', mode: 0o755 },
]);
const PACKAGE: ProgramPackage = {
  platform: PLATFORM,
  version: '1.2.3',
  url: 'https://registry.npmjs.org/program.tgz',
  page: 'https://www.npmjs.com/package/program',
  bytes: ARCHIVE.length,
  integrity: `sha512-${createHash('sha512').update(ARCHIVE).digest('base64')}`,
};

let dir: string;
let asked: string[];
let onAsk: (signal: AbortSignal) => Response | Promise<Response>;

const fetchFromNpm = (async (input: string | URL, init?: RequestInit) => {
  asked.push(String(input));
  // Anywhere else than what Settings names would be a surprise, and nothing about the reader goes along.
  expect(init).toEqual({ redirect: 'error', signal: expect.any(AbortSignal) });
  // As fetch does with a signal that has fired already.
  init!.signal!.throwIfAborted();
  return onAsk(init!.signal!);
}) as typeof globalThis.fetch;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'living-chess-book-program-'));
  asked = [];
  onAsk = () => answer(ARCHIVE);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const program = (options: { package?: ProgramPackage; stallMs?: number } = {}) => new CopilotProgram({ dir, package: PACKAGE, fetch: fetchFromNpm, ...options });
const answer = (bytes: Buffer) => new Response(new Uint8Array(bytes));
const left = async () => (existsSync(path.join(dir, 'copilot-program')) ? readdir(path.join(dir, 'copilot-program')) : []);

/** An answer that begins, and then goes on only when told to. */
function slowAnswer(signal: AbortSignal, first = ARCHIVE.subarray(0, 100)) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({
    start: (given) => {
      controller = given;
      controller.enqueue(first);
      signal.addEventListener('abort', () => controller.error(signal.reason));
    },
  });
  return { response: new Response(body), controller };
}

describe('unpacking a package of npm', () => {
  const unpack = async (archive: Buffer, signal = new AbortController().signal) => {
    const file = path.join(dir, 'archive.tgz');
    await writeFile(file, archive);
    await unpackPackage(file, path.join(dir, 'out'), signal);
  };
  const out = (...parts: string[]) => path.join(dir, 'out', ...parts);

  it('writes every file without the folder around them all', async () => {
    const large = Buffer.alloc(3_000_001, 'large');
    await unpack(
      packed([
        { name: 'package/a.txt', content: 'one' },
        { name: 'package/empty' },
        { name: 'package/folder/', type: '5' },
        { name: 'package/folder/large.bin', content: large },
        { name: 'deep/b.txt', prefix: 'package/a/long', content: 'x'.repeat(512) },
      ]),
    );
    expect(await readFile(out('a.txt'), 'utf8')).toBe('one');
    expect(await readFile(out('empty'), 'utf8')).toBe('');
    expect((await readFile(out('folder', 'large.bin'))).equals(large)).toBe(true);
    expect(await readFile(out('a', 'long', 'deep', 'b.txt'), 'utf8')).toBe('x'.repeat(512));
  });

  it.skipIf(process.platform === 'win32')('lets only the reader open the files, and run those made to be run', async () => {
    await unpack(packed([{ name: 'package/data' }, { name: 'package/bin/program', mode: 0o755 }]));
    expect((await stat(out('data'))).mode & 0o777).toBe(0o600);
    expect((await stat(out('bin', 'program'))).mode & 0o777).toBe(0o700);
    expect((await stat(out('bin'))).mode & 0o777).toBe(0o700);
  });

  it('writes nothing outside its folder, and no links', async () => {
    for (const entry of [{ name: 'package/../../out.txt' }, { name: 'package/a/..\\..\\out.txt' }, { name: 'package/C:/out.txt' }, { name: '/out.txt' }, { name: 'package/link', type: '2' }, { name: 'package/x', type: 'x' }]) {
      await expect(unpack(packed([entry]))).rejects.toThrow('Unexpected entry');
    }
  });

  it('does not take half an archive for a whole one', async () => {
    const whole = Buffer.concat([header({ name: 'package/a.txt', content: 'x'.repeat(600) }), Buffer.from('x'.repeat(300))]);
    await expect(unpack(gzipSync(whole))).rejects.toThrow();
  });
});

describe("downloading GitHub's program", () => {
  it('knows the same packages as package-lock.json', () => {
    const packages = lock.packages as Record<string, { version?: string; resolved?: string; integrity?: string }>;
    const sdk = packages['node_modules/@microsoft/copilot-sdk']!;
    for (const platform of ['win32-x64', 'darwin-arm64', 'darwin-x64', 'linux-x64']) {
      const locked = packages[`node_modules/@microsoft/copilot-sdk-${platform}`]!;
      const known = packageFor(platform)!;
      expect(known).toMatchObject({ platform, version: locked.version, url: locked.resolved, integrity: locked.integrity });
      // The two only understand each other in the same version.
      expect(known.version).toBe(sdk.version);
    }
    expect(packageFor('freebsd-x64')).toBeNull();
  });

  it('asks for nothing until told to, then checks and unpacks what came', async () => {
    const one = program();
    expect(one.status()).toEqual({ isHere: false, page: PACKAGE.page, bytes: ARCHIVE.length, received: null, problem: null });
    expect(asked).toEqual([]);

    one.download();
    expect(one.status().received).toBe(0);
    // A second click changes nothing.
    one.download();
    await one.settled();
    expect(asked).toEqual([PACKAGE.url]);
    expect(one.status()).toEqual({ isHere: true, page: PACKAGE.page, bytes: ARCHIVE.length, received: null, problem: null });
    expect(await readFile(one.path, 'utf8')).toBe('the program');
    expect(one.path.endsWith(programFile(PLATFORM))).toBe(true);
    // The archive is as large again, and of no more use.
    expect((await left()).sort()).toEqual([`1.2.3-${PLATFORM}`, `1.2.3-${PLATFORM}.complete`]);

    // It is there the next time too.
    expect(program().status().isHere).toBe(true);
    one.download();
    expect(asked).toHaveLength(1);
  });

  it('says how much has come', async () => {
    let slow!: ReturnType<typeof slowAnswer>;
    onAsk = (signal) => (slow = slowAnswer(signal)).response;
    const one = program();
    one.download();
    await vi.waitFor(() => expect(one.status().received).toBe(100));
    slow.controller.enqueue(ARCHIVE.subarray(100));
    slow.controller.close();
    await one.settled();
    expect(one.status()).toMatchObject({ isHere: true, received: null });
  });

  it('keeps nothing that is not exactly the package', async () => {
    const other = Buffer.from(ARCHIVE);
    other[other.length - 1]! ^= 1;
    for (const wrong of [other, ARCHIVE.subarray(0, -1), Buffer.concat([ARCHIVE, Buffer.alloc(1)]), Buffer.alloc(0)]) {
      onAsk = () => answer(wrong);
      const one = program();
      one.download();
      await one.settled();
      expect(one.status()).toMatchObject({ isHere: false, received: null, problem: expect.stringContaining('was not the program') });
      expect(await left()).toEqual([]);
    }
  });

  it('says so when npm cannot be reached or refuses, and can try again', async () => {
    const one = program();
    for (const refuse of [() => Promise.reject(new TypeError('fetch failed')), () => new Response('', { status: 503 })]) {
      onAsk = refuse;
      one.download();
      await one.settled();
      expect(one.status()).toMatchObject({ isHere: false, received: null, problem: expect.stringContaining('could not be downloaded') });
    }
    onAsk = () => answer(ARCHIVE);
    one.download();
    expect(one.status().problem).toBeNull();
    await one.settled();
    expect(one.status()).toMatchObject({ isHere: true, problem: null });
  });

  it('says so when it cannot be saved', async () => {
    await writeFile(path.join(dir, 'a-file'), '');
    const one = new CopilotProgram({ dir: path.join(dir, 'a-file'), package: PACKAGE, fetch: fetchFromNpm });
    one.download();
    await one.settled();
    expect(one.status()).toMatchObject({ isHere: false, problem: expect.stringContaining('could not be saved') });
  });

  it('stops when the reader cancels, with nothing left and no complaint', async () => {
    onAsk = (signal) => slowAnswer(signal).response;
    const one = program();
    one.download();
    await vi.waitFor(() => expect(one.status().received).toBe(100));
    await one.cancel();
    expect(one.status()).toEqual({ isHere: false, page: PACKAGE.page, bytes: ARCHIVE.length, received: null, problem: null });
    expect(await left()).toEqual([]);
  });

  it('gives up when nothing more comes', async () => {
    onAsk = (signal) => slowAnswer(signal).response;
    const one = program({ stallMs: 30 });
    one.download();
    await one.settled();
    expect(one.status()).toMatchObject({ isHere: false, received: null, problem: expect.stringContaining('could not be downloaded') });
    expect(await left()).toEqual([]);
  });

  it('goes on for as long as more comes, however slowly', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      let slow!: ReturnType<typeof slowAnswer>;
      onAsk = (signal) => (slow = slowAnswer(signal, ARCHIVE.subarray(0, 10))).response;
      const one = program();
      one.download();
      for (let received = 10; received < 50; received += 10) {
        await vi.waitFor(() => expect(one.status().received).toBe(received));
        vi.advanceTimersByTime(40_000);
        slow.controller.enqueue(ARCHIVE.subarray(received, received + 10));
      }
      await vi.waitFor(() => expect(one.status().received).toBe(50));
      slow.controller.enqueue(ARCHIVE.subarray(50));
      slow.controller.close();
      await one.settled();
      expect(one.status()).toMatchObject({ isHere: true, problem: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not take half a program for a whole one', async () => {
    const file = path.join(dir, 'copilot-program', `1.2.3-${PLATFORM}`, programFile(PLATFORM));
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, 'half of it');
    const one = program();
    expect(one.status().isHere).toBe(false);
    await one.settled();
    expect(await left()).toEqual([]);
  });

  it('starts nothing once closed', async () => {
    const one = program();
    await one.close();
    one.download();
    await one.settled();
    expect(asked).toEqual([]);
  });

  it('deletes what a crash or an earlier version left, as the app opens', async () => {
    const root = path.join(dir, 'copilot-program');
    await mkdir(path.join(root, `1.2.2-${PLATFORM}`), { recursive: true });
    await writeFile(path.join(root, `1.2.2-${PLATFORM}.complete`), '');
    await writeFile(path.join(root, 'package.tgz'), 'half');
    await program().settled();
    expect(await left()).toEqual([]);
  });

  it('is not taken to be there when its file is gone', async () => {
    const one = program();
    one.download();
    await one.settled();
    await rm(one.path);
    expect(one.status().isHere).toBe(false);
    one.download();
    await one.settled();
    expect(one.status().isHere).toBe(true);
  });
});

describe('the Copilot plan without its program', () => {
  /** What the program's stand-in does when it is told to end. */
  let onStop: () => Promise<unknown>;
  beforeEach(() => {
    onStop = async () => {};
  });
  const api = () =>
    createCopilotApi({
      dir,
      clientId: 'Iv1.test',
      appVersion: '1',
      fetch: fetchFromNpm,
      program: PACKAGE,
      createClient: async () => ({ stop: async () => (await onStop(), []), rpc: { models: { list: async () => ({ models: [] }) } } }) as unknown as CopilotClient,
    });
  const ask = async (helper: ReturnType<typeof api>, method: string, route: string, body: unknown = {}) =>
    (await helper.answer({ method, route, body: async () => body, signal: new AbortController().signal })) as { status: number; body: CopilotStatus & { error?: { kind: string; message: string } } };

  it('offers the download, and answers nothing until it is there', async () => {
    await writeFile(path.join(dir, 'copilot-credentials.json'), JSON.stringify({ account: { id: 'a', login: 'reader', accessToken: 't' } }));
    const helper = api();
    expect((await ask(helper, 'GET', '/status')).body).toMatchObject({ isOffered: true, isSignedIn: true, program: { isHere: false, received: null } });
    for (const [method, route] of [['GET', '/models'], ['POST', '/read']] as const) {
      const { status, body } = await ask(helper, method, route, { model: 'm', system: 's', prompt: 'p', images: ['aGk='] });
      expect(status).toBe(401);
      expect(body.error).toMatchObject({ kind: 'auth', message: expect.stringContaining('Settings') });
    }
    expect(asked).toEqual([]);

    expect((await ask(helper, 'POST', '/download')).body.program).toMatchObject({ isHere: false, received: 0 });
    await vi.waitFor(async () => expect((await ask(helper, 'GET', '/status')).body.program?.isHere).toBe(true));
    expect((await ask(helper, 'GET', '/models')).status).toBe(200);
    await helper.close();
  });

  it('stops the download on request, and when the app closes', async () => {
    onAsk = (signal) => slowAnswer(signal).response;
    const helper = api();
    await ask(helper, 'POST', '/download');
    expect((await ask(helper, 'POST', '/cancel-download')).body.program).toMatchObject({ isHere: false, received: null, problem: null });
    await ask(helper, 'POST', '/download');
    await vi.waitFor(async () => expect(await left()).toEqual(['package.tgz']));
    await helper.close();
    expect(await left()).toEqual([]);
  });

  it('stops the download on signing out', async () => {
    onAsk = (signal) => slowAnswer(signal).response;
    const helper = api();
    await ask(helper, 'POST', '/download');
    await vi.waitFor(async () => expect(await left()).toEqual(['package.tgz']));
    expect((await ask(helper, 'POST', '/sign-out')).body.program).toMatchObject({ isHere: false, received: null, problem: null });
    expect(await left()).toEqual([]);
    await helper.close();
  });

  /** A helper whose program is here and running. */
  const running = async () => {
    await writeFile(path.join(dir, 'copilot-credentials.json'), JSON.stringify({ account: { id: 'a', login: 'reader', accessToken: 't' } }));
    const helper = api();
    await ask(helper, 'POST', '/download');
    await vi.waitFor(async () => expect((await ask(helper, 'GET', '/status')).body.program?.isHere).toBe(true));
    expect((await ask(helper, 'GET', '/models')).status).toBe(200);
    return helper;
  };

  it('deletes the program on signing out, once it has ended', async () => {
    const helper = await running();
    let atTheEnd: string[] = [];
    onStop = async () => void (atTheEnd = await left());
    expect((await ask(helper, 'POST', '/sign-out')).body.program).toMatchObject({ isHere: false });
    // Windows does not delete a program that is running.
    expect(atTheEnd).toHaveLength(2);
    expect(await left()).toEqual([]);
    await helper.close();
  });

  it('is not closed before signing out has deleted the program', async () => {
    const helper = await running();
    let end = () => {};
    const ended = new Promise<void>((resolve) => (end = resolve));
    let isStopping = false;
    onStop = () => ((isStopping = true), ended);
    const signingOut = ask(helper, 'POST', '/sign-out');
    await vi.waitFor(() => expect(isStopping).toBe(true));
    let isClosed = false;
    const closing = helper.close().then(() => (isClosed = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(isClosed).toBe(false);
    end();
    await closing;
    expect(await left()).toEqual([]);
    await signingOut;
  });

  it('has nothing to download where the program is installed already', async () => {
    const helper = createCopilotApi({ dir, clientId: 'Iv1.test', appVersion: 'dev', fetch: fetchFromNpm });
    expect((await ask(helper, 'GET', '/status')).body.program).toBeNull();
    await ask(helper, 'POST', '/download');
    expect(asked).toEqual([]);
    await helper.close();
  });
});
