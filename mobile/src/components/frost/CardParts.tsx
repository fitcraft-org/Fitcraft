import { Image, type ImageContentPosition } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient as SvgLinearGradient, Path, Rect, Stop } from 'react-native-svg';

import { TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon, type AnimatedIconPreset } from '@/components/motion';
import { PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme';

/**
 * The anatomy of a card: small parts that every rich card is built from, so a
 * header, a number, a chart, a progress line and a footer look the same on
 * every screen. Text stays neutral; a tone only colours marks (an icon, a
 * line, a fill). Nothing here is smaller than 13 pt.
 */
const INK = { title: '#EEF3F9', body: '#C8D3E0', muted: '#A9B6C6', meta: '#8B97A8', faint: '#7D8A9C' } as const;

/** The hairline inside a card (a little stronger than the one between rows on the page). */
export const CARD_HAIRLINE = 'rgba(255,255,255,0.08)';

/** "#rrggbb" as "rgba(r,g,b,a)". */
function alpha(hex: string, a: number) {
  const n = parseInt(hex.replace('#', ''), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

// ---------------------------------------------------------------- well and chip

/** A round icon well: a soft fill in the tone, a faint rim and the glyph in the tone's ink. Neutral without a tone. */
export function CardWell({
  icon,
  tone,
  size = 40,
  motion,
  motionActive = false,
}: {
  icon: IconName;
  tone?: Tone;
  size?: number;
  /** The glyph moves once as the well appears (`trophy` for a win, `token` for $ProFit just earned), or, for a loop preset, while `motionActive`. The preset draws its own glyph. */
  motion?: AnimatedIconPreset;
  motionActive?: boolean;
}) {
  const c = tone ? TONE[tone] : null;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: c ? c.soft : 'rgba(255,255,255,0.06)',
        borderWidth: 1,
        borderColor: c ? c.wash : 'rgba(255,255,255,0.07)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.10)',
      }}
    >
      {motion ? <AnimatedIcon preset={motion} active={motionActive} size={Math.round(size * 0.46)} color={c ? c.ink : INK.body} /> : <Icon name={icon} size={Math.round(size * 0.46)} color={c ? c.ink : INK.body} />}
    </View>
  );
}

/** A small chip: an icon and words. The words stay neutral; only the icon takes the tone. */
export function CardChip({ label, icon, tone, turn, accessibilityLabel }: { label: string; icon?: IconName; tone?: Tone; /** Turns the icon by this many degrees (an arrow pointing down). */ turn?: number; accessibilityLabel?: string }) {
  const t = useTheme();
  const c = tone ? TONE[tone] : null;
  return (
    <View
      accessible
      accessibilityLabel={accessibilityLabel ?? label}
      style={{
        alignSelf: 'flex-start',
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        height: 28,
        paddingHorizontal: 10,
        borderRadius: 14,
        backgroundColor: c ? c.soft : 'rgba(255,255,255,0.06)',
        borderWidth: 1,
        borderColor: c ? c.wash : 'rgba(255,255,255,0.08)',
      }}
    >
      {icon ? (
        <View style={turn ? { transform: [{ rotate: `${turn}deg` }] } : undefined}>
          <Icon name={icon} size={13} color={c ? c.ink : INK.muted} />
        </View>
      ) : null}
      <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.medium, color: INK.title }}>
        {label}
      </Text>
    </View>
  );
}

// ---------------------------------------------------------------- header

/**
 * The top of a card: an icon well, the title, one quiet meta line and a
 * trailing slot (a chip, a chevron or a value). The meta line can lead with a
 * small icon in a tone, so a status is never told by colour alone.
 */
export function CardHeader({
  icon,
  leading,
  tone,
  title,
  meta,
  metaIcon,
  metaTone,
  metaLabel,
  trailing,
  size = 'md',
  titleLines = 1,
  header,
  iconMotion,
  style,
}: {
  icon?: IconName;
  /** The icon well's glyph moves once when the header appears (see `CardWell`'s `motion`): a win's trophy, $ProFit just earned. */
  iconMotion?: AnimatedIconPreset;
  /** Something else in place of the icon well: a face, a small picture. */
  leading?: ReactNode;
  tone?: Tone;
  title: string;
  meta?: string | null;
  metaIcon?: IconName;
  metaTone?: Tone;
  /** How a screen reader says the meta line, when the words on screen are shortened (a wallet address). */
  metaLabel?: string;
  trailing?: ReactNode;
  size?: 'md' | 'lg';
  titleLines?: number;
  /** The title is the heading of its screen section (for screen readers). */
  header?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const lg = size === 'lg';
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 }, style]}>
      {leading ?? (icon ? <CardWell icon={icon} tone={tone} size={lg ? 44 : 40} motion={iconMotion} /> : null)}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text accessibilityRole={header ? 'header' : undefined} numberOfLines={titleLines} style={{ fontSize: lg ? 20 : 16, lineHeight: lg ? 26 : 21, letterSpacing: lg ? -0.2 : 0, fontFamily: t.font.family.semibold, color: INK.title }}>
          {title}
        </Text>
        {meta ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {metaIcon ? <Icon name={metaIcon} size={14} color={metaTone ? TONE[metaTone].ink : INK.muted} /> : null}
            <Text accessibilityLabel={metaLabel} numberOfLines={1} style={{ flexShrink: 1, fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.meta, color: INK.muted }}>
              {meta}
            </Text>
          </View>
        ) : null}
      </View>
      {trailing}
    </View>
  );
}

