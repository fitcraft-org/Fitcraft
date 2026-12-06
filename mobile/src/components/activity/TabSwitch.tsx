import * as Haptics from 'expo-haptics';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { materials, springs } from '@fitcraft/ui-tokens';

import { WELL } from '@/components/frost/Matte';
import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

import { INK } from './Parts';

const PAD = 4;
const GAP = 4;

/**
 * The Activity page switch: a well cut into the surface with one raised
 * matte pill that slides to the chosen tab (a soft tick under the finger).
 */
export function TabSwitch<T extends string>({ options, value, onChange, height = 46 }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void; height?: number }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const [width, setWidth] = useState(0);
  const index = Math.max(0, options.findIndex((o) => o.key === value));
  const cell = width ? (width - PAD * 2 - GAP * (options.length - 1)) / options.length : 0;
  const x = useSharedValue(0);

  useEffect(() => {
    const to = index * (cell + GAP);
    x.set(reduce || !cell ? withTiming(to, { duration: 0 }) : withSpring(to, springs.snappy));
  }, [index, cell, reduce, x]);

  const pill = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));

  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[styles.well, { height, borderRadius: height / 2 }]}
    >
      {cell ? (
        <Animated.View pointerEvents="none" style={[styles.pill, { width: cell, height: height - PAD * 2, borderRadius: (height - PAD * 2) / 2 }, pill]}>
          <LinearGradient colors={['rgba(255,255,255,0.07)', 'rgba(255,255,255,0)']} locations={[0, 0.8]} style={[StyleSheet.absoluteFill, { borderRadius: (height - PAD * 2) / 2 }]} />
        </Animated.View>
      ) : null}
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            onPress={() => {
              if (on) return;
              void Haptics.selectionAsync().catch(() => undefined);
              onChange(o.key);
            }}
            style={[styles.cell, { height: height - PAD * 2 }]}
          >
            <Text numberOfLines={1} style={{ fontSize: 14, lineHeight: 18, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? INK.title : INK.muted }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  well: { flexDirection: 'row', alignItems: 'center', padding: PAD, gap: GAP, backgroundColor: '#0B111B', borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)', boxShadow: WELL },
  pill: { position: 'absolute', left: PAD, top: PAD, backgroundColor: '#161D29', borderWidth: 1, borderColor: 'rgba(255,255,255,0.075)', boxShadow: materials.raised.shadow },
  cell: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
