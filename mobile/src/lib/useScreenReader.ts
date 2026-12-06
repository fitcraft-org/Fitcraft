import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Whether VoiceOver or TalkBack is running, kept up to date while the screen
 * is open. Always false on the web: react-native-web answers "on" for every
 * visitor, so it can't tell, and the web keeps its own aria-live text instead.
 */
export function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let alive = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((v) => {
        if (alive) setOn(v);
      })
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (v: boolean) => setOn(v));
    return () => {
      alive = false;
      sub?.remove();
    };
  }, []);
  return on;
}

/**
 * Says something through the screen reader (nothing happens when none is on).
 * On iOS it waits for VoiceOver to finish what it is saying, so a button's own
 * name doesn't cut it off. The web has no announcer: pass the same text to an
 * aria-live region there.
 */
export function announce(message: string) {
  if (!message || Platform.OS === 'web') return;
  try {
    if (typeof AccessibilityInfo.announceForAccessibilityWithOptions === 'function') AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
    else AccessibilityInfo.announceForAccessibility(message);
  } catch {
    // An announcement is never worth a crash.
  }
}
