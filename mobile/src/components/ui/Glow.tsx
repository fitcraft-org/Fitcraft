import type { Gradient } from '@fitcraft/ui-tokens';
import { Image, type ImageSource } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';

import { Aurora } from '@/components/skia/Aurora';
import { useTheme } from '@/theme';

/** Retired decoration from an earlier look; renders nothing. */
export function GlowOrb(_props: { color: string; size?: number; opacity?: number; style?: StyleProp<ViewStyle> }) {
  return null;
}

/**
 * The backdrop behind the top of a screen: a very faint, slow light in the
 * accent family (drawn live, paused while the screen is hidden) and, when a
 * photo is given, that photo blurred and dimmed to graphite so glass cards
 * read over it. It fades into the matte background, so the screen stays calm.
 */
export function HeroBackdrop({
  height = 460,
  photo,
  blur = 22,
  dim = 0.5,
  aurora = true,
}: {
  height?: number;
  tone?: 'primary' | 'energy' | 'calm';
  photo?: ImageSource | number;
  blur?: number;
  dim?: number;
  aurora?: boolean;
}) {
  const t = useTheme();
  const { width } = useWindowDimensions();
  const focused = useIsFocused();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { height, overflow: 'hidden' }]} importantForAccessibility="no-hide-descendants">
      <LinearGradient colors={t.colors.gradientHero} style={StyleSheet.absoluteFill} />
      {photo ? (
        <>
          <Image source={photo} blurRadius={blur} contentFit="cover" transition={400} style={[StyleSheet.absoluteFill, { opacity: 0.85 }]} accessible={false} />
          <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(20, 21, 25,${dim})` }]} />
        </>
      ) : null}
      {aurora && focused ? (
        <View style={[StyleSheet.absoluteFill, { opacity: photo ? 0.5 : 1 }]}>
          <Aurora width={width} height={height} background={t.colors.background} />
        </View>
      ) : null}
      <LinearGradient colors={[`${t.colors.background}00`, t.colors.background]} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: height * 0.55 }} />
    </View>
  );
}

/** A gradient-filled container (e.g. hero cards, primary buttons). */
export function GradientFill({
  colors,
  children,
  style,
  start = { x: 0, y: 0 },
  end = { x: 1, y: 1 },
}: {
  colors: Gradient;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  start?: { x: number; y: number };
  end?: { x: number; y: number };
}) {
  return (
    <LinearGradient colors={colors} start={start} end={end} style={style}>
      {children}
    </LinearGradient>
  );
}
