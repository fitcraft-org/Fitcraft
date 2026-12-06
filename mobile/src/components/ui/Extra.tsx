import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack, useRouter } from 'expo-router';
import { Children, Fragment, isValidElement, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { interpolate, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { Icon, type IconName } from '@/components/Icon';
import { useTheme } from '@/theme';

import { IconButton } from './Button';
import { AnimatedNumber } from './Motion';
import { Text } from './Text';

/**
 * A grouped list: an optional tracked overline, then rows on one rounded
 * graphite surface with hairline dividers between them, and an optional
 * caption underneath. `inset` indents the dividers (e.g. past a leading icon).
 */
export function ListSection({
  title,
  caption,
  children,
  inset = 0,
  style,
}: {
  title?: string;
  caption?: string;
  children: ReactNode;
  inset?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const rows = Children.toArray(children).filter((c): c is ReactElement => isValidElement(c));
  return (
    <View style={[{ gap: t.space[2] }, style]}>
      {title ? (
        <Text variant="overline" accessibilityRole="header" style={{ paddingHorizontal: t.space[1], color: '#A3AEBD' }}>
          {title}
        </Text>
      ) : null}
      <View style={[styles.group, { backgroundColor: t.colors.surface, borderColor: t.colors.hairline }]}>
        {rows.map((row, i) => (
          <Fragment key={row.key ?? i}>
            {i > 0 ? <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: t.colors.border, marginLeft: inset }} /> : null}
            {row}
          </Fragment>
        ))}
      </View>
      {caption ? (
        <Text variant="caption" tone="subtle" style={{ paddingHorizontal: t.space[1] }}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

/** A small pill for labels over photos ("Free", "20 min") or quiet metadata. Chips are neutral: `primary` draws the glass chip. */
export function MetaChip({ label, icon, tone = 'glass' }: { label: string; icon?: IconName; tone?: 'glass' | 'primary' | 'white' | 'surface' }) {
  const t = useTheme();
  const glass = { bg: 'rgba(12,13,17,0.55)', fg: '#FFFFFF', border: 'rgba(255,255,255,0.16)' };
  const look = {
    glass,
    primary: glass,
    white: { bg: t.colors.inverse, fg: t.colors.onInverse, border: 'transparent' },
    surface: { bg: t.colors.surface, fg: t.colors.textMuted, border: t.colors.border },
  }[tone];
  return (
    <View style={[styles.chip, { backgroundColor: look.bg, borderColor: look.border }]}>
      {icon ? <Icon name={icon} size={12} color={look.fg} strokeWidth={2.4} /> : null}
      <Text variant="caption" style={{ color: look.fg, fontFamily: t.font.family.semibold }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export interface StripItem {
  /** Numbers count up; strings show as they are. */
  value: number | string;
  label: string;
  unit?: string;
}

/** A row of key numbers on one rounded surface, split by hairlines. */
export function StatStrip({ items, style }: { items: StripItem[]; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return (
    <View style={[styles.strip, { backgroundColor: t.colors.surface, borderColor: t.colors.hairline }, style]}>
      {items.map((s, i) => (
        <Fragment key={s.label}>
          {i > 0 ? <View style={{ width: StyleSheet.hairlineWidth, alignSelf: 'stretch', marginVertical: 6, backgroundColor: t.colors.border }} /> : null}
          <View accessible accessibilityLabel={`${s.label}: ${s.value}${s.unit ? ` ${s.unit}` : ''}`} style={{ flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
              {typeof s.value === 'number' ? (
                <AnimatedNumber value={s.value} variant="metric" style={{ fontSize: 24, lineHeight: 28 }} />
              ) : (
                <Text variant="metric" style={{ fontSize: 22, lineHeight: 28 }} numberOfLines={1} adjustsFontSizeToFit>
                  {s.value}
                </Text>
              )}
              {s.unit ? (
                <Text variant="caption" tone="subtle">
                  {s.unit}
                </Text>
              ) : null}
            </View>
            <Text variant="caption" tone="subtle" numberOfLines={1}>
              {s.label}
            </Text>
          </View>
        </Fragment>
      ))}
    </View>
  );
}

type ImageSource = ComponentProps<typeof Image>['source'];

/**
 * A detail screen with a full-bleed photo header: the photo stretches when
 * pulled down and drifts up at half speed on scroll; a compact bar with the
 * title fades in once it scrolls away. Hides the native header. Content scrolls
 * over the photo's dark fade. `footer` floats at the bottom over a fade.
 */
export function PhotoHeaderScreen({
  source,
  title,
  children,
  footer,
  right,
  heroHeight = 330,
  overlap = 140,
  refreshControl,
}: {
  source: ImageSource;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  right?: ReactNode;
  heroHeight?: number;
  /** How far the content starts above the bottom of the photo. */
  overlap?: number;
  refreshControl?: ComponentProps<typeof Animated.ScrollView>['refreshControl'];
}) {
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const y = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => {
    y.value = e.contentOffset.y;
  });
  const start = heroHeight - overlap;
  const heroStyle = useAnimatedStyle(() => ({
    // Fades out as content scrolls over it, so no band of photo lingers behind the content.
    opacity: interpolate(y.value, [start * 0.4, heroHeight * 0.9], [1, 0], 'clamp'),
    transform: [{ translateY: interpolate(y.value, [-200, 0, heroHeight], [-100, 0, -heroHeight * 0.5], 'clamp') }, { scale: interpolate(y.value, [-200, 0], [1.7, 1], 'clamp') }],
  }));
  const barStyle = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [start - 90, start - 30], [0, 1], 'clamp') }));
  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }}>
      <Stack.Screen options={{ headerShown: false, title }} />
      <Animated.View pointerEvents="none" style={[styles.hero, { height: heroHeight }, heroStyle]}>
        <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} accessible={false} />
        <LinearGradient colors={['rgba(12,13,17,0.4)', 'rgba(12,13,17,0.05)', `${t.colors.background}99`, t.colors.background]} locations={[0, 0.35, 0.75, 1]} style={StyleSheet.absoluteFill} />
      </Animated.View>

      <View style={[styles.topBar, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.background, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: t.colors.border }, barStyle]} />
        <IconButton glass icon="chevronLeft" accessibilityLabel="Back" onPress={back} />
        <Animated.View style={[{ flex: 1, alignItems: 'center' }, barStyle]}>
          <Text variant="bodyStrong" numberOfLines={1}>
            {title}
          </Text>
        </Animated.View>
        {right ?? <View style={{ width: 44 }} />}
      </View>

      <Animated.ScrollView
        onScroll={onScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        refreshControl={refreshControl}
        contentContainerStyle={{ paddingTop: Math.max(start, insets.top + 60), paddingBottom: footer ? 150 + insets.bottom : 48 + insets.bottom, paddingHorizontal: t.space[5], gap: t.space[5] }}
      >
        {children}
      </Animated.ScrollView>

      {footer ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]} pointerEvents="box-none">
          <LinearGradient pointerEvents="none" colors={[`${t.colors.background}00`, t.colors.background]} locations={[0, 0.45]} style={StyleSheet.absoluteFill} />
          {footer}
        </View>
      ) : null}
    </View>
  );
}

