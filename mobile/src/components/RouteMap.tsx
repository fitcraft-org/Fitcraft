import { decodePolyline } from '@fitcraft/geo';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { useTheme } from '@/theme';

import { ACCENT, TONE } from './frost/Matte';
import { Text } from './ui/Text';

const AnimatedPath = Animated.createAnimatedComponent(Path);

interface LatLng {
  lat: number;
  lng: number;
}

/**
 * The route-map interface. `SvgRouteMap` draws the route on a quiet glass grid
 * canvas with an accent line (no map tiles yet). A tile-based implementation (e.g. Mapbox) can
 * replace it by exporting a component with the same props as `RouteMap`.
 */
export interface RouteMapProps {
  /** Encoded polyline (precision 5) — or pass raw `points`. */
  polyline?: string | null;
  points?: readonly LatLng[];
  height?: number;
  /** Show start/end markers. */
  markers?: boolean;
  /** Animate the line drawing on (default true). */
  animate?: boolean;
  /** Text read by screen readers, e.g. "Route map of Morning Run". */
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
  /** Text shown when there is no route (e.g. hidden map). Null hides the component. */
  emptyText?: string | null;
  /** 0–1 along the route: draws a position dot there (e.g. while scrubbing a chart). */
  at?: number | null;
}

const PAD = 18;

function project(points: readonly LatLng[], width: number, height: number) {
  if (points.length === 0 || width <= 0) return { d: '', start: null, end: null, length: 0, pts: [] as { x: number; y: number }[], cum: [] as number[] };
  const meanLat = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const kx = Math.cos((meanLat * Math.PI) / 180);
  const xs = points.map((p) => p.lng * kx);
  const ys = points.map((p) => -p.lat);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX, 1e-9);
  const spanY = Math.max(maxY - minY, 1e-9);
  const scale = Math.min((width - PAD * 2) / spanX, (height - PAD * 2) / spanY);
  const offX = (width - spanX * scale) / 2;
  const offY = (height - spanY * scale) / 2;
  const pts = xs.map((x, i) => ({ x: offX + (x - minX) * scale, y: offY + (ys[i]! - minY) * scale }));
  let length = 0;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) {
    length += Math.hypot(pts[i]!.x - pts[i - 1]!.x, pts[i]!.y - pts[i - 1]!.y);
    cum.push(length);
  }
  const d = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  return { d, start: pts[0] ?? null, end: pts[pts.length - 1] ?? null, length, pts, cum };
}

/** The point a fraction of the way along the projected line. */
function pointAt(pts: { x: number; y: number }[], cum: number[], f: number) {
  if (pts.length < 2) return null;
  const target = Math.max(0, Math.min(1, f)) * cum[cum.length - 1]!;
  let i = 1;
  while (i < cum.length - 1 && cum[i]! < target) i++;
  const seg = cum[i]! - cum[i - 1]! || 1;
  const k = (target - cum[i - 1]!) / seg;
  return { x: pts[i - 1]!.x + (pts[i]!.x - pts[i - 1]!.x) * k, y: pts[i - 1]!.y + (pts[i]!.y - pts[i - 1]!.y) * k };
}

export function SvgRouteMap({
  polyline,
  points,
  height = 180,
  markers = true,
  animate = true,
  accessibilityLabel,
  style,
  emptyText = 'Map not available',
  at,
}: RouteMapProps) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const [width, setWidth] = useState(0);
  const decoded = useMemo<readonly LatLng[]>(() => {
    if (points) return points;
    if (!polyline) return [];
    try {
      return decodePolyline(polyline);
    } catch {
      return [];
    }
  }, [polyline, points]);
  const { d, start, end, length, pts, cum } = useMemo(() => project(decoded, width, height), [decoded, width, height]);
  const here = at == null ? null : pointAt(pts, cum, at);

  const progress = useSharedValue(animate && !reduce ? 0 : 1);
  useEffect(() => {
    if (!animate || reduce || length === 0) {
      progress.value = 1;
      return;
    }
    progress.value = 0;
    progress.value = withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.cubic) });
  }, [animate, reduce, length, progress]);
  const drawn = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - progress.value) }));

  if (decoded.length < 2 && emptyText === null) return null;

  const grid = 'rgba(255,255,255,0.04)';
  const cell = 22;

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={decoded.length >= 2 ? (accessibilityLabel ?? 'Route map') : (emptyText ?? 'Map not available')}
      onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}
      style={[{ height, borderRadius: t.radius.lg, backgroundColor: t.colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: t.colors.hairline, overflow: 'hidden', justifyContent: 'center' }, style]}
    >
      {width > 0 ? (
        <Svg width={width} height={height} style={{ position: 'absolute' }}>
          {Array.from({ length: Math.ceil(width / cell) }, (_, i) => (
            <Line key={`v${i}`} x1={i * cell} y1={0} x2={i * cell} y2={height} stroke={grid} strokeWidth={1} />
          ))}
          {Array.from({ length: Math.ceil(height / cell) }, (_, i) => (
            <Line key={`h${i}`} x1={0} y1={i * cell} x2={width} y2={i * cell} stroke={grid} strokeWidth={1} />
          ))}
        </Svg>
      ) : null}
      {decoded.length >= 2 && width > 0 ? (
        <Svg width={width} height={height}>
          <AnimatedPath
            d={d}
            stroke={TONE.move.ink}
            strokeWidth={4}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeDasharray={`${length} ${length}`}
            animatedProps={drawn}
          />
          {markers && start ? (
            <>
              <Circle cx={start.x} cy={start.y} r={9} fill={t.colors.inverse} opacity={0.18} />
              <Circle cx={start.x} cy={start.y} r={5} fill={t.colors.inverse} stroke={t.colors.surface} strokeWidth={2} />
            </>
          ) : null}
          {markers && end ? (
            <>
              <Circle cx={end.x} cy={end.y} r={10} fill={TONE.move.ink} opacity={0.25} />
              <Circle cx={end.x} cy={end.y} r={5.5} fill={TONE.move.ink} stroke={t.colors.surface} strokeWidth={2} />
            </>
          ) : null}
          {here ? (
            <>
              <Circle cx={here.x} cy={here.y} r={14} fill={ACCENT.ink} opacity={0.3} />
              <Circle cx={here.x} cy={here.y} r={7} fill="#FFFFFF" stroke={ACCENT.ink} strokeWidth={3} />
            </>
          ) : null}
        </Svg>
      ) : decoded.length < 2 ? (
        <Text variant="small" tone="subtle" align="center">
          {emptyText}
        </Text>
      ) : null}
    </View>
  );
}

/** Swap this export to change map providers. */
export const RouteMap = SvgRouteMap;
