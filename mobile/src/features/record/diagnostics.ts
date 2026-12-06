/**
 * What the recording engine did, in plain words, for the "GPS details" sheet:
 * a phone test in a release build shows the last steps (no console needed).
 * In development every step also goes to the log as `[rec] …`.
 */
export interface RecEvent {
  at: number;
  text: string;
  /** Something went wrong or needed a fallback. */
  warn?: boolean;
}

const MAX = 14;
const events: RecEvent[] = [];
const listeners = new Set<() => void>();

export function recEvent(text: string, warn = false) {
  events.unshift({ at: Date.now(), text, warn });
  if (events.length > MAX) events.length = MAX;
  if (__DEV__) console.log('[rec]', text);
  listeners.forEach((l) => l());
}

/** Development-only detail that isn't worth a line in the sheet. */
export function recLog(...parts: unknown[]) {
  if (__DEV__) console.log('[rec]', ...parts);
}

/** Newest first. */
export function recentEvents(): RecEvent[] {
  return events.slice();
}

export function onRecEvent(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === 'string') return e;
  try {
    return JSON.stringify(e);
  } catch {
    return 'unknown error';
  }
}
