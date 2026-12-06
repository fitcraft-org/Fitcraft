import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';

/** False while the app is in the background, so nothing plays (or buffers into) a hidden screen. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);
  return active;
}

/** The web preview (screenshots) shows posters and keeps every video silent. */
export const IS_WEB = Platform.OS === 'web';

/**
 * What the native player reports, in development builds and Expo Go only
 * (it shows in the Metro terminal). Silent in release builds.
 */
export function reelLog(reelId: string, ...what: unknown[]) {
  if (__DEV__) console.log('[reel]', reelId.slice(0, 8), ...what);
}

/**
 * Watching time across this app session, for the calm "Ready to move?" card
 * after about 20 minutes. It lives in memory only and starts again with the app.
 */
const watch = { seconds: 0, nudged: false };
export const MOVE_NUDGE_SECONDS = 20 * 60;

export function addWatchSeconds(s: number) {
  watch.seconds += s;
}
export function shouldNudge(): boolean {
  return !watch.nudged && watch.seconds >= MOVE_NUDGE_SECONDS;
}
export function markNudged() {
  watch.nudged = true;
}

// ---------------------------------------------------------------- soft trim

/** The part of a reel's file that plays: `startSeconds` to `endSeconds` (null: to the end). */
export interface TrimWindow {
  start: number;
  end: number | null;
}

export function trimOf(video: { startSeconds?: number | null; endSeconds?: number | null }): TrimWindow {
  const start = Math.max(0, video.startSeconds ?? 0);
  const end = video.endSeconds != null && video.endSeconds > start ? video.endSeconds : null;
  return { start, end };
}

/** Whether a trim actually cuts anything (anything under a tenth of a second is treated as none). */
export const isTrimmed = (w: TrimWindow) => w.start > 0.1 || w.end != null;

/** Seek a player to a time. expo-video seeks by assigning `currentTime` (the documented API). */
export function seekTo(player: { currentTime: number }, seconds: number) {
  try {
    player.currentTime = Math.max(0, seconds);
  } catch {
    // Not loaded yet; the next time update tries again.
  }
}

/**
 * Keeps playback inside the trim: anything before the start jumps to it, and
 * reaching the end goes back to the start (a loop). Call it from the player's
 * time updates and when it becomes ready. Returns true when it jumped back
 * from the end, which counts as watched to the end.
 */
export function keepInTrim(player: { currentTime: number }, currentTime: number, w: TrimWindow): boolean {
  if (w.end != null && currentTime >= w.end - 0.05) {
    seekTo(player, w.start);
    return true;
  }
  if (w.start > 0.1 && currentTime < w.start - 0.3) seekTo(player, w.start);
  return false;
}
