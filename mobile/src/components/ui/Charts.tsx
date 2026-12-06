import { useEffect, useId, useState, type ReactNode } from 'react';
import { Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, Pattern, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme';

import { Text } from './Text';

const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Point on a circle, angle in degrees where 0 is 12 o'clock, clockwise. */
function polar(cx: number, cy: number, r: number, deg: number) {
  const a = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

function arcPath(cx: number, cy: number, r: number, from: number, to: number) {
  const s = polar(cx, cy, r, from);
  const e = polar(cx, cy, r, to);
  const large = to - from > 180 ? 1 : 0;
  return `M ${s.x} ${s.y} A ${r} ${r} 0 ${large} 1 ${e.x} ${e.y}`;
}

/**
 * Thick progress arc with a striped remainder and a white end dot, sweeping in
 * on mount. `value` is 0–1. Children render in the centre.
 */
export function Gauge({
  value,
  size = 260,
  sweep = 240,
  color,
  ticks = 48,
  labels,
  children,
  accessibilityLabel,
}: {
  value: number;
  size?: number;
  sweep?: number;
  color?: string;
  ticks?: number;
  /** Small numbers drawn outside the arc at even positions, e.g. [0, 25, 50, 75, 100]. */
  labels?: number[];
  children?: ReactNode;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const stroke = 16;
  const r = size / 2 - 26;
  const cx = size / 2;
  const cy = size / 2;
  const start = -sweep / 2;
  const end = sweep / 2;
  const clamped = Math.max(0, Math.min(1, value));
  const fill = color ?? t.colors.accent;
  const length = (Math.PI * 2 * r * sweep) / 360;
  // SVG ids are document-wide on web, so each gauge needs its own.
  const fillId = `gauge-${useId().replace(/:/g, '')}`;

  const p = useSharedValue(reduce ? clamped : 0);
  useEffect(() => {
    p.value = reduce ? clamped : withDelay(150, withTiming(clamped, { duration: 1300, easing: Easing.out(Easing.cubic) }));
  }, [clamped, reduce, p]);

  const arcProps = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - p.value) }));
  const dotProps = useAnimatedProps(() => {
    const deg = start + sweep * p.value;
    const a = ((deg - 90) * Math.PI) / 180;
    return { cx: cx + r * Math.cos(a), cy: cy + r * Math.sin(a) };
  });

  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={accessibilityLabel} style={{ width: size, height: size * 0.82, alignItems: 'center' }}>
      <Svg width={size} height={size}>
        <Defs>
          <LinearGradient id={fillId} x1="0" y1="1" x2="1" y2="0">
            <Stop offset="0" stopColor={fill} stopOpacity={0.75} />
            <Stop offset="1" stopColor={fill} stopOpacity={1} />
          </LinearGradient>
          <Pattern id={`${fillId}-hatch`} patternUnits="userSpaceOnUse" width={7} height={7} patternTransform="rotate(45)">
            <Rect width={7} height={7} fill={t.colors.track} />
            <Rect width={3} height={7} fill="rgba(255,255,255,0.22)" />
          </Pattern>
        </Defs>
        {/* The remainder is striped, like an unfilled bar. */}
        <Path d={arcPath(cx, cy, r, start, end)} stroke={`url(#${fillId}-hatch)`} strokeWidth={stroke} strokeLinecap="round" fill="none" />
        <AnimatedPath
          d={arcPath(cx, cy, r, start, end)}
          stroke={`url(#${fillId})`}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${length} ${length}`}
          animatedProps={arcProps}
        />
        <AnimatedCircle r={11} fill={fill} opacity={0.22} animatedProps={dotProps} />
        <AnimatedCircle r={6} fill="#FFFFFF" animatedProps={dotProps} />
      </Svg>
      {labels?.length ? (
        <View pointerEvents="none" style={{ position: 'absolute', width: size, height: size }}>
          {labels.map((l, i) => {
            const deg = start + (sweep * i) / (labels.length - 1);
            const pt = polar(cx, cy, r + 22, deg);
            return (
              <Text key={l} variant="caption" tone="subtle" style={{ position: 'absolute', left: pt.x - 14, top: pt.y - 8, width: 28, textAlign: 'center', fontSize: 11, lineHeight: 15, fontFamily: t.font.family.meta, fontVariant: ['tabular-nums'] }}>
                {l}
              </Text>
            );
          })}
        </View>
      ) : null}
      <View pointerEvents="none" style={{ position: 'absolute', top: size * 0.26, left: 0, right: 0, alignItems: 'center' }}>
        {children}
      </View>
    </View>
  );
}

export interface BarDatum {
  label: string;
  value: number;
  /** Shown in the floating tag above the highlighted bar. */
  display?: string;
}

/**
 * Bar chart with hatched bars and one solid highlighted bar carrying a value
 * tag, as on a statement card. Bars grow in with a stagger. Tap a bar to
 * highlight it.
 */
export function HatchedBars({
  data,
  height = 170,
  highlight,
  onHighlight,
  color,
  barColor,
  tagColor,
  tagTextColor,
  textColor,
  labelColor,
  hatchColor,
  accessibilityLabel,
}: {
  data: BarDatum[];
  height?: number;
  highlight?: number;
  onHighlight?: (i: number) => void;
  color?: string;
  barColor?: string;
  tagColor?: string;
  tagTextColor?: string;
  /** Highlighted day label. */
  textColor?: string;
  /** Other day labels. */
  labelColor?: string;
  hatchColor?: string;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const [width, setWidth] = useState(0);
  const [local, setLocal] = useState<number | undefined>(undefined);
  const active = highlight ?? local ?? data.reduce((best, d, i) => (d.value > (data[best]?.value ?? -1) ? i : best), 0);
  const max = Math.max(1, ...data.map((d) => d.value));
  const gap = 10;
  const barW = width > 0 ? (width - gap * (data.length - 1)) / data.length : 0;
  const chartH = height - 26;
  const hatch = hatchColor ?? t.colors.borderStrong;

  return (
    <View accessible accessibilityLabel={accessibilityLabel} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
      {width > 0 ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: chartH, gap }}>
            {data.map((d, i) => (
              <Bar
                key={d.label + i}
                index={i}
                width={barW}
                height={Math.max(10, (d.value / max) * (chartH - 34))}
                active={i === active}
                solid={barColor ?? color ?? t.colors.inverse}
                hatch={hatch}
                tag={i === active ? (d.display ?? String(d.value)) : undefined}
                tagColor={tagColor ?? t.colors.inverse}
                tagText={tagTextColor ?? t.colors.onInverse}
                onPress={() => {
                  setLocal(i);
                  onHighlight?.(i);
                }}
              />
            ))}
          </View>
          <View style={{ flexDirection: 'row', gap, marginTop: 8 }}>
            {data.map((d, i) => (
              <Text
                key={d.label + i}
                variant="caption"
                style={{ width: barW, textAlign: 'center', color: i === active ? (textColor ?? t.colors.text) : (labelColor ?? t.colors.textSubtle), fontFamily: i === active ? t.font.family.semibold : t.font.family.medium }}
                numberOfLines={1}
              >
                {d.label}
              </Text>
            ))}
          </View>
        </>
      ) : null}
    </View>
  );
}

function Bar({
  index,
  width,
  height,
  active,
  solid,
  hatch,
  tag,
  tagColor,
  tagText,
  onPress,
}: {
  index: number;
  width: number;
  height: number;
  active: boolean;
  solid: string;
  hatch: string;
  tag?: string;
  tagColor: string;
  tagText: string;
  onPress: () => void;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const hatchId = `hatch-${useId().replace(/:/g, '')}`;
  const h = useSharedValue(reduce ? height : 0);
  useEffect(() => {
    h.value = reduce ? height : withDelay(80 + index * 60, withSpring(height, t.springs.fluid));
  }, [height, index, reduce, h, t.springs.fluid]);
  const style = useAnimatedStyle(() => ({ height: h.value }));
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: active }} onPress={onPress} style={{ width, alignItems: 'center', justifyContent: 'flex-end' }}>
      {tag ? (
        <View style={{ marginBottom: 6, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10, backgroundColor: tagColor, minWidth: width + 10, alignItems: 'center' }}>
          <Text variant="caption" style={{ color: tagText, fontFamily: t.font.family.semibold, fontSize: 11 }} numberOfLines={1}>
            {tag}
          </Text>
        </View>
      ) : null}
      <Animated.View style={[{ width, borderRadius: width / 2.4, overflow: 'hidden', backgroundColor: active ? solid : 'transparent' }, style]}>
        {!active ? (
          <Svg width="100%" height="100%">
            <Defs>
              <Pattern id={hatchId} patternUnits="userSpaceOnUse" width={7} height={7} patternTransform="rotate(45)">
                <Line x1={0} y1={0} x2={0} y2={7} stroke={hatch} strokeWidth={2.4} />
              </Pattern>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#${hatchId})`} />
          </Svg>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

