import { useMemo } from 'react';
import { CHATGPT_API, type ChatGptSignInRequest, type ChatGptStatus } from '../llm/chatgptProtocol';
import { usePlanAccount } from './usePlanAccount';

const SIGNED_OUT: ChatGptStatus = { isSignedIn: false, isPlanEnabled: false, email: null, hasSavedAccount: false, isWaiting: false, problem: null };
const isWaiting = (status: ChatGptStatus) => status.isWaiting;

export interface ChatGptControl {
  status: ChatGptStatus;
  isAvailable: boolean;
  signIn: (request?: ChatGptSignInRequest) => void;
  cancelSignIn: () => void;
  signOut: () => void;
  refresh: () => void;
}

export function useChatGptAccount(): ChatGptControl {
  const { status, isAvailable, run, refresh } = usePlanAccount(CHATGPT_API, SIGNED_OUT, isWaiting);
  return useMemo(
    () => ({
      status,
      isAvailable,
      signIn: (request: ChatGptSignInRequest = {}) => run('/sign-in', request),
      cancelSignIn: () => run('/cancel-sign-in'),
      signOut: () => run('/sign-out'),
      refresh,
    }),
    [status, isAvailable, run, refresh],
  );
}
