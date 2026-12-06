/**
 * AnimatedIcon — Solar icons that move in code (Reanimated 4 on the UI thread, react-native-svg). No downloads.
 *
 *   <AnimatedIcon preset="success" color={TONE.reward.ink} />                         // plays once when shown
 *   <AnimatedIcon preset="sync" active={syncing} color={t.colors.textMuted} />        // moves only while true
 *   <AnimatedIcon preset="cheer" playKey={cheerCount} color={TONE.move.ink} />        // replays on each new key
 *
 * Rules (THEME-BRIEF "Animated icons"):
 * - Each icon plays once (a one-shot) or only while a live condition is true (a loop, `active`).
 * - At most ONE looping icon on a screen. Never in the tab bar, back/close buttons or header buttons
 *   (the header bell never animates).
 * - Colours come from the caller (theme tokens: TONE.*.ink, t.colors.*). The icon adds no colour of
 *   its own and no glow: water and shine are the same colour at 42 % inside the glyph.
 * - Reduce Motion: the icon is still and shows its final frame (the drawn tick, the filled drop).
 * - Decorative by default (hidden from screen readers, like Icon). Pass `accessibilityLabel` when the
 *   icon is the only thing that says what is happening ("Syncing", "Searching for GPS"); live presets
 *   then report `busy` while active.
 * - The three Lottie animations stay (components/Anim.tsx: celebrate, streak flame, loading pulse).
 *
 * Where each preset goes (the sweep places them; this file doesn't touch screens):
 * | preset    | glyph      | kind | colour            | use it for                                                                  |
 * |-----------|------------|------|-------------------|-----------------------------------------------------------------------------|
 * | success   | check      | once | sage (reward)     | success states: activity saved (record/save), "Your reel is live"           |
 * |           |            |      |                   | (reels/new), story sent for review (real-stories/write), settings saved      |
 * | trophy    | trophy     | once | sage (reward)     | a win or record arriving: challenge finished, new personal record on          |
 * |           |            |      |                   | activity/[id], market Winners, club checkpoint passed. Not in lists.          |
 * | token     | zap        | once | sage (reward)     | $FTC / $ProFit just earned: reward line after saving an activity, market      |
 * |           |            |      |                   | wallet after a claim (market/Tabs). Not on every balance row.                 |
 * | water     | droplet    | once | blue (water)      | logging water (Today card / track): `level` = today's water / goal; a new    |
 * |           |            |      |                   | level rises from the old one                                                  |
 * | thinking  | sparkle    | loop | lavender (calm)   | while AI works: Assistant replying, track/chat answering, "Help me shape      |
 * |           |            |      |                   | this" (real-stories Composer), TranslateRow translating                       |
 * | gps       | navigation | loop | apricot (move)    | while GPS is `searching` (record/live StateLine, record start). Use `pin`     |
 * |           |            |      |                   | for the location-permission ask if it should move at all                      |
 * | sync      | refresh    | loop | neutral (muted)   | while syncing: devices "Sync now", OutboxBanner sending, routes refresh       |
 * | stopwatch | timer      | loop | apricot (move)    | while a timer runs: record/indoor elapsed time, live workout timer            |
 * | cheer     | confetti   | once | apricot (move)    | on tap of Cheer (feed post rail, reel rail, circle cheers): playKey = a tap   |
 * |           |            |      |                   | counter; only when the member adds a cheer, not when removing it              |
 * | upload    | upload     | loop | blue (action)     | while uploading: "Posting your reel · 64%", OutboxBanner, photo uploads       |
 * | shutter   | camera     | once | neutral (text)    | on capture: MealCamera / scan shutter, reel recording start                   |
 *
 * Timings (all in presets.tsx `TIMING`):
 * - success: 420 ms draw-on (ease in-out), 1.06 lift at 360 ms, done by 640 ms.
 * - trophy: 180 ms lift (14 % of size) with 1.08 swell, spring settle (~0.6 s, bounces once); shine sweep 240–880 ms.
 * - token: shine sweep 700 ms; 1.06 swell over 160 ms, back over 260 ms.
 * - water: level rises over 1.3 s (ease out); wave of 1.1 units calms to flat by 1.6 s.
 * - thinking: 1.6 s cycle; small sparkles shrink to 58 %, fade to 55 % and turn 14° in turn; the big one breathes 10 %.
 * - gps: 1.8 s ripple, ring grows (ease out) and fades from 60 % to 0.
 * - sync: one turn per 1.1 s, linear; on stop it finishes to the next rest angle with an ease out.
 * - stopwatch: holds 880 ms, steps 30° in 120 ms (slight overshoot), 12 ticks per lap; on stop the hand returns to 12.
 * - cheer: 90 ms squash (0.86, −8°), 150 ms pop (1.16, +5°, confetti bursts), spring settle; ~0.8 s.
 * - upload: 1.4 s float cycle, arrow rises 1.6 units and back.
 * - shutter: lens closes to 20 % in 100 ms, reopens in 260 ms; body presses to 0.94.
 * Loops fade their motion in over 240 ms and out over 280 ms, so they never stop mid-pose.
 */
