import { SPORT_CATEGORIES, SPORT_CATEGORY_LABEL, type Activity, type SportCategory } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';

import { INK, Section, StatGrid, type Stat } from '@/components/activity/Parts';
import { ActivityLine } from '@/components/activity/SportsTab';
import { CARD_HAIRLINE, CardHeader } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useActivityHistory, useActivityTotals } from '@/features/crafts/queries';
import { useUnits } from '@/features/me/queries';
import { distanceUnit, distanceValue, formatMinutes } from '@/lib/format';
import { useTheme } from '@/theme';

/** One activity row while it loads: the sport well and two lines, as `ActivityLine` draws them. */
function RowSkeleton() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <Skeleton width={46} height={46} radius={23} />
      <View style={{ flex: 1, gap: 8 }}>
        <Skeleton width="60%" height={18} />
        <Skeleton width="40%" height={14} />
      </View>
    </View>
  );
}

/** "November 2026". */
const monthOf = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

/** Every activity, newest first, grouped by month, with sport filters and totals for the filter. */
export default function AllActivities() {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const [category, setCategory] = useState<SportCategory | null>(null);
  const filter = category ? { category } : {};
  const list = useActivityHistory(filter);
  const totals = useActivityTotals(filter);
  const items = useMemo(() => (list.data?.pages ?? []).flatMap((p) => p.items), [list.data]);
  const months = useMemo(() => {
    const out: { month: string; items: Activity[] }[] = [];
    for (const a of items) {
      const m = monthOf(a.startedAt);
      const last = out[out.length - 1];
      if (last?.month === m) last.items.push(a);
      else out.push({ month: m, items: [a] });
    }
    return out;
  }, [items]);
  const tot = totals.data;
  const hours = tot ? tot.movingSeconds / 3600 : 0;
  // All time in three numbers that always fit: each has its unit and a label.
  const stats: Stat[] = tot
    ? [
        { value: tot.activities.toLocaleString('en-IN'), label: tot.activities === 1 ? 'Activity' : 'Activities', icon: 'run', tone: 'move' },
        hours >= 1
          ? { value: Math.round(hours).toLocaleString('en-IN'), unit: 'h', label: 'Moving time', icon: 'clock', tone: 'move' }
          : { value: String(Math.round(tot.movingSeconds / 60)), unit: 'min', label: 'Moving time', icon: 'clock', tone: 'move' },
        ...(tot.distanceM > 0 ? [{ value: Number(distanceValue(tot.distanceM, units, 0)).toLocaleString('en-IN'), unit: distanceUnit(units), label: 'Distance', icon: 'navigation' as const, tone: 'action' as const }] : []),
        ...(tot.elevationGainM > 0
          ? [{ value: Math.round(units === 'imperial' ? tot.elevationGainM * 3.28084 : tot.elevationGainM).toLocaleString('en-IN'), unit: units === 'imperial' ? 'ft' : 'm', label: 'Climbed', icon: 'mountains' as const, tone: 'move' as const }]
          : tot.kcalEstimate != null
            ? [{ value: `≈${Math.round(tot.kcalEstimate / 1000)}k`, unit: 'kcal', label: 'Energy', icon: 'zap' as const, tone: 'move' as const }]
            : []),
      ]
    : [];

  return (
    <FrostPage scene="activity" title="All activities" fallback="/" onRefresh={() => Promise.all([list.refetch(), totals.refetch()])}>
      <Enter>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {([null, ...SPORT_CATEGORIES.filter((c) => c !== 'other')] as (SportCategory | null)[]).map((c) => {
            const on = category === c;
            return (
              <Pressable
                key={c ?? 'all'}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                accessibilityLabel={c ? SPORT_CATEGORY_LABEL[c] : 'All sports'}
                hitSlop={{ top: 4, bottom: 4 }}
                onPress={() => {
                  void Haptics.selectionAsync().catch(() => undefined);
                  setCategory(c);
                }}
                style={{ height: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center', borderWidth: 1, borderColor: on ? 'rgba(255,255,255,0.9)' : 'rgba(255,255,255,0.12)', backgroundColor: on ? INK.title : 'rgba(255,255,255,0.03)' }}
              >
                <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: on ? t.font.family.semibold : t.font.family.regular, color: on ? '#06121F' : INK.body }}>{c ? SPORT_CATEGORY_LABEL[c] : 'All sports'}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </Enter>

      <Enter index={1}>
        <GlassCard radius={32} tone="move" style={{ padding: 22, gap: 16 }}>
          <CardHeader header icon="trend" tone="move" title="All time" meta={category ? SPORT_CATEGORY_LABEL[category] : 'Every sport'} />
          {totals.isError && !tot ? (
            <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>Totals couldn&apos;t load. Pull down to try again.</Text>
          ) : totals.isLoading || !tot ? (
            <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your totals">
              <Skeleton height={176} radius={16} />
            </SkeletonOut>
          ) : (
            <Enter style={{ gap: 16 }}>
              <StatGrid items={stats} columns={2} size={28} />
              <View style={{ gap: 4, paddingTop: 14, borderTopWidth: 1, borderTopColor: CARD_HAIRLINE }}>
                <Text style={{ fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.meta, color: INK.meta }}>This month</Text>
                <Text style={{ fontSize: 15, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.body, fontVariant: ['tabular-nums'] }}>
                  {tot.month.activities} {tot.month.activities === 1 ? 'activity' : 'activities'} · {formatMinutes(Math.round(tot.month.movingSeconds / 60))}
                  {tot.month.distanceM > 0 ? ` · ${distanceValue(tot.month.distanceM, units, 1)} ${distanceUnit(units)}` : ''}
                </Text>
              </View>
            </Enter>
          )}
        </GlassCard>
      </Enter>

      {list.isError && !items.length ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
      {list.isLoading ? (
        <SkeletonOut style={{ gap: 20, marginTop: 12 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading your activities">
          <Skeleton width={150} height={22} />
          {Array.from({ length: 5 }, (_, i) => (
            <RowSkeleton key={i} />
          ))}
        </SkeletonOut>
      ) : null}
      {!list.isLoading && !list.isError && !items.length ? (
        <EmptyState
          icon="run"
          title="Nothing here yet"
          body={category ? 'No activities in this group. Try All sports.' : 'Your activities appear here once you record or log one.'}
          action={category ? { label: 'All sports', onPress: () => setCategory(null) } : { label: 'Record an activity', onPress: () => router.push('/record') }}
        />
      ) : null}

      {months.length ? (
        <View style={{ gap: 32, marginTop: 12 }}>
          {months.map((m, k) => (
            <Enter key={m.month} index={Math.min(k + 2, 9)}>
              <Section title={m.month} style={{ gap: 6 }}>
                <View>
                  {m.items.map((a, i) => (
                    <View key={a.id}>
                      {i ? <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)', marginLeft: 60 }} /> : null}
                      <ActivityLine a={a} onPress={() => router.push(`/activity/${a.id}`)} />
                    </View>
                  ))}
                </View>
              </Section>
            </Enter>
          ))}
        </View>
      ) : null}

      {list.hasNextPage ? (
        list.isFetchingNextPage ? (
          <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading more activities">
            <RowSkeleton />
          </View>
        ) : (
          <NeuButton label="Show more" icon="chevronDown" height={46} onPress={() => void list.fetchNextPage()} />
        )
      ) : null}
    </FrostPage>
  );
}
