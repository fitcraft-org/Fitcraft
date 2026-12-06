import { nutrientsForGrams } from '@fitcraft/nutrition';
import { createFoodEntrySchema, type Meal, type UsualMeal } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { ACCENT } from '@/components/frost/Matte';
import { InlineMessage, PressableScale, Text } from '@/components/ui';
import { Hairline, useVaultType, Well } from '@/components/vault/VaultUi';
import { MEAL_LABELS, mealForHour } from '@/features/track/draftStore';
import { entryAmount, useUsualMeals } from '@/features/track/precise';
import { useCreateFoodEntry, useDeleteFoodEntry } from '@/features/track/queries';
import { errorMessage } from '@/lib/api';
import { useKeyedIdempotency } from '@/lib/idempotency';
import { useTheme } from '@/theme';

interface Logged {
  ids: string[];
  meal: Meal;
}

/** The meal slot to log into: the usual one, else the one for this hour. */
const slotFor = (m: UsualMeal, hour: number): Meal => m.meal ?? mealForHour(hour);

/**
 * "Your usual breakfast": meals logged at least three times in 30 days, one
 * tap to log again (with Undo). Quiet when there are none, while loading, or
 * when the server can't say: it's a shortcut, never in the way.
 */
export function UsualMeals({ date, max = 2, hairlineInset = 56 }: { date: string; max?: number; hairlineInset?: number }) {
  const t = useTheme();
  const type = useVaultType();
  const usual = useUsualMeals();
  const create = useCreateFoodEntry();
  const remove = useDeleteFoodEntry();
  const keys = useKeyedIdempotency();
  const [hour] = useState(() => new Date().getHours());
  const [logged, setLogged] = useState<Record<string, Logged>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const list = usual.data ?? [];
  if (!list.length) return null;
  const now = mealForHour(hour);
  const shown = [...list].sort((a, b) => Number(b.meal === now) - Number(a.meal === now) || b.times - a.times).slice(0, max);

  const log = async (m: UsualMeal) => {
    if (busy) return;
    setBusy(m.key);
    setError(null);
    const meal = slotFor(m, hour);
    const ids: string[] = [];
    try {
      for (const [i, it] of m.items.entries()) {
        const def = it.food.measures.find((x) => x.isDefault) ?? it.food.measures[0];
        const amount = entryAmount(it.food, it.grams, def?.label);
        const n = nutrientsForGrams(it.food.per100g, it.grams);
        const input = createFoodEntrySchema.parse({
          idempotencyKey: keys.get(`${m.key}:${date}:${i}`),
          localDate: date,
          meal,
          foodId: it.food.id,
          quantity: amount.quantity,
          measureId: amount.measureId,
          unit: amount.unit,
          grams: it.grams,
          nutrients: { kcal: n.kcal, proteinG: n.proteinG, carbsG: n.carbsG, fatG: n.fatG, fiberG: n.fiberG },
          source: 'search',
          isEstimate: false,
        });
        const entry = await create.mutateAsync(input);
        ids.push(entry.id);
      }
      setLogged((s) => ({ ...s, [m.key]: { ids, meal } }));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    } catch (e) {
      setError(ids.length ? `Logged ${ids.length} of ${m.items.length} items. Tap Log again for the rest. ${errorMessage(e)}` : errorMessage(e));
      if (ids.length) setLogged((s) => ({ ...s, [m.key]: { ids, meal } }));
    } finally {
      setBusy(null);
    }
  };

  const undo = async (m: UsualMeal) => {
    const done = logged[m.key];
    if (!done || busy) return;
    setBusy(m.key);
    setError(null);
    try {
      for (const id of done.ids) await remove.mutateAsync({ id, localDate: date });
      m.items.forEach((_, i) => keys.reset(`${m.key}:${date}:${i}`));
      setLogged((s) => {
        const next = { ...s };
        delete next[m.key];
        return next;
      });
    } catch (e) {
      setError(`Couldn't undo: ${errorMessage(e)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View>
      {shown.map((m) => {
        const done = logged[m.key];
        const complete = done && done.ids.length === m.items.length;
        const slot = MEAL_LABELS[slotFor(m, hour)];
        return (
          <View key={m.key}>
            <Hairline inset={hairlineInset} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 10 }}>
              <Well icon="refresh" size={42} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }} accessible accessibilityLabel={`Your usual ${slot.toLowerCase()}: ${m.title}, about ${Math.round(m.kcal)} kcal, logged ${m.times} times in the last 30 days`}>
                {/* Two lines, so a meal of two foods is never cut off mid-word. */}
                <Text numberOfLines={2} style={type.rowTitle}>
                  {m.title}
                </Text>
                <Text numberOfLines={1} style={type.meta}>
                  {complete ? `Logged to ${slot.toLowerCase()}` : `Your usual ${slot.toLowerCase()} · ${Math.round(m.kcal)} kcal · ${m.times}×`}
                </Text>
              </View>
              {busy === m.key ? (
                <View style={{ width: 64, height: 44, alignItems: 'center', justifyContent: 'center' }}>
                  <ActivityIndicator color={ACCENT.ink} accessibilityLabel={complete ? 'Undoing' : 'Logging'} />
                </View>
              ) : (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={complete ? `Undo logging ${m.title}` : `Log ${m.title} to ${slot.toLowerCase()}`}
                  haptic="light"
                  scaleTo={0.92}
                  disabled={!!busy}
                  onPress={() => void (complete ? undo(m) : log(m))}
                  style={{ minWidth: 64, height: 44, paddingHorizontal: 16, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: complete ? 'transparent' : 'rgba(141,187,255,0.14)' }}
                >
                  <Text style={{ fontFamily: t.font.family.semibold, fontSize: 15, lineHeight: 20, color: ACCENT.ink }}>{complete ? 'Undo' : 'Log'}</Text>
                </PressableScale>
              )}
            </View>
          </View>
        );
      })}
      {error ? <InlineMessage text={error} /> : null}
    </View>
  );
}
