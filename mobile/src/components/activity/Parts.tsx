import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { StatBlock, type StatDelta } from '@/components/frost/CardParts';
import { ACCENT, GlassCard, TONE, type CardLevel, type Tone } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon, type IconName } from '@/components/Icon';
import { PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme';

/** Text colours of the one scheme. */
export const INK = { title: '#EEF3F9', body: '#C8D3E0', muted: '#A9B6C6', meta: '#8B97A8', faint: '#7D8A9C' } as const;

/** A section of the Activity page: a short label and an optional link on the right ("View schedule"). */
export function Section({ title, action, onAction, children, style }: { title: string; action?: string; onAction?: () => void; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[{ gap: 14 }, style]}>
      <SectionLabel
        title={title}
        style={{ marginHorizontal: 2 }}
        right={
          action && onAction ? (
            <PressableScale accessibilityRole="link" accessibilityLabel={action} onPress={onAction} haptic="selection" hitSlop={10}>
              <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: t.font.family.medium, color: ACCENT.ink }}>{action}</Text>
            </PressableScale>
          ) : undefined
        }
      />
      {children}
    </View>
  );
}

/**
 * A tappable glass card. While held it presses in slightly (scale 0.985) and
 * its surface brightens a touch, with a light tick on release. With Reduce
 * Motion it stays its size and only the surface changes.
 */
export function PressCard({ onPress, label, hint, children, style, radius = 26, tone, level, blur }: { onPress: () => void; label: string; hint?: string; children: ReactNode; style?: StyleProp<ViewStyle>; radius?: number; tone?: Tone; level?: CardLevel; blur?: boolean }) {
  const reduce = useReducedMotion();
  const press = useSharedValue(0);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      onPressIn={() => press.set(reduce ? 1 : withTiming(1, { duration: 110, easing: Easing.out(Easing.quad) }))}
      onPressOut={() => press.set(reduce ? 0 : withTiming(0, { duration: 240, easing: Easing.out(Easing.quad) }))}
      scaleTo={reduce ? 1 : 0.985}
      haptic="light"
    >
      <GlassCard radius={radius} style={style} tone={tone} level={level} blur={blur} press={press}>
        {children}
      </GlassCard>
    </PressableScale>
  );
}

/**
 * "Live now": a small apricot mark that breathes slowly beside the words
 * (live is always apricot, and always said in words too). It carries meaning
 * (the class is on right now), so it stays; with Reduce Motion it holds still.
 */
export function LiveMark({ label = 'Live now' }: { label?: string }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const breath = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    breath.set(withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [reduce, breath]);
  const ring = useAnimatedStyle(() => ({ opacity: 0.55 - breath.get() * 0.45, transform: [{ scale: 1 + breath.get() * 0.9 }] }));
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
      <View style={{ width: 8, height: 8, alignItems: 'center', justifyContent: 'center' }}>
        <Animated.View style={[{ position: 'absolute', width: 8, height: 8, borderRadius: 4, backgroundColor: TONE.move.ink }, ring]} />
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: TONE.move.ink }} />
      </View>
      <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.semibold, color: INK.title }}>{label}</Text>
    </View>
  );
}

/** A neutral pill: Free, Premium, Sample, "5 lessons". `onPhoto` gives it a dark backing so it reads on bright photos. */
export function Pill({ label, icon, leading, onPhoto }: { label: string; icon?: IconName; /** In place of `icon`, e.g. an AnimatedIcon (a ticking stopwatch). */ leading?: ReactNode; onPhoto?: boolean }) {
  const t = useTheme();
  return (
    <View style={[styles.pill, onPhoto ? { backgroundColor: 'rgba(14,15,18,0.66)', borderColor: 'rgba(255,255,255,0.18)' } : null]}>
      {leading ?? (icon ? <Icon name={icon} size={12} color={INK.muted} /> : null)}
      <Text numberOfLines={1} style={{ fontSize: 13, lineHeight: 16, fontFamily: t.font.family.medium, color: INK.body }}>
        {label}
      </Text>
    </View>
  );
}

