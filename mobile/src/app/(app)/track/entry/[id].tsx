import { nutrientsForGrams } from '@fitcraft/nutrition';
import { MEALS, type FoodEntry, type Meal } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton, NeuSegment } from '@/components/frost/Matte';
import { NutrientSummary } from '@/components/NutrientSummary';
import { measureName } from '@/components/PortionPicker';
import { foodSourceLabel } from '@/components/Provenance';
import { Button, EmptyState, Enter, InlineMessage, Skeleton, Stepper, Text } from '@/components/ui';
import { Tag, useVaultType } from '@/components/vault/VaultUi';
import { MEAL_LABELS } from '@/features/track/draftStore';
import { useToday } from '@/features/me/queries';
import { useDay, useDeleteFoodEntry, useUpdateFoodEntry } from '@/features/track/queries';
import { errorMessage } from '@/lib/api';
import { useTheme } from '@/theme';

/** Per-100 g values implied by an entry, so a new quantity can be recalculated with @fitcraft/nutrition. */
function per100gOf(e: FoodEntry) {
  const f = e.grams > 0 ? 100 / e.grams : 0;
  const s = (v: number | null) => (v == null ? null : v * f);
  return { kcal: e.kcal * f, proteinG: s(e.proteinG), carbsG: s(e.carbsG), fatG: s(e.fatG), fiberG: s(e.fiberG) };
}

function EditEntry({ entry }: { entry: FoodEntry }) {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  const update = useUpdateFoodEntry();
  const del = useDeleteFoodEntry();
  const [meal, setMeal] = useState<Meal>(entry.meal);
  const [quantity, setQuantity] = useState(entry.quantity);
  const gramsPerUnit = entry.quantity > 0 ? entry.grams / entry.quantity : entry.grams;
  const grams = Math.round(gramsPerUnit * quantity * 10) / 10;
  const nutrients = nutrientsForGrams(per100gOf(entry), grams);
  const isGrams = entry.unit === 'g';
  const unitName = measureName(entry.unit);

  return (
    <FrostPage
      title="Edit entry"
      fallback="/track"
      contentStyle={{ gap: 30 }}
      footerSpace={60}
      footer={
        <View style={{ gap: 10 }}>
          <Button
            label={update.isPending ? 'Saving…' : 'Save changes'}
            size="lg"
            loading={update.isPending}
            onPress={() =>
              update.mutate(
                { id: entry.id, patch: { meal, quantity, grams, nutrients } },
                { onSuccess: () => router.back() },
              )
            }
          />
          <NeuButton
            label={del.isPending ? 'Deleting…' : 'Delete entry'}
            icon="trash"
            disabled={del.isPending}
            onPress={() =>
              Alert.alert('Delete this entry?', `${entry.name} will be removed from ${MEAL_LABELS[entry.meal].toLowerCase()}.`, [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Delete',
                  style: 'destructive',
                  onPress: () => del.mutate({ id: entry.id, localDate: entry.localDate }, { onSuccess: () => router.back(), onError: (e) => Alert.alert("Couldn't delete", errorMessage(e)) }),
                },
              ])
            }
          />
        </View>
      }
    >
      <Enter>
        <View style={{ gap: 8, paddingHorizontal: 2 }}>
          <Text style={[type.label, { color: INK.muted }]}>{foodSourceLabel(entry.source)}</Text>
          <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5, color: INK.title }}>
            {entry.name}
          </Text>
          {entry.isEstimate ? <Tag label="Estimate" icon="info" /> : null}
        </View>
      </Enter>

      <Enter index={1}>
        <GlassCard tone="reward" style={{ padding: 20, gap: 12 }}>
          <NutrientSummary totals={{ ...nutrients, partial: nutrients.proteinG == null || nutrients.carbsG == null || nutrients.fatG == null }} compact />
          <Text style={type.meta}>
            For {isGrams ? `${quantity} g` : `${quantity} ${unitName} (${grams} g)`}
            {entry.isEstimate ? '. Still marked as an estimate because it started from an AI suggestion.' : ''}
          </Text>
        </GlassCard>
      </Enter>

      <Enter index={2}>
        <View style={{ gap: 10, alignItems: 'center' }}>
          <Text style={[type.label, { alignSelf: 'flex-start', color: INK.muted }]}>Quantity ({entry.unit})</Text>
          <Stepper
            label={`Quantity in ${entry.unit}`}
            value={quantity}
            onChange={setQuantity}
            step={isGrams ? 10 : 0.5}
            min={isGrams ? 5 : 0.5}
            max={isGrams ? 5000 : 50}
            format={(v) => (isGrams ? `${v} g` : `${v} ${unitName}`)}
          />
        </View>
      </Enter>

      <Enter index={3}>
        <View style={{ gap: 10 }}>
          <Text style={[type.label, { color: INK.muted }]}>Meal</Text>
          <NeuSegment accessibilityLabel="Meal" options={MEALS.map((m) => ({ key: m, label: MEAL_LABELS[m] }))} value={meal} onChange={setMeal} />
        </View>
      </Enter>
      {update.isError ? <InlineMessage text={errorMessage(update.error)} /> : null}
    </FrostPage>
  );
}

/** The edit screen's shape while the day loads (opened from a link, before the diary was): name, nutrients, quantity, meal. */
function EntrySkeleton() {
  return (
    <FrostPage title="Edit entry" fallback="/track">
      <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading this entry" style={{ gap: 20 }}>
        <View style={{ gap: 10, paddingHorizontal: 2 }}>
          <Skeleton width="30%" height={14} />
          <Skeleton width="70%" height={28} />
        </View>
        <Skeleton height={150} radius={28} />
        <Skeleton width={180} height={52} radius={26} style={{ alignSelf: 'center' }} />
        <Skeleton height={44} radius={22} />
      </View>
    </FrostPage>
  );
}

export default function EntryScreen() {
  const router = useRouter();
  const { today } = useToday();
  const { id, date } = useLocalSearchParams<{ id: string; date?: string }>();
  // From the diary the day is already cached and this is instant; from a link it loads first.
  const day = useDay(date ?? today);
  const found = day.data?.food.entries.find((e) => e.id === id);
  // Keep the last entry seen: after a delete or save the day refetches while this screen is closing, and it shouldn't flash "not found".
  const [kept, setKept] = useState(found);
  if (found && found !== kept) setKept(found);
  const entry = found ?? kept;
  if (!entry && day.isLoading) return <EntrySkeleton />;
  if (!entry) {
    return (
      <FrostPage title="Edit entry" fallback="/track">
        <EmptyState icon="food" title="Entry not found" body="It may have been deleted. Go back to the diary and try again." action={{ label: 'Back to diary', onPress: () => router.back() }} />
      </FrostPage>
    );
  }
  return <EditEntry entry={entry} />;
}
