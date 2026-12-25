import path from 'node:path';

/**
 * The app's own address inside the desktop shell. Chromium keeps a reader's books and notes under it,
 * so it must never change once a build has been released. See ADR-0023.
 */
export const APP_SCHEME = 'app';
const APP_HOST = 'living-chess-book';
export const APP_ORIGIN = `${APP_SCHEME}://${APP_HOST}`;

/** The folder of the reader's saved data, which must never change either. See ADR-0020. */
export const DATA_FOLDER = 'org.livingchessbook.app';

/**
 * What the page may load and reach. Providers can be at any https address, since a reader may set
 * their own, or on this computer. `src/llm/providers.ts` holds the rules on keys. It also allows
 * `http://[::1]`, which a policy cannot name, so a model there is reached as `localhost` instead.
 */
export const APP_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' https: http://localhost:* http://127.0.0.1:*",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join('; ');

export function isAppPage(url: string): boolean {
  return url === APP_ORIGIN || url.startsWith(`${APP_ORIGIN}/`);
}

/** The file an address asks for, or null if it is not one of the app's. */
export function fileForAddress(address: string, root: string): string | null {
  if (!isAppPage(address)) return null;
  let wanted: string;
  try {
    wanted = decodeURIComponent(new URL(address).pathname);
  } catch {
    return null;
  }
  if (wanted.includes('\0')) return null;
  const file = path.resolve(root, `.${wanted === '/' || wanted === '' ? '/index.html' : wanted}`);
  return file.startsWith(path.resolve(root) + path.sep) ? file : null;
}

/** Links open in the reader's own browser, and only web pages do: never a file or another program. */
export function isWebLink(url: string): boolean {
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}
