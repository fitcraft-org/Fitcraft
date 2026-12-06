import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, type PressableProps, type StyleProp, type TextStyle, type ViewProps, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  FadeOut,
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { Text, type TextProps } from './Text';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface PressableScaleProps extends Omit<PressableProps, 'style'> {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Scale while pressed (default from tokens). */
  scaleTo?: number;
  haptic?: 'light' | 'medium' | 'heavy' | 'selection';
}

/** A pressable that springs down while held — the base of every tappable surface. */
export function PressableScale({ children, style, scaleTo, haptic, onPressIn, onPressOut, onPress, disabled, ...rest }: PressableScaleProps) {
  const t = useTheme();
  const scale = useSharedValue(1);
  const animated = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      onPressIn={(e) => {
        scale.set(withTiming(scaleTo ?? t.pressScale, { duration: 110, easing: Easing.out(Easing.quad) }));
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.set(withSpring(1, t.springs.snappy));
        onPressOut?.(e);
      }}
      onPress={(e) => {
        if (haptic === 'selection') void Haptics.selectionAsync();
        else if (haptic) {
          const style = { light: Haptics.ImpactFeedbackStyle.Light, medium: Haptics.ImpactFeedbackStyle.Medium, heavy: Haptics.ImpactFeedbackStyle.Heavy }[haptic];
          void Haptics.impactAsync(style);
        }
        onPress?.(e);
      }}
      style={[style, animated]}
    >
      {children}
    </AnimatedPressable>
  );
}

/**
 * Entrance animation for sections and the first items of a list: a short,
 * eased fade-and-rise, staggered by `index`. Items further down (index > 8)
 * appear without animation so scrolling stays smooth. Respects reduce motion.
 */
export function Enter({ children, index = 0, style }: { children: ReactNode; index?: number; style?: StyleProp<ViewStyle> }) {
  const t = useTheme();
  if (index > 8) return <Animated.View style={style}>{children}</Animated.View>;
  return (
    <Animated.View
      entering={FadeInDown.delay(index * t.motion.stagger)
        .duration(t.motion.normal + 120)
        .easing(Easing.out(Easing.cubic))
        .reduceMotion(ReduceMotion.System)}
      style={style}
    >
      {children}
    </Animated.View>
  );
}

/** The skeleton's exit: a short fade, so loading → loaded is a crossfade, never a hard swap. Instant with Reduce Motion. */
// The skeleton fades out on the web only. On phones it simply goes while the content fades in with `Enter`:
// an exit animation keeps a ghost of the leaving view on top, and on Android that ghost can be left behind.
const SKELETON_OUT = Platform.OS === 'web' ? FadeOut.duration(180).reduceMotion(ReduceMotion.System) : undefined;

/**
 * A loading skeleton that fades out (180 ms) while the content that replaces
 * it fades in (wrap that content in `Enter`): the same crossfade as Home and
 * Track. Render it only while loading; it takes View props (style and the
 * accessibility label of the loading state).
 *
 *   {q.isLoading ? <SkeletonOut style={{ gap: 18 }} accessibilityLabel="Loading pacts">…</SkeletonOut> : <Enter>…</Enter>}
 */
export function SkeletonOut({ children, style, ...rest }: Omit<ViewProps, 'style'> & { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <Animated.View {...rest} exiting={SKELETON_OUT} style={style}>
      {children}
    </Animated.View>
  );
}

/** Counts up to `value` with an ease-out curve. Formats with `format` (default rounds). */
export function AnimatedNumber({
  value,
  format = (n) => String(Math.round(n)),
  duration = 900,
  style,
  ...textProps
}: Omit<TextProps, 'children'> & { value: number; format?: (n: number) => string; duration?: number; style?: StyleProp<TextStyle> }) {
  const reduce = useReducedMotion();
  const [animated, setAnimated] = useState(0);
  const from = useRef(0);

  useEffect(() => {
    if (reduce) {
      from.current = value;
      return;
    }
    const start = from.current;
    const began = Date.now();
    let frame = 0;
    const tick = () => {
      const p = Math.min(1, (Date.now() - began) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setAnimated(start + (value - start) * eased);
      if (p < 1) frame = requestAnimationFrame(tick);
      else from.current = value;
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration, reduce]);

  const display = reduce ? value : animated;
  return (
    <Text {...textProps} style={style} accessibilityLabel={textProps.accessibilityLabel ?? format(value)}>
      {format(display)}
    </Text>
  );
}

/** A soft breathing pulse (scale + opacity), e.g. behind the Record button or a live indicator. */
export function Pulse({ children, active = true, style, size = 1.18 }: { children?: ReactNode; active?: boolean; style?: StyleProp<ViewStyle>; size?: number }) {
  const reduce = useReducedMotion();
  const p = useSharedValue(0);
  useEffect(() => {
    if (!active || reduce) {
      p.value = withTiming(0, { duration: 200 });
      return;
    }
    p.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1800, easing: Easing.out(Easing.cubic) }),
        withTiming(0, { duration: 0 }),
      ),
      -1,
    );
  }, [active, reduce, p]);
  const animated = useAnimatedStyle(() => ({
    opacity: 0.4 * (1 - p.value),
    transform: [{ scale: 1 + (size - 1) * p.value }],
  }));
  return <Animated.View pointerEvents="none" style={[style, animated]}>{children}</Animated.View>;
}
