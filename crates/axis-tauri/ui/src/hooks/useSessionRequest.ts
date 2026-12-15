import { useCallback, useEffect, useRef, useState } from "react";

let generation = 0;

export function currentSessionGeneration(): number {
  return generation;
}

export function invalidateSessionReads(): number {
  return ++generation;
}

/** Each reader belongs to the signed-in tree that mounted it. Even before
 * React runs cleanup, an account change invalidates all outstanding callbacks. */
export function useSessionRequest(scope?: unknown) {
  const [session] = useState(currentSessionGeneration);
  const sequence = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      sequence.current++;
    };
  }, [scope]);
  return useCallback(() => {
    const request = ++sequence.current;
    return () => mounted.current && session === generation && sequence.current === request;
  }, [session]);
}
