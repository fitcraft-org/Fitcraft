import type { Food } from '@fitcraft/shared';
import { ScrollView, View } from 'react-native';

import { useTheme } from '@/theme';

import { Chip, Stepper, Text } from './ui';

export interface Portion {
  /** Measure id, or 'g' for grams. */
  measureId: string;
  quantity: number;
}

export function portionUnit(food: Food, p: Portion): { label: string; gramsPerUnit: number; measureId?: string } {
  if (p.measureId === 'g') return { label: 'g', gramsPerUnit: 1 };
  const m = food.measures.find((x) => x.id === p.measureId);
  return m ? { label: m.label, gramsPerUnit: m.grams, measureId: m.id } : { label: 'g', gramsPerUnit: 1 };
}

export function portionGrams(food: Food, p: Portion): number {
  return Math.round(portionUnit(food, p).gramsPerUnit * p.quantity * 10) / 10;
}

export function defaultPortion(food: Food): Portion {
  const def = food.measures.find((m) => m.isDefault) ?? food.measures[0];
  return def ? { measureId: def.id, quantity: 1 } : { measureId: 'g', quantity: 100 };
}

/** A measure label for reading after a quantity: "1 katori" → "katori", so "2 katori" never reads "2 × 1 katori". */
export function measureName(label: string): string {
  return label.replace(/^1\s+/, '').trim() || label;
}

/** How a portion reads in a sentence, e.g. "1.5 katori" or "120 g". */
export function portionText(food: Food, p: Portion): string {
  const unit = portionUnit(food, p);
  return unit.label === 'g' ? `${p.quantity} g` : `${p.quantity} ${measureName(unit.label)}`;
}

/** A database measure that is just "grams" — the Grams chip already covers it. */
const isGramMeasure = (m: Food['measures'][number]) => m.grams === 1 && /^(1\s*)?g(ram)?s?$/i.test(m.label.trim());

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Household measures (katori, roti, cup…) or grams, with a quantity stepper. */
export function PortionPicker({ food, value, onChange }: { food: Food; value: Portion; onChange: (p: Portion) => void }) {
  const t = useTheme();
  const isGrams = value.measureId === 'g';
  const unit = portionUnit(food, value);
  const label = { fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: '#A9B6C6' } as const;
  const measures = food.measures.filter((m) => !isGramMeasure(m) || m.id === value.measureId);
  return (
    <View style={{ gap: 24 }}>
      <View style={{ gap: 10 }}>
        <Text style={label}>Measure</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -20 }} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
          {measures.map((m) => (
            <Chip
              key={m.id}
              label={`${cap(measureName(m.label))} · ${Math.round(m.grams)} g`}
              selected={value.measureId === m.id}
              onPress={() => onChange({ measureId: m.id, quantity: value.measureId === 'g' ? 1 : value.quantity })}
            />
          ))}
          <Chip label="Grams" selected={isGrams} onPress={() => onChange({ measureId: 'g', quantity: isGrams ? value.quantity : Math.round(portionGrams(food, value)) || 100 })} />
        </ScrollView>
      </View>
      <View style={{ gap: 10, alignItems: 'center' }}>
        <Text style={[label, { alignSelf: 'flex-start' }]}>Quantity</Text>
        <Stepper
          label={`Quantity in ${unit.label}`}
          value={value.quantity}
          onChange={(q) => onChange({ ...value, quantity: q })}
          step={isGrams ? 10 : 0.5}
          min={isGrams ? 5 : 0.5}
          max={isGrams ? 5000 : 50}
          format={(v) => (isGrams ? `${v} g` : `${v} ${measureName(unit.label)}`)}
        />
        <Text style={{ textAlign: 'center', fontFamily: t.font.family.regular, fontSize: 13.5, lineHeight: 18, minHeight: 18, color: '#8B97A8' }}>{!isGrams ? `≈ ${portionGrams(food, value)} g` : ' '}</Text>
      </View>
    </View>
  );
}
