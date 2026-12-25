import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, open, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { CopilotProgramStatus } from '../../src/llm/copilotProtocol.ts';
import { CopilotError } from './errors.ts';
import { programFile, type ProgramPackage } from './packages.ts';
import { unpackPackage } from './unpack.ts';

const FOLDER = 'copilot-program';
const STALL_MS = 60_000;
/** Windows holds on to a new file for a moment, while it is checked for viruses. */
const DELETE = { recursive: true, force: true, maxRetries: 5 } as const;

export interface CopilotProgramOptions {
  dir: string;
  package: ProgramPackage;
  fetch?: typeof globalThis.fetch;
  /** For tests. */
  stallMs?: number;
}

const notDownloaded = () => new CopilotError('other', 'The program could not be downloaded. Check your internet connection, and try again.');
const notThePackage = () => new CopilotError('other', 'What arrived was not the program this app was made for, so it was deleted. Please try again later.');

function problemFrom(cause: unknown): string {
  if (cause instanceof CopilotError) return cause.message;
  // This is how fetch says that the network failed, before an answer or in the middle of one.
  if (cause instanceof TypeError) return notDownloaded().message;
  return 'The program could not be saved on this computer. It needs about 400 MB of free space.';
}

/**
 * GitHub's own program, which the desktop app may not bring along, and which a reader downloads from
 * npm if they choose the plan. Only the very archive this app was built with is unpacked. See ADR-0026.
 */
export class CopilotProgram {
  /** The program itself, once it is here. */
  readonly path: string;
  private readonly package: ProgramPackage;
  private readonly send: typeof globalThis.fetch;
  private readonly stallMs: number;
  private readonly root: string;
  private readonly folder: string;
  /** Written last, so that half a program is never taken for a whole one. */
  private readonly mark: string;
  private current: { stopping: AbortController; done: Promise<void> } | null = null;
  private received = 0;
  private problem: string | null = null;
  private isClosed = false;
  /** Deleting and downloading use the same folder, so one waits for the other. */
  private queue: Promise<void>;

  constructor(options: CopilotProgramOptions) {
    this.package = options.package;
    this.send = options.fetch ?? globalThis.fetch;
    this.stallMs = options.stallMs ?? STALL_MS;
    this.root = path.join(options.dir, FOLDER);
    this.folder = path.join(this.root, `${this.package.version}-${this.package.platform}`);
    this.mark = `${this.folder}.complete`;
    this.path = path.join(this.folder, programFile(this.package.platform));
    // What a crash or an earlier version of the app left would only take up room.
    this.queue = this.isHere() ? Promise.resolve() : this.clear();
  }

  isHere(): boolean {
    return existsSync(this.mark) && existsSync(this.path);
  }

  status(): CopilotProgramStatus {
    return { isHere: this.isHere(), page: this.package.page, bytes: this.package.bytes, received: this.current ? this.received : null, problem: this.problem };
  }

  /** Starts the download, which `status` then follows. */
  download(): void {
    if (this.isClosed || this.current || this.isHere()) return;
    const stopping = new AbortController();
    this.received = 0;
    this.problem = null;
    const done = this.queue
      // The program may have gone missing from under its mark.
      .then(() => this.clear())
      .then(() => this.fetchAndUnpack(stopping))
      .catch(async (cause: unknown) => {
        const reason: unknown = stopping.signal.aborted ? stopping.signal.reason : cause;
        const isCancelled = stopping.signal.aborted && !(reason instanceof CopilotError);
        await this.clear();
        this.problem = isCancelled ? null : problemFrom(reason);
      })
      .finally(() => {
        this.current = null;
      });
    this.current = { stopping, done };
    this.queue = done;
  }

  private async fetchAndUnpack(stopping: AbortController): Promise<void> {
    const { signal } = stopping;
    const archive = path.join(this.root, 'package.tgz');
    await mkdir(this.root, { recursive: true, mode: 0o700 });
    await this.fetchTo(archive, stopping);
    await unpackPackage(archive, this.folder, signal);
    await rm(archive, DELETE);
    await writeFile(this.mark, '');
  }

  private async fetchTo(archive: string, stopping: AbortController): Promise<void> {
    const stall = setTimeout(() => stopping.abort(notDownloaded()), this.stallMs);
    try {
      const response = await this.send(this.package.url, { signal: stopping.signal, redirect: 'error' });
      if (!response.ok || !response.body) throw notDownloaded();
      const hash = createHash('sha512');
      const file = await open(archive, 'w', 0o600);
      try {
        for await (const chunk of response.body) {
          stall.refresh();
          if (this.received + chunk.length > this.package.bytes) throw notThePackage();
          hash.update(chunk);
          await file.writeFile(chunk);
          this.received += chunk.length;
        }
      } finally {
        await file.close();
      }
      if (`sha512-${hash.digest('base64')}` !== this.package.integrity) throw notThePackage();
    } finally {
      clearTimeout(stall);
    }
  }

  /** Never fails, since what cannot be deleted now is tried again the next time. */
  private async clear(): Promise<void> {
    await rm(this.mark, DELETE).catch(() => {});
    await rm(this.root, DELETE).catch(() => {});
  }

  /** Is done when nothing is being downloaded or deleted. */
  settled(): Promise<void> {
    return this.queue;
  }

  async cancel(): Promise<void> {
    this.current?.stopping.abort();
    await this.queue;
  }

  /** Deletes the program. Nothing may be running it by then. */
  async remove(): Promise<void> {
    this.current?.stopping.abort();
    this.queue = this.queue.then(() => this.clear());
    await this.queue;
    this.problem = null;
  }

  async close(): Promise<void> {
    this.isClosed = true;
    await this.cancel();
  }
}
