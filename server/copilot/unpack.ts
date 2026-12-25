import { createReadStream } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';

const BLOCK = 512;

/** Gives out bytes in the sizes asked for, whatever sizes they come in. */
class ByteReader {
  private readonly source: AsyncIterator<Buffer>;
  private rest: Buffer = Buffer.alloc(0);

  constructor(source: AsyncIterable<Buffer>) {
    this.source = source[Symbol.asyncIterator]();
  }

  /** What has come, but no more than `limit`. */
  async some(limit: number): Promise<Buffer> {
    while (!this.rest.length) {
      const next = await this.source.next();
      if (next.done) throw new Error('The archive ends too early');
      this.rest = next.value;
    }
    const part = this.rest.subarray(0, limit);
    this.rest = this.rest.subarray(part.length);
    return part;
  }

  async exactly(size: number): Promise<Buffer> {
    const parts: Buffer[] = [];
    for (let left = size; left > 0; left -= parts.at(-1)!.length) parts.push(await this.some(left));
    return Buffer.concat(parts);
  }

  /** Reads to the end, since an archive that is left half read counts as a failure. */
  async finish(): Promise<void> {
    while (!(await this.source.next()).done);
  }
}

interface TarEntry {
  type: string;
  name: string;
  size: number;
  isProgram: boolean;
}

function entryFrom(header: Buffer): TarEntry {
  const text = (start: number, length: number) => header.toString('utf8', start, start + length).replace(/\0.*$/s, '');
  const prefix = text(345, 155);
  return {
    type: text(156, 1) || '0',
    name: prefix ? `${prefix}/${text(0, 100)}` : text(0, 100),
    size: parseInt(text(124, 12), 8),
    isProgram: (parseInt(text(100, 8), 8) & 0o111) !== 0,
  };
}

/** The path under the one folder that every package holds. Null for anything that could lead out of it. */
function pathInPackage(name: string): string | null {
  const [folder, ...parts] = name.replace(/\/$/, '').split('/');
  const isPlain = (part: string) => part !== '' && part !== '.' && part !== '..' && !/[\\:\0]/.test(part);
  return folder && parts.length && parts.every(isPlain) ? path.join(...parts) : null;
}

async function writeFiles(reader: ByteReader, into: string): Promise<void> {
  for (;;) {
    const header = await reader.exactly(BLOCK);
    // Empty blocks end an archive.
    if (header.every((byte) => byte === 0)) return reader.finish();
    const { type, name, size, isProgram } = entryFrom(header);
    const inside = pathInPackage(name);
    if (!inside || (type !== '0' && type !== '5') || !Number.isSafeInteger(size)) throw new Error(`Unexpected entry in the archive: ${name}`);
    const target = path.join(into, inside);
    if (type === '5') {
      await mkdir(target, { recursive: true, mode: 0o700 });
      continue;
    }
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const file = await open(target, 'wx', isProgram ? 0o700 : 0o600);
    try {
      for (let left = size; left > 0; ) {
        const part = await reader.some(left);
        await file.writeFile(part);
        left -= part.length;
      }
    } finally {
      await file.close();
    }
    await reader.exactly((BLOCK - (size % BLOCK)) % BLOCK);
  }
}

/**
 * Unpacks an archive as npm makes them: gzipped, and holding plain files in one folder. Anything else in
 * it is refused. Whether it is the right archive is for the caller to check first.
 */
export async function unpackPackage(archive: string, into: string, signal: AbortSignal): Promise<void> {
  let writing: Promise<void> = Promise.resolve();
  try {
    await pipeline(createReadStream(archive), createGunzip({ chunkSize: 1024 * 1024 }), (bytes: AsyncIterable<Buffer>) => (writing = writeFiles(new ByteReader(bytes), into)), { signal });
  } finally {
    // A stop ends the reading first, and the file being written a moment later.
    await writing.catch(() => {});
  }
}
