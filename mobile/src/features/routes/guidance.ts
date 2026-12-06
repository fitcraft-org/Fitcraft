import * as Haptics from 'expo-haptics';

import { cumulative, project, type LngLat } from '@/components/map/geo';

export interface Guidance {
  /** Metres left to the end of the route, from where you are on it. */
  remainingM: number;
  /** Metres from the route line. */
  offM: number;
  /** More than about 50 m away (with a margin for weak GPS). */
  off: boolean;
  totalM: number;
}

/**
 * Following a planned route while recording: where you are on it, what's left,
 * and whether you've strayed. It remembers how far along you were, so a loop or
 * an out-and-back doesn't jump to the other side of the line.
 */
export function makeGuide(coords: readonly LngLat[]) {
  const cum = cumulative(coords);
  const total = cum[cum.length - 1] ?? 0;
  let near: number | null = null;
  let off = false;
  let lastBuzz = 0;
  return {
    totalM: total,
    /** Where a new fix puts you; `buzz` is true the moment you go off the route (at most every 30 s). */
    update(p: LngLat, accuracyM: number | null, now: number): { guidance: Guidance; buzz: boolean } | null {
      const at = project(coords, cum, p, near);
      if (!at) return null;
      near = at.alongM;
      // Weak GPS widens the corridor, so a wobbly fix doesn't buzz you.
      const slack = Math.min(40, Math.max(0, (accuracyM ?? 10) - 10));
      const was = off;
      if (!off && at.offM > 50 + slack) off = true;
      else if (off && at.offM < 30 + slack) off = false;
      const buzz = off && !was && (accuracyM == null || accuracyM < 40) && now - lastBuzz > 30_000;
      if (buzz) lastBuzz = now;
      return { guidance: { remainingM: Math.max(0, total - at.alongM), offM: at.offM, off, totalM: total }, buzz };
    },
  };
}

/** A gentle double tap: you've left the route. */
export function offRouteHaptic() {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
  setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined), 170);
}
