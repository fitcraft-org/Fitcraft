import * as Network from 'expo-network';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

import Storage from '@/lib/kv';

/**
 * Explore preferences, saved on this phone:
 * - `autoplay`: when reel previews move on Explore (`wifi` by default, never with Reduce Motion);
 * - `sound`: whether reels play with sound (they start muted until you turn sound on once);
 * - `moveNudge`: the calm "Ready to move?" card after about 20 minutes of reels;
 * - `beforeAfter`: show before-and-after photos in real stories (on by default; off hides them behind a tap);
 * - `section`: the Explore section you looked at last.
 */
export interface ExplorePrefs {
  autoplay: 'wifi' | 'always' | 'never';
  sound: boolean;
  moveNudge: boolean;
  beforeAfter: boolean;
  section: 'reels' | 'stories';
}

const KEY = 'fitcraft.explorePrefs';
const DEFAULTS: ExplorePrefs = { autoplay: 'wifi', sound: false, moveNudge: true, beforeAfter: true, section: 'reels' };

function read(): ExplorePrefs {
  try {
    const raw = Storage.getItemSync(KEY);
    return raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<ExplorePrefs>) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

let current = read();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function setExplorePref<K extends keyof ExplorePrefs>(key: K, value: ExplorePrefs[K]) {
  current = { ...current, [key]: value };
  try {
    Storage.setItemSync(KEY, JSON.stringify(current));
  } catch {
    // Not saved; the choice still holds until the app closes.
  }
  listeners.forEach((l) => l());
}

export function useExplorePrefs(): ExplorePrefs {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

/** True when Reduce Motion is on: nothing autoplays or advances by itself. */
export function useReduceMotion(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setOn(v)).catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setOn);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return on;
}

/** Whether reel previews may move right now: the autoplay setting, the connection and Reduce Motion. */
export function useMayAutoplay(): boolean {
  const { autoplay } = useExplorePrefs();
  const reduce = useReduceMotion();
  const net = Network.useNetworkState();
  if (reduce || autoplay === 'never') return false;
  if (autoplay === 'always') return true;
  return net.type === Network.NetworkStateType.WIFI || net.type === Network.NetworkStateType.ETHERNET;
}
