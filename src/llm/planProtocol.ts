/** What the page and the local helper say to each other about any plan. No token ever appears here. */

/** A page on another site cannot send this header to the helper without its permission. */
export const LOCAL_API_HEADER = 'x-living-chess-book';

export interface PlanReadRequest {
  model: string;
  system: string;
  prompt: string;
  images: readonly string[];
  /** An answer in the model's own words, and not the moves of a line. */
  freeText?: boolean;
}

export type PlanErrorKind = 'auth' | 'plan-limit' | 'rate-limit' | 'refused' | 'too-long' | 'other';

export type PlanUsage = { input: number; output: number } | null;

export type PlanReadReply =
  | { text: string; usage: PlanUsage }
  | { error: { kind: PlanErrorKind; message: string; usage: PlanUsage } };
