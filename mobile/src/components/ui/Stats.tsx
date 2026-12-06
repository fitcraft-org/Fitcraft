import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { useTheme } from '@/theme';

import { Text } from './Text';

export interface StatItem {
  label: string;
  value: string;
  /** Unit shown smaller after the value, e.g. "km". */
  unit?: string;
  /** Extra element under the value, e.g. an Estimate badge. */
  note?: ReactNode;
}

/** Grid of labelled values in large numerals. */
export function StatGrid({ items, columns = 3 }: { items: StatItem[]; columns?: 2 | 3 }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: t.space[4] }}>
      {items.map((s) => (
        <View
          key={s.label}
          accessible
          accessibilityLabel={`${s.label}: ${s.value}${s.unit ? ` ${s.unit}` : ''}`}
          style={{ width: `${100 / columns}%`, paddingRight: t.space[2], gap: 2 }}
        >
          <Text variant="overline" numberOfLines={1} style={{ color: '#A3AEBD' }}>
            {s.label}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 3 }}>
            <Text variant="metric" style={{ fontSize: 26, lineHeight: 29 }} numberOfLines={1} adjustsFontSizeToFit>
              {s.value}
            </Text>
            {s.unit ? (
              <Text variant="smallStrong" tone="subtle">
                {s.unit}
              </Text>
            ) : null}
          </View>
          {s.note}
        </View>
      ))}
    </View>
  );
}

/** Progress bar with an animated fill in the one accent and an accessible value. `track` overrides the empty colour (e.g. on cream). */
export function ProgressBar({ value, max, label, height = 8, track }: { value: number; max: number; label: string; height?: number; track?: string }) {
  const t = useTheme();
  const reduce = useReducedMotion();
  const pct = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const w = useSharedValue(reduce ? pct : 0);
  useEffect(() => {
    w.value = reduce ? pct : withTiming(pct, { duration: 900, easing: Easing.out(Easing.cubic) });
  }, [pct, reduce, w]);
  const fill = useAnimatedStyle(() => ({ width: `${w.value * 100}%` }));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max, now: value }}
      style={{ height, borderRadius: height / 2, backgroundColor: track ?? t.colors.track, overflow: 'hidden' }}
    >
      <Animated.View style={[{ height, borderRadius: height / 2, backgroundColor: t.colors.accent }, fill]} />
    </View>
  );
}
