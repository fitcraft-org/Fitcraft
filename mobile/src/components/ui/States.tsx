import { LinearGradient } from 'expo-linear-gradient';
import { useEffect } from 'react';
import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/Icon';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';
import { Anim } from '@/components/Anim';

import { Button } from './Button';
import { GlowOrb } from './Glow';
import { Enter } from './Motion';
import { Text } from './Text';

/** Placeholder block with a sweeping shimmer. */
export function Skeleton({ width = '100%', height = 16, radius, style }: { width?: DimensionValue; height?: number; radius?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const x = useSharedValue(-1);
  useEffect(() => {
    if (reduce) return;
    x.value = withRepeat(withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.quad) }), -1);
  }, [reduce, x]);
  const sweep = useAnimatedStyle(() => ({ transform: [{ translateX: `${x.value * 100}%` }] }));
  const base = t.colors.track;
  const shine = t.scheme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.7)';
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width, height, borderRadius: radius ?? t.radius.sm, backgroundColor: base, overflow: 'hidden' }, style]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, sweep]}>
        <LinearGradient colors={['transparent', shine, 'transparent']} start={{ x: 0, y: 0.5 }} end={{ x: 1, y: 0.5 }} style={StyleSheet.absoluteFill} />
      </Animated.View>
    </View>
  );
}

/** Placeholder cards shown while a list loads. */
export function SkeletonList({ count = 3, lines = 3, avatar }: { count?: number; lines?: number; avatar?: boolean }) {
  const t = useTheme();
  return (
    <View accessible accessibilityLabel="Loading" accessibilityRole="progressbar" style={{ gap: t.space[3] }}>
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={{
            backgroundColor: t.colors.surface,
            borderRadius: t.radius.lg,
            padding: t.space[4],
            gap: t.space[3],
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: t.colors.border,
          }}
        >
          {avatar ? (
            <View style={{ flexDirection: 'row', gap: t.space[3], alignItems: 'center' }}>
              <Skeleton width={40} height={40} radius={20} />
              <View style={{ flex: 1, gap: 6 }}>
                <Skeleton width="45%" height={12} />
                <Skeleton width="25%" height={10} />
              </View>
            </View>
          ) : null}
          {Array.from({ length: lines }, (_, j) => (
            <Skeleton key={j} width={j === lines - 1 ? '60%' : '100%'} height={13} />
          ))}
        </View>
      ))}
    </View>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={styles.center} accessibilityRole="progressbar" accessibilityLabel={label}>
      <Anim name="loading" width={120} height={60} />
      <Text variant="small" tone="subtle">
        {label}
      </Text>
    </View>
  );
}

/** A neutral icon badge used by empty and error states (red only for errors). */
function StateIcon({ icon, color }: { icon: IconName; color: string }) {
  const t = useTheme();
  return (
    <View style={{ width: 88, height: 88, alignItems: 'center', justifyContent: 'center' }}>
      <GlowOrb color={color} size={150} opacity={t.scheme === 'dark' ? 0.7 : 0.4} style={{ left: -31, top: -31 }} />
      <View
        style={{
          width: 64,
          height: 64,
          borderRadius: 32,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'rgba(255,255,255,0.06)',
        }}
      >
        <Icon name={icon} size={28} color={color} strokeWidth={2.2} />
      </View>
    </View>
  );
}

export function EmptyState({
  icon = 'info',
  title,
  body,
  action,
  secondaryAction,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void };
  secondaryAction?: { label: string; onPress: () => void };
}) {
  const t = useTheme();
  return (
    <Enter>
      <View style={[styles.center, { paddingVertical: t.space[8], paddingHorizontal: t.space[4] }]}>
        <StateIcon icon={icon} color={t.colors.textMuted} />
        <Text variant="heading" align="center">
          {title}
        </Text>
        {body ? (
          <Text variant="small" tone="subtle" align="center" style={{ maxWidth: 320 }}>
            {body}
          </Text>
        ) : null}
        {action ? <Button label={action.label} onPress={action.onPress} style={{ marginTop: t.space[2] }} /> : null}
        {secondaryAction ? <Button label={secondaryAction.label} variant="ghost" onPress={secondaryAction.onPress} /> : null}
      </View>
    </Enter>
  );
}

export function ErrorState({ error, onRetry, title = "Couldn't load this" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const t = useTheme();
  return (
    <View style={[styles.center, { paddingVertical: t.space[8], paddingHorizontal: t.space[4] }]} accessibilityLiveRegion="polite">
      <StateIcon icon="alert" color={t.colors.danger} />
      <Text variant="heading" align="center">
        {title}
      </Text>
      <Text variant="small" tone="subtle" align="center" style={{ maxWidth: 320 }}>
        {errorMessage(error)}
      </Text>
      {onRetry ? <Button label="Try again" icon="refresh" variant="outline" onPress={onRetry} /> : null}
    </View>
  );
}

/**
 * A compact inline message for form or mutation errors, on a neutral surface.
 * Only the icon carries colour, and only for errors (red) and warnings that
 * need action; info and success read from their words and icon.
 */
export function InlineMessage({ tone = 'danger', text, icon }: { tone?: 'danger' | 'info' | 'warning' | 'success'; text: string; icon?: IconName }) {
  const t = useTheme();
  const color = { danger: t.colors.danger, info: t.colors.textMuted, warning: t.colors.warning, success: t.colors.textMuted }[tone];
  const defaultIcon: IconName = tone === 'success' ? 'check' : tone === 'info' ? 'info' : 'alert';
  return (
    <Enter>
      <View
        accessibilityLiveRegion="polite"
        style={{
          flexDirection: 'row',
          gap: t.space[2],
          alignItems: 'flex-start',
          borderRadius: t.radius.md,
          padding: t.space[3],
          backgroundColor: t.colors.surfaceRaised,
          borderLeftWidth: 3,
          borderLeftColor: t.colors.borderStrong,
        }}
      >
        <Icon name={icon ?? defaultIcon} size={18} color={color} />
        <Text variant="small" style={{ flex: 1 }}>
          {text}
        </Text>
      </View>
    </Enter>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', gap: 12, flexGrow: 1 },
});
