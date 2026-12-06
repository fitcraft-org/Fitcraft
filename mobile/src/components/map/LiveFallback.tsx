import { useMemo, useState } from 'react';
import { View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

import type { LngLat, MapPadding } from './mapHtml';

const INK = { here: '#8DBBFF', light: '#EEF3F9', canvas: '#141519', grid: 'rgba(255,255,255,0.045)', meta: '#8B97A8' };
const M_PER_DEG_LAT = 110_540;
const M_PER_DEG_LNG = 111_320;
/** Grid steps to choose from (metres): the first that leaves at least 56 points between lines. */
const STEPS = [25, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000];

function pads(p: MapPadding | undefined) {
  if (p == null) return { top: 0, right: 0, bottom: 0, left: 0 };
  return typeof p === 'number' ? { top: p, right: p, bottom: p, left: p } : p;
}

function scaleLabel(m: number) {
  return m >= 1000 ? `${m / 1000} km` : `${m} m`;
}

/**
 * When the street map can't load (no WebGL, no connection, a blocked CDN), this
 * still shows what matters while recording: your position with its accuracy,
 * the route so far, a route you're following and a scale, drawn on a quiet
 * metre grid. It frames everything inside the clear area (`padding`), never
 * smaller than about 400 m across.
 */
export function LiveFallback({
  coords,
  here,
  hereAccuracyM,
  guide,
  color = TONE.move.ink,
  padding,
  note,
  emptyText,
  accessibilityLabel,
  style,
}: {
  coords: readonly LngLat[];
  here?: LngLat | null;
  hereAccuracyM?: number | null;
  guide?: readonly LngLat[] | null;
  color?: string;
  padding?: MapPadding;
  /** Why there are no streets, in a small line at the top of the clear area. */
  note?: string | null;
  /** Shown when there is nothing to draw yet. */
  emptyText?: string | null;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const P = pads(padding);
  const all = useMemo(() => [...coords, ...(guide ?? []), ...(here ? [here] : [])], [coords, guide, here]);

  const drawing = useMemo(() => {
    const { w, h } = size;
    if (!w || !h || !all.length) return null;
    const lat0 = all.reduce((s, p) => s + p[1], 0) / all.length;
    const kx = Math.cos((lat0 * Math.PI) / 180) * M_PER_DEG_LNG;
    const xy = (p: LngLat) => ({ x: p[0] * kx, y: -p[1] * M_PER_DEG_LAT });
    const pts = all.map(xy);
    let minX = Math.min(...pts.map((p) => p.x));
    let maxX = Math.max(...pts.map((p) => p.x));
    let minY = Math.min(...pts.map((p) => p.y));
    let maxY = Math.max(...pts.map((p) => p.y));
    // Never closer than ~400 m across, so one dot isn't drawn as if from a metre away.
    const minSpan = 400;
    if (maxX - minX < minSpan) {
      const c = (maxX + minX) / 2;
      minX = c - minSpan / 2;
      maxX = c + minSpan / 2;
    }
    if (maxY - minY < minSpan) {
      const c = (maxY + minY) / 2;
      minY = c - minSpan / 2;
      maxY = c + minSpan / 2;
    }
    const inner = { w: Math.max(40, w - P.left - P.right - 48), h: Math.max(40, h - P.top - P.bottom - 48) };
    const k = Math.min(inner.w / (maxX - minX), inner.h / (maxY - minY));
    const cx = P.left + (w - P.left - P.right) / 2;
    const cy = P.top + (h - P.top - P.bottom) / 2;
    const mx = (minX + maxX) / 2;
    const my = (minY + maxY) / 2;
    const toPx = (p: LngLat) => {
      const q = xy(p);
      return { x: cx + (q.x - mx) * k, y: cy + (q.y - my) * k };
    };
    const path = (line: readonly LngLat[]) =>
      line
        .map(toPx)
        .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
        .join(' ');
    const step = STEPS.find((s) => s * k >= 56) ?? STEPS[STEPS.length - 1]!;
    const grid: { x1: number; y1: number; x2: number; y2: number }[] = [];
    const gx0 = Math.floor((mx - cx / k) / step) * step;
    for (let gx = gx0; (gx - mx) * k + cx <= w; gx += step) {
      const x = cx + (gx - mx) * k;
      grid.push({ x1: x, y1: 0, x2: x, y2: h });
    }
    const gy0 = Math.floor((my - cy / k) / step) * step;
    for (let gy = gy0; (gy - my) * k + cy <= h; gy += step) {
      const y = cy + (gy - my) * k;
      grid.push({ x1: 0, y1: y, x2: w, y2: y });
    }
    return {
      route: coords.length > 1 ? path(coords) : null,
      start: coords.length ? toPx(coords[0]!) : null,
      guide: guide && guide.length > 1 ? path(guide) : null,
      here: here ? toPx(here) : null,
      accPx: hereAccuracyM != null ? Math.min(Math.max(w, h), hereAccuracyM * k) : 0,
      grid,
      scale: { m: step, px: step * k },
    };
  }, [size, all, coords, guide, here, hereAccuracyM, P.left, P.right, P.top, P.bottom]);

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel ?? 'Your route drawn without the street map'}
      onLayout={(e: LayoutChangeEvent) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={[{ flex: 1, backgroundColor: INK.canvas, overflow: 'hidden' }, style]}
    >
      {drawing ? (
        <Svg width={size.w} height={size.h}>
          {drawing.grid.map((g, i) => (
            <Line key={i} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} stroke={INK.grid} strokeWidth={1} />
          ))}
          {drawing.guide ? <Path d={drawing.guide} stroke={INK.light} strokeOpacity={0.45} strokeWidth={4} strokeDasharray="6 7" fill="none" strokeLinejoin="round" /> : null}
          {drawing.route ? <Path d={drawing.route} stroke={color} strokeWidth={4.5} fill="none" strokeLinejoin="round" strokeLinecap="round" /> : null}
          {drawing.start ? <Circle cx={drawing.start.x} cy={drawing.start.y} r={6} fill={INK.light} stroke={INK.canvas} strokeWidth={3} /> : null}
          {drawing.here ? (
            <>
              {drawing.accPx > 10 ? <Circle cx={drawing.here.x} cy={drawing.here.y} r={drawing.accPx} fill={INK.here} fillOpacity={0.1} stroke={INK.here} strokeOpacity={0.3} /> : null}
              <Circle cx={drawing.here.x} cy={drawing.here.y} r={16} fill={INK.here} fillOpacity={0.22} />
              <Circle cx={drawing.here.x} cy={drawing.here.y} r={7} fill={INK.light} stroke={INK.here} strokeWidth={3.5} />
            </>
          ) : null}
        </Svg>
      ) : null}
      {drawing ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: P.left + 16, bottom: P.bottom + 14, gap: 4 }}>
          <View style={{ width: drawing.scale.px, height: 6, borderLeftWidth: 1.5, borderRightWidth: 1.5, borderBottomWidth: 1.5, borderColor: INK.meta }} />
          <Text style={{ fontSize: 12, lineHeight: 16, fontFamily: t.font.family.medium, color: INK.meta }}>{scaleLabel(drawing.scale.m)}</Text>
        </View>
      ) : emptyText ? (
        <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: P.top, bottom: P.bottom, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 }}>
          <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.meta, textAlign: 'center' }}>{emptyText}</Text>
        </View>
      ) : null}
      {note ? (
        <View pointerEvents="none" style={{ position: 'absolute', top: P.top + 12, left: P.left + 16, right: P.right + 16, alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: 'rgba(20,21,25,0.86)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' }}>
            <Icon name="info" size={14} color={INK.meta} />
            <Text style={{ flexShrink: 1, fontSize: 13, lineHeight: 18, fontFamily: t.font.family.regular, color: '#C8D3E0' }}>{note}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}
