import type { PlanReadRequest } from '../src/llm/planProtocol.ts';

const MAX_IMAGES = 10;
const MODEL = /^[\w.:-]{1,128}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

/** Checks what the page asks a model, whichever plan answers. */
export function readRequestFrom(body: unknown): PlanReadRequest | null {
  const { model, system, prompt, images, freeText } = (body ?? {}) as Record<string, unknown>;
  if (typeof model !== 'string' || !MODEL.test(model)) return null;
  if (typeof system !== 'string' || typeof prompt !== 'string') return null;
  // Reading a line always needs its picture, and a coach's answer has none.
  if (!Array.isArray(images) || images.length > MAX_IMAGES || (!images.length && freeText !== true)) return null;
  if (!images.every((image) => typeof image === 'string' && BASE64.test(image))) return null;
  return { model, system, prompt, images: images as string[], ...(freeText === true ? { freeText: true } : {}) };
}
