import type { Units } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';

import { INK } from '@/components/activity/Parts';
import { ACCENT } from '@/components/frost/Matte';
import { Skeleton, Text } from '@/components/ui';
import { formatDistance, formatElevation } from '@/lib/format';
import { useTheme } from '@/theme';

import { climbOf, lineLength, sampleAlong, type LngLat } from './geo';
import { TerrainSampler } from './TerrainSampler';


export interface ElevationData {
  /** Metres at even steps along the route (start to finish). */
  elevation: number[];
  climbM: number | null;
  /** Measured from terrain tiles here, not sent by the server. */
  fromTerrain: boolean;
}

/** Fill single gaps (a tile that didn't load) from the neighbours; null when too little is known. */
function fillGaps(v: readonly (number | null)[]): number[] | null {
  const known = v.filter((x): x is number => x != null);
  if (known.length < 2) return null;
  const out: number[] = [];
  let lastKnown = known[0]!;
  for (let i = 0; i < v.length; i++) {
    if (v[i] != null) {
      lastKnown = v[i]!;
      out.push(lastKnown);
      continue;
    }
    let j = i + 1;
    while (j < v.length && v[j] == null) j++;
    const next = j < v.length ? v[j]! : lastKnown;
    out.push(lastKnown + (next - lastKnown) / (j - i + 1));
  }
  return out;
}

/**
 * The climb along a route: the server's elevation when it sent some,
 * otherwise measured here from open terrain data. Drag across to read a point;
 * `onScrub` reports how far along it is (0–1) so the map can show it.
 */
export function ElevationProfile({
  coords,
  elevation,
  units,
  onScrub,
  onData,
  height: H = 120,
  compact = false,
}: {
  coords: readonly LngLat[];
  elevation?: readonly number[] | null;
  units: Units;
  onScrub?: (at: number | null) => void;
  /** The profile once known: for saving with a route and showing the climb. */
  onData?: (d: ElevationData | null) => void;
  height?: number;
  /** Only the chart (the screen shows the climb itself). */
  compact?: boolean;
}) {
  const t = useTheme();
  const [w, setW] = useState(0);
  const [i, setI] = useState<number | null>(null);
  const total = useMemo(() => lineLength(coords), [coords]);
  const server = elevation && elevation.length >= 2 ? elevation : null;
  // About every 50 m (400 points at most), the spacing saved routes use.
  const samples = useMemo(() => (server || coords.length < 2 ? null : sampleAlong(coords, Math.max(50, total / 400), 400).points), [server, coords, total]);
  const [measured, setMeasured] = useState<{ for: readonly LngLat[]; v: number[] | null } | null>(null);
  const terrain = samples && measured?.for === samples ? measured.v : undefined;
  const values = useMemo(() => (server ? [...server] : terrain ?? null), [server, terrain]);
  const status: 'loading' | 'ready' | 'failed' = values ? 'ready' : terrain === null || coords.length < 2 ? 'failed' : 'loading';

  const data = useMemo<ElevationData | null>(() => (values ? { elevation: values.map((v) => Math.round(v * 10) / 10), climbM: climbOf(values), fromTerrain: !server } : null), [values, server]);
  useEffect(() => {
    onData?.(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- report when the profile changes, not when the callback does
  }, [data]);

  const shape = useMemo(() => {
    if (!values || w <= 0) return null;
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const span = Math.max(hi - lo, 20);
    const base = lo - (span - (hi - lo)) / 2;
    const x = (k: number) => (k / (values.length - 1)) * w;
    const y = (v: number) => 8 + (1 - (v - base) / span) * (H - 16);
    const line = values.map((v, k) => `${k === 0 ? 'M' : 'L'}${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    return { line, area: `${line} L${w.toFixed(1)},${H} L0,${H} Z`, x, y, lo, hi };
  }, [values, w, H]);

  const pick = (px: number) => {
    if (!values || w <= 0) return;
    const k = Math.round(Math.max(0, Math.min(1, px / w)) * (values.length - 1));
    if (k !== i) void Haptics.selectionAsync().catch(() => undefined);
    setI(k);
    onScrub?.(k / (values.length - 1));
  };
  const end = () => {
    setI(null);
    onScrub?.(null);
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

  const climb = data?.climbM;
  const readout =
    i != null && values
      ? `${formatElevation(values[i]!, units)} · at ${formatDistance((i / (values.length - 1)) * total, units)}`
      : climb != null
        ? `${formatElevation(climb, units)} climb`
        : 'Elevation';

  return (
    <View style={{ gap: compact ? 6 : 12 }}>
      {samples && measured?.for !== samples ? <TerrainSampler points={samples} onResult={(v) => setMeasured({ for: samples, v: v ? fillGaps(v) : null })} /> : null}
      {compact ? null : <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
        <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.muted }}>Elevation</Text>
        {status === 'ready' ? (
          <Text accessibilityLiveRegion="polite" numberOfLines={1} style={{ flexShrink: 1, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>
            {readout}
          </Text>
        ) : null}
      </View>}
      {status === 'loading' ? (
        <Skeleton height={H} radius={16} />
      ) : status === 'failed' ? (
        <Text style={{ fontSize: compact ? 13 : 14, lineHeight: compact ? 18 : 20, fontFamily: t.font.family.regular, color: INK.meta }}>
          {compact ? "Elevation isn't available right now." : "Elevation isn't available for this route right now. It needs a connection to the terrain data."}
        </Text>
      ) : (
        <>
          <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={`Elevation profile${climb != null ? `: ${formatElevation(climb, units)} of climbing` : ''}${shape ? `, from ${formatElevation(shape.lo, units)} to ${formatElevation(shape.hi, units)}` : ''}. Drag to read a point.`}
              onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
              style={{ height: H }}
            >
              {shape ? (
                <Svg width={w} height={H}>
                  <Defs>
                    <LinearGradient id="elev-fill" x1="0" y1="0" x2="0" y2="1">
                      <Stop offset="0" stopColor={ACCENT.ink} stopOpacity={0.3} />
                      <Stop offset="1" stopColor={ACCENT.ink} stopOpacity={0} />
                    </LinearGradient>
                  </Defs>
                  <Path d={shape.area} fill="url(#elev-fill)" />
                  <Path d={shape.line} stroke={ACCENT.ink} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
                  {i != null && values ? (
                    <>
                      <Line x1={shape.x(i)} y1={0} x2={shape.x(i)} y2={H} stroke="#EEF3F9" strokeOpacity={0.45} strokeWidth={1} />
                      <Circle cx={shape.x(i)} cy={shape.y(values[i]!)} r={6} fill="#FFFFFF" stroke={ACCENT.ink} strokeWidth={3} />
                    </>
                  ) : null}
                </Svg>
              ) : null}
            </View>
          </GestureDetector>
          {compact ? null : (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 12 }}>
              <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.regular, color: INK.meta }}>
                {shape ? `${formatElevation(shape.lo, units)} to ${formatElevation(shape.hi, units)}` : ''}
              </Text>
              <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.regular, color: INK.meta }}>
                {data?.fromTerrain ? `From terrain data · ${formatDistance(total, units)}` : formatDistance(total, units)}
              </Text>
            </View>
          )}
        </>
      )}
    </View>
  );
}
