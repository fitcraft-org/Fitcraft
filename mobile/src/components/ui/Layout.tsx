import { LinearGradient } from 'expo-linear-gradient';
import { useContext, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type PressableProps,
  type ScrollViewProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { HeaderHeightContext } from 'expo-router/react-navigation';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';

import { Icon } from '@/components/Icon';
import { useTheme } from '@/theme';

import { PressableScale } from './Motion';
import { Text } from './Text';

interface ScreenProps {
  children: ReactNode;
  /** Wrap content in a ScrollView (default true). */
  scroll?: boolean;
  /** Safe-area edges to pad. Screens under a native header only need the bottom. */
  edges?: Edge[];
  padded?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  footer?: ReactNode;
  keyboardShouldPersistTaps?: ScrollViewProps['keyboardShouldPersistTaps'];
  /** Retired: earlier looks drew a backdrop here. Kept so callers compile. */
  backdrop?: 'primary' | 'energy' | 'calm';
}

export function Screen({
  children,
  scroll = true,
  edges = ['bottom'],
  padded = true,
  refreshing,
  onRefresh,
  contentStyle,
  footer,
  keyboardShouldPersistTaps = 'handled',
}: ScreenProps) {
  const t = useTheme();
  const pad = padded ? { paddingHorizontal: t.space[5], paddingVertical: t.space[4] } : null;
  // Edge-to-edge Android no longer resizes the window for the keyboard, so every screen lifts its content itself.
  const headerHeight = useContext(HeaderHeightContext) ?? 0;
  return (
    <SafeAreaView edges={edges} style={styles.flex}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding" keyboardVerticalOffset={headerHeight}>
        {scroll ? (
          <ScrollView
            style={styles.flex}
            contentContainerStyle={[pad, { gap: t.space[4], paddingBottom: t.space[12] }, contentStyle]}
            keyboardShouldPersistTaps={keyboardShouldPersistTaps}
            showsVerticalScrollIndicator={false}
            refreshControl={
              onRefresh ? (
                <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={t.colors.accent} colors={[t.colors.accent]} />
              ) : undefined
            }
          >
            {children}
          </ScrollView>
        ) : (
          <View style={[styles.flex, pad, contentStyle]}>{children}</View>
        )}
        {footer ? (
          <View style={[styles.footer, { padding: t.space[4], borderTopColor: t.colors.border, backgroundColor: t.colors.surfaceGlass }]}>
            {footer}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export type CardVariant = 'default' | 'glass' | 'hero' | 'outline' | 'cream' | 'accent';

/**
 * The card surface for older screens, matched to the Frost glass card so the
 * whole app has one uniform card: neutral frosted glass with a light top
 * edge. `glass`, `hero` and `accent` all draw that same card (no coloured
 * fills); `outline` is unfilled; `cream` is the solid white card for the one
 * thing that matters most on a screen (content uses `onInverse`).
 */
export function Card({
  children,
  style,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  variant = 'default',
  padded = true,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: PressableProps['onPress'];
  accessibilityLabel?: string;
  accessibilityHint?: string;
  variant?: CardVariant;
  padded?: boolean;
}) {
  const t = useTheme();
  const c = t.colors;
  const solid = variant === 'cream';
  const base: ViewStyle = {
    backgroundColor: variant === 'outline' ? 'transparent' : variant === 'cream' ? c.inverse : 'rgba(22,30,46,0.84)',
    borderRadius: t.radius.lg,
    borderWidth: solid ? 0 : 1,
    borderColor: variant === 'outline' ? c.borderStrong : 'rgba(255,255,255,0.12)',
    boxShadow: solid || variant === 'outline' ? undefined : 'inset 0 1px 0 rgba(255,255,255,0.16)',
    padding: padded ? t.space[5] : 0,
    gap: t.space[3],
    overflow: 'hidden',
  };
  const sheen =
    variant === 'outline' || variant === 'cream' ? null : (
      <LinearGradient
        pointerEvents="none"
        colors={c.gradientSheen}
        start={{ x: 0, y: 0 }}
        end={{ x: 0.7, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
    );
  if (onPress) {
    return (
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        onPress={onPress}
        haptic="light"
        style={[base, style]}
      >
        {sheen}
        {children}
      </PressableScale>
    );
  }
  return (
    <View style={[base, style]} accessibilityLabel={accessibilityLabel}>
      {sheen}
      {children}
    </View>
  );
}

export function Row({ children, gap = 2, style, wrap }: { children: ReactNode; gap?: 1 | 2 | 3 | 4; style?: StyleProp<ViewStyle>; wrap?: boolean }) {
  const t = useTheme();
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap: t.space[gap], flexWrap: wrap ? 'wrap' : 'nowrap' }, style]}>{children}</View>;
}

export function Stack({ children, gap = 3, style }: { children: ReactNode; gap?: 1 | 2 | 3 | 4 | 6; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ gap: t.space[gap] }, style]}>{children}</View>;
}

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  return <View style={[{ height: StyleSheet.hairlineWidth, backgroundColor: t.colors.border }, style]} />;
}

/** Section title with an optional overline and a quiet "See all" link (the link takes the accent). */
export function SectionHeader({ title, overline, action }: { title: string; overline?: string; action?: { label: string; onPress: () => void } }) {
  const t = useTheme();
  return (
    <View style={styles.sectionHeader}>
      <View style={{ flex: 1, gap: 2 }}>
        {overline ? (
          <Text variant="overline" style={{ color: '#A3AEBD' }}>
            {overline}
          </Text>
        ) : null}
        <Text variant="heading" accessibilityRole="header">
          {title}
        </Text>
      </View>
      {action ? (
        <PressableScale accessibilityRole="button" accessibilityLabel={action.label} onPress={action.onPress} hitSlop={10} haptic="selection" style={{ minHeight: 32, justifyContent: 'center' }}>
          <Text variant="smallStrong" style={{ color: t.colors.accent }}>
            {action.label}
          </Text>
        </PressableScale>
      ) : null}
    </View>
  );
}

/** A tappable list row with title, optional subtitle and chevron. */
export function ListRow({
  title,
  subtitle,
  left,
  right,
  onPress,
  accessibilityLabel,
  destructive,
  chevron = true,
}: {
  title: string;
  subtitle?: string;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  destructive?: boolean;
  chevron?: boolean;
}) {
  const t = useTheme();
  const content = (
    <>
      {left}
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong" tone={destructive ? 'danger' : 'default'}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="small" tone="subtle">
            {subtitle}
          </Text>
        ) : null}
      </View>
      {right}
      {onPress && chevron ? <Icon name="chevronRight" size={18} color={t.colors.textSubtle} /> : null}
    </>
  );
  const style: ViewStyle = { flexDirection: 'row', alignItems: 'center', gap: t.space[3], minHeight: 58, paddingVertical: t.space[2] };
  if (!onPress) return <View style={style}>{content}</View>;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (subtitle ? `${title}, ${subtitle}` : title)}
      onPress={onPress}
      scaleTo={0.98}
      style={style}
    >
      {content}
    </PressableScale>
  );
}

/**
 * Rounded icon tile used in lists and feature rows. Always neutral: `tone`
 * stays so callers compile, but no tile carries its own hue.
 */
export function IconTile({
  icon,
  size = 40,
}: {
  icon: Parameters<typeof Icon>[0]['name'];
  tone?: 'primary' | 'accent' | 'calm' | 'neutral';
  size?: number;
}) {
  const t = useTheme();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: t.colors.surfaceRaised,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon name={icon} size={Math.round(size * 0.5)} color="#C8D3E0" />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  footer: { borderTopWidth: StyleSheet.hairlineWidth },
  sectionHeader: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
});
