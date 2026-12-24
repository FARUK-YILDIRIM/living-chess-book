import type { IncomingMessage, ServerResponse } from 'node:http';
import { LOCAL_API_HEADER } from '../src/llm/planProtocol.ts';

const MAX_BODY_BYTES = 40 * 1024 * 1024;

export interface LocalRequest {
  method: string;
  /** What follows the API's own address, such as `/status`. */
  route: string;
  body: () => Promise<unknown>;
  /** Fires when the page stops waiting, so that the work behind it can stop too. */
  signal: AbortSignal;
}

export interface LocalAnswer {
  status: number;
  body: unknown;
}

/**
 * Requests from the app's page that a program on this computer answers, because a page may not hold
 * a sign-in. It is served over http in `npm run dev`, and inside the desktop app with no port at all.
 */
export interface LocalApi {
  /** Where it answers, such as `/local-api/chatgpt`. */
  address: string;
  /** Never throws. What goes wrong is an answer too. */
  answer: (request: LocalRequest) => Promise<LocalAnswer>;
  /** Stops what waits for the reader, and is done once nothing is left that would lose a sign-in if cut short. */
  close: () => Promise<void>;
}

/** The part of a path that belongs to an API, or null if the request is not for it. */
function routeOf(api: LocalApi, url: string): string | null {
  const path = url.split('?')[0] ?? '';
  if (path !== api.address && !path.startsWith(`${api.address}/`)) return null;
  return path.slice(api.address.length);
}

export const failed = (status: number, kind: string, message: string, usage: unknown = null): LocalAnswer => ({ status, body: { error: { kind, message, usage } } });

const REFUSED = failed(403, 'other', 'Only this app may use this helper.');

const LOCAL_HOST_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function hostName(value: string): string {
  return value.replace(/:\d+$/, '').toLowerCase();
}

/**
 * Only this app may use a reader's plan. The host check stops another site from pointing its
 * name at this computer, the origin check stops requests from its pages, and a custom header
 * needs a permission that this helper never grants.
 */
export function isFromThisApp(req: Pick<IncomingMessage, 'headers'>): boolean {
  const { host, origin } = req.headers;
  if (!host || !LOCAL_HOST_NAMES.has(hostName(host))) return false;
  if (req.headers[LOCAL_API_HEADER] !== '1') return false;
  if (!origin) return true;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const LOOPBACK_ADDRESSES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/** Even if the app is ever opened up to a network, the helper stays on this computer. */
export function isOnThisComputer(req: Pick<IncomingMessage, 'socket'>): boolean {
  return LOOPBACK_ADDRESSES.has(req.socket.remoteAddress ?? '');
}

function parseBody(text: string): unknown {
  return text ? JSON.parse(text) : {};
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('Too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', reject);
    req.on('end', () => {
      try {
        resolve(parseBody(Buffer.concat(chunks).toString('utf8')));
      } catch (cause) {
        reject(cause instanceof Error ? cause : new Error('Bad JSON'));
      }
    });
  });
}

type Next = () => void;

/** Serves an API from a Node.js web server, such as the one behind `npm run dev`. */
export function nodeMiddleware(api: LocalApi) {
  const middleware = async (req: IncomingMessage, res: ServerResponse, next: Next): Promise<void> => {
    const route = routeOf(api, req.url ?? '');
    if (route === null) {
      next();
      return;
    }
    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) controller.abort();
    });
    const isAllowed = isOnThisComputer(req) && isFromThisApp(req);
    const { status, body } = isAllowed ? await api.answer({ method: req.method ?? 'GET', route, body: () => readBody(req), signal: controller.signal }) : REFUSED;
    if (controller.signal.aborted || res.destroyed) return;
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  return Object.assign(middleware, { close: () => api.close() });
}

/** What the desktop app's own address passes on. Electron names the page behind a request itself. */
export type AppRequest = Request & { initiatorOrigin?: string | null };

/**
 * Answers a request made to the desktop app's own address, or returns null if it is for a file.
 *
 * The answer is streamed, because Electron says that the page stopped waiting only by cancelling the
 * stream: `request.signal` never fires there. So its status is always 200, and an error is known by
 * its `error` member, as the page already reads it.
 */
export async function answerAppRequest(apis: readonly LocalApi[], request: AppRequest, appOrigin: string): Promise<Response | null> {
  const { pathname } = new URL(request.url);
  for (const api of apis) {
    const route = routeOf(api, pathname);
    if (route === null) continue;
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store' };
    if (request.initiatorOrigin !== appOrigin || request.headers.get(LOCAL_API_HEADER) !== '1') {
      return new Response(JSON.stringify(REFUSED.body), { status: REFUSED.status, headers });
    }
    const controller = new AbortController();
    // why: W-7D41E2
    const stream = new ReadableStream<Uint8Array>({
      start: async (reply) => {
        const { body } = await api.answer({ method: request.method, route, body: async () => parseBody(await request.text()), signal: controller.signal });
        if (controller.signal.aborted) return;
        reply.enqueue(new TextEncoder().encode(JSON.stringify(body)));
        reply.close();
      },
      cancel: () => controller.abort(),
    });
    return new Response(stream, { status: 200, headers });
  }
  return null;
}
