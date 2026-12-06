import { randomUUID } from 'expo-crypto';
import { useCallback, useRef } from 'react';

/** A fresh idempotency key (UUID v4, 36 chars — within the API's 16–64 limit). */
export function newIdempotencyKey(): string {
  return randomUUID();
}

/**
 * One key per user action. `get()` returns the same key until `reset()` is
 * called after the server confirms, so a retry after a timeout or network
 * failure replays the same write instead of creating a duplicate.
 */
export function useIdempotencyKey() {
  const ref = useRef<string | null>(null);
  const get = useCallback(() => {
    if (!ref.current) ref.current = newIdempotencyKey();
    return ref.current;
  }, []);
  const reset = useCallback(() => {
    ref.current = null;
  }, []);
  return { get, reset };
}

/** Keys scoped by an id (e.g. one per club task or food item) for screens with many independent actions. */
export function useKeyedIdempotency() {
  const ref = useRef(new Map<string, string>());
  const get = useCallback((id: string) => {
    let key = ref.current.get(id);
    if (!key) {
      key = newIdempotencyKey();
      ref.current.set(id, key);
    }
    return key;
  }, []);
  const reset = useCallback((id: string) => {
    ref.current.delete(id);
  }, []);
  return { get, reset };
}
