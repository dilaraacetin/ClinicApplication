import { useEffect, useState } from 'react';

/**
 * Delays a fast-changing value — the patient search hits the server, so it
 * waits for the user to stop typing rather than firing on every keystroke.
 */
export function useDebounced<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}