/** A floating footer for plain stack screens: content fades out beneath it instead of a hard bar. */
export function FloatingFooter({ children }: { children: ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]} pointerEvents="box-none">
      <LinearGradient pointerEvents="none" colors={[`${t.colors.background}00`, t.colors.background]} locations={[0, 0.45]} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  group: { borderRadius: 24, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, overflow: 'hidden' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 11, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, alignSelf: 'flex-start' },
  strip: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 6, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth },
  hero: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
  topBar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 8 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 20, paddingTop: 32, gap: 8 },
});

/**
 * A round icon inside a thin ring whose accent arc shows progress (0–1), as
 * on the small stat cards. Decorative: pair it with the number it stands for.
 */
export function RingIcon({ icon, progress = 0, size = 46, color }: { icon: IconName; progress?: number; size?: number; color?: string }) {
  const t = useTheme();
  const stroke = 2.5;
  const r = size / 2 - stroke;
  const circ = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessible={false}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={t.colors.track} strokeWidth={stroke} fill="rgba(255,255,255,0.04)" />
        {p > 0 ? (
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={color ?? t.colors.accent} strokeWidth={stroke} fill="none" strokeLinecap="round" strokeDasharray={`${circ * p} ${circ}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        ) : null}
      </Svg>
      <Icon name={icon} size={Math.round(size * 0.42)} color={t.colors.text} />
    </View>
  );
}

/**
 * A bold headline whose last words sit on a frosted glass block, e.g.
 * "Show up," / [together.]. Neutral, like every card. Used once per screen at most.
 */
export function Headline({ lines, accent, size = 46 }: { lines: string[]; accent?: string; size?: number }) {
  const t = useTheme();
  const style = { fontFamily: t.font.family.displayHeavy, fontSize: size, lineHeight: Math.round(size * 1.12), letterSpacing: -size * 0.03 };
  return (
    <View accessible accessibilityRole="header" accessibilityLabel={[...lines, accent].filter(Boolean).join(' ')}>
      {lines.map((l) => (
        <Text key={l} style={[style, { color: t.colors.text }]}>
          {l}
        </Text>
      ))}
      {accent ? (
        <View style={{ alignSelf: 'flex-start', backgroundColor: 'rgba(255,255,255,0.10)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', paddingHorizontal: Math.round(size * 0.2), borderRadius: 6, marginTop: 4 }}>
          <Text style={[style, { color: t.colors.text }]}>{accent}</Text>
        </View>
      ) : null}
    </View>
  );
}
