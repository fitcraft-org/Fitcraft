import { REEL_MAX_SECONDS } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import type { VideoThumbnail } from 'expo-video';
import { useEffect, useState } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { ACCENT } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Skeleton, Text } from '@/components/ui';
import { reelLength, trimLabel, trimLine } from '@/features/reels/format';
import { canMakePosters, videoFrames } from '@/lib/media';

/** Width of each handle; it sits just outside the kept part, with a 44-pt touch area. */
const HANDLE = 16;
const HEIGHT = 60;
const MIN_KEEP = 1;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round1 = (v: number) => Math.round(v * 10) / 10;

/** Where a trim of a video starts: the whole video when it fits, else its first minute. */
export function initialTrim(duration: number): { start: number; end: number } {
  return { start: 0, end: round1(Math.min(Math.max(duration, MIN_KEEP), REEL_MAX_SECONDS)) };
}

/**
 * The soft trim: frames across the whole video with the kept part outlined
 * between two handles. Drag a handle to move one end, or the kept part itself
 * to slide it; it keeps 1 to 60 seconds. `onScrub` reports the moment under
 * your finger (for the live preview) and `onChange` the result when you let
 * go. The web preview can't read frames, so the bar is plain there; trimming
 * still works.
 */
export function Trimmer({
  uri,
  duration,
  start,
  end,
  width,
  onChange,
  onScrub,
}: {
  uri: string;
  duration: number;
  start: number;
  end: number;
  width: number;
  onChange: (start: number, end: number) => void;
  onScrub?: (seconds: number) => void;
}) {
  const track = Math.max(1, width - HANDLE * 2);
  const total = Math.max(MIN_KEEP, duration);
  const perPx = total / track;
  const maxKeep = Math.min(REEL_MAX_SECONDS, total);

  // While dragging, the bar follows your finger here; the parent hears about it when you let go.
  const [live, setLive] = useState({ start, end });
  const [from, setFrom] = useState({ start, end });
  if (from.start !== start || from.end !== end) {
    setFrom({ start, end });
    setLive({ start, end });
  }
  // The drag's starting point, where the bar is now, and the last moment sent to the preview.
  // Shared values, read only in the gesture callbacks.
  const origin = useSharedValue({ start, end });
  const latest = useSharedValue({ start, end });
  const lastScrub = useSharedValue(-1);

  const count = Math.max(6, Math.min(10, Math.round(track / 42)));
  const [frames, setFrames] = useState<{ key: string; list: VideoThumbnail[] } | null>(null);
  const framesKey = `${uri}|${Math.round(total * 10)}|${count}`;
  useEffect(() => {
    if (!canMakePosters) return;
    let alive = true;
    const times = Array.from({ length: count }, (_, i) => round1(((i + 0.5) / count) * total));
    void videoFrames(uri, times, 120).then((list) => alive && setFrames({ key: framesKey, list }));
    return () => {
      alive = false;
    };
  }, [uri, total, count, framesKey]);
  const list = frames?.key === framesKey ? frames.list : null;

  /** Seek the preview while dragging, but only after the moment moved a quarter of a second. */
  const scrub = (t: number) => {
    if (!onScrub || Math.abs(t - lastScrub.get()) < 0.25) return;
    lastScrub.set(t);
    onScrub(t);
  };
  const begin = () => {
    origin.set({ start: live.start, end: live.end });
    latest.set({ start: live.start, end: live.end });
    lastScrub.set(-1);
    void Haptics.selectionAsync().catch(() => undefined);
  };
  const show = (s: number, e: number) => {
    latest.set({ start: s, end: e });
    setLive({ start: s, end: e });
  };
  const commit = () => {
    const l = latest.get();
    const s = round1(l.start);
    const e = Math.min(total, round1(Math.max(l.end, s + MIN_KEEP)));
    onChange(s, e);
  };

  /** Move one end; the other follows when the kept part would pass 60 seconds. */
  const moveStart = (dx: number) => {
    const o = origin.get();
    const s = clamp(o.start + dx * perPx, 0, o.end - MIN_KEEP);
    const e = o.end - s > maxKeep ? s + maxKeep : o.end;
    show(s, e);
    scrub(s);
  };
  const moveEnd = (dx: number) => {
    const o = origin.get();
    const e = clamp(o.end + dx * perPx, o.start + MIN_KEEP, total);
    const s = e - o.start > maxKeep ? e - maxKeep : o.start;
    show(s, e);
    scrub(Math.max(s, e - 1));
  };
  const slide = (dx: number) => {
    const o = origin.get();
    const len = o.end - o.start;
    const s = clamp(o.start + dx * perPx, 0, total - len);
    show(s, s + len);
    scrub(s);
  };

  const pan = (move: (dx: number) => void) =>
    Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-4, 4])
      .failOffsetY([-18, 18])
      .hitSlop({ horizontal: 14, vertical: 8 })
      .onBegin(begin)
      .onUpdate((e) => move(e.translationX))
      .onEnd(commit);

  // Screen readers: each handle is adjustable a second at a time.
  const nudge = (which: 'start' | 'end') => (e: AccessibilityActionEvent) => {
    const step = e.nativeEvent.actionName === 'increment' ? 1 : e.nativeEvent.actionName === 'decrement' ? -1 : 0;
    if (!step) return;
    if (which === 'start') {
      const s = clamp(start + step, Math.max(0, end - maxKeep), end - MIN_KEEP);
      onChange(round1(s), end);
    } else {
      const e2 = clamp(end + step, start + MIN_KEEP, Math.min(total, start + maxKeep));
      onChange(start, round1(e2));
    }
  };

  const x0 = HANDLE + live.start / perPx;
  const x1 = HANDLE + live.end / perPx;
  const frameW = track / count;

  return (
    <View style={{ gap: 12 }}>
      <View accessible accessibilityLabel={`Trim. ${trimLabel(live.start, live.end)}`} accessibilityLiveRegion="polite">
        <SectionLabel title="Trim" right={trimLine(live.start, live.end)} style={{ marginHorizontal: 2 }} />
      </View>
      <View style={{ width, height: HEIGHT }} accessible={false}>
        {/* The whole video as a strip of frames. */}
        <View style={[styles.strip, { left: HANDLE, width: track }]}>
          {list && list.length
            ? list.map((f, i) => <Image key={i} source={f} style={{ width: frameW, height: HEIGHT }} contentFit="cover" accessible={false} />)
            : canMakePosters && !list
              ? <Skeleton width={track} height={HEIGHT} radius={12} />
              : null}
        </View>
        {/* Dimmed outside the kept part. */}
        <View pointerEvents="none" style={[styles.dim, { left: HANDLE, width: Math.max(0, x0 - HANDLE), borderTopLeftRadius: 12, borderBottomLeftRadius: 12 }]} />
        <View pointerEvents="none" style={[styles.dim, { left: x1, width: Math.max(0, HANDLE + track - x1), borderTopRightRadius: 12, borderBottomRightRadius: 12 }]} />

        {/* The kept part: drag it to slide. */}
        <GestureDetector gesture={pan(slide)}>
          <View style={[styles.window, { left: x0, width: Math.max(2, x1 - x0) }]} accessible={false} />
        </GestureDetector>

        <GestureDetector gesture={pan(moveStart)}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="Start of the part you keep"
            accessibilityValue={{ text: reelLength(start) }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={nudge('start')}
            style={[styles.handle, styles.handleLeft, { left: x0 - HANDLE }]}
          >
            <View style={styles.grip} />
          </View>
        </GestureDetector>
        <GestureDetector gesture={pan(moveEnd)}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel="End of the part you keep"
            accessibilityValue={{ text: reelLength(end) }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={nudge('end')}
            style={[styles.handle, styles.handleRight, { left: x1 }]}
          >
            <View style={styles.grip} />
          </View>
        </GestureDetector>
      </View>
      <Text style={{ marginHorizontal: 2, fontFamily: font.family.regular, fontSize: 14, lineHeight: 20, color: INK.muted }}>
        {total > REEL_MAX_SECONDS + 0.5
          ? `Your video is ${reelLength(total)}. Reels keep up to 60 seconds: drag the handles or slide the outlined part.`
          : 'Drag the handles to cut the start or the end. Reels keep 1 to 60 seconds.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { position: 'absolute', top: 0, height: HEIGHT, flexDirection: 'row', borderRadius: 12, overflow: 'hidden', backgroundColor: '#1C1E23' },
  dim: { position: 'absolute', top: 0, height: HEIGHT, backgroundColor: 'rgba(8,9,12,0.7)' },
  window: { position: 'absolute', top: 0, height: HEIGHT, borderTopWidth: 2, borderBottomWidth: 2, borderColor: ACCENT.ink },
  handle: { position: 'absolute', top: 0, width: HANDLE, height: HEIGHT, alignItems: 'center', justifyContent: 'center', backgroundColor: ACCENT.ink },
  handleLeft: { borderTopLeftRadius: 10, borderBottomLeftRadius: 10 },
  handleRight: { borderTopRightRadius: 10, borderBottomRightRadius: 10 },
  grip: { width: 3, height: 20, borderRadius: 2, backgroundColor: 'rgba(10,11,14,0.55)' },
});
