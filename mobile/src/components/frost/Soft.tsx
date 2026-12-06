import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

/**
 * Soft matte: the raised, round surface of the page icons and top-bar
 * buttons. A faint light from the top left and a deep shadow to the bottom
 * right, no outline, no gloss.
 */
export const SOFT = {
  fill: '#181A1F',
  raised: '-3px -3px 8px rgba(255,255,255,0.035), 4px 6px 12px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.07)',
  well: 'inset 2px 3px 7px rgba(0,0,0,0.6), inset -2px -2px 5px rgba(255,255,255,0.03)',
  wellFill: '#111317',
} as const;

export function SoftRaised({ children, radius, style }: { children?: ReactNode; radius: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ borderRadius: radius, backgroundColor: SOFT.fill, boxShadow: SOFT.raised }, style]}>
      <LinearGradient pointerEvents="none" colors={['rgba(255,255,255,0.06)', 'rgba(255,255,255,0)']} start={{ x: 0.1, y: 0 }} end={{ x: 0.8, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius }]} />
      {children}
    </View>
  );
}

/** A track cut into the surface, for switches. */
export function SoftWell({ children, radius, style }: { children?: ReactNode; radius: number; style?: StyleProp<ViewStyle> }) {
  return <View style={[{ borderRadius: radius, backgroundColor: SOFT.wellFill, boxShadow: SOFT.well }, style]}>{children}</View>;
}
