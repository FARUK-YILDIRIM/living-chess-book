import { LOCAL_API_HEADER } from '../llm/planProtocol';

/** Asks the local helper something. What goes wrong comes back as an error with the helper's own words. */
export async function callHelper<T>(address: string, route: string, body?: unknown, send = globalThis.fetch): Promise<T> {
  const response = await send(`${address}${route}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { [LOCAL_API_HEADER]: '1', ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const reply = (await response.json()) as T & { error?: { message?: string } };
  // The desktop app cannot give an error a status of its own, so the error itself is what counts.
  if (reply.error || !response.ok) throw new Error(reply.error?.message ?? 'The local sign-in helper hit a problem.');
  return reply;
}
