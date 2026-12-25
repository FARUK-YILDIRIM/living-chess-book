import fs from 'node:fs';
import { rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { CopilotClient } from '@microsoft/copilot-sdk';
import type { CopilotModel } from '../../src/llm/copilotProtocol.ts';
import type { PlanReadRequest, PlanUsage } from '../../src/llm/planProtocol.ts';
import { CopilotError, copilotErrorFrom } from './errors.ts';
import { programFile } from './packages.ts';

const APP_NAME = 'living-chess-book';
const TIMEOUT_MS = 180_000;
/** The app waits a little longer than this before it quits. */
const STOP_MS = 3000;
/** Windows holds on to the files of a program for a moment after it ends. */
const DELETE = { recursive: true, force: true, maxRetries: 5 } as const;
/** What the runtime needs of the computer. Nothing else is passed on, such as a token kept there for other tools. */
const PASSED_ON = ['PATH', 'LANG', 'TMPDIR', 'TEMP', 'TMP', 'SystemRoot', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR'];

export interface CopilotRuntimeOptions {
  /** A folder of the app's own, for what the runtime writes while it works. */
  dir: string;
  appVersion: string;
  /** The runtime's own program, if it is not in an installed package. */
  programPath?: string;
  /** For tests. */
  createClient?: () => Promise<CopilotClient>;
  timeoutMs?: number;
  stopMs?: number;
}

function platformName(): string {
  if (process.platform !== 'linux') return `${process.platform}-${process.arch}`;
  const { header } = process.report.getReport() as { header?: { glibcVersionRuntime?: string } };
  return `${header?.glibcVersionRuntime ? 'linux' : 'linuxmusl'}-${process.arch}`;
}

/** Among this project's own packages, as with `npm run dev`. */
function installedProgram(): string {
  const platform = platformName();
  return path.join(path.dirname(createRequire(import.meta.url).resolve(`@microsoft/copilot-sdk-${platform}/package.json`)), programFile(platform));
}

/** Everything the runtime keeps goes in the app's folder, even what it would put in the home folder. */
function runtimeEnvironment(dir: string): Record<string, string> {
  const passedOn = PASSED_ON.flatMap((name) => (process.env[name] === undefined ? [] : [[name, process.env[name]] as const]));
  return { ...Object.fromEntries(passedOn), HOME: dir, USERPROFILE: dir, APPDATA: dir, LOCALAPPDATA: dir, XDG_CACHE_HOME: path.join(dir, '.cache') };
}

/** Waits for work, but not once `ending` says to stop. The work itself may go on. */
async function unlessEnded<T>(work: Promise<T>, ending: AbortSignal): Promise<T> {
  let stopWaiting = () => {};
  const ended = new Promise<never>((_resolve, reject) => {
    stopWaiting = () => reject(ending.reason as Error);
  });
  ended.catch(() => {});
  work.catch(() => {});
  if (ending.aborted) stopWaiting();
  ending.addEventListener('abort', stopWaiting, { once: true });
  try {
    // Named first, since work that is done already would otherwise win over a stop that came before it.
    return await Promise.race([ended, work]);
  } finally {
    ending.removeEventListener('abort', stopWaiting);
  }
}

/**
 * Asks a model through GitHub Copilot's own runtime, in a process of its own. It is made for coding
 * agents, so everything it could do besides answering is turned off: tools, memory, and its own
 * instructions to the model.
 */
export class CopilotRuntime {
  private client: Promise<CopilotClient> | null = null;
  /** The latest one, also while it starts, so that one that never answers can be ended. */
  private spawned: CopilotClient | null = null;
  /** A runtime that is ending clears what it left, which must not catch the next one at work. */
  private closing: Promise<void>;

  private readonly options: CopilotRuntimeOptions;

  constructor(options: CopilotRuntimeOptions) {
    this.options = options;
    // What a crash may have left goes as the app opens, whether or not the plan is used again.
    this.closing = this.deleteConversations();
  }

  private started(): Promise<CopilotClient> {
    if (this.client) return this.client;
    const client = this.closing.then(this.options.createClient ?? (() => this.start()));
    this.client = client;
    client.catch(() => {
      // The next request tries again.
      if (this.client === client) this.client = null;
    });
    return client;
  }

  private async start(): Promise<CopilotClient> {
    const { dir, appVersion, programPath } = this.options;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const { CopilotClient: Client, RuntimeConnection } = await import('@microsoft/copilot-sdk');
    const client = new Client({
      mode: 'empty',
      runtime: RuntimeConnection.forSpawnedStdio({ path: programPath ?? installedProgram(), baseDirectory: dir, workingDirectory: dir, env: runtimeEnvironment(dir) }),
      // Only the account a reader connected here counts, and not one another tool signed in to.
      github: { useLoggedInUser: false },
      observability: { logLevel: 'error' },
      clientInfo: { applicationName: APP_NAME, applicationVersion: appVersion },
    });
    this.spawned = client;
    await client.start();
    return client;
  }

  /** Where the runtime keeps a conversation, images of the book included, while it goes on. */
  private deleteConversations(sessionId = ''): Promise<void> {
    return rm(path.join(this.options.dir, 'session-state', sessionId), DELETE).catch(() => {});
  }

  /** Ends by itself after the time limit, or as soon as `stop` does. */
  private limited(stop?: AbortSignal) {
    const ending = new AbortController();
    const end = (cause: CopilotError) => ending.abort(cause);
    const onStop = () => end(new CopilotError('other', 'Cancelled'));
    const timer = setTimeout(() => end(new CopilotError('other', 'The provider took too long.')), this.options.timeoutMs ?? TIMEOUT_MS);
    stop?.addEventListener('abort', onStop, { once: true });
    if (stop?.aborted) onStop();
    const done = () => {
      clearTimeout(timer);
      stop?.removeEventListener('abort', onStop);
    };
    return { ending: ending.signal, end, done };
  }

  /** The models this account can use that read images, as AI reading needs. */
  async listModels(token: string): Promise<CopilotModel[]> {
    const { ending, done } = this.limited();
    try {
      const client = await unlessEnded(this.started(), ending);
      const { models } = await unlessEnded(client.rpc.models.list({ gitHubToken: token }), ending);
      return models.filter((model) => model.capabilities.supports?.vision && model.policy?.state !== 'disabled').map(({ id, name }) => ({ id, name }));
    } catch (cause) {
      throw copilotErrorFrom(cause, null);
    } finally {
      done();
    }
  }

  async ask(token: string, request: PlanReadRequest, signal: AbortSignal): Promise<{ text: string; usage: PlanUsage }> {
    const { ending, end, done } = this.limited(signal);
    let usage: PlanUsage = null;
    try {
      const client = await unlessEnded(this.started(), ending);
      const opening = client.createSession({
        model: request.model,
        tools: { availableTools: [] },
        systemMessage: { mode: 'replace', content: request.system },
        // why: W-5C0E9A
        execution: { maxToolTurns: 1 },
        state: { infiniteSessions: { enabled: false }, enableCrossSessionStore: false },
        github: { token, telemetryEnabled: false },
      });
      const session = await unlessEnded(opening, ending).catch((cause: unknown) => {
        // It may still open, with no one left to ask it anything.
        opening.then(({ sessionId }) => this.forget(client, sessionId), () => {});
        throw cause;
      });
      try {
        const stop = () => void session.abort().catch(() => {});
        ending.addEventListener('abort', stop, { once: true });
        session.on('assistant.usage', ({ data }) => {
          usage = { input: (usage?.input ?? 0) + (data.inputTokens ?? 0), output: (usage?.output ?? 0) + (data.outputTokens ?? 0) };
        });
        // A stop that came before the model was at work did nothing, so it is said again.
        session.on('assistant.turn_start', () => {
          if (ending.aborted) stop();
        });
        // The runtime would ask again by itself, up to five times. The app decides that, and shows it.
        // why: W-5C0E9A
        session.on('model.call_failure', ({ data }) => end(copilotErrorFrom({ data }, null)));
        const answer = await session.sendAndWait(
          { prompt: request.prompt, attachments: request.images.map((data) => ({ type: 'blob' as const, data, mimeType: 'image/png' })) },
          // Never the first to give up, since giving up here would leave the model at work.
          (this.options.timeoutMs ?? TIMEOUT_MS) + 10_000,
        );
        const text = answer?.data.content;
        if (!text) throw new CopilotError('other', 'The provider sent an empty reply.', usage);
        return { text, usage };
      } finally {
        await this.forget(client, session.sessionId);
      }
    } catch (cause) {
      if (!ending.aborted) throw copilotErrorFrom(cause, usage);
      const { kind, message, endsSignIn } = ending.reason as CopilotError;
      throw new CopilotError(kind, message, usage, endsSignIn);
    } finally {
      done();
    }
  }

  /** The conversation holds images of the book, so it does not stay on disk. */
  private async forget(client: CopilotClient, sessionId: string): Promise<void> {
    await client.deleteSession(sessionId).catch(() => {});
    // The runtime refuses while it ends, and does not answer after a crash.
    await this.deleteConversations(sessionId);
  }

  /** Ends the runtime, and with it every question still open. */
  close(): Promise<void> {
    const { client } = this;
    this.client = null;
    this.closing = this.closing.then(async () => {
      const force = setTimeout(() => void this.spawned?.forceStop().catch(() => {}), this.options.stopMs ?? STOP_MS);
      await client?.then((running) => running.stop()).catch(() => {});
      clearTimeout(force);
      // It keeps writing until it has ended, so only now is what it wrote gone for good.
      await this.deleteConversations();
    });
    return this.closing;
  }

  /** Ends the runtime and deletes all it kept, such as the name of the account. */
  async forgetAll(): Promise<void> {
    void this.close();
    this.closing = this.closing.then(() => rm(this.options.dir, DELETE).catch(() => {}));
    await this.closing;
  }
}
