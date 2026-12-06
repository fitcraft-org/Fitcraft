import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, G, Path, Text as SvgText } from 'react-native-svg';

import { ACCENT } from '@/components/frost/Matte';
import { Text } from '@/components/ui';
import { clockLabel } from '@/lib/time';
import { useTheme } from '@/theme';

/** Meals in soft white, so they read apart from the accent workouts and water. */
const MEAL = 'rgba(238,243,249,0.55)';

export interface DayEvent {
  kind: 'move' | 'food' | 'water';
  /** Minute of the local day the event starts. */
  start: number;
  /** Minute it ends (workouts only). */
  end?: number;
  title: string;
  detail: string;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);

const toAngle = (minute: number) => (minute / 1440) * 2 * Math.PI - Math.PI / 2;
const point = (cx: number, r: number, minute: number) => ({ x: cx + r * Math.cos(toAngle(minute)), y: cx + r * Math.sin(toAngle(minute)) });

function arcPath(cx: number, r: number, from: number, to: number) {
  const a = point(cx, r, from);
  const b = point(cx, r, to);
  const large = to - from > 720 ? 1 : 0;
  return `M ${a.x} ${a.y} A ${r} ${r} 0 ${large} 1 ${b.x} ${b.y}`;
}

/** The event under a minute: a workout that spans it, else the closest log within 25 minutes. */
function eventAt(events: DayEvent[], minute: number): DayEvent | null {
  const inside = events.find((e) => e.end != null && minute >= e.start - 6 && minute <= e.end + 6);
  if (inside) return inside;
  let best: DayEvent | null = null;
  let gap = 26;
  for (const e of events) {
    const d = Math.abs(e.start - minute);
    if (d < gap) {
      gap = d;
      best = e;
    }
  }
  return best;
}

/**
 * A 24-hour dial of the member's day: workouts as accent arcs, meals as soft
 * white dots outside the ring, water as small accent rings on it. Press and drag around
 * the dial to replay the day; the centre shows what happened at that time.
 */