/** Thin vertical bars with a cap, for compact "today at a glance" tiles. */
export function MiniBars({ values, color, muted, height = 44, style }: { values: number[]; color?: string; muted?: string; height?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const max = Math.max(1, ...values);
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'flex-end', gap: 5, height }, style]} importantForAccessibility="no-hide-descendants">
      {values.map((v, i) => (
        <MiniBar key={i} index={i} h={Math.max(4, (v / max) * height)} color={v > 0 ? (color ?? t.colors.text) : (muted ?? t.colors.borderStrong)} />
      ))}
    </View>
  );
}

function MiniBar({ h, color, index }: { h: number; color: string; index: number }) {
  const reduce = useReducedMotion();
  const v = useSharedValue(reduce ? h : 2);
  useEffect(() => {
    v.value = reduce ? h : withDelay(index * 40, withTiming(h, { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [h, index, reduce, v]);
  const style = useAnimatedStyle(() => ({ height: v.value }));
  return <Animated.View style={[{ width: 5, borderRadius: 3, backgroundColor: color }, style]} />;
}

/**
 * Smooth trend line with a soft fill beneath it and a dashed crosshair on the
 * highlighted point (the last one by default).
 */
export function Sparkline({
  values,
  width,
  height = 120,
  color,
  highlight,
  showCrosshair = true,
}: {
  values: number[];
  width: number;
  height?: number;
  color?: string;
  highlight?: number;
  showCrosshair?: boolean;
}) {
  const t = useTheme();
  const c = color ?? t.colors.accent;
  const reduce = useReducedMotion();
  const gradId = `spark-${useId().replace(/:/g, '')}`;
  const max = Math.max(1, ...values);
  const min = Math.min(0, ...values);
  const pad = 8;
  const pts = values.map((v, i) => ({
    x: values.length > 1 ? pad + (i * (width - pad * 2)) / (values.length - 1) : width / 2,
    y: pad + (1 - (v - min) / (max - min || 1)) * (height - pad * 2),
  }));
  // Catmull-Rom to cubic Bézier for a soft curve.
  let d = pts.length ? `M ${pts[0]!.x} ${pts[0]!.y}` : '';
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!;
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p3 = pts[i + 2] ?? p2;
    d += ` C ${p1.x + (p2.x - p0.x) / 6} ${p1.y + (p2.y - p0.y) / 6}, ${p2.x - (p3.x - p1.x) / 6} ${p2.y - (p3.y - p1.y) / 6}, ${p2.x} ${p2.y}`;
  }
  const area = pts.length ? `${d} L ${pts[pts.length - 1]!.x} ${height} L ${pts[0]!.x} ${height} Z` : '';
  const hi = pts[highlight ?? pts.length - 1];
  const length = width * 2.2;
  const p = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    p.value = reduce ? 1 : withTiming(1, { duration: 1400, easing: Easing.out(Easing.cubic) });
  }, [reduce, p, d]);
  const lineProps = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - p.value) }));

  return (
    <Svg width={width} height={height}>
      <Defs>
        <LinearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={c} stopOpacity={0.28} />
          <Stop offset="1" stopColor={c} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Path d={area} fill={`url(#${gradId})`} />
      <AnimatedPath d={d} stroke={c} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeDasharray={`${length} ${length}`} animatedProps={lineProps} />
      {hi && showCrosshair ? (
        <G>
          <Line x1={hi.x} y1={0} x2={hi.x} y2={height} stroke={c} strokeWidth={1} strokeDasharray="3 4" opacity={0.7} />
          <Line x1={0} y1={hi.y} x2={width} y2={hi.y} stroke={c} strokeWidth={1} strokeDasharray="3 4" opacity={0.5} />
          <Circle cx={hi.x} cy={hi.y} r={7} fill={t.colors.background} stroke={c} strokeWidth={2.4} />
        </G>
      ) : null}
    </Svg>
  );
}
