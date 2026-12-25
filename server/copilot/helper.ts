import path from 'node:path';
import { COPILOT_API, type CopilotStatus } from '../../src/llm/copilotProtocol.ts';
import { readRequestFrom } from '../readRequest.ts';
import { failed, type LocalAnswer, type LocalApi, type LocalRequest } from '../localApi.ts';
import { GitHubAccountManager } from './account.ts';
import { CopilotError } from './errors.ts';
import type { ProgramPackage } from './packages.ts';
import { CopilotProgram } from './program.ts';
import { CopilotRuntime, type CopilotRuntimeOptions } from './runtime.ts';

const RUNTIME_FOLDER = 'copilot-runtime';
const STATUS_OF: Partial<Record<CopilotError['kind'], number>> = { auth: 401, 'plan-limit': 429, 'rate-limit': 429 };

export interface CopilotOptions extends Omit<CopilotRuntimeOptions, 'dir' | 'programPath'> {
  dir: string;
  clientId: string;
  /** What a reader has to download first. Without it, the installed package is used. */
  program?: ProgramPackage | null;
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}

/** Answers the page's requests about a GitHub Copilot plan. Tokens stay in this process and its file. */
export function createCopilotApi(options: CopilotOptions): LocalApi {
  const account = new GitHubAccountManager(options);
  const program = options.program ? new CopilotProgram({ ...options, package: options.program }) : null;
  const runtime = new CopilotRuntime({ ...options, dir: path.join(options.dir, RUNTIME_FOLDER), ...(program ? { programPath: program.path } : {}) });

  /** Deletes what is no longer wanted, which the app must not cut short by closing. */
  let signingOut: Promise<void> = Promise.resolve();
  const signOut = async (): Promise<void> => {
    await account.signOut();
    // It has to have ended before its own files can go.
    await runtime.forgetAll();
    await program?.remove();
  };

  const status = async (): Promise<LocalAnswer> => {
    const all: CopilotStatus = { ...(await account.status()), program: program?.status() ?? null };
    return { status: 200, body: all };
  };

  /** Does something with a token that is good for now. */
  const withToken = async <T>(work: (token: string) => Promise<T>): Promise<T> => {
    if (program && !program.isHere()) throw new CopilotError('auth', "This plan needs GitHub's program. Please download it in Settings.");
    const token = await account.accessToken();
    try {
      return await work(token);
    } catch (cause) {
      if (!(cause instanceof CopilotError && cause.endsSignIn)) throw cause;
    }
    // Renewing ends the old token at once, so another request may have replaced this one meanwhile.
    const next = await account.tokenAfter(token);
    try {
      return await work(next);
    } catch (cause) {
      if (cause instanceof CopilotError && cause.endsSignIn) await account.endSignIn(next);
      throw cause;
    }
  };

  const handle = async ({ method, route, body, signal }: LocalRequest): Promise<LocalAnswer> => {
    if (method === 'GET' && route === '/status') return status();
    if (method === 'GET' && route === '/models') return { status: 200, body: { models: await withToken((token) => runtime.listModels(token)) } };
    if (method === 'POST' && route === '/sign-in') {
      await account.signIn();
      return status();
    }
    if (method === 'POST' && route === '/cancel-sign-in') {
      account.cancelSignIn();
      return status();
    }
    if (method === 'POST' && route === '/download') {
      program?.download();
      return status();
    }
    if (method === 'POST' && route === '/cancel-download') {
      await program?.cancel();
      return status();
    }
    if (method === 'POST' && route === '/sign-out') {
      signingOut = signOut();
      await signingOut;
      return status();
    }
    if (method === 'POST' && route === '/read') {
      const request = readRequestFrom(await body());
      if (!request) return failed(400, 'other', 'That request could not be understood.');
      return { status: 200, body: await withToken((token) => runtime.ask(token, request, signal)) };
    }
    return failed(404, 'other', 'No such request.');
  };

  return {
    address: COPILOT_API,
    answer: async (request) => {
      try {
        return await handle(request);
      } catch (cause) {
        if (cause instanceof CopilotError) return failed(STATUS_OF[cause.kind] ?? 502, cause.kind, cause.message, cause.usage);
        return failed(500, 'other', 'The local sign-in helper hit a problem.');
      }
    },
    close: async () => {
      await signingOut.catch(() => {});
      await Promise.all([account.close(), runtime.close(), program?.close()]);
    },
  };
}
