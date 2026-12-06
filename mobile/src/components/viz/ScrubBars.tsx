import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { Text } from '@/components/ui';
import { useTheme } from '@/theme';

function Bar({ pct, index, color, active, radius }: { pct: number; index: number; color: string; active: boolean; radius: number }) {
  const reduce = useReducedMotion();
  const h = useSharedValue(reduce ? pct : 0);
  useEffect(() => {
    h.value = reduce ? pct : withDelay(index * 45, withTiming(pct, { duration: 700, easing: Easing.out(Easing.cubic) }));
  }, [pct, index, reduce, h]);
  const style = useAnimatedStyle(() => ({ height: `${Math.max(0.04, h.value) * 100}%` }));
  return <Animated.View style={[{ width: '100%', borderRadius: radius, backgroundColor: color, opacity: active ? 1 : 0.92 }, style]} />;
}

/**
 * Rounded bars you can touch: drag sideways (or tap) to read each bar's value
 * in a tooltip above it. Colours are passed in so the chart sits on any card.
 */
export function ScrubBars({
  values,
  labels,
  format,
  height = 120,
  barColor,
  dimColor,
  labelColor,
  tipColor,
  tipTextColor,
  selected: initial,
  a11yUnit,
}: {
  values: number[];
  labels: string[];
  format: (v: number) => string;
  height?: number;
  barColor: string;
  dimColor: string;
  labelColor: string;
  tipColor: string;
  tipTextColor: string;
  /** Bar highlighted when nobody is touching (default: the last). */
  selected?: number;
  a11yUnit: string;
}) {
  const t = useTheme();
  const [w, setW] = useState(0);
  const resting = initial ?? values.length - 1;
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...values);
  const slot = w / Math.max(1, values.length);
  const shown = active ?? resting;

  const pick = (x: number) => {
    const i = Math.max(0, Math.min(values.length - 1, Math.floor(x / Math.max(1, slot))));
    if (i !== active) void Haptics.selectionAsync();
    setActive(i);
  };
  const pan = Gesture.Pan()
    .activeOffsetX([-6, 6])
    .failOffsetY([-14, 14])
    .runOnJS(true)
    .onStart((e) => pick(e.x))
    .onUpdate((e) => pick(e.x))
    .onFinalize(() => setActive(null));
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => pick(e.x));

  const barW = Math.min(30, slot * 0.56);
  const tipLeft = Math.max(0, Math.min(w - 64, shown * slot + slot / 2 - 32));
  const tipBottom = (values[shown]! / max) * (height - 30) + 26;

  return (
    <GestureDetector gesture={Gesture.Exclusive(pan, tap)}>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={values.map((v, i) => `${labels[i]}: ${format(v)} ${a11yUnit}`).join(', ')}
        onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
        style={{ height: height + 26 }}
      >
        {w > 0 ? (
          <>
            <View style={{ flexDirection: 'row', height, alignItems: 'flex-end', paddingTop: 30 }}>
              {values.map((v, i) => (
                <View key={i} style={{ width: slot, height: '100%', alignItems: 'center', justifyContent: 'flex-end' }}>
                  <View style={{ width: barW, height: '100%', justifyContent: 'flex-end' }}>
                    <Bar pct={v / max} index={i} color={i === shown ? barColor : dimColor} active={i === shown} radius={barW / 2} />
                  </View>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', marginTop: 8 }}>
              {labels.map((l, i) => (
                <Text key={i} variant="caption" align="center" style={{ width: slot, color: labelColor, opacity: i === shown ? 1 : 0.7, fontFamily: i === shown ? t.font.family.bold : t.font.family.medium }}>
                  {l}
                </Text>
              ))}
            </View>
            <View pointerEvents="none" style={{ position: 'absolute', left: tipLeft, bottom: tipBottom, width: 64, alignItems: 'center' }}>
              <View style={{ backgroundColor: tipColor, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
                <Text variant="caption" style={{ color: tipTextColor, fontFamily: t.font.family.bold }} numberOfLines={1}>
                  {format(values[shown]!)}
                </Text>
              </View>
            </View>
          </>
        ) : null}
      </View>
    </GestureDetector>
  );
}
