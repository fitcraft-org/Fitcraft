import type { NutrientTotals } from '@fitcraft/shared';
import { StyleSheet, View } from 'react-native';

import { ACCENT } from '@/components/frost/Matte';
import { formatGrams } from '@/lib/format';
import { useTheme } from '@/theme';

import { AnimatedNumber, Rings, Text } from './ui';

/** Three macros, one colour family: the accent, a deeper accent and a soft white. The small swatches are the chart's legend. */
const MACRO = { protein: ACCENT.ink, carbs: '#5C80B8', fat: 'rgba(238,243,249,0.55)' } as const;

/**
 * Intake totals with macros. Unknown macros show "—", partial totals are
 * labelled. The ring shows each macro's share of energy (4/4/9 kcal per gram),
 * computed from logged values only — it is not a target.
 */
export function NutrientSummary({ totals, compact, label = 'Eaten' }: { totals: NutrientTotals; compact?: boolean; /** Overline above the full summary's kcal. */ label?: string }) {
  const t = useTheme();
  const macros = [
    { label: 'Protein', grams: totals.proteinG, kcalPerG: 4, color: MACRO.protein },
    { label: 'Carbs', grams: totals.carbsG, kcalPerG: 4, color: MACRO.carbs },
    { label: 'Fat', grams: totals.fatG, kcalPerG: 9, color: MACRO.fat },
  ];
  const macroKcal = macros.reduce((s, m) => s + (m.grams ?? 0) * m.kcalPerG, 0);
  const share = (m: (typeof macros)[number]) => (macroKcal > 0 ? ((m.grams ?? 0) * m.kcalPerG) / macroKcal : 0);

  if (compact) {
    return (
      <View style={{ gap: t.space[3] }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
          <AnimatedNumber value={Math.round(totals.kcal)} variant="metric" style={{ fontSize: 34, lineHeight: 38 }} accessibilityLabel={`${Math.round(totals.kcal)} kcal`} duration={500} />
          <Text style={{ fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: '#A9B6C6' }}>kcal</Text>
        </View>
        {/* Energy split bar: each macro's share of energy from logged values. */}
        <View style={[styles.splitBar, { backgroundColor: 'rgba(255,255,255,0.08)' }]} importantForAccessibility="no-hide-descendants">
          {macros.map((m) => (share(m) > 0 ? <View key={m.label} style={{ flex: share(m), backgroundColor: m.color }} /> : null))}
        </View>
        <View style={{ flexDirection: 'row', gap: t.space[4], flexWrap: 'wrap' }}>
          {macros.map((m) => (
            <View key={m.label} accessible accessibilityLabel={`${m.label}: ${m.grams == null ? 'not known' : formatGrams(m.grams)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: m.color }} />
              <Text style={{ fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, color: '#A9B6C6' }}>{m.label}</Text>
              <Text style={{ fontFamily: t.font.family.metric, fontSize: 14, lineHeight: 18, color: '#EEF3F9', fontVariant: ['tabular-nums'] }}>{m.grams == null ? '—' : formatGrams(m.grams)}</Text>
            </View>
          ))}
        </View>
        {totals.partial ? (
          <Text style={{ fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, color: '#A9B6C6' }}>Some macros aren&apos;t known for this food, so totals may be low.</Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={{ gap: t.space[3] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[4] }}>
        <Rings size={112} stroke={10} accessibilityLabel="Energy split by macro" rings={macros.map((m) => ({ progress: share(m), color: m.color }))}>
          <Text style={{ fontFamily: t.font.family.medium, fontSize: 13, lineHeight: 17, color: '#A9B6C6' }}>Split</Text>
        </Rings>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: '#A9B6C6' }}>{label}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
            <AnimatedNumber value={totals.kcal} variant="hero" style={{ fontSize: 45, lineHeight: 50 }} />
            <Text style={{ fontFamily: t.font.family.medium, fontSize: 16, lineHeight: 21, color: '#A9B6C6' }}>kcal</Text>
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {macros.map((m) => (
          <View key={m.label} accessible accessibilityLabel={`${m.label}: ${m.grams == null ? 'not known' : formatGrams(m.grams)}`} style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: m.color }} />
              <Text style={{ fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: '#A9B6C6' }}>{m.label}</Text>
            </View>
            <Text variant="metric" style={{ fontSize: 20, lineHeight: 24 }}>
              {m.grams == null ? '—' : formatGrams(m.grams)}
            </Text>
          </View>
        ))}
      </View>
      {totals.partial ? (
        <Text style={{ fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, color: '#A9B6C6' }}>Partial: some foods don&apos;t have full macro data, so these totals may be low.</Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  splitBar: { flexDirection: 'row', height: 6, borderRadius: 3, overflow: 'hidden', gap: 2 },
});
