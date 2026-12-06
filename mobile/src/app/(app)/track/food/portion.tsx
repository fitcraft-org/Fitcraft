import { nutrientsForGrams } from '@fitcraft/nutrition';
import { createFoodEntrySchema, MEALS, type Meal } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuSegment } from '@/components/frost/Matte';
import { NutrientSummary } from '@/components/NutrientSummary';
import { defaultPortion, portionGrams, portionText, portionUnit, PortionPicker, type Portion } from '@/components/PortionPicker';
import { Button, EmptyState, Enter, InlineMessage, Text } from '@/components/ui';
import { useVaultType } from '@/components/vault/VaultUi';
import { useToday } from '@/features/me/queries';
import { MEAL_LABELS, useTrackDraft } from '@/features/track/draftStore';
import { dataSourceLabel } from '@/features/track/precise';
import { useCreateFoodEntry } from '@/features/track/queries';
import { errorMessage } from '@/lib/api';
import { useIdempotencyKey } from '@/lib/idempotency';
import { isoWithOffset } from '@/lib/time';
import { useTheme } from '@/theme';

export default function FoodPortion() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const params = useLocalSearchParams<{ meal?: Meal; date?: string }>();
  const { today } = useToday();
  const food = useTrackDraft((s) => s.selectedFood);
  const via = useTrackDraft((s) => s.selectedVia);
  const create = useCreateFoodEntry();
  const key = useIdempotencyKey();
  const [meal, setMeal] = useState<Meal>(params.meal ?? 'breakfast');
  const [portion, setPortion] = useState<Portion | null>(() => (food ? defaultPortion(food) : null));

  if (!food || !portion) {
    return (
      <FrostPage title="Add food" fallback="/track">
        <EmptyState icon="search" title="Choose a food first" action={{ label: 'Search foods', onPress: () => router.back() }} />
      </FrostPage>
    );
  }

  const grams = portionGrams(food, portion);
  const nutrients = nutrientsForGrams(food.per100g, grams);
  const unit = portionUnit(food, portion);
  const date = params.date ?? today;

  const save = () => {
    const parsed = createFoodEntrySchema.safeParse({
      idempotencyKey: key.get(),
      localDate: date,
      meal,
      eatenAt: date === today ? isoWithOffset(new Date()) : undefined,
      foodId: food.id,
      quantity: portion.quantity,
      measureId: unit.measureId,
      unit: unit.label,
      grams,
      nutrients,
      source: via,
      isEstimate: false,
    });
    if (!parsed.success) return;
    create.mutate(parsed.data, {
      onSuccess: () => {
        key.reset();
        router.dismissTo('/track');
      },
    });
  };

  return (
    <FrostPage
      title="Add food"
      fallback="/track"
      footer={<Button label={create.isPending ? 'Adding…' : `Add to ${MEAL_LABELS[meal].toLowerCase()}`} icon="plus" size="lg" loading={create.isPending} onPress={save} />}
      contentStyle={{ gap: 30 }}
    >
      <Enter>
        <View style={{ gap: 6, paddingHorizontal: 2 }}>
          <Text style={[type.label, { color: INK.muted }]}>
            {food.isVegetarian === true ? 'Vegetarian · ' : food.isVegetarian === false ? 'Non-vegetarian · ' : ''}
            {Math.round(food.per100g.kcal)} kcal per 100 g
          </Text>
          <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5, color: INK.title }}>
            {food.name}
          </Text>
          {food.localNames.length ? <Text style={type.meta}>Also called {food.localNames.join(', ')}</Text> : null}
        </View>
      </Enter>

      <Enter index={1}>
        <GlassCard tone="reward" style={{ padding: 20, gap: 12 }}>
          <NutrientSummary totals={{ ...nutrients, partial: nutrients.proteinG == null || nutrients.carbsG == null || nutrients.fatG == null }} compact />
          <Text style={type.meta}>
            For {portionText(food, portion)}
            {unit.label === 'g' ? '' : ` (${grams} g)`}. Calculated from {dataSourceLabel(food.source ?? food.dataSource) ?? 'food database'} values.
          </Text>
        </GlassCard>
      </Enter>

      <Enter index={2}>
        <PortionPicker food={food} value={portion} onChange={setPortion} />
      </Enter>

      <Enter index={3}>
        <View style={{ gap: 10 }}>
          <Text style={[type.label, { color: INK.muted }]}>Meal</Text>
          <NeuSegment accessibilityLabel="Meal" options={MEALS.map((m) => ({ key: m, label: MEAL_LABELS[m] }))} value={meal} onChange={setMeal} />
        </View>
      </Enter>
      {create.isError ? <InlineMessage text={errorMessage(create.error)} /> : null}
    </FrostPage>
  );
}
