import { useCallback, useEffect, useRef, useState } from 'react';
import { callHelper } from './callHelper';
import { IS_EXTENSION } from './platform';

const WAITING_POLL_MS = 1500;

export interface PlanAccount<Status> {
  status: Status;
  /** False where the local helper is not running, such as a plain static build. */
  isAvailable: boolean;
  /** Asks the helper to do something, and shows the status it answers with. */
  run: (route: string, body?: unknown) => void;
  /** Asks the helper again, for when a request found the sign-in has ended. */
  refresh: () => void;
}

/** Follows the sign-in to a plan, held by the local helper at `address`. */
export function usePlanAccount<Status extends { problem: string | null }>(address: string, signedOut: Status, isWaitingIn: (status: Status) => boolean): PlanAccount<Status> {
  const [status, setStatus] = useState(signedOut);
  const [isAvailable, setIsAvailable] = useState(false);
  const isMounted = useRef(true);

  const update = useCallback(async () => {
    // There is no helper to ask, and its address would only be another page of the extension.
    if (IS_EXTENSION) return;
    try {
      const next = await callHelper<Status>(address, '/status');
      if (!isMounted.current) return;
      setStatus(next);
      setIsAvailable(true);
    } catch {
      if (!isMounted.current) return;
      setIsAvailable(false);
      setStatus(signedOut);
    }
  }, [address, signedOut]);

  useEffect(() => {
    isMounted.current = true;
    void update();
    return () => {
      isMounted.current = false;
    };
  }, [update]);

  const isWaiting = isWaitingIn(status);
  useEffect(() => {
    if (!isWaiting) return;
    const timer = setInterval(() => void update(), WAITING_POLL_MS);
    return () => clearInterval(timer);
  }, [isWaiting, update]);

  const run = useCallback(
    (route: string, body: unknown = {}) => {
      callHelper<Status>(address, route, body).then(setStatus, (cause: unknown) => {
        setStatus((current) => ({ ...current, problem: cause instanceof Error ? cause.message : 'That did not work. Please try again.' }));
      });
    },
    [address],
  );
  const refresh = useCallback(() => void update(), [update]);

  return { status, isAvailable, run, refresh };
}

/**
 * The models of a plan, asked for only where they are shown. So opening the app sends nothing, even
 * for a reader who has signed in. `account` is whose they are, or null while no plan can be used.
 */
export function usePlanModels<Model>(address: string, account: string | null): { models: Model[]; modelProblem: string | null } {
  const [models, setModels] = useState<Model[]>([]);
  const [modelProblem, setModelProblem] = useState<string | null>(null);

  useEffect(() => {
    setModels([]);
    setModelProblem(null);
    if (account === null) return;
    let isCurrent = true;
    callHelper<{ models: Model[] }>(address, '/models').then(
      ({ models: listed }) => {
        if (!isCurrent) return;
        setModels(listed);
        setModelProblem(listed.length ? null : 'This account has no models to choose from.');
      },
      (cause: unknown) => {
        if (isCurrent) setModelProblem(cause instanceof Error ? cause.message : 'The models could not be listed.');
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [address, account]);

  return { models, modelProblem };
}
