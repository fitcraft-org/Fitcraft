import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, FadeInDown, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ACCENT } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Button, PressableScale, Text } from '@/components/ui';
import { PHOTOS } from '@/lib/photos';
import { useTheme } from '@/theme';

const LOGO_MARK = require('../../../assets/brand/logo-mark.png');
const LOGO_WORD = require('../../../assets/brand/logo-word.png');

const SLIDES = [
  { photo: PHOTOS.hero, lines: ['Move', 'every day,'], accent: 'together.', body: 'Record runs and rides, follow guided sessions, log food and water — in one calm app.' },
  { photo: PHOTOS.groupRun, lines: ['Show up', 'with your'], accent: 'club.', body: '40-day clubs with people on the same day as you. A missed day never wipes your progress.' },
  { photo: PHOTOS.trail, lines: ['Small steps,', 'real'], accent: 'progress.', body: 'Streaks with grace days, honest estimates you confirm, and verified experts when you need them.' },
] as const;

/**
 * One photo layer per slide, all stacked under the content. The active one
 * fades in and slowly zooms (a gentle Ken Burns); Reduce Motion skips the zoom.
 */
function Slide({ photo, active }: { photo: number; active: boolean }) {
  const reduce = useReducedMotion();
  const o = useSharedValue(active ? 1 : 0);
  const z = useSharedValue(1);
  useEffect(() => {
    o.value = withTiming(active ? 1 : 0, { duration: 1000, easing: Easing.inOut(Easing.quad) });
    if (active && !reduce) {
      z.value = 1;
      z.value = withTiming(1.12, { duration: 7000, easing: Easing.out(Easing.quad) });
    }
  }, [active, reduce, o, z]);
  const style = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ scale: z.value }] }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Image source={photo} style={StyleSheet.absoluteFill} contentFit="cover" />
    </Animated.View>
  );
}

export default function Welcome() {
  const t = useTheme();
  const router = useRouter();
  const [i, setI] = useState(0);

  useEffect(() => {
    const id = setInterval(() => setI((n) => (n + 1) % SLIDES.length), 5200);
    return () => clearInterval(id);
  }, []);

  const s = SLIDES[i]!;

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.background }}>
      {SLIDES.map((sl, n) => (
        <Slide key={n} photo={sl.photo} active={n === i} />
      ))}
      <LinearGradient colors={['rgba(20,21,25,0.55)', 'rgba(20,21,25,0.1)', 'rgba(20,21,25,0.7)', 'rgba(20,21,25,0.96)']} locations={[0, 0.3, 0.62, 1]} style={StyleSheet.absoluteFill} />
      <SafeAreaView style={{ flex: 1 }}>
        <View style={{ flex: 1, paddingHorizontal: t.space[6], paddingBottom: t.space[4], justifyContent: 'space-between' }}>
          <Animated.View entering={FadeInDown.duration(700)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: t.space[3] }} accessible accessibilityRole="header" accessibilityLabel="FitCraft">
            <Image source={LOGO_MARK} style={{ width: 52, height: 34 }} contentFit="contain" />
            <Image source={LOGO_WORD} style={{ width: 132, height: 23 }} contentFit="contain" />
          </Animated.View>

          <View style={{ gap: t.space[5] }}>
            <Animated.View key={i} entering={FadeInDown.duration(650).easing(Easing.out(Easing.cubic))} style={{ gap: t.space[3] }}>
              <View>
                {s.lines.map((l) => (
                  <Text key={l} style={[styles.headline, { fontFamily: t.font.family.displayHeavy, color: t.colors.text }]}>
                    {l}
                  </Text>
                ))}
                <View style={[styles.highlight, { backgroundColor: t.colors.inverse }]}>
                  <Text style={[styles.headline, { fontFamily: t.font.family.displayHeavy, color: t.colors.onInverse }]}>{s.accent}</Text>
                </View>
              </View>
              <Text style={{ fontFamily: t.font.family.regular, fontSize: 16, lineHeight: 24, color: '#C8D3E0' }}>{s.body}</Text>
            </Animated.View>

            <View style={{ flexDirection: 'row', gap: 6 }} accessibilityLabel={`Slide ${i + 1} of ${SLIDES.length}`}>
              {SLIDES.map((_, n) => (
                <PressableScale key={n} accessibilityRole="button" accessibilityLabel={`Show slide ${n + 1}`} accessibilityState={{ selected: n === i }} onPress={() => setI(n)} hitSlop={18}>
                  <View style={{ width: n === i ? 28 : 8, height: 8, borderRadius: 4, backgroundColor: n === i ? ACCENT.ink : 'rgba(255,255,255,0.35)' }} />
                </PressableScale>
              ))}
            </View>

            <View style={{ gap: 6 }}>
              <Button label="Get started" size="lg" trailingIcon="arrowRight" onPress={() => router.push('/email')} />
              <Button label="I already have an account" variant="ghost" onPress={() => router.push('/email')} />
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 6 }}>
                <Icon name="lock" size={13} color="#A9B6C6" />
                <Text style={{ flexShrink: 1, textAlign: 'center', fontFamily: t.font.family.regular, fontSize: 13, lineHeight: 18, color: '#A9B6C6' }}>Your health records are private by default. You choose what to share.</Text>
              </View>
            </View>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  headline: { fontSize: 50, lineHeight: 56, letterSpacing: -1.5 },
  highlight: { alignSelf: 'flex-start', paddingHorizontal: 10, borderRadius: 6, marginTop: 4 },
});
