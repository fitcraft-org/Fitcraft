import { useEffect, useState } from 'react';

/**
 * The current time as state, refreshed every `intervalMs` (or never when 0).
 * Keeps render pure: components read `now` instead of calling `Date.now()`.
 */
export function useNow(intervalMs = 0): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!intervalMs) return;
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
