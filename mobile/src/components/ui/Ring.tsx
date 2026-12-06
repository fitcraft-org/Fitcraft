import { useEffect, useId, type ReactNode } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, LinearGradient, Stop } from 'react-native-svg';

import { useTheme } from '@/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

export interface RingSpec {
  /** 0–1 (values above 1 are drawn full). */
  progress: number;
  color: string;
  /** Optional second colour for a gradient stroke. */
  colorEnd?: string;
}

function Arc({ cx, r, stroke, spec, track, id, delay }: { cx: number; r: number; stroke: number; spec: RingSpec; track: string; id: string; delay: number }) {
  const reduce = useReducedMotion();
  const circumference = 2 * Math.PI * r;
  const progress = useSharedValue(reduce ? Math.min(1, spec.progress) : 0);

  useEffect(() => {
    const target = Math.max(0, Math.min(1, spec.progress));
    progress.value = reduce ? target : withDelay(delay, withTiming(target, { duration: 1100, easing: Easing.out(Easing.cubic) }));
  }, [spec.progress, reduce, delay, progress]);

  const animatedProps = useAnimatedProps(() => ({ strokeDashoffset: circumference * (1 - progress.value) }));

  return (
    <>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor={spec.color} />
          <Stop offset="1" stopColor={spec.colorEnd ?? spec.color} />
        </LinearGradient>
      </Defs>
      <Circle cx={cx} cy={cx} r={r} stroke={track} strokeWidth={stroke} fill="none" />
      <AnimatedCircle
        cx={cx}
        cy={cx}
        r={r}
        stroke={`url(#${id})`}
        strokeWidth={stroke}
        strokeLinecap="round"
        fill="none"
        strokeDasharray={`${circumference} ${circumference}`}
        animatedProps={animatedProps}
        transform={`rotate(-90 ${cx} ${cx})`}
      />
    </>
  );
}

/**
 * Concentric animated progress rings (outermost first). Used for daily
 * movement, club progress and macros. Always pair with a text value —
 * the ring is never the only way a number is shown.
 */
export function Rings({
  rings,
  size = 140,
  stroke = 12,
  gap = 4,
  children,
  style,
  accessibilityLabel,
}: {
  rings: RingSpec[];
  size?: number;
  stroke?: number;
  gap?: number;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const t = useTheme();
  const cx = size / 2;
  // Gradient ids must be unique on the page: on web every screen in the stack shares one document.
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const track = t.colors.track;
  return (
    <View
      accessible={!!accessibilityLabel}
      accessibilityRole={accessibilityLabel ? 'progressbar' : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}
    >
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        {rings.map((spec, i) => (
          <Arc
            key={i}
            id={`ring-${uid}-${i}`}
            cx={cx}
            r={cx - stroke / 2 - i * (stroke + gap)}
            stroke={stroke}
            spec={spec}
            track={track}
            delay={i * 140}
          />
        ))}
      </Svg>
      {children}
    </View>
  );
}
