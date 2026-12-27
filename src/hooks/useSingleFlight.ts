import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Runs one call at a time and drops the calls made meanwhile. Disabling the
 * submit button is not enough: a second click can land before React renders it.
 *
 * The lock opens after React has rendered the outcome, and every call uses the
 * handler of the last render. So a second click never acts on old state, such as
 * a Turnstile token that the first call has just reset.
 */
export function useSingleFlight<Args extends unknown[]>(
  handler: (...args: Args) => Promise<void>,
): (...args: Args) => Promise<void> {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;
  const inFlight = useRef(false);
  const [settled, setSettled] = useState(0);

  useEffect(() => {
    inFlight.current = false;
  }, [settled]);

  return useCallback(async (...args: Args) => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      await handlerRef.current(...args);
    } finally {
      setSettled((count) => count + 1);
    }
  }, []);
}
