import type { DetailLevel } from '@fitcraft/shared';
import { useEffect, useSyncExternalStore } from 'react';
import { PixelRatio } from 'react-native';

import { api } from '@/lib/api';
import Storage from '@/lib/kv';

/**
 * How much the profile and Progress show at once. Simple: plain sentences,
 * bigger type, one idea per card. Detailed: every chart and card.
 * Saved on this phone and on the account, so it follows you to a new phone.
 */
export type { DetailLevel };

const KEY = 'fitcraft.detailLevel';
const ASKED = 'fitcraft.detailAsked';
const PEEKS = 'fitcraft.detailPeeks';

const listeners = new Set<() => void>();
function read(): DetailLevel {
  try {
    const v = Storage.getItemSync(KEY);
    return v === 'detailed' ? 'detailed' : 'simple';
  } catch {
    return 'simple';
  }
}
let current: DetailLevel = read();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function store(level: DetailLevel) {
  current = level;
  try {
    Storage.setItemSync(KEY, level);
    Storage.setItemSync(ASKED, '1');
  } catch {
    // Not saved; the choice still holds until the app closes.
  }
  listeners.forEach((l) => l());
}

/** Sets the level here and on the account. */
export function setDetailLevel(level: DetailLevel) {
  store(level);
  void api.patch('/me', { detailLevel: level }).catch(() => undefined);
}

/**
 * On a new phone, takes the level saved on the account before asking again.
 * Call with the signed-in member's saved level.
 */
export function useAccountDetailLevel(saved: DetailLevel | null | undefined) {
  useEffect(() => {
    if (saved && !detailChosen()) store(saved);
  }, [saved]);
}

export function useDetailLevel(): DetailLevel {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

/** Has this person chosen yet? Large system text counts as an answer for Simple. */
export function detailChosen(): boolean {
  try {
    return Storage.getItemSync(ASKED) === '1';
  } catch {
    return true;
  }
}

/** Phones set to large text start in Simple without asking. */
export function prefersLargeText() {
  return PixelRatio.getFontScale() >= 1.3;
}

/**
 * Counts "See all details" taps in Simple. On the third, the caller offers to
 * make Detailed the default. Returns true when it's time to ask.
 */
export function notePeek(): boolean {
  try {
    const n = Number(Storage.getItemSync(PEEKS) ?? '0') + 1;
    Storage.setItemSync(PEEKS, String(n));
    return n === 3;
  } catch {
    return false;
  }
}
