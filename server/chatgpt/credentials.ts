import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { PrivateFile } from '../privateFile.ts';

/** One registered ChatGPT account. Tokens are absent while signed out. */
export interface ChatGptAccount {
  subject: string;
  email: string | null;
  clientId: string;
  idToken?: string;
  accessToken?: string;
  refreshToken?: string;
  scopes?: string[];
  /** Milliseconds since 1970. */
  expiresAt?: number;
  earliestRefreshAt?: number;
}

export interface StoredCredentials {
  /** Identifies this computer to OpenAI. It holds nothing about the reader. */
  hostId: string;
  accounts: ChatGptAccount[];
  activeClientId: string | null;
  /** An ID OpenAI issued whose sign-in has not finished. OpenAI asks that it be reused. */
  pendingClientId?: string;
}

export function defaultCredentialDir(): string {
  // Kept from the working name, as it holds this computer's id with OpenAI. See ADR-0020.
  return path.join(os.homedir(), '.config', 'chess-coach');
}

function isCredentials(value: unknown): value is StoredCredentials {
  const record = value as Partial<StoredCredentials> | null;
  return typeof record === 'object' && record !== null && typeof record.hostId === 'string' && Array.isArray(record.accounts);
}

/** ChatGPT's sign-in, in a file only this user can read. */
export class CredentialFile {
  private readonly file: PrivateFile<StoredCredentials>;

  constructor(dir: string) {
    this.file = new PrivateFile(dir, 'chatgpt-credentials.json', isCredentials);
  }

  async read(): Promise<StoredCredentials> {
    const stored = await this.file.read();
    if (stored) return stored;
    // Chosen once and kept, because OpenAI expects the same value for the same computer.
    const fresh: StoredCredentials = { hostId: `urn:uuid:${randomUUID()}`, accounts: [], activeClientId: null };
    await this.write(fresh);
    return fresh;
  }

  write(credentials: StoredCredentials): Promise<void> {
    return this.file.write(credentials);
  }
}
