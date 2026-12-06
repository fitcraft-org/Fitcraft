import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useRef } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, runOnJS, useAnimatedProps, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

import { FROST } from './Materials';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** How long a hold takes. Long enough not to fire from a pocket, short enough to feel instant. */
export const HOLD_MS = 650;
const RING = 46;
const R = 21.5;
const C = 2 * Math.PI * R;

/**
 * The start button from the Frost canvas: a frosted white pill with a blue
 * play disc. Hold it and the ring round the disc fills; let go early and it
 * drains back. Screen readers start it with a single activate action.
 */
export function HoldToStart({ label, onStart, disabled, text = 'Hold to start', hint = 'Hold to start recording' }: { label: string; onStart: () => void; disabled?: boolean; text?: string; hint?: string }) {
  const t = useTheme();
  const fill = useSharedValue(0);
  const fired = useRef(false);

  const fire = () => {
    if (fired.current) return;
    fired.current = true;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    onStart();
    fill.set(withTiming(0, { duration: 260 }));
  };

  const ring = useAnimatedProps(() => ({ strokeDashoffset: C * (1 - fill.get()) }));
  const press = useAnimatedStyle(() => ({ transform: [{ scale: 1 - fill.get() * 0.04 }] }));

  return (
    <Pressable
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled }}
      accessibilityActions={[{ name: 'activate', label: 'Start' }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && fire()}
      onPressIn={() => {
        fired.current = false;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        fill.set(
          withTiming(1, { duration: HOLD_MS * (1 - fill.get()), easing: Easing.linear }, (done) => {
            if (done) runOnJS(fire)();
          }),
        );
      }}
      onPressOut={() => {
        if (fired.current) return;
        cancelAnimation(fill);
        fill.set(withTiming(0, { duration: 220, easing: Easing.out(Easing.quad) }));
      }}
      style={{ alignSelf: 'center' }}
    >
      <Animated.View style={[styles.pill, disabled ? { opacity: 0.5 } : null, press]}>
        <LinearGradient colors={FROST.frosted} style={[StyleSheet.absoluteFill, { borderRadius: 26 }]} />
        <View style={styles.disc}>
          <LinearGradient colors={FROST.vital} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: 20 }]} />
          <Svg width={RING} height={RING} style={{ position: 'absolute', left: -3, top: -3 }}>
            <Circle cx={RING / 2} cy={RING / 2} r={R} stroke="rgba(6,18,31,0.15)" strokeWidth={2} fill="none" />
            <AnimatedCircle
              cx={RING / 2}
              cy={RING / 2}
              r={R}
              stroke={FROST.ink}
              strokeWidth={2}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={`${C} ${C}`}
              animatedProps={ring}
              transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
            />
          </Svg>
          {/* Wrapped in a View: on the web a bare <svg> would paint under the gradient above. */}
          <View style={{ width: 15, height: 15, marginLeft: 2 }}>
            <Svg width={15} height={15} viewBox="0 0 24 24">
              <Path fill={FROST.ink} d="M20.4086 9.35258C22.5305 10.5065 22.5305 13.4935 20.4086 14.6474L7.59662 21.6145C5.53435 22.736 3 21.2763 3 18.9671L3 5.0329C3 2.72368 5.53435 1.26402 7.59661 2.38548L20.4086 9.35258Z" />
            </Svg>
          </View>
        </View>
        <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: FROST.ink }}>{text}</Text>
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    height: 52,
    paddingLeft: 6,
    paddingRight: 22,
    borderRadius: 26,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.9)',
    boxShadow: 'inset 0 -3px 8px rgba(110,145,190,0.3), inset 0 1px 0 #FFFFFF, 0 10px 24px rgba(0,0,0,0.5)',
  },
  disc: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
