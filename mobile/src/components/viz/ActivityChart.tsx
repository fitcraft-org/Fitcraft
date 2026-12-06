import type { ActivityStreams, Units } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Defs, Line, LinearGradient, Path, Stop, Circle } from 'react-native-svg';

import { ACCENT } from '@/components/frost/Matte';
import { PressableScale, Text } from '@/components/ui';
import { formatDistance, formatDuration, formatPace, formatSpeed } from '@/lib/format';
import { useTheme } from '@/theme';

type MetricKey = 'pace' | 'speed' | 'alt' | 'hr';

interface Metric {
  key: MetricKey;
  label: string;
  values: (number | null)[];
  /** Draw higher values lower down (unused for speed-based series: faster always rises). */
  invert?: boolean;
  format: (v: number) => string;
}

const H = 150;
/** One series shows at a time, always in the one accent. */
const ink = ACCENT.ink;

/**
 * Pace (or speed), elevation and heart rate along the activity. Drag across
 * the chart to read a point; `onScrub` reports how far along it is (0–1) so the
 * route map can follow.
 */
export function ActivityChart({ streams, units, speedSport, onScrub }: { streams: ActivityStreams; units: Units; speedSport: boolean; onScrub: (at: number | null) => void }) {
  const t = useTheme();
  const [w, setW] = useState(0);
  const [i, setI] = useState<number | null>(null);

  const metrics = useMemo<Metric[]>(() => {
    const list: Metric[] = [];
    const moving = streams.speed.map((v) => (v != null && v > 0.5 ? v : null));
    if (moving.some((v) => v != null)) {
      list.push(
        speedSport
          ? { key: 'speed', label: 'Speed', values: moving, format: (v) => formatSpeed(v, units) }
          : { key: 'pace', label: 'Pace', values: moving, format: (v) => formatPace(1000 / v, units) },
      );
    }
    if (streams.alt.filter((v) => v != null).length > 10) list.push({ key: 'alt', label: 'Elevation', values: streams.alt, format: (v) => `${Math.round(v)} m` });
    if (streams.hr.filter((v) => v != null).length > 10) list.push({ key: 'hr', label: 'Heart rate', values: streams.hr, format: (v) => `${Math.round(v)} bpm` });
    return list;
  }, [streams, units, speedSport]);

  const [key, setKey] = useState<MetricKey | null>(null);
  const metric = metrics.find((m) => m.key === key) ?? metrics[0];
  const total = streams.d[streams.d.length - 1] ?? 0;

  const shape = useMemo(() => {
    if (!metric || w <= 0 || total <= 0) return null;
    const vals = metric.values.filter((v): v is number => v != null);
    // Trim the extreme 2% so one GPS blip doesn't flatten the line.
    const sorted = [...vals].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.02)] ?? 0;
    const hi = sorted[Math.ceil(sorted.length * 0.98) - 1] ?? 1;
    const span = Math.max(hi - lo, 1e-6);
    const y = (v: number) => {
      const k = Math.max(0, Math.min(1, (v - lo) / span));
      return 8 + (metric.invert ? k : 1 - k) * (H - 16);
    };
    const x = (d: number) => (d / total) * w;
    const pts: { x: number; y: number }[] = [];
    metric.values.forEach((v, idx) => {
      if (v != null) pts.push({ x: x(streams.d[idx]!), y: y(v) });
    });
    if (pts.length < 2) return null;
    const line = pts.map((p, k) => `${k === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const area = `${line} L${pts[pts.length - 1]!.x.toFixed(1)},${H} L${pts[0]!.x.toFixed(1)},${H} Z`;
    return { line, area, x, y };
  }, [metric, w, total, streams.d]);

  const pick = (px: number) => {
    if (w <= 0 || total <= 0) return;
    const target = Math.max(0, Math.min(1, px / w)) * total;
    let best = 0;
    for (let k = 1; k < streams.d.length; k++) if (Math.abs(streams.d[k]! - target) < Math.abs(streams.d[best]! - target)) best = k;
    if (best !== i) void Haptics.selectionAsync();
    setI(best);
    onScrub(total > 0 ? streams.d[best]! / total : null);
  };
  const end = () => {
    setI(null);
    onScrub(null);
  };
  const pan = Gesture.Pan()
    .activeOffsetX([-4, 4])
    .failOffsetY([-14, 14])
    .runOnJS(true)
    .onStart((e) => pick(e.x))
    .onUpdate((e) => pick(e.x))
    .onFinalize(end);
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => pick(e.x));

  if (!metric) return null;
  const v = i != null ? metric.values[i] : null;
  const cx = i != null && shape ? shape.x(streams.d[i]!) : null;

  return (
    <View style={{ gap: 12 }}>
      {metrics.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {metrics.map((m) => {
            const on = m.key === metric.key;
            return (
              <PressableScale key={m.key} accessibilityRole="tab" accessibilityState={{ selected: on }} haptic="selection" onPress={() => setKey(m.key)} style={[styles.chip, { backgroundColor: on ? t.colors.inverse : t.colors.surface, borderColor: on ? t.colors.inverse : t.colors.hairline }]}>
                <Text variant="smallStrong" style={{ color: on ? t.colors.onInverse : t.colors.textMuted }}>
                  {m.label}
                </Text>
              </PressableScale>
            );
          })}
        </ScrollView>
      ) : null}
      <View style={styles.readout}>
        <Text variant="metric" style={{ fontSize: 26, lineHeight: 30 }}>
          {v != null ? metric.format(v) : metric.label}
        </Text>
        <Text variant="caption" tone="subtle">
          {i != null ? `${formatDistance(streams.d[i]!, units)} · ${formatDuration(streams.t[i]!)}` : 'Drag across the chart to read any point'}
        </Text>
      </View>
      <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`${metric.label} along the activity. Drag to read values.`}
          onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
          style={{ height: H }}
        >
          {shape ? (
            <Svg width={w} height={H}>
              <Defs>
                <LinearGradient id={`fill-${metric.key}`} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={ink} stopOpacity={0.35} />
                  <Stop offset="1" stopColor={ink} stopOpacity={0} />
                </LinearGradient>
              </Defs>
              <Path d={shape.area} fill={`url(#fill-${metric.key})`} />
              <Path d={shape.line} stroke={ink} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
              {cx != null && v != null ? (
                <>
                  <Line x1={cx} y1={0} x2={cx} y2={H} stroke={t.colors.text} strokeOpacity={0.5} strokeWidth={1} />
                  <Circle cx={cx} cy={shape.y(v)} r={6} fill="#FFFFFF" stroke={ink} strokeWidth={3} />
                </>
              ) : null}
            </Svg>
          ) : null}
        </View>
      </GestureDetector>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text variant="caption" tone="subtle">
          0
        </Text>
        <Text variant="caption" tone="subtle">
          {formatDistance(total, units)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 14, borderRadius: 17, borderWidth: StyleSheet.hairlineWidth },
  readout: { gap: 2 },
});
