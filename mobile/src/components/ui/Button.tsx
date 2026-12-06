import { palette as tokenPalette } from '@fitcraft/ui-tokens';
import { LinearGradient } from 'expo-linear-gradient';
import { ActivityIndicator, StyleSheet, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon, type AnimatedIconPreset } from '@/components/motion';
import { useTheme } from '@/theme';

import { PressableScale } from './Motion';
import { Text } from './Text';

export type ButtonVariant = 'primary' | 'energy' | 'secondary' | 'ghost' | 'danger' | 'outline' | 'white';

export interface ButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  label: string;
  variant?: ButtonVariant;
  size?: 'md' | 'lg' | 'sm';
  icon?: IconName;
  /** Icon after the label (e.g. arrow). */
  trailingIcon?: IconName;
  loading?: boolean;
  /** While `loading`, an animated icon in place of the spinner that says what is happening (`sync` while syncing, `upload` while uploading). */
  loadingIcon?: AnimatedIconPreset;
  fullWidth?: boolean;
  /** Haptic on press. Defaults on for primary and energy buttons. */
  haptic?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * Pill button that springs on press. `primary` (and its alias `energy`) is the
 * vital-gradient action, one per screen; `white` is the white inverse pill;
 * `secondary` is a quiet glass pill; `ghost` is a text button in the accent.
 */
export function Button({
  label,
  variant = 'primary',
  size = 'md',
  icon,
  trailingIcon,
  loading,
  loadingIcon,
  disabled,
  fullWidth,
  haptic,
  style,
  onPress,
  accessibilityLabel,
  ...rest
}: ButtonProps) {
  const t = useTheme();
  const c = t.colors;
  const isDisabled = disabled || loading;
  const height = size === 'lg' ? 58 : size === 'sm' ? t.touchTarget : 50;
  const filled = variant === 'primary' || variant === 'energy';

  const look: Record<ButtonVariant, { bg: string; fg: string; border: string }> = {
    primary: { bg: c.primary, fg: c.onPrimary, border: 'transparent' },
    energy: { bg: c.primary, fg: c.onPrimary, border: 'transparent' },
    white: { bg: c.inverse, fg: c.onInverse, border: 'transparent' },
    secondary: { bg: c.surfaceRaised, fg: c.text, border: c.border },
    outline: { bg: 'transparent', fg: c.text, border: c.borderStrong },
    ghost: { bg: 'transparent', fg: c.accent, border: 'transparent' },
    danger: { bg: c.danger, fg: tokenPalette.white, border: 'transparent' },
  };
  const p = look[variant];
  const radius = t.radius.pill;

  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      disabled={isDisabled}
      hitSlop={size === 'sm' ? 4 : 0}
      haptic={(haptic ?? filled) ? 'light' : undefined}
      onPress={onPress}
      style={[
        {
          minHeight: height,
          borderRadius: radius,
          opacity: isDisabled ? 0.5 : 1,
          alignSelf: fullWidth ? 'stretch' : undefined,
        },
        style,
      ]}
      {...rest}
    >
      <View
        style={[
          styles.inner,
          {
            minHeight: height,
            borderRadius: radius,
            backgroundColor: p.bg,
            borderColor: p.border,
            borderWidth: p.border === 'transparent' ? 0 : 1,
            paddingHorizontal: size === 'sm' ? t.space[3] : t.space[6],
          },
        ]}
      >
        {filled ? <LinearGradient colors={c.gradientPrimary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} /> : null}
        <View style={styles.row}>
          {loading && loadingIcon ? (
            <AnimatedIcon preset={loadingIcon} active size={size === 'lg' ? 22 : 18} color={p.fg} />
          ) : loading ? (
            <ActivityIndicator color={p.fg} size="small" />
          ) : icon ? (
            <Icon name={icon} size={size === 'lg' ? 22 : 18} color={p.fg} />
          ) : null}
          <Text
            variant={size === 'sm' ? 'smallStrong' : 'bodyStrong'}
            style={{ color: p.fg, fontFamily: t.font.family.semibold, letterSpacing: -0.1 }}
            numberOfLines={2}
            align="center"
          >
            {label}
          </Text>
          {trailingIcon && !loading ? <Icon name={trailingIcon} size={18} color={p.fg} /> : null}
        </View>
      </View>
    </PressableScale>
  );
}

export interface IconButtonProps extends Omit<PressableProps, 'style' | 'children'> {
  icon: IconName;
  accessibilityLabel: string;
  color?: string;
  size?: number;
  filled?: boolean;
  badge?: number;
  /** Glass circle background (for headers over imagery or gradients). */
  glass?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** A 44×44 pt icon-only button. An accessibility label is required. */
export function IconButton({ icon, color, size = 22, filled, badge, glass, style, ...rest }: IconButtonProps) {
  const t = useTheme();
  return (
    <PressableScale
      accessibilityRole="button"
      hitSlop={4}
      scaleTo={0.9}
      style={[
        styles.icon,
        {
          width: t.touchTarget,
          height: t.touchTarget,
          borderRadius: t.radius.pill,
          backgroundColor: glass ? t.colors.surface : 'transparent',
          borderWidth: glass ? StyleSheet.hairlineWidth : 0,
          borderColor: t.colors.border,
        },
        style,
      ]}
      {...rest}
    >
      <Icon name={icon} size={size} color={color ?? t.colors.text} filled={filled} />
      {badge ? (
        // Unread count: red, the one place besides errors where red appears.
        <View style={[styles.badge, { backgroundColor: t.colors.danger, borderColor: t.colors.background }]}>
          <Text variant="caption" style={{ color: '#FFFFFF', fontSize: 11, lineHeight: 13, fontFamily: t.font.family.semibold, fontVariant: ['tabular-nums'] }} maxFontSizeMultiplier={1.2}>
            {badge > 99 ? '99+' : badge}
          </Text>
        </View>
      ) : null}
    </PressableScale>
  );
}


const styles = StyleSheet.create({
  inner: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  icon: { alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: 4,
    right: 2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
