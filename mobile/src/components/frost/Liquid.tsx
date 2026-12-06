import { materials } from '@fitcraft/ui-tokens';
import { BlurView } from 'expo-blur';
import {
  GlassContainer,
  GlassView,
  isGlassEffectAPIAvailable,
  isLiquidGlassAvailable,
} from 'expo-glass-effect';
import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Platform,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

import { Icon, type IconName } from '@/components/Icon';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

import { METRIC, type MetricTone } from './Matte';

/**
 * Liquid glass: Frost's floating control layer (tab bar, top-bar buttons,
 * the chat bar, trays, menus, toasts). On iOS 26 and later it is Apple's
 * Liquid Glass; elsewhere a rendition with a clear fill, live blur, a
 * specular rim that is brightest at the top left and a faint neutral light
 * along the lower edge. Never on content, never glass on glass.
 */

const L = materials.liquid;
const BLUR = Platform.OS === 'ios' || Platform.OS === 'web';
const NATIVE =
  Platform.OS === 'ios' && safe(isGlassEffectAPIAvailable) && safe(isLiquidGlassAvailable);

function safe(check: () => boolean) {
  try {
    return check();
  } catch {
    return false;
  }
}

/** The phone's "Reduce transparency" setting: glass becomes a solid fill. */
function useReduceTransparency() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    // The setting exists on iOS only; Android and web have no such call.
    if (Platform.OS !== 'ios' || typeof AccessibilityInfo.isReduceTransparencyEnabled !== 'function') return;
    let alive = true;
    void AccessibilityInfo.isReduceTransparencyEnabled()
      .then((v) => alive && setOn(v))
      .catch(() => undefined);
    let sub: { remove: () => void } | null = null;
    try {
      sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setOn);
    } catch {
      sub = null;
    }
    return () => {
      alive = false;
      sub?.remove();
    };
  }, []);
  return on;
}

/** True where the real system Liquid Glass is drawn. */
export function useNativeLiquid() {
  const reduce = useReduceTransparency();
  return NATIVE && !reduce;
}

interface LiquidProps {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
  /** A metric tone tints the glass faintly (the chat bar's send state, a live control). */
  tone?: MetricTone;
  /** `clear` for controls over photos and maps; `regular` elsewhere. */
  variant?: 'regular' | 'clear';
  /** System glass reacts to touch (native only). Must not change after mount. */
  interactive?: boolean;
  /** Fallback only: draw the pressed state. */
  pressed?: boolean;
}

export function LiquidGlass({
  children,
  style,
  radius = 26,
  tone,
  variant = 'regular',
  interactive = false,
  pressed = false,
}: LiquidProps) {
  const native = useNativeLiquid();
  const reduce = useReduceTransparency();
  const tint = tone ? METRIC[tone].soft.replace(/[\d.]+\)$/, '0.22)') : undefined;

  if (native) {
    return (
      <GlassView
        glassEffectStyle={variant}
        tintColor={tint}
        isInteractive={interactive}
        colorScheme="dark"
        style={[{ borderRadius: radius, overflow: 'hidden' }, style]}
      >
        {children}
      </GlassView>
    );
  }

  const live = BLUR && !reduce;
  return (
    <View
      style={[
        {
          borderRadius: radius,
          borderWidth: StyleSheet.hairlineWidth * 2,
          borderColor: L.border,
          backgroundColor: live ? L.fill : L.fillSolid,
          boxShadow: pressed ? L.pressed : L.shadow,
        },
        style,
      ]}
    >
      {live ? (
        <BlurView
          intensity={L.blur}
          tint="dark"
          style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}
        />
      ) : null}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { borderRadius: radius, overflow: 'hidden' }]}
      >
        {tint ? (
          <LinearGradient
            colors={[tint, 'rgba(255,255,255,0)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <LinearGradient
          colors={[...L.edge]}
          locations={[0, 0.7, 1]}
          style={StyleSheet.absoluteFill}
        />
        <LinearGradient
          colors={[...L.specular]}
          locations={[0, 0.42, 0.62]}
          style={StyleSheet.absoluteFill}
        />
        {pressed ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(255,255,255,0.06)' }]} />
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Groups liquid glass pieces so the system can blend and morph them (iOS 26+); a plain view elsewhere. */
export function LiquidGroup({
  children,
  spacing = 12,
  style,
}: {
  children?: ReactNode;
  spacing?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const native = useNativeLiquid();
  if (native)
    return (
      <GlassContainer spacing={spacing} style={style}>
        {children}
      </GlassContainer>
    );
  return <View style={style}>{children}</View>;
}

interface LiquidButtonProps {
  icon?: IconName;
  label?: string;
  onPress: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  /** Diameter of a round button, or the height of a pill. */
  size?: number;
  /** The screen's main action: its icon takes the accent. The glass itself stays neutral. */
  tone?: MetricTone;
  variant?: 'regular' | 'clear';
  /** A small count on the corner (unread). */
  badge?: number;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * A floating control in liquid glass: round with an icon, or a pill with a
 * label. Pressing gives a soft springy swell (the system does its own on iOS 26).
 */
export function LiquidButton({
  icon,
  label,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  size = 44,
  tone,
  variant,
  badge,
  disabled,
  style,
}: LiquidButtonProps) {
  const t = useTheme();
  const native = useNativeLiquid();
  const still = useReducedMotion();
  const [down, setDown] = useState(false);
  const scale = useSharedValue(1);
  const swell = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const ink = tone ? METRIC[tone].ink : '#F4F8FC';
  const press = (inward: boolean) => {
    setDown(inward);
    if (native || still) return;
    scale.set(
      withSpring(inward ? 1.07 : 1, { damping: inward ? 14 : 9, stiffness: 320, mass: 0.7 }),
    );
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={size < 44 ? (44 - size) / 2 : 0}
      onPressIn={() => press(true)}
      onPressOut={() => press(false)}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPress();
      }}
      style={[{ opacity: disabled ? 0.45 : 1 }, style]}
    >
      <Animated.View style={swell}>
        <LiquidGlass
          radius={size / 2}
          variant={variant}
          interactive
          pressed={down}
          style={[
            {
              height: size,
              alignItems: 'center',
              justifyContent: 'center',
              flexDirection: 'row',
              gap: 8,
            },
            label ? { paddingHorizontal: icon ? 16 : 18 } : { width: size },
          ]}
        >
          {icon ? <Icon name={icon} size={Math.round(size * 0.43)} color={ink} /> : null}
          {label ? (
            <Text
              numberOfLines={1}
              style={{
                fontSize: 15,
                lineHeight: 20,
                fontFamily: t.font.family.medium,
                color: '#F4F8FC',
              }}
            >
              {label}
            </Text>
          ) : null}
        </LiquidGlass>
        {badge ? (
          <View pointerEvents="none" style={styles.badge}>
            <Text
              style={{
                fontSize: 11,
                lineHeight: 13,
                fontFamily: t.font.family.semibold,
                color: '#FFFFFF',
              }}
            >
              {badge > 99 ? '99+' : badge}
            </Text>
          </View>
        ) : null}
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FF5C52',
    borderWidth: 2,
    borderColor: '#141519',
  },
});
