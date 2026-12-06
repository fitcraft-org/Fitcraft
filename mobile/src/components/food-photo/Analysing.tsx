import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { INK } from '@/components/activity/Parts';
import { TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { Text } from '@/components/ui';
import { Hairline } from '@/components/vault/VaultUi';
import { useTheme } from '@/theme';

const STEPS = [
  { title: 'Finding the foods', body: 'The AI names each food and what it sits in' },
  { title: 'Judging portions', body: 'Measured in code against the plate, katori, glass or roti' },
  { title: 'Checking nutrition', body: 'From USDA FoodData Central and standard recipes' },
];

/** A slow light passing over the photo while the estimate runs; still with Reduce Motion. */
function Sweep({ height }: { height: number }) {
  const reduce = useReducedMotion();
  const y = useSharedValue(0);
  useEffect(() => {
    if (reduce) return;
    y.set(withRepeat(withTiming(1, { duration: 2200, easing: Easing.inOut(Easing.quad) }), -1, true));
  }, [reduce, y]);
  const band = useAnimatedStyle(() => ({ transform: [{ translateY: -120 + y.get() * (height + 120) }] }));
  if (reduce) return null;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, band]}>
      <LinearGradient colors={['rgba(185,171,255,0)', 'rgba(185,171,255,0.20)', 'rgba(185,171,255,0)']} style={{ height: 120 }} />
    </Animated.View>
  );
}

/**
 * The honest waiting state. The server does all three steps in one call, and
 * nearly all the time goes on the first (the AI), so that step stays active
 * until the answer arrives; then all three tick together.
 */
export function Analysing({ photoUri, done, describing }: { photoUri: string | null; done: boolean; describing?: boolean }) {
  const t = useTheme();
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (done) return;
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [done]);
  const height = 300;
  return (
    <View style={{ gap: 28 }}>
      {photoUri ? (
        <View style={{ height, borderRadius: 28, overflow: 'hidden', backgroundColor: '#1C1E23' }}>
          <Image source={{ uri: photoUri }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel="Your meal photo" />
          {!done ? <Sweep height={height} /> : null}
        </View>
      ) : null}
      <View style={{ gap: 6, paddingHorizontal: 2 }} accessibilityLiveRegion="polite">
        <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, color: INK.title }}>
          {done ? 'Ready to check' : describing ? 'Estimating from your words' : 'Estimating your meal'}
        </Text>
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 15, lineHeight: 22, color: INK.meta }}>
          {done ? 'Opening your estimate…' : `Usually 10–20 seconds${seconds >= 3 ? ` · ${seconds} s` : ''}`}
        </Text>
      </View>
      <View>
        {STEPS.map((s, i) => {
          const active = !done && i === 0;
          return (
            <View key={s.title}>
              {i ? <Hairline inset={44} /> : null}
              <View
                accessible
                accessibilityLabel={`${s.title}. ${done ? 'Done' : active ? 'In progress' : 'Next'}. ${s.body}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingVertical: 10 }}
              >
                <View style={styles.mark}>
                  {done ? (
                    <View style={[styles.done, { backgroundColor: TONE.reward.soft }]}>
                      <Icon name="check" size={15} color={TONE.reward.ink} strokeWidth={2.6} />
                    </View>
                  ) : active ? (
                    // The step the AI is on: its sparkles twinkle until the step is done.
                    <AnimatedIcon preset="thinking" active size={20} color={TONE.calm.ink} />
                  ) : (
                    <View style={styles.pending} />
                  )}
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: done || active ? INK.title : INK.muted }}>{s.title}</Text>
                  <Text style={{ fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, color: INK.meta }}>{s.body}</Text>
                </View>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { width: 30, alignItems: 'center' },
  done: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  pending: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.22)' },
});