// ---------------------------------------------------------------- stat

/** How a number moved: the arrow and the words carry it, the tone only supports them. */
export interface StatDelta {
  trend: 'up' | 'down' | 'flat';
  /** Short words on the chip: "18% more", "Same as last week". */
  label: string;
  /** The same thing in a full sentence, for screen readers. */
  spoken?: string;
  /** Defaults to sage for up and neutral otherwise. Pass a tone when down is the good direction. */
  tone?: Tone;
}

/**
 * One number that reads at a glance: the value in Sora with its unit on the
 * same baseline, a label that says what it is, and an optional chip for how it
 * moved (an arrow and words, never colour alone).
 */
export function StatBlock({
  value,
  unit,
  label,
  icon,
  tone,
  delta,
  size = 20,
  style,
  accessibilityLabel,
}: {
  value: string;
  unit?: string;
  label: string;
  /** A small glyph before the label, in `tone`. */
  icon?: IconName;
  tone?: Tone;
  delta?: StatDelta | null;
  /** The size of the number. */
  size?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const big = size >= 28;
  return (
    <View accessible accessibilityLabel={accessibilityLabel ?? `${label}: ${value}${unit ? ` ${unit}` : ''}${delta ? `, ${delta.spoken ?? delta.label}` : ''}`} style={[{ gap: 3, minWidth: 0 }, style]}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ flexShrink: 1, fontFamily: big ? t.font.family.dot : t.font.family.metric, fontSize: size, lineHeight: Math.round(size * 1.2), color: INK.title, fontVariant: ['tabular-nums'] }}>
          {value}
        </Text>
        {unit ? (
          <Text numberOfLines={1} style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>
            {unit}
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        {icon ? <Icon name={icon} size={14} color={tone ? TONE[tone].ink : INK.muted} /> : null}
        <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.meta }}>
          {label}
        </Text>
      </View>
      {delta ? (
        <View style={{ marginTop: 5 }}>
          <CardChip
            label={delta.label}
            icon={delta.trend === 'flat' ? 'minus' : 'arrowUpRight'}
            turn={delta.trend === 'down' ? 90 : undefined}
            tone={delta.tone ?? (delta.trend === 'up' ? 'reward' : undefined)}
            accessibilityLabel={delta.spoken ?? delta.label}
          />
        </View>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- charts

/** The trend of a short series in words, for a chart's accessible label: "trending up, from 12 min to 34 min, highest 41 min". */
export function describeTrend(values: number[], unit = ''): string {
  if (values.length < 2) return 'not enough days yet';
  const half = Math.max(1, Math.floor(values.length / 2));
  const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);
  const top = Math.max(...values);
  const change = (mean(values.slice(values.length - half)) - mean(values.slice(0, half))) / Math.max(1, top);
  const words = change > 0.12 ? 'trending up' : change < -0.12 ? 'trending down' : 'holding steady';
  const u = unit ? ` ${unit}` : '';
  return `${words}, from ${Math.round(values[0] ?? 0)}${u} to ${Math.round(values[values.length - 1] ?? 0)}${u}, highest ${Math.round(top)}${u}`;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** A smooth line through the points that never overshoots them (monotone cubic), so a day with zero never dips below zero. */
function smoothLine(pts: { x: number; y: number }[]): string {
  const n = pts.length;
  if (n < 2) return '';
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(pts[i + 1]!.x - pts[i]!.x);
    slope.push((pts[i + 1]!.y - pts[i]!.y) / (dx[i] || 1));
  }
  const tan: number[] = [slope[0]!];
  for (let i = 1; i < n - 1; i++) tan.push(slope[i - 1]! * slope[i]! <= 0 ? 0 : (slope[i - 1]! + slope[i]!) / 2);
  tan.push(slope[n - 2]!);
  for (let i = 0; i < n - 1; i++) {
    const m = slope[i]!;
    if (m === 0) {
      tan[i] = 0;
      tan[i + 1] = 0;
      continue;
    }
    const a = tan[i]! / m;
    const b = tan[i + 1]! / m;
    const h = Math.hypot(a, b);
    if (h > 3) {
      tan[i] = (3 / h) * a * m;
      tan[i + 1] = (3 / h) * b * m;
    }
  }
  let d = `M ${r1(pts[0]!.x)} ${r1(pts[0]!.y)}`;
  for (let i = 0; i < n - 1; i++) {
    const p = pts[i]!;
    const q = pts[i + 1]!;
    const w = dx[i]! / 3;
    d += ` C ${r1(p.x + w)} ${r1(p.y + tan[i]! * w)} ${r1(q.x - w)} ${r1(q.y - tan[i + 1]! * w)} ${r1(q.x)} ${r1(q.y)}`;
  }
  return d;
}

/**
 * A small trend line in a tone, with a soft fill beneath it. It has no axes,
 * so always say what it shows: `label` names the series and the trend is added
 * in words for screen readers. Give a `width`, or let it fill its parent.
 */
export function Sparkline({ values, tone = 'action', height = 44, width, label, unit, style }: { values: number[]; tone?: Tone; height?: number; width?: number; /** What the line shows: "Moving minutes, last 7 days". */ label: string; unit?: string; style?: StyleProp<ViewStyle> }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [measured, setMeasured] = useState(0);
  const w = width ?? measured;
  const ink = TONE[tone].ink;
  const pad = 3;
  const top = Math.max(1, ...values);
  const flat = values.every((v) => v === 0);
  const pts = values.map((v, i) => ({ x: pad + (i * (w - pad * 2)) / Math.max(1, values.length - 1), y: pad + (1 - v / top) * (height - pad * 2) }));
  const line = w > 0 ? smoothLine(pts) : '';
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${label}: ${describeTrend(values, unit)}`}
      onLayout={width == null ? (e) => setMeasured(Math.round(e.nativeEvent.layout.width)) : undefined}
      style={[{ height, width }, style]}
    >
      {line ? (
        <Svg width={w} height={height}>
          <Defs>
            <SvgLinearGradient id={`${uid}f`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={ink} stopOpacity={flat ? 0 : 0.16} />
              <Stop offset="1" stopColor={ink} stopOpacity={0} />
            </SvgLinearGradient>
          </Defs>
          <Path d={`${line} L ${r1(w - pad)} ${height} L ${pad} ${height} Z`} fill={`url(#${uid}f)`} />
          <Path d={line} fill="none" stroke={ink} strokeOpacity={flat ? 0.4 : 1} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      ) : null}
    </View>
  );
}

