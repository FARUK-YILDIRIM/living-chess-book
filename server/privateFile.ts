import { randomUUID } from 'node:crypto';
import { chmod, mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

/** Keeps one value, such as a sign-in, in a file only this user can read, written all at once. */
export class PrivateFile<T> {
  private readonly dir: string;
  private readonly file: string;
  private readonly isValid: (value: unknown) => value is T;

  constructor(dir: string, name: string, isValid: (value: unknown) => value is T) {
    this.dir = dir;
    this.file = path.join(dir, name);
    this.isValid = isValid;
  }

  /** A file or folder made with looser permissions, by anything, is tightened on sight. */
  private async tighten(): Promise<void> {
    await chmod(this.dir, 0o700);
    await chmod(this.file, 0o600);
  }

  /** The value, or null if there is none that can be used. */
  async read(): Promise<T | null> {
    let text: string;
    try {
      text = await readFile(this.file, 'utf8');
      await this.tighten();
    } catch (cause) {
      if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') throw cause;
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(text);
      if (this.isValid(parsed)) return parsed;
    } catch {
      // Handled just below, along with a file of the wrong shape.
    }
    // Set aside rather than overwritten, because it can still hold a usable sign-in.
    await rename(this.file, `${this.file}.damaged-${randomUUID()}`);
    return null;
  }

  async write(value: T): Promise<void> {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    await chmod(this.dir, 0o700);
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    try {
      const handle = await open(temporary, 'w', 0o600);
      try {
        await handle.writeFile(JSON.stringify(value));
        await handle.chmod(0o600);
        // A rotating refresh token can be spent only once, so it must not be lost in a crash.
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, this.file);
    } catch (cause) {
      await rm(temporary, { force: true });
      throw cause;
    }
  }
}
