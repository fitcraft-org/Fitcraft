import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { Easing, useAnimatedProps, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';

import { ACCENT } from '@/components/frost/Matte';
import { PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme';

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Three macros, one colour family: the accent, a deeper accent and a soft white. */
const MACRO = { protein: ACCENT.ink, carbs: '#5C80B8', fat: 'rgba(238,243,249,0.55)' } as const;

interface Slice {
  key: string;
  label: string;
  grams: number | null;
  kcal: number;
  color: string;
}

function Segment({ cx, r, stroke, from, share, color, delay, dim }: { cx: number; r: number; stroke: number; from: number; share: number; color: string; delay: number; dim: boolean }) {
  const reduce = useReducedMotion();
  const circ = 2 * Math.PI * r;
  const gap = share > 0.02 ? 0.012 : 0;
  const target = Math.max(0, share - gap);
  const len = useSharedValue(reduce ? target : 0);
  useEffect(() => {
    len.value = reduce ? target : withDelay(delay, withTiming(target, { duration: 800, easing: Easing.out(Easing.cubic) }));
  }, [target, delay, reduce, len]);
  const props = useAnimatedProps(() => ({ strokeDasharray: `${len.value * circ} ${circ}` }));
  return (
    <AnimatedCircle
      cx={cx}
      cy={cx}
      r={r}
      stroke={color}
      strokeWidth={stroke}
      fill="none"
      opacity={dim ? 0.3 : 1}
      animatedProps={props}
      transform={`rotate(${from * 360 - 90} ${cx} ${cx})`}
    />
  );
}

/**
 * Energy split by macro (protein and carbs 4 kcal/g, fat 9 kcal/g). Tap a
 * slice or a legend row to read that nutrient; tap again to see the total.
 */
export function MacroDonut({ kcal, proteinG, carbsG, fatG, size = 164 }: { kcal: number; proteinG: number | null; carbsG: number | null; fatG: number | null; size?: number }) {
  const t = useTheme();
  const [sel, setSel] = useState<string | null>(null);
  const slices: Slice[] = [
    { key: 'protein', label: 'Protein', grams: proteinG, kcal: (proteinG ?? 0) * 4, color: MACRO.protein },
    { key: 'carbs', label: 'Carbs', grams: carbsG, kcal: (carbsG ?? 0) * 4, color: MACRO.carbs },
    { key: 'fat', label: 'Fat', grams: fatG, kcal: (fatG ?? 0) * 9, color: MACRO.fat },
  ];
  const sum = slices.reduce((a, s) => a + s.kcal, 0) || 1;
  const cx = size / 2;
  const stroke = 20;
  const r = cx - stroke / 2 - 2;
  let acc = 0;
  const arcs = slices.map((s) => {
    const from = acc;
    acc += s.kcal / sum;
    return { ...s, from, share: s.kcal / sum };
  });
  const current = arcs.find((a) => a.key === sel) ?? null;

  const choose = (key: string | null) => {
    void Haptics.selectionAsync();
    setSel((prev) => (prev === key ? null : key));
  };
  const tap = Gesture.Tap()
    .runOnJS(true)
    .onEnd((e) => {
      const d = Math.hypot(e.x - cx, e.y - cx);
      if (d < r - stroke || d > r + stroke) return choose(null);
      const a = (Math.atan2(e.y - cx, e.x - cx) + Math.PI / 2 + 2 * Math.PI) % (2 * Math.PI);
      const f = a / (2 * Math.PI);
      const hit = arcs.find((x) => f >= x.from && f < x.from + x.share);
      choose(hit?.key ?? null);
    });

  return (
    <View style={styles.row}>
      <GestureDetector gesture={tap}>
        <View accessible accessibilityRole="image" accessibilityLabel={arcs.map((a) => `${a.label} ${a.grams == null ? 'not available' : `${Math.round(a.grams)} grams`}, ${Math.round(a.share * 100)} percent of energy`).join('; ')} style={{ width: size, height: size }}>
          <Svg width={size} height={size}>
            <Circle cx={cx} cy={cx} r={r} stroke={t.colors.track} strokeWidth={stroke} fill="none" />
            {arcs.map((a, i) => (
              <Segment key={a.key} cx={cx} r={r} stroke={stroke} from={a.from} share={a.share} color={a.color} delay={i * 120} dim={!!sel && sel !== a.key} />
            ))}
          </Svg>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
            {current ? (
              <>
                <Text variant="metric" style={{ fontSize: 28, lineHeight: 32 }}>
                  {current.grams == null ? '–' : `${Math.round(current.grams)}g`}
                </Text>
                <Text variant="caption" tone="subtle">
                  {current.label} · {Math.round(current.share * 100)}%
                </Text>
              </>
            ) : (
              <>
                <Text variant="metric" style={{ fontSize: 28, lineHeight: 32 }}>
                  {Math.round(kcal).toLocaleString('en-IN')}
                </Text>
                <Text variant="caption" tone="subtle">
                  kcal
                </Text>
              </>
            )}
          </View>
        </View>
      </GestureDetector>
      <View style={{ flex: 1, gap: 8 }}>
        {arcs.map((a) => (
          <PressableScale
            key={a.key}
            accessibilityRole="button"
            accessibilityState={{ selected: sel === a.key }}
            accessibilityLabel={`${a.label}: ${a.grams == null ? 'not available' : `${Math.round(a.grams)} grams`}`}
            scaleTo={0.97}
            onPress={() => choose(a.key)}
            style={[styles.legend, { backgroundColor: sel === a.key ? t.colors.surfaceRaised : 'transparent' }]}
          >
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: a.color, borderWidth: a.key === 'fat' ? StyleSheet.hairlineWidth : 0, borderColor: t.colors.borderStrong }} />
            <Text variant="small" tone="muted" style={{ flex: 1 }}>
              {a.label}
            </Text>
            <Text variant="smallStrong">{a.grams == null ? '–' : `${Math.round(a.grams)} g`}</Text>
          </PressableScale>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  center: { alignItems: 'center', justifyContent: 'center' },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, paddingVertical: 9, borderRadius: 12 },
});