/**
 * A few bars in a tone: one per day or step. The `highlight` bar (the last by
 * default: today) is full strength and the others are quieter; an empty value
 * keeps a short neutral stub so the row never looks broken.
 */
export function MiniBars({ values, tone = 'action', height = 40, highlight, label, unit, style }: { values: number[]; tone?: Tone; height?: number; highlight?: number; /** What the bars show: "Moving minutes, last 7 days". */ label: string; unit?: string; style?: StyleProp<ViewStyle> }) {
  const ink = TONE[tone].ink;
  const n = Math.max(1, values.length);
  const top = Math.max(1, ...values);
  const slot = 100 / n;
  const on = highlight ?? values.length - 1;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={`${label}: ${describeTrend(values, unit)}`} style={[{ height }, style]}>
      <Svg width="100%" height={height}>
        {values.map((v, i) => {
          const h = v > 0 ? Math.max(4, Math.round((v / top) * height)) : 3;
          return <Rect key={i} x={`${r1(i * slot + slot * 0.2)}%`} y={height - h} width={`${r1(slot * 0.6)}%`} height={h} rx={3} ry={3} fill={v > 0 ? ink : '#FFFFFF'} fillOpacity={v > 0 ? (i === on ? 1 : 0.42) : 0.14} />;
        })}
      </Svg>
    </View>
  );
}

// ---------------------------------------------------------------- progress

/**
 * A progress line cut into the card: a rounded track, a fill in the tone that
 * brightens toward a soft end cap, and the value in words beside the label.
 * The fill eases in; with Reduce Motion it is simply there.
 */