export function DayDial({ events, now, size = 280, summary }: { events: DayEvent[]; now: number; size?: number; summary: { value: string; unit: string; line: string } }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const cx = size / 2;
  const R = size / 2 - 24;
  const stroke = 16;
  const [scrub, setScrub] = useState<number | null>(null);

  // The elapsed part of the day sweeps in when the card appears.
  const sweep = useSharedValue(reduce ? now : 0);
  useEffect(() => {
    sweep.value = reduce ? now : withTiming(now, { duration: 1200, easing: Easing.out(Easing.cubic) });
  }, [now, reduce, sweep]);
  const pastProps = useAnimatedProps(() => {
    const m = Math.max(1, sweep.value);
    const a = (m / 1440) * 2 * Math.PI - Math.PI / 2;
    const x = cx + R * Math.cos(a);
    const y = cx + R * Math.sin(a);
    return { d: `M ${cx} ${cx - R} A ${R} ${R} 0 ${m > 720 ? 1 : 0} 1 ${x} ${y}` };
  });

  const moves = events.filter((e) => e.kind === 'move');
  const food = events.filter((e) => e.kind === 'food');
  const water = events.filter((e) => e.kind === 'water');
  const hit = scrub == null ? null : eventAt(events, scrub);

  const toMinute = (x: number, y: number) => {
    const a = Math.atan2(y - cx, x - cx) + Math.PI / 2;
    const norm = (a + 2 * Math.PI) % (2 * Math.PI);
    return Math.round((norm / (2 * Math.PI)) * 1440);
  };
  const update = (x: number, y: number) => setScrub(toMinute(x, y));
  // A tick each time the finger reaches a different event.
  const hitKey = hit ? `${hit.kind}:${hit.start}` : null;
  useEffect(() => {
    if (hitKey) void Haptics.selectionAsync();
  }, [hitKey]);

  const pan = Gesture.Pan()
    .activateAfterLongPress(140)
    .runOnJS(true)
    .onStart((e) => update(e.x, e.y))
    .onUpdate((e) => update(e.x, e.y))
    .onFinalize(() => setScrub(null));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => update(e.x, e.y));

  const knob = scrub == null ? null : point(cx, R, scrub);
  const nowPt = point(cx, R, now);
  const a11y = useMemo(() => {
    if (!events.length) return 'Your day: nothing logged yet.';
    return `Your day: ${events.map((e) => `${clockLabel(e.start)} ${e.title}, ${e.detail}`).join('; ')}.`;
  }, [events]);

  return (
    <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
      <View accessible accessibilityLabel={a11y} accessibilityHint="Press and drag around the dial to replay your day." style={{ width: size, height: size, alignSelf: 'center' }}>
        <Svg width={size} height={size}>
          <Circle cx={cx} cy={cx} r={R} stroke={t.colors.track} strokeWidth={stroke} fill="none" />
          <AnimatedPath animatedProps={pastProps} stroke={ACCENT.soft} strokeWidth={stroke} fill="none" strokeLinecap="round" />
          {Array.from({ length: 24 }, (_, h) => {
            const a = point(cx, R - stroke / 2 - 6, h * 60);
            const b = point(cx, R - stroke / 2 - (h % 6 === 0 ? 13 : 9), h * 60);
            return <Path key={h} d={`M ${a.x} ${a.y} L ${b.x} ${b.y}`} stroke={h % 6 === 0 ? t.colors.textSubtle : t.colors.borderStrong} strokeWidth={h % 6 === 0 ? 1.6 : 1} strokeLinecap="round" />;
          })}
          {[0, 6, 12, 18].map((h) => {
            const p = point(cx, R - stroke / 2 - 26, h * 60);
            return (
              <SvgText key={h} x={p.x} y={p.y + 4} fontSize={11} fill={t.colors.textSubtle} textAnchor="middle" fontFamily={t.font.family.medium}>
                {h === 0 ? '12a' : h === 6 ? '6a' : h === 12 ? '12p' : '6p'}
              </SvgText>
            );
          })}
          {moves.map((e, i) => (
            <Path key={`m${i}`} d={arcPath(cx, R, e.start, Math.max(e.end ?? e.start, e.start + 8))} stroke={ACCENT.ink} strokeWidth={stroke} strokeLinecap="round" fill="none" opacity={hit && hit !== e ? 0.45 : 1} />
          ))}
          {food.map((e, i) => {
            const p = point(cx, R + stroke / 2 + 9, e.start);
            return <Circle key={`f${i}`} cx={p.x} cy={p.y} r={hit === e ? 7 : 5} fill={MEAL} />;
          })}
          {water.map((e, i) => {
            const p = point(cx, R, e.start);
            return <Circle key={`w${i}`} cx={p.x} cy={p.y} r={hit === e ? 4.5 : 3} fill={t.scheme === 'dark' ? t.colors.background : '#FFFFFF'} stroke={ACCENT.ink} strokeWidth={1.5} />;
          })}
          <G>
            <Circle cx={nowPt.x} cy={nowPt.y} r={7} fill={t.colors.text} stroke={t.colors.surface} strokeWidth={3} />
          </G>
          {knob ? <Circle cx={knob.x} cy={knob.y} r={12} fill="#FFFFFF" stroke={ACCENT.ink} strokeWidth={5} /> : null}
        </Svg>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { padding: size * 0.24 }]}>
          {scrub == null ? (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
                <Text variant="hero" style={{ fontSize: 54, lineHeight: 58 }}>
                  {summary.value}
                </Text>
                <Text variant="smallStrong" tone="subtle">
                  {summary.unit}
                </Text>
              </View>
              <Text variant="caption" tone="subtle" align="center" numberOfLines={2}>
                {summary.line}
              </Text>
            </>
          ) : (
            <>
              <Text variant="caption" tone="subtle" style={{ fontVariant: ['tabular-nums'] }}>
                {clockLabel(scrub)}
              </Text>
              <Text variant="subheading" align="center" numberOfLines={2}>
                {hit ? hit.title : 'Nothing logged'}
              </Text>
              {hit ? (
                <Text variant="caption" tone="muted" align="center" numberOfLines={2} style={{ fontFamily: t.font.family.semibold }}>
                  {hit.detail}
                </Text>
              ) : null}
            </>
          )}
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', gap: 2 },
});
