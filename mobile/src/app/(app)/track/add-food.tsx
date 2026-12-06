import type { Food, Meal } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View, type TextStyle } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, TONE } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { measureName } from '@/components/PortionPicker';
import { Chip, EmptyState, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text, TextField } from '@/components/ui';
import { Hairline, useVaultType } from '@/components/vault/VaultUi';
import { MEAL_LABELS, useTrackDraft } from '@/features/track/draftStore';
import { useFoodSearch, useRecentFoods } from '@/features/track/queries';
import { useTheme } from '@/theme';

/** Removes the browser focus ring on web; the field draws its own focus border. */
const noWebOutline: TextStyle | undefined = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : undefined;

const SUGGESTIONS = ['idli', 'dal', 'roti', 'paneer', 'rice', 'banana'];

function useDebounced(value: string, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/**
 * The familiar Indian food mark: a green dot in a green square for vegetarian,
 * a brown triangle in a brown square for non-vegetarian. It keeps its own
 * colours on purpose: people read it at a glance, as on a food packet.
 */
const VEG = '#3FBF6F';
const NON_VEG = '#B5653A';
function DietMark({ veg }: { veg: boolean }) {
  const c = veg ? VEG : NON_VEG;
  return (
    <View accessibilityElementsHidden importantForAccessibility="no" style={[styles.diet, { borderColor: c }]}>
      {veg ? (
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: c }} />
      ) : (
        <View style={{ width: 0, height: 0, borderLeftWidth: 3.5, borderRightWidth: 3.5, borderBottomWidth: 6, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderBottomColor: c }} />
      )}
    </View>
  );
}

function FoodRow({ food, onPress }: { food: Food; onPress: () => void }) {
  const t = useTheme();
  const type = useVaultType();
  const def = food.measures.find((m) => m.isDefault) ?? food.measures[0];
  const diet = food.isVegetarian === true ? ', vegetarian' : food.isVegetarian === false ? ', non-vegetarian' : '';
  return (
    <PressableScale accessibilityRole="button" onPress={onPress} accessibilityLabel={`${food.name}${diet}, ${food.per100g.kcal} kcal per 100 grams`} haptic="light" scaleTo={0.985} style={styles.row}>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text numberOfLines={1} style={[type.rowTitle, { flexShrink: 1 }]}>
            {food.name}
          </Text>
          {food.isVegetarian != null ? <DietMark veg={food.isVegetarian} /> : null}
        </View>
        {food.localNames.length ? (
          <Text numberOfLines={1} style={type.meta}>
            {food.localNames.join(' · ')}
          </Text>
        ) : null}
        <Text numberOfLines={1} style={[type.meta, { color: INK.muted }]}>
          <Text style={{ fontFamily: t.font.family.metric, fontSize: 13.5, lineHeight: 18, color: INK.title }}>{Math.round(food.per100g.kcal)} kcal</Text> / 100 g
          {def ? ` · 1 ${measureName(def.label)} ≈ ${Math.round(def.grams)} g` : ''}
        </Text>
      </View>
      <View style={styles.add}>
        <Icon name="plus" size={18} color={ACCENT.ink} strokeWidth={2.4} />
      </View>
    </PressableScale>
  );
}

export default function AddFood() {
  const type = useVaultType();
  const router = useRouter();
  const { meal = 'breakfast', date } = useLocalSearchParams<{ meal?: Meal; date?: string }>();
  const selectFood = useTrackDraft((s) => s.selectFood);
  const [query, setQuery] = useState('');
  const q = useDebounced(query, 350);
  const search = useFoodSearch(q);
  const recent = useRecentFoods();
  const searching = q.trim().length >= 2;

  const open = (food: Food) => {
    selectFood(food);
    router.push({ pathname: '/track/food/portion', params: { meal, date } });
  };

  const data = searching ? (search.data ?? []) : (recent.data ?? []);
  const active = searching ? search : recent;

  return (
    <FrostPage title={`Add to ${(MEAL_LABELS[meal] ?? 'meal').toLowerCase()}`} fallback="/track" keyboard contentStyle={{ gap: 28 }} onRefresh={() => active.refetch()}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
        <TextField
          containerStyle={{ flex: 1 }}
          label="Search foods"
          value={query}
          onChangeText={setQuery}
          placeholder="e.g. idli, dal, paneer"
          autoFocus
          returnKeyType="search"
          autoCorrect={false}
          style={noWebOutline}
          right={search.isFetching ? <ActivityIndicator color={INK.meta} /> : <Icon name="search" size={18} color={INK.meta} />}
        />
        <PressableScale accessibilityRole="button" accessibilityLabel="Scan a barcode" haptic="light" onPress={() => router.push({ pathname: '/track/scan', params: { meal, date } })} style={styles.scan}>
          <Icon name="barcode" size={24} color={TONE.action.ink} />
        </PressableScale>
      </View>

      {data.length ? (
        <View style={{ gap: 6 }}>
          <SectionLabel title={searching ? 'Results' : 'Recent foods'} right={searching ? `${data.length} ${data.length === 1 ? 'result' : 'results'}` : undefined} style={{ marginHorizontal: 2 }} />
          <View>
            {data.map((item, index) => (
              <Enter key={item.id} index={index}>
                {index ? <Hairline /> : null}
                <FoodRow food={item} onPress={() => open(item)} />
              </Enter>
            ))}
          </View>
        </View>
      ) : active.isLoading ? (
        <SkeletonOut style={{ gap: 24 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading foods">
          {[0, 1, 2, 3].map((i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="55%" height={16} />
                <Skeleton width="75%" height={13} />
              </View>
              <Skeleton width={44} height={44} radius={22} />
            </View>
          ))}
        </SkeletonOut>
      ) : active.isError ? (
        <ErrorState error={active.error} onRetry={() => void active.refetch()} />
      ) : searching ? (
        <EmptyState icon="search" title={`No foods match "${q}"`} body="Try a simpler name or a local name (for example 'chapati' or 'roti')." />
      ) : query.trim().length === 1 ? (
        <Text style={[type.body, { marginHorizontal: 2 }]}>Type at least 2 letters to search.</Text>
      ) : (
        <View style={{ gap: 12 }}>
          <EmptyState icon="food" title="No recent foods yet" body="Search above to log your first food. Foods you log show up here for quick re-adding." />
          <Text style={[type.label, { textAlign: 'center', color: INK.muted }]}>Try one of these</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
            {SUGGESTIONS.map((s) => (
              <Chip key={s} label={s} accessibilityHint="Searches for this food" onPress={() => setQuery(s)} />
            ))}
          </View>
        </View>
      )}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  diet: { width: 14, height: 14, borderRadius: 3, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, minHeight: 76 },
  add: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(141,187,255,0.14)' },
  scan: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(141,187,255,0.14)' },
});
