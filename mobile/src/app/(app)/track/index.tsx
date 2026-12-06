import { MEALS, type DaySummary, type FoodEntry, type Meal } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { StatBlock } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { ACCENT, TONE } from '@/components/frost/Matte';
import { PendingMeal } from '@/components/food-photo/PendingMeal';
import { UsualMeals } from '@/components/food-photo/UsualMeals';
import { DayGoalsCard, TodayPlanCard } from '@/components/home/HomeSections';
import { Icon, type IconName } from '@/components/Icon';
import { Enter, ErrorState, IconButton, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { Hairline, Tag, Well, useVaultType } from '@/components/vault/VaultUi';
import { MacroDonut } from '@/components/viz/MacroDonut';
import { useJourney, useMeData, useToday, useUnits } from '@/features/me/queries';
import { MEAL_LABELS } from '@/features/track/draftStore';
import { useAiStatus, useDay } from '@/features/track/queries';
import { errorMessage } from '@/lib/api';
import { formatDistance, formatKcal, formatLocalDate, formatMinutes, sportLabel } from '@/lib/format';
import { SPORT_ICON } from '@/lib/sports';
import { shiftDate } from '@/lib/time';
import { useTheme } from '@/theme';

const WD = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** "Active on 4 of the last 7 days, 1 more than the week before." */
function weekLine(active: number, before: number | null, current: boolean) {
  const span = current ? 'the last 7 days' : 'these 7 days';
  const head = active ? `Active on ${active} of ${span}` : `No active days in ${span}`;
  if (before == null) return `${head}.`;
  const diff = active - before;
  return `${head}, ${diff === 0 ? 'the same as' : `${Math.abs(diff)} ${diff > 0 ? 'more' : 'fewer'} than`} the week before.`;
}

/**
 * The page's one week view: seven days to pick from, each with a short line
 * for the minutes moved that day (full at the daily goal), and one sentence
 * comparing these seven days with the seven before. Chevrons move a week at a
 * time and never past today.
 */
function WeekStrip({ date, today, onChange }: { date: string; today: string; onChange: (d: string) => void }) {
  const t = useTheme();
  const me = useMeData();
  const journey = useJourney();
  // Today's own minutes come from the day itself, so a session just recorded shows before the journey refreshes.
  const todayDay = useDay(today);
  const goal = me.health.minutesPerDay ?? 20;
  const offset = Math.floor((new Date(`${today}T12:00:00Z`).getTime() - new Date(`${date}T12:00:00Z`).getTime()) / 86_400_000 / 7);
  const end = shiftDate(today, -offset * 7);
  const days = Array.from({ length: 7 }, (_, i) => shiftDate(end, i - 6));
  // The journey keeps the last 12 weeks of moving minutes; older weeks show the strip without lines.
  const byDate = useMemo(() => new Map((journey.data?.days ?? []).map((d) => [d.localDate, d])), [journey.data]);
  const before = days.map((d) => shiftDate(d, -7));
  const known = (list: string[]) => list.every((d) => byDate.has(d));
  const activeIn = (list: string[]) => list.filter((d) => byDate.get(d)?.active).length;
  const line = known(days) ? weekLine(activeIn(days), known(before) ? activeIn(before) : null, offset === 0) : null;
  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
        <Text accessibilityRole="header" style={{ flex: 1, fontFamily: t.font.family.semibold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, color: INK.title }}>
          {date === today ? 'Today' : date === shiftDate(today, -1) ? 'Yesterday' : formatLocalDate(date)}
        </Text>
        {date !== today ? (
          <PressableScale accessibilityRole="button" accessibilityLabel="Back to today" onPress={() => onChange(today)} hitSlop={12} style={{ minHeight: 44, justifyContent: 'center' }}>
            <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: ACCENT.ink }}>Back to today</Text>
          </PressableScale>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
        <IconButton icon="chevronLeft" accessibilityLabel="Previous week" size={18} hitSlop={10} onPress={() => onChange(shiftDate(days[0]!, -1))} style={{ width: 30 }} />
        {days.map((d) => {
          const sel = d === date;
          const dt = new Date(`${d}T12:00:00Z`);
          const mins = d === today && todayDay.data ? Math.round(todayDay.data.activity.movingMinutes) : byDate.get(d)?.minutes;
          const share = mins ? Math.min(1, mins / goal) : 0;
          return (
            <PressableScale
              key={d}
              accessibilityRole="button"
              accessibilityState={{ selected: sel }}
              accessibilityLabel={`${formatLocalDate(d)}${d === today ? ', today' : ''}${mins != null ? `, ${mins ? `${mins} minutes moving` : 'no movement'}` : ''}`}
              haptic="selection"
              onPress={() => onChange(d)}
              // Today keeps a blue edge while another day is chosen, so the way back is always in sight.
              style={[styles.day, { backgroundColor: sel ? t.colors.inverse : 'rgba(255,255,255,0.04)', borderColor: sel ? t.colors.inverse : d === today ? ACCENT.ink : 'rgba(255,255,255,0.08)', borderWidth: !sel && d === today ? 1.5 : StyleSheet.hairlineWidth }]}
            >
              <Text style={{ fontFamily: t.font.family.medium, fontSize: 13, lineHeight: 16, color: sel ? t.colors.inverseMuted : INK.meta }}>{WD[dt.getUTCDay()]}</Text>
              <Text style={{ fontFamily: t.font.family.metric, fontSize: 16, lineHeight: 20, fontVariant: ['tabular-nums'], color: sel ? t.colors.onInverse : INK.title }}>{dt.getUTCDate()}</Text>
              {/* Minutes moved, as a short line that fills at the daily goal (apricot is movement). */}
              <View style={[styles.mark, { backgroundColor: sel ? 'rgba(6,18,31,0.14)' : 'rgba(255,255,255,0.10)' }]}>
                {share > 0 ? <View style={{ width: `${Math.max(20, share * 100)}%`, height: '100%', borderRadius: 1.5, backgroundColor: sel ? t.colors.onInverse : TONE.move.ink }} /> : null}
              </View>
            </PressableScale>
          );
        })}
        <IconButton
          icon="chevronRight"
          accessibilityLabel="Next week"
          hitSlop={10}
          size={18}
          disabled={offset === 0}
          onPress={() => onChange(offset === 1 ? today : shiftDate(end, 7))}
          style={{ width: 30, opacity: offset === 0 ? 0.3 : 1 }}
        />
      </View>
      {line ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 2 }}>
          <Icon name="run" size={15} color={TONE.move.ink} />
          <Text style={{ flex: 1, fontFamily: t.font.family.meta, fontSize: 13, lineHeight: 18, color: INK.muted }}>{line}</Text>
        </View>
      ) : null}
    </View>
  );
}