/** "25 min · Kannada · Beginner · Free": facts in one quiet line (or `lines`). */
export function Facts({ items, style, lines = 1 }: { items: (string | null | undefined | false)[]; style?: StyleProp<TextStyle>; lines?: number }) {
  const t = useTheme();
  return (
    <Text numberOfLines={lines} style={[{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }, style]}>
      {items.filter(Boolean).join(' · ')}
    </Text>
  );
}

/**
 * Facts that are words, each with its label so none floats on its own:
 * "Level Beginner   Language English   You need Mat". They wrap as pairs.
 */
export function FactPairs({ items, style }: { items: ({ label: string; value: string } | null | undefined | false)[]; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const pairs = items.filter((x): x is { label: string; value: string } => !!x && !!x.value);
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 6 }, style]}>
      {pairs.map((p) => (
        <Text key={p.label} accessibilityLabel={`${p.label}: ${p.value}`} style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.meta }}>
          {p.label}
          <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.title }}>{`  ${p.value}`}</Text>
        </Text>
      ))}
    </View>
  );
}

/** A thin progress line on a faint track: blue unless the thing it measures has its own tone (lavender for yoga, apricot for gym). */
export function ProgressLine({ share, height = 4, tone, style }: { share: number; height?: number; tone?: Tone; style?: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  const w = useSharedValue(reduce ? share : 0);
  useEffect(() => {
    w.set(reduce ? share : withTiming(Math.max(0, Math.min(1, share)), { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [share, reduce, w]);
  const fill = useAnimatedStyle(() => ({ width: `${w.get() * 100}%` }));
  return (
    <View style={[{ height, borderRadius: height / 2, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' }, style]}>
      <Animated.View style={[{ height, borderRadius: height / 2, backgroundColor: tone ? TONE[tone].ink : ACCENT.ink }, fill]} />
    </View>
  );
}

/**
 * A photo with a graphite fade at the bottom so white text sits on it
 * cleanly. Falls back to a plain graphite block when there is no photo.
 */
export function Cover({ uri, height, radius = 20, children, style }: { uri: string | null | undefined; height: number; radius?: number; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ height, borderRadius: radius, overflow: 'hidden', backgroundColor: '#1C1E23' }, style]}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} /> : <LinearGradient colors={['#2A2D34', '#1C1E23']} style={StyleSheet.absoluteFill} />}
      <LinearGradient colors={['rgba(14,15,18,0)', 'rgba(14,15,18,0.15)', 'rgba(14,15,18,0.82)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

/** One number in a `StatGrid`: the value, its unit, and the label that says what it is (with a small glyph in the metric's tone). */
export interface Stat {
  value: string;
  unit?: string;
  label: string;
  icon?: IconName;
  tone?: Tone;
  delta?: StatDelta | null;
}

/**
 * Numbers side by side in equal columns, each read the same way: number,
 * unit, then a label that says what it is. More than `columns` wrap onto the
 * next row, so left edges always line up.
 */
export function StatGrid({ items, columns = 3, size = 22, rowGap = 18, style }: { items: Stat[]; columns?: number; size?: number; rowGap?: number; style?: StyleProp<ViewStyle> }) {
  const cols = Math.max(1, Math.min(columns, items.length));
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', rowGap }, style]}>
      {items.map((s) => (
        <StatBlock key={`${s.label}-${s.unit ?? ''}`} value={s.value} unit={s.unit} label={s.label} icon={s.icon} tone={s.tone} delta={s.delta} size={size} style={{ width: `${100 / cols}%`, paddingRight: 10 }} />
      ))}
    </View>
  );
}

/** A big number with a small unit beside it, on one baseline. */
export function BigNumber({ value, unit, size = 30 }: { value: string; unit?: string; size?: number }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
      <Text style={{ fontFamily: t.font.family.dot, fontSize: size, lineHeight: Math.round(size * 1.15), color: INK.title, fontVariant: ['tabular-nums'] }}>{value}</Text>
      {unit ? <Text style={{ fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 17, color: INK.muted }}>{unit}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 24, paddingHorizontal: 9, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.04)', alignSelf: 'flex-start' },
});
