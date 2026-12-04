import { useEffect, useRef, useState } from "react";

import { accountCacheKey } from "@/features/auth/session";

export const SEARCH_DEBOUNCE_MS = 300;
export function useDebouncedValue<T>(value: T, delay = SEARCH_DEBOUNCE_MS) {
  const [effective, setEffective] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setEffective(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return effective;
}
// URL changes/back/clear replace pending input. A router echo of our own emitted
// query must not erase text typed while that navigation was still in flight.
export function useDebouncedSearch(
  value: string,
  onCommit: (value: string) => void
) {
  const [input, setInput] = useState(value);
  const sent = useRef(value),
    callback = useRef(onCommit),
    scope = accountCacheKey();
  const previousScope = useRef(scope);
  callback.current = onCommit;
  useEffect(() => {
    if (previousScope.current !== scope) {
      previousScope.current = scope;
      sent.current = value;
      setInput(value);
      return;
    }
    if (value !== sent.current) {
      sent.current = value;
      setInput(value);
      return;
    }
    const effective = input.trim();
    if (effective === value) return;
    const timer = setTimeout(() => {
      sent.current = effective;
      callback.current(effective);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [value, input, scope]);
  return [input, setInput] as const;
}
