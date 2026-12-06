import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { cancelAnimation, Easing, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

/**
 * True when the system asks for reduced motion. Same source and live updates
 * as `useReduceMotion` in `features/explore/prefs.ts`, but it starts from
 * Reanimated's synchronous reading, so an icon never starts moving for a frame
 * before the setting has loaded.
 */
export function useMotionOff(): boolean {
  const atLaunch = useReducedMotion();
  const [off, setOff] = useState(atLaunch);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (alive) setOff(v);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setOff);
    return () => {
      alive = false;
      sub?.remove();
    };
  }, []);
  return off;
}

export type PlayKey = string | number | boolean | null;

/**
 * Runs a one-shot: on mount when `playOnMount`, then each time `playKey`
 * changes. `stop` (cancel and jump to the final frame) runs on unmount.
 */
export function useOneShot(playKey: PlayKey | undefined, playOnMount: boolean, play: () => void, stop: () => void) {
  const latest = useRef({ play, stop });
  useEffect(() => {
    latest.current = { play, stop };
  });
  const mounted = useRef(false);
  useEffect(() => {
    if (mounted.current || playOnMount) latest.current.play();
    mounted.current = true;
  }, [playKey, playOnMount]);
  useEffect(
    () => () => {
      // Reset, so a remount (React's strict mode does one) counts as a first show again.
      mounted.current = false;
      latest.current.stop();
    },
    [],
  );
}

/**
 * Runs a live loop: `start` when `active` turns true, `stop` (ease back to
 * rest) when it turns false, `kill` (cancel everything) on unmount.
 */
export function useLoop(active: boolean, start: () => void, stop: () => void, kill: () => void) {
  const latest = useRef({ start, stop, kill });
  useEffect(() => {
    latest.current = { start, stop, kill };
  });
  useEffect(() => {
    if (active) latest.current.start();
    else latest.current.stop();
  }, [active]);
  useEffect(() => () => latest.current.kill(), []);
}

/**
 * A repeating clock for live presets. `t` counts loops (its fractional part is
 * the phase, 0–1); `on` is an envelope that fades the motion in when `active`
 * turns on and out when it turns off, so a loop never stops mid-pose.
 */
export function useLoopClock(active: boolean, period: number, fade = { in: 240, out: 280 }) {
  const t = useSharedValue(0);
  const on = useSharedValue(0);
  useLoop(
    active,
    () => {
      cancelAnimation(t);
      const from = t.get() % 1;
      t.set(from);
      t.set(withRepeat(withTiming(from + 1, { duration: period, easing: Easing.linear }), -1, false));
      on.set(withTiming(1, { duration: fade.in, easing: Easing.out(Easing.quad) }));
    },
    () => {
      // Already at rest (first mount, or stopped twice): nothing to fade.
      if (on.get() === 0) {
        cancelAnimation(t);
        return;
      }
      on.set(
        withTiming(0, { duration: fade.out, easing: Easing.inOut(Easing.quad) }, (finished) => {
          'worklet';
          if (finished) cancelAnimation(t);
        }),
      );
    },
    () => {
      cancelAnimation(t);
      cancelAnimation(on);
    },
  );
  return { t, on };
}
