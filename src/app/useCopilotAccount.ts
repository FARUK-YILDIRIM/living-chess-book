import { useMemo } from 'react';
import { COPILOT_API, type CopilotStatus } from '../llm/copilotProtocol';
import { usePlanAccount } from './usePlanAccount';

const SIGNED_OUT: CopilotStatus = { isOffered: false, isSignedIn: false, account: null, login: null, code: null, problem: null };
const isWaiting = (status: CopilotStatus) => status.code !== null;

export interface CopilotControl {
  /** Not offered where the local helper is not running, such as a plain static build. */
  status: CopilotStatus;
  signIn: () => void;
  cancelSignIn: () => void;
  signOut: () => void;
  refresh: () => void;
}

export function useCopilotAccount(): CopilotControl {
  const { status, run, refresh } = usePlanAccount(COPILOT_API, SIGNED_OUT, isWaiting);
  return useMemo(
    () => ({ status, signIn: () => run('/sign-in'), cancelSignIn: () => run('/cancel-sign-in'), signOut: () => run('/sign-out'), refresh }),
    [status, run, refresh],
  );
}