import { memo, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';

import type { SolarName } from '@/components/icons/solar.generated';
import { useTheme } from '@/theme';

import { getGlyph } from './glyph';
import { useMotionOff, type PlayKey } from './hooks';
import { PRESETS, type AnimatedIconPreset } from './presets';

export type { AnimatedIconPreset } from './presets';

export interface AnimatedIconProps {
  preset: AnimatedIconPreset;
  /** A Solar glyph. Defaults to the preset's own (see the table above). */
  name?: SolarName;
  /** Icon box in points (default 22, like Icon). */
  size?: number;
  /** A theme colour (TONE.*.ink, t.colors.*). Defaults to the theme's text colour. */
  color?: string;
  /** Loops (thinking, gps, sync, stopwatch, upload): moves only while true. */
  active?: boolean;
  /** One-shots (success, trophy, token, water, cheer, shutter): a new value replays it. */
  playKey?: PlayKey;
  /** One-shots: also play when first shown. Default true for success, trophy, token and water; false for cheer and shutter. */
  playOnMount?: boolean;
  /** Water: how full the drop is, 0–1 (default 1). */
  level?: number;
  /** The filled two-tone glyph (success, trophy, token, thinking, gps, sync). Presets that move parts of a glyph use its outline. */
  filled?: boolean;
  /** Read by screen readers. Without it the icon is decorative. */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * A Solar icon with one purposeful motion. See the notes at the top of this
 * file for the presets, where they belong and their timings.
 */
export const AnimatedIcon = memo(function AnimatedIcon({
  preset,
  name,
  size = 22,
  color,
  active = false,
  playKey,
  playOnMount,
  level = 1,
  filled = false,
  accessibilityLabel,
  style,
  testID,
}: AnimatedIconProps) {
  const t = useTheme();
  const off = useMotionOff();
  const spec = PRESETS[preset];
  const glyphName = name ?? spec.icon;
  const glyph = getGlyph(glyphName, filled && spec.filled ? 'fill' : 'line') ?? getGlyph(glyphName, 'line');
  const tint = color ?? t.colors.text;
  const live = spec.kind === 'loop';

  const a11y = accessibilityLabel
    ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel, accessibilityState: live ? { busy: active } : undefined }
    : { accessible: false, importantForAccessibility: 'no-hide-descendants' as const, 'aria-hidden': true };

  let body: ReactNode = null;
  if (glyph) {
    const props = {
      glyph,
      size,
      color: tint,
      active,
      playKey,
      playOnMount: playOnMount ?? spec.playOnMount,
      level: Math.min(1, Math.max(0, level)),
    };
    const Body = off ? spec.Still : spec.Body;
    // A new glyph or preset starts from rest.
    body = <Body key={`${preset}:${glyph.name}:${off ? 'still' : 'moving'}`} {...props} />;
  }

  // A name this build doesn't draw leaves an empty space, never a crash (same as Icon).
  return (
    <View {...a11y} testID={testID} style={[{ width: size, height: size, pointerEvents: 'none' }, style]}>
      {body}
    </View>
  );
});
