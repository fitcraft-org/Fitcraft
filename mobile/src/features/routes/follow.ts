import { useSyncExternalStore } from 'react';

import Storage from '@/lib/kv';

/**
 * The route you chose to follow on your next recording, kept on this phone so
 * it survives the app being closed mid-run. Cleared when the recording is saved
 * or when you stop following it.
 */
export interface FollowedRoute {
  /** The saved route, or null for one planned and not saved. */
  id: string | null;
  name: string;
  polyline: string;
  distanceM: number;
}

const KEY = 'fitcraft.followRoute';

function read(): FollowedRoute | null {
  try {
    const raw = Storage.getItemSync(KEY);
    const v = raw ? (JSON.parse(raw) as FollowedRoute) : null;
    return v && typeof v.polyline === 'string' && v.polyline ? v : null;
  } catch {
    return null;
  }
}

let current = read();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function followRoute(route: FollowedRoute | null) {
  current = route;
  try {
    if (route) Storage.setItemSync(KEY, JSON.stringify(route));
    else Storage.removeItemSync(KEY);
  } catch {
    // Not saved; it still holds until the app closes.
  }
  listeners.forEach((l) => l());
}

export function useFollowedRoute(): FollowedRoute | null {
  return useSyncExternalStore(subscribe, () => current, () => current);
}