export function ProgressTrack({
  value,
  tone = 'action',
  label,
  valueText,
  height = 8,
  accessibilityLabel,
  style,
}: {
  /** 0 to 1. */
  value: number;
  tone?: Tone;
  label?: string;
  /** The amount in words and numbers: "3.2 of 5 km", "64%". */
  valueText?: string;
  height?: number;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const share = Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  const w = useSharedValue(reduce ? share : 0);
  useEffect(() => {
    w.set(reduce ? share : withTiming(share, { duration: 800, easing: Easing.out(Easing.cubic) }));
  }, [share, reduce, w]);
  const fill = useAnimatedStyle(() => ({ width: `${w.get() * 100}%` }));
  const ink = TONE[tone].ink;
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel ?? [label, valueText].filter(Boolean).join(': ')}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
      style={[{ gap: 8 }, style]}
    >
      {label || valueText ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 12 }}>
          {label ? (
            <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.body }}>
              {label}
            </Text>
          ) : (
            <View />
          )}
          {valueText ? <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.metric, color: INK.title, fontVariant: ['tabular-nums'] }}>{valueText}</Text> : null}
        </View>
      ) : null}
      <View style={{ height, borderRadius: height / 2, backgroundColor: 'rgba(4,8,14,0.42)', boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.55), 0 1px 0 rgba(255,255,255,0.05)', overflow: 'hidden' }}>
        <Animated.View style={[{ height, minWidth: share > 0 ? height : 0, borderRadius: height / 2, overflow: 'hidden' }, fill]}>
          <LinearGradient colors={[alpha(ink, 0.55), ink]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
          {/* The end cap: a small light at the tip of the fill. */}
          <View style={{ position: 'absolute', right: 1, top: 1, width: height - 2, height: height - 2, borderRadius: (height - 2) / 2, backgroundColor: 'rgba(255,255,255,0.5)' }} />
        </Animated.View>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------- footer

/**
 * The foot of a card: a hairline and one action row. With `onPress` the row is
 * its own button; without it, it only names what tapping the card does.
 */
export function CardFooter({
  label,
  value,
  icon = 'arrowRight',
  tone = 'action',
  lines = 1,
  quiet,
  onPress,
  accessibilityLabel,
  style,
}: {
  label: string;
  /** A quiet value before the icon. */
  value?: string;
  icon?: IconName;
  tone?: Tone;
  lines?: number;
  /** The row carries facts rather than an action (a place and a date): quieter words. */
  quiet?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const row = (
    <>
      <Text numberOfLines={lines} style={{ flex: 1, minWidth: 0, fontSize: quiet ? 14 : 15, lineHeight: quiet ? 19 : 20, fontFamily: quiet ? t.font.family.regular : t.font.family.semibold, color: quiet ? INK.muted : INK.title }}>
        {label}
      </Text>
      {value ? <Text style={{ fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.meta, color: INK.muted, fontVariant: ['tabular-nums'] }}>{value}</Text> : null}
      <Icon name={icon} size={17} color={TONE[tone].ink} />
    </>
  );
  const box: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingTop: 12, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE };
  if (!onPress) return <View style={[box, style]}>{row}</View>;
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label} onPress={onPress} haptic="light" scaleTo={0.985} style={[box, style]}>
      {row}
    </PressableScale>
  );
}

// ---------------------------------------------------------------- media

/** The colour of a card without live blur; a photo fades into it. */
const CARD_FADE = ['rgba(21,27,41,0)', 'rgba(21,27,41,0.62)', 'rgba(21,27,41,1)'] as const;

/**
 * A photo across the top of a card that fades into the card itself, so the
 * words below belong to the picture. Put it first in a card that has no
 * padding and `blur={false}` (the fade matches the solid card), and give it
 * the card's radius: it sits 1px inside, so the card's edge still shows.
 * Children are laid over the photo (a play mark, a pill).
 */
export function MediaHeader({ uri, height, radius = 28, position, children, style }: { uri: string | null | undefined; height: number; /** The radius of the card it sits in. */ radius?: number; /** Which part of the photo to keep when it is cropped. */ position?: ImageContentPosition; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const r = Math.max(0, radius - 1);
  return (
    <View style={[{ height, margin: 1, marginBottom: 0, borderTopLeftRadius: r, borderTopRightRadius: r, overflow: 'hidden', backgroundColor: '#16171B' }, style]}>
      {uri ? <Image source={{ uri }} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} contentFit="cover" contentPosition={position} transition={250} /> : <LinearGradient colors={['#2A2D34', '#1C1E23']} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />}
      <LinearGradient pointerEvents="none" colors={CARD_FADE} locations={[0.46, 0.84, 1]} style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }} />
      {children}
    </View>
  );
}
