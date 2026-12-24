import type { PlanErrorKind, PlanUsage } from '../../src/llm/planProtocol.ts';

/** Something a reader is told about. The messages are this helper's own, and never hold a token. */
export class CopilotError extends Error {
  override readonly name = 'CopilotError';
  readonly kind: PlanErrorKind;
  /** What a failed reply still used. */
  readonly usage: PlanUsage;
  /** GitHub turned the sign-in itself down, so that keeping it is no use. */
  readonly endsSignIn: boolean;

  constructor(kind: PlanErrorKind, message: string, usage: PlanUsage = null, endsSignIn = false) {
    super(message);
    this.kind = kind;
    this.usage = usage;
    this.endsSignIn = endsSignIn;
  }
}

/** What the runtime says about a failed request, as far as it matters here. */
interface FailureData {
  errorType?: string;
  errorCode?: string;
  statusCode?: number;
}

const DECLINED_CODES = new Set(['misalignment_policy_violation', 'cyber_policy']);

/** Limits that waiting a little does not help with. */
const USED_UP_CODES = new Set(['user_weekly_rate_limited', 'quota_exceeded']);
/** How a status shows in a failure that comes only as text. */
const STATUS_IN_TEXT = /Copilot user info: (\d{3})\b|"status":\s*(\d{3})\b/;

/**
 * Puts a failure of Copilot's runtime into this app's words. A failure while it checks the account or
 * lists the models comes only as text, such as `Failed to fetch Copilot user info: 403 Forbidden`.
 */
export function copilotErrorFrom(cause: unknown, usage: PlanUsage): CopilotError {
  if (cause instanceof CopilotError) return cause;
  const { errorType, errorCode, statusCode } = ((cause as { data?: unknown } | null)?.data ?? {}) as FailureData;
  const text = cause instanceof Error ? cause.message : '';
  const found = STATUS_IN_TEXT.exec(text);
  const status = statusCode ?? Number(found?.[1] ?? found?.[2] ?? 0);

  if (errorType === 'max_tool_turns') return new CopilotError('too-long', 'The reply was cut off.', usage);
  if (errorCode !== undefined && DECLINED_CODES.has(errorCode)) return new CopilotError('refused', 'The model declined to read this part.', usage);
  if (errorType === 'quota' || status === 402 || (errorCode !== undefined && USED_UP_CODES.has(errorCode))) {
    return new CopilotError('plan-limit', 'You have reached a usage limit of your GitHub Copilot plan. What was read is kept. You can continue later, or see Manage usage.', usage);
  }
  if (errorType === 'rate_limit' || status === 429) return new CopilotError('rate-limit', 'The provider is limiting requests.', usage);
  if (status === 401) return new CopilotError('auth', 'GitHub no longer accepts this sign-in. Please sign in again in Settings.', usage, true);
  if (status === 403 || status === 404 || errorType === 'authorization' || errorType === 'policy') {
    return new CopilotError('auth', 'This GitHub account cannot use Copilot in this app. Check its Copilot plan, or the rules of its organization.', usage);
  }
  return new CopilotError('other', 'GitHub Copilot could not answer. Please try again soon.', usage);
}
