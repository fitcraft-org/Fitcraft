import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme';

import { PressableScale, Text } from './ui';

const EFFORT_WORDS: Record<number, string> = {
  1: 'Very easy',
  2: 'Easy',
  3: 'Easy',
  4: 'Moderate',
  5: 'Moderate',
  6: 'Somewhat hard',
  7: 'Hard',
  8: 'Hard',
  9: 'Very hard',
  10: 'Max effort',
};

const ROWS = [
  [1, 2, 3, 4, 5],
  [6, 7, 8, 9, 10],
];

/** Perceived effort (RPE) 1–10, optional. Tap the selected value again to clear. */
export function EffortPicker({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space[3] }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: t.space[2] }}>
        <Text variant="label" tone="muted">
          Perceived effort <Text variant="small" tone="subtle">(optional)</Text>
        </Text>
        <Text variant="smallStrong" tone={value ? 'default' : 'subtle'} accessibilityLiveRegion="polite">
          {value ? `${value}/10 · ${EFFORT_WORDS[value]}` : 'Not set'}
        </Text>
      </View>
      <View style={{ gap: t.space[2] }} accessibilityRole="radiogroup" accessibilityLabel="Perceived effort">
        {ROWS.map((row) => (
          <View key={row[0]} style={{ flexDirection: 'row', gap: t.space[2] }}>
            {row.map((n) => {
              const selected = value === n;
              return (
                <PressableScale
                  key={n}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={`${n} of 10, ${EFFORT_WORDS[n]}`}
                  haptic="selection"
                  scaleTo={0.9}
                  onPress={() => onChange(selected ? null : n)}
                  style={[
                    styles.pill,
                    {
                      borderColor: selected ? t.colors.inverse : t.colors.hairline,
                      backgroundColor: selected ? t.colors.inverse : t.colors.surfaceRaised,
                    },
                  ]}
                >
                  <Text variant="bodyStrong" style={{ color: selected ? t.colors.onInverse : t.colors.text, fontVariant: ['tabular-nums'] }}>
                    {n}
                  </Text>
                </PressableScale>
              );
            })}
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text variant="caption" tone="subtle">
          Easy
        </Text>
        <Text variant="caption" tone="subtle">
          Max effort
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flex: 1, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
});
