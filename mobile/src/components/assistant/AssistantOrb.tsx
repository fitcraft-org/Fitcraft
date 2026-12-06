import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { Icon } from '@/components/Icon';
import { LiquidOrb } from '@/components/skia/LiquidOrb';
import { useTheme } from '@/theme';

/**
 * The assistant's face: a glass sphere of blue-to-violet light, drawn live,
 * with a white spark at its centre.
 * `energy` (0–1) rises while the assistant thinks or answers: the light swirls
 * faster and pulses. A faint neutral bloom breathes behind it; reduced motion holds both still.
 */
export function AssistantOrb({ size = 56, energy = 0, ring, halo = true }: { size?: number; energy?: number; ring?: boolean; halo?: boolean }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const breath = useSharedValue(0);
  useEffect(() => {
    if (!reduce && halo) breath.set(withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true));
  }, [breath, reduce, halo]);
  const glow = useAnimatedStyle(() => ({ opacity: 0.35 + 0.25 * breath.get() + 0.2 * energy, transform: [{ scale: 1.05 + 0.12 * breath.get() + 0.1 * energy }] }));

  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      {halo ? <Animated.View pointerEvents="none" style={[styles.halo, { width: size, height: size, borderRadius: size / 2, backgroundColor: 'rgba(140,123,255,0.10)', boxShadow: `0 0 ${Math.round(size * 0.5)}px ${Math.round(size * 0.14)}px rgba(141,150,255,0.22)` }, glow]} /> : null}
      <LiquidOrb size={size} energy={energy} />
      {/* The spark: the assistant's mark, so the orb reads as FitCraft AI at a glance. */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
        <Icon name="sparkleFour" size={Math.round(size * 0.42)} color="#FFFFFF" filled />
      </View>
      {ring ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: size / 2, borderWidth: 2, borderColor: t.colors.accent }]} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  halo: { position: 'absolute' },
});