function EntryRow({ e }: { e: FoodEntry }) {
  const type = useVaultType();
  const router = useRouter();
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${e.name}, ${e.quantity} ${e.unit}, ${formatKcal(e.kcal)}${e.isEstimate ? ', estimate' : ''}. Edit`}
      onPress={() => router.push(`/track/entry/${e.id}?date=${e.localDate}`)}
      scaleTo={0.98}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, paddingLeft: 56 }}
    >
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={2} style={[type.rowTitle, { fontSize: 15, lineHeight: 20 }]}>
          {e.name}
        </Text>
        {/* One short line: the amount, then a word only when the entry is not a plain database food. The full source is on the entry itself. */}
        <Text numberOfLines={1} style={type.meta}>
          {[`${e.quantity} ${e.unit}`, `${Math.round(e.grams)} g`, e.isEstimate ? 'Estimate' : ROW_SOURCE[e.source]].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Text style={type.number}>
        {Math.round(e.kcal).toLocaleString()}
        <Text style={type.meta}> kcal</Text>
      </Text>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/** The short word a diary row shows for where an entry came from. Database foods need none. */
const ROW_SOURCE: Partial<Record<FoodEntry['source'], string>> = { photo_ai: 'Photo', text_ai: 'Described', barcode: 'Barcode', manual: 'Typed in' };

const MEAL_ICON: Record<Meal, IconName> = {
  breakfast: 'coffee',
  lunch: 'food',
  dinner: 'food',
  snack: 'heart',
};

/** A food or energy target in plain words. Water has its own section, and movement targets live on the rings. */
const TARGET_WORDS: Record<string, (v: number) => string> = {
  kcal: (v) => `Energy target ${Math.round(v).toLocaleString()} kcal`,
  protein_g: (v) => `Protein target ${Math.round(v)} g`,
};
const TARGET_SOURCE: Record<string, string> = { member: 'set by you', expert: 'set by your expert' };

function MealSection({ meal, day, date }: { meal: Meal; day: DaySummary; date: string }) {
  const type = useVaultType();
  const router = useRouter();
  const entries = day.food.entries.filter((e) => e.meal === meal);
  const totals = day.food.byMeal[meal];
  return (
    <View style={{ paddingVertical: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60 }}>
        {/* Sage is food: a meal with something in it lights up, an empty one stays quiet. */}
        <Well icon={MEAL_ICON[meal]} tone={entries.length ? 'reward' : undefined} size={42} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={type.rowTitle}>{MEAL_LABELS[meal]}</Text>
          <Text style={type.meta}>{entries.length ? `${Math.round(totals?.kcal ?? 0).toLocaleString()} kcal · ${entries.length} ${entries.length === 1 ? 'item' : 'items'}` : 'Nothing logged yet'}</Text>
        </View>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`Add to ${MEAL_LABELS[meal].toLowerCase()}`}
          haptic="light"
          scaleTo={0.88}
          onPress={() => router.push({ pathname: '/track/add-food', params: { meal, date } })}
          style={styles.add}
        >
          <Icon name="plus" size={18} color={ACCENT.ink} strokeWidth={2.4} />
        </PressableScale>
      </View>
      {entries.map((e) => (
        <EntryRow key={e.id} e={e} />
      ))}
    </View>
  );
}

function AiCard({ date }: { date: string }) {
  const type = useVaultType();
  const router = useRouter();
  const ai = useAiStatus();
  if (ai.isLoading) return null;
  const enabled = ai.data?.enabled;
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={enabled ? 'Photo a meal with FitCraft AI' : 'FitCraft AI food photos, not switched on yet'}
      onPress={() => router.push(enabled ? { pathname: '/track/photo', params: { date } } : '/track/chat')}
      haptic="light"
      scaleTo={0.985}
      style={styles.ai}
    >
      <Well icon="camera" tone="reward" size={42} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text style={type.rowTitle}>Snap your plate</Text>
        <Text numberOfLines={2} style={type.meta}>
          {ai.isError
            ? `Photo logging is unavailable: ${errorMessage(ai.error)}`
            : enabled
              ? `You check every item · ${ai.data!.usedToday.foodScans} of ${ai.data!.limits.foodScansPerDay} photos used today`
              : 'Photo logging is not switched on yet. Use the + beside a meal to search.'}
        </Text>
      </View>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/**
 * Food and water for the day picked in the week strip: the day's one summary
 * (move, food and water rings, with the water quick logs), the club plan on
 * today, the nutrients once something is logged, the meals, and movement.
 */
export default function TrackTab() {
  const type = useVaultType();
  const router = useRouter();
  const units = useUnits();
  const { today } = useToday();
  const [date, setDate] = useState(today);
  const day = useDay(date);
  const journey = useJourney();
  const inClub = !!journey.data?.enrolments.length;

  return (
    <FrostPage
      title="Food and water"
      right={<LiquidButton icon="plus" tone="move" accessibilityLabel="Log food" onPress={() => router.push({ pathname: '/track/add-food', params: { date } })} />}
      contentStyle={{ gap: 34, paddingBottom: 140 }}
      onRefresh={() => day.refetch()}
    >
      <WeekStrip date={date} today={today} onChange={setDate} />
      {day.isError && !day.data ? (
        <ErrorState error={day.error} onRetry={() => void day.refetch()} title="Couldn't load this day" />
      ) : (
        <>
          <Enter>
            <DayGoalsCard date={date} />
          </Enter>
          {date === today && inClub ? (
            <Enter index={1}>
              <TodayPlanCard />
            </Enter>
          ) : null}
          {day.isLoading || !day.data ? (
            <SkeletonOut style={{ gap: 24 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this day">
              <Skeleton width="35%" height={22} />
              {[0, 1, 2].map((i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                  <Skeleton width={42} height={42} radius={21} />
                  <View style={{ flex: 1, gap: 8 }}>
                    <Skeleton width="40%" height={16} />
                    <Skeleton width="60%" height={13} />
                  </View>
                </View>
              ))}
            </SkeletonOut>
          ) : (
            <>
              {/* Nutrients once something is logged; before that the meals below are where it starts. */}
              {!day.data.food.isEmpty ? (
                <Enter index={2}>
                  <Section title="Food intake">
                    <Text style={[type.meta, { marginTop: -8, marginHorizontal: 2 }]}>Tap a slice to see each nutrient</Text>
                    {day.data.food.totals.partial ? <Tag icon="info" label="Some values missing" /> : null}
                    <MacroDonut kcal={day.data.food.totals.kcal} proteinG={day.data.food.totals.proteinG} carbsG={day.data.food.totals.carbsG} fatG={day.data.food.totals.fatG} />
                    {day.data.targets.some((tg) => TARGET_WORDS[tg.metric]) ? (
                      <View style={{ gap: 2, marginHorizontal: 2 }}>
                        {day.data.targets
                          .filter((tg) => TARGET_WORDS[tg.metric])
                          .map((tg) => (
                            <Text key={tg.metric} style={type.meta}>
                              {TARGET_WORDS[tg.metric]!(tg.value)} · {TARGET_SOURCE[tg.provenance] ?? 'suggested by FitCraft'}
                            </Text>
                          ))}
                      </View>
                    ) : null}
                  </Section>
                </Enter>
              ) : null}

              <Enter index={3}>
                <Section title="Meals" style={{ gap: 6 }}>
                  <View>
                    <AiCard date={date} />
                    <PendingMeal />
                    <UsualMeals date={date} />
                    {MEALS.map((m, i) => (
                      <Enter key={m} index={i + 1}>
                        <Hairline inset={56} />
                        <MealSection meal={m} day={day.data!} date={date} />
                      </Enter>
                    ))}
                  </View>
                </Section>
              </Enter>

              <Enter index={4}>
                <Section title="Movement" action="Record" onAction={() => router.push('/record')}>
                  {day.data.activity.items.length === 0 ? (
                    <Text style={[type.body, { marginHorizontal: 2 }]}>{date === today ? 'No sessions yet today. Record one and it shows up here.' : 'No sessions on this day.'}</Text>
                  ) : (
                    <>
                      {/* Time moving is on the rings above; the energy it took is the number this section adds. */}
                      {day.data.activity.kcalEstimate != null ? (
                        <StatBlock
                          style={{ marginHorizontal: 2 }}
                          size={28}
                          value={`${day.data.activity.kcalSource === 'device' ? '' : '≈ '}${Math.round(day.data.activity.kcalEstimate).toLocaleString()}`}
                          unit="kcal"
                          label={day.data.activity.kcalSource === 'device' ? 'Activity energy, measured by your device' : 'Activity energy, an estimate'}
                          icon={day.data.activity.kcalSource === 'device' ? 'watch' : 'flame'}
                          tone="move"
                          accessibilityLabel={`Activity energy: ${day.data.activity.kcalSource === 'device' ? '' : 'about '}${formatKcal(day.data.activity.kcalEstimate)}, ${day.data.activity.kcalSource === 'device' ? 'measured by your device' : 'an estimate'}`}
                        />
                      ) : null}
                      <View>
                        {day.data.activity.items.map((a, i) => (
                          <View key={a.id}>
                            {i ? <Hairline inset={56} /> : null}
                            <PressableScale
                              accessibilityRole="button"
                              accessibilityLabel={`${a.title}, ${sportLabel(a.sport)}, ${formatMinutes(Math.round(a.movingSeconds / 60))}${a.distanceM > 0 ? `, ${formatDistance(a.distanceM, units)}` : ''}`}
                              onPress={() => router.push(`/activity/${a.id}`)}
                              scaleTo={0.985}
                              haptic="light"
                              style={{ flexDirection: 'row', alignItems: 'center', minHeight: 64, gap: 14, paddingVertical: 10 }}
                            >
                              <Well icon={SPORT_ICON[a.sport] ?? 'move'} tone="move" size={42} />
                              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                                <Text numberOfLines={1} style={type.rowTitle}>
                                  {a.title}
                                </Text>
                                <Text numberOfLines={1} style={type.meta}>
                                  {[sportLabel(a.sport), formatMinutes(Math.round(a.movingSeconds / 60)), a.distanceM > 0 ? formatDistance(a.distanceM, units) : null].filter(Boolean).join(' · ')}
                                </Text>
                              </View>
                              <Icon name="chevronRight" size={16} color={INK.faint} />
                            </PressableScale>
                          </View>
                        ))}
                      </View>
                      {day.data.activity.kcalEstimate != null ? <Text style={[type.meta, { marginHorizontal: 2 }]}>Activity energy is shown apart from food. FitCraft doesn&apos;t subtract one from the other.</Text> : null}
                    </>
                  )}
                </Section>
              </Enter>
            </>
          )}
        </>
      )}
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  day: { flex: 1, height: 70, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 2, borderWidth: StyleSheet.hairlineWidth },
  mark: { width: 20, height: 3, borderRadius: 1.5, overflow: 'hidden', marginTop: 4 },
  add: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(141,187,255,0.14)' },
  ai: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 68, paddingVertical: 10 },
});
