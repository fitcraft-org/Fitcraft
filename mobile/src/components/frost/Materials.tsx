import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Frost materials. Four surfaces and nothing else:
 * - Smoked glass: secondary buttons, chips, the header capsules (real blur on iOS and web).
 * - Deep glass: post cards, showcases, the dock (painted, so long lists stay fast).
 * - Frosted white: where you are (the current page disc, the open tab, selected chips).
 * - Vital light: what you do and achieve (main buttons, given likes, progress).
 */
export const FROST = {
  ink: '#06121F',
  /** The main action: ice blue into the accent and a soft periwinkle (matches gradientPrimary). */
  vital: ['#B8D4FF', '#8DBBFF', '#8C8EFF'] as const,
  frosted: ['rgba(255,255,255,0.95)', 'rgba(210,224,240,0.86)'] as const,
  /** Neutral, like the Glass card: no blue cast. */
  deep: ['rgba(28,36,52,0.80)', 'rgba(20,27,41,0.86)'] as const,
  lightGlass: ['rgba(255,255,255,0.10)', 'rgba(255,255,255,0.03)'] as const,
  deepBorder: 'rgba(255,255,255,0.12)',
  glassBorder: 'rgba(255,255,255,0.13)',
  /** Kept by name for the main action, but a neutral depth shadow now: no coloured glow. */
  vitalGlow: '0 8px 18px rgba(0,0,0,0.35)',
} as const;

/** Real blur only where the platform draws it cheaply; Android gets a solid tint (blur budget). */
const BLUR = Platform.OS === 'ios' || Platform.OS === 'web';

interface SurfaceProps {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  radius?: number;
}

/** Smoked glass: 6% white over blur, a hairline rim and a top highlight. */
export function SmokedGlass({ children, style, radius = 22 }: SurfaceProps) {
  return (
    <View
      style={[
        {
          borderRadius: radius,
          borderWidth: 1,
          borderColor: FROST.glassBorder,
          backgroundColor: BLUR ? 'rgba(255,255,255,0.06)' : 'rgba(22,30,44,0.92)',
          overflow: 'hidden',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12), 0 8px 20px rgba(0,0,0,0.4)',
        },
        style,
      ]}
    >
      {/* The blur carries its own radius: browsers don't clip backdrop blur to a parent's rounded corners. */}
      {BLUR ? <BlurView intensity={24} tint="dark" style={[StyleSheet.absoluteFill, { borderRadius: radius }]} /> : null}
      {children}
    </View>
  );
}

/** Deep glass: the card material. Painted neutral gradient, hairline white rim, soft inner light. */
export function DeepGlass({ children, style, radius = 32 }: SurfaceProps) {
  return (
    <View
      style={[
        {
          borderRadius: radius,
          borderWidth: 1,
          borderColor: FROST.deepBorder,
          overflow: 'hidden',
          boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14), 0 24px 48px rgba(0,0,0,0.45)',
        },
        style,
      ]}
    >
      <LinearGradient colors={FROST.deep} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

/** Light glass for bars and pills that sit inside deep glass. */
export function LightGlass({ children, style, radius = 26 }: SurfaceProps) {
  return (
    <View style={[{ borderRadius: radius, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', overflow: 'hidden', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.14)' }, style]}>
      <LinearGradient colors={FROST.lightGlass} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

/** Frosted white: light and translucent, never an opaque button. Content on it uses FROST.ink. */
export function FrostedWhite({ children, style, radius = 19 }: SurfaceProps) {
  return (
    <View
      style={[
        {
          borderRadius: radius,
          borderWidth: 1,
          borderColor: 'rgba(255,255,255,0.9)',
          overflow: 'hidden',
          boxShadow: 'inset 0 -3px 8px rgba(120,128,140,0.3), 0 6px 16px rgba(0,0,0,0.45)',
        },
        style,
      ]}
    >
      <LinearGradient colors={FROST.frosted} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

/** Vital light: ice blue into the accent and periwinkle, for the main action. Content on it uses FROST.ink. */
export function VitalFill({ children, style, radius = 26 }: SurfaceProps) {
  return (
    <View style={[{ borderRadius: radius, overflow: 'hidden', boxShadow: `${FROST.vitalGlow}, inset 0 1px 0 rgba(255,255,255,0.6)` }, style]}>
      <LinearGradient colors={FROST.vital} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}
