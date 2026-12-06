import type { Activity } from '@fitcraft/shared';
import { Anim } from '@/components/Anim';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { CardHeader } from '@/components/frost/CardParts';
import { GlassCard, METRIC, NeuButton, TONE, type CardLevel, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { BloomRings } from '@/components/skia/BloomRings';
import { Button, InlineMessage, PersonBubble, PressableScale, ProgressBar, RingIcon, Skeleton, Text } from '@/components/ui';
import { DayDial, type DayEvent } from '@/components/viz/DayDial';
import { ScrubBars } from '@/components/viz/ScrubBars';
import { useEnrolmentToday } from '@/features/community/queries';
import { useJourney, useMeData, useToday } from '@/features/me/queries';
import { useDay, useDeleteWater, useLogWater } from '@/features/track/queries';
import { errorMessage } from '@/lib/api';
import { formatKcal, formatMl, pluralize, sportLabel } from '@/lib/format';
import { useKeyedIdempotency } from '@/lib/idempotency';
import { PHOTOS } from '@/lib/photos';
import { minuteOfDayIn } from '@/lib/time';
import { useTheme } from '@/theme';

/** Default daily water goal when the member has not set one. */
const DEFAULT_WATER_ML = 2000;

/** The last `n` local dates ending today, oldest first (YYYY-MM-DD). */
export function lastDates(today: string, n: number): string[] {
  const base = new Date(`${today}T12:00:00Z`).getTime();
  return Array.from({ length: n }, (_, i) => new Date(base - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10));
}

/** Moving minutes per local date from the member's recent activities. */
export function minutesByDate(activities: Activity[], dates: string[]): number[] {
  const map = new Map<string, number>();
  for (const a of activities) map.set(a.localDate, (map.get(a.localDate) ?? 0) + a.movingSeconds / 60);
  return dates.map((d) => Math.round(map.get(d) ?? 0));
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const weekdayOf = (localDate: string) => WEEKDAY[new Date(`${localDate}T12:00:00Z`).getUTCDay()]!;

/** The glass card each section sits on. With `onPress` the whole card is one button that presses in. */
function Card({ children, style, onPress, accessibilityLabel, tone, level }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; accessibilityLabel?: string; tone?: Tone; level?: CardLevel }) {
  const body = (
    <GlassCard tone={tone} level={level} style={[{ padding: 20, gap: 14 }, style]}>
      {children}
    </GlassCard>
  );
  if (!onPress) return body;
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} haptic="light" scaleTo={0.985}>
      {body}
    </PressableScale>
  );
}

/** Icon ring, title and subtitle: the header every Home card shares. */
function CardHead({ icon, progress, title, subtitle, right }: { icon: IconName; progress?: number; title: string; subtitle: string; right?: React.ReactNode }) {
  return (
    <View style={styles.head}>
      <RingIcon icon={icon} progress={progress} />
      <View style={{ flex: 1 }}>
        <Text variant="subheading">{title}</Text>
        <Text variant="caption" style={{ fontSize: 13, lineHeight: 18 }} tone="subtle" numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      {right}
    </View>
  );
}

/** Your day on a 24-hour dial: workouts, meals and water where they happened. */
export function DayCard({ activities }: { activities: Activity[] }) {
  const t = useTheme();
  const me = useMeData();
  const { today, timeZone } = useToday();
  const day = useDay(today);
  const [now, setNow] = useState(() => minuteOfDayIn(new Date(), timeZone));
  useEffect(() => {
    const id = setInterval(() => setNow(minuteOfDayIn(new Date(), timeZone)), 60_000);
    return () => clearInterval(id);
  }, [timeZone]);

  const events = useMemo<DayEvent[]>(() => {
    const out: DayEvent[] = [];
    for (const a of activities) {
      if (a.localDate !== today) continue;
      const start = minuteOfDayIn(new Date(a.startedAt), timeZone);
      const km = a.distanceM > 0 ? ` · ${(a.distanceM / 1000).toFixed(1)} km` : '';
      out.push({ kind: 'move', start, end: Math.min(1439, start + Math.round(a.elapsedSeconds / 60)), title: a.title, detail: `${Math.round(a.movingSeconds / 60)} min moving${km}` });
    }
    const meals = new Map<string, { start: number; kcal: number; names: string[] }>();
    for (const f of day.data?.food.entries ?? []) {
      const start = minuteOfDayIn(new Date(f.eatenAt ?? f.createdAt), timeZone);
      const m = meals.get(f.meal) ?? { start, kcal: 0, names: [] };
      m.kcal += f.kcal;
      m.names.push(f.name);
      m.start = Math.min(m.start, start);
      meals.set(f.meal, m);
    }
    for (const [meal, m] of meals) {
      const names = m.names.slice(0, 2).join(', ') + (m.names.length > 2 ? '…' : '');
      out.push({ kind: 'food', start: m.start, title: meal[0]!.toUpperCase() + meal.slice(1), detail: `${Math.round(m.kcal)} kcal · ${names}` });
    }
    for (const w of day.data?.water.logs ?? []) out.push({ kind: 'water', start: minuteOfDayIn(new Date(w.createdAt), timeZone), title: 'Water', detail: `${w.ml} ml` });
    return out.sort((x, y) => x.start - y.start);
  }, [activities, day.data, today, timeZone]);

  const moved = day.data?.activity.movingMinutes ?? 0;
  const goal = me.health.minutesPerDay ?? 20;
  const kcal = Math.round(day.data?.food.totals.kcal ?? 0);
  const litres = ((day.data?.water.totalMl ?? 0) / 1000).toFixed(1);
  const legend: [string, string, 'bar' | 'dot' | 'ring'][] = [
    ['Workouts', t.colors.primary, 'bar'],
    ['Meals', t.colors.accent, 'dot'],
    ['Water', t.colors.accent, 'ring'],
  ];

  return (
    <Card style={{ gap: t.space[4] }}>
      <CardHead icon="move" progress={moved / goal} title="Daily activity" subtitle="Press and drag the dial to replay your day" />
      {day.isLoading ? (
        <Skeleton width={280} height={280} radius={140} style={{ alignSelf: 'center' }} />
      ) : (
        <DayDial events={events} now={now} summary={{ value: String(moved), unit: 'min', line: `moved today · ${kcal ? `${formatKcal(kcal)} eaten` : 'no food logged'} · ${litres} L water` }} />
      )}
      <View style={styles.legend}>
        {legend.map(([label, color, shape]) => (
          <View key={label} style={styles.legendItem}>
            <View
              style={
                shape === 'bar'
                  ? { width: 14, height: 6, borderRadius: 3, backgroundColor: color }
                  : { width: 9, height: 9, borderRadius: 5, backgroundColor: shape === 'dot' ? color : 'transparent', borderWidth: shape === 'ring' ? 1.5 : 0, borderColor: color }
              }
            />
            <Text variant="caption" style={{ fontSize: 13, lineHeight: 18 }} tone="muted">
              {label}
            </Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

/**
 * The day's one summary: move, food and water as rings, each named beside
 * them with its number (or, before anything is logged, what fills it: never a
 * bare zero), and the water quick logs with an undo. Food is logged from the
 * meals and movement from Record, so they have no buttons here. Works for any
 * day picked in the week strip; today adds the streak.
 */
export function DayGoalsCard({ date }: { date: string }) {
  const me = useMeData();
  const { today } = useToday();
  const day = useDay(date);
  const journey = useJourney();
  const logWater = useLogWater();
  const delWater = useDeleteWater();
  const waterKeys = useKeyedIdempotency();
  const [waterError, setWaterError] = useState<string | null>(null);
  // The day a glass logged here reached the water goal, and how many times: the drop fills once for it.
  const [waterGoalHit, setWaterGoalHit] = useState<{ date: string; n: number } | null>(null);

  const isToday = date === today;
  const moved = Math.round(day.data?.activity.movingMinutes ?? 0);
  const goal = me.health.minutesPerDay ?? 20;
  const kcal = Math.round(day.data?.food.totals.kcal ?? 0);
  const kcalTarget = day.data?.targets.find((x) => x.metric === 'kcal')?.value ?? null;
  const kcalGoal = kcalTarget ?? 2000;
  const waterGoal = day.data?.targets.find((x) => x.metric === 'water_ml')?.value ?? DEFAULT_WATER_ML;
  const water = day.data?.water.totalMl ?? 0;
  const logs = day.data?.water.logs ?? [];
  const lastWater = logs[logs.length - 1];
  const streak = isToday ? (journey.data?.streak?.current ?? 0) : 0;
  // "1.25 L" as a number and its unit, so the unit sits small beside it.
  const [waterValue = '0', waterUnit = 'ml'] = formatMl(water).split(' ');

  const addWater = (ml: number) => {
    const action = `${date}:${ml}:${logs.length}`;
    const before = water;
    setWaterError(null);
    logWater.mutate(
      { idempotencyKey: waterKeys.get(action), localDate: date, ml },
      {
        onSuccess: () => {
          waterKeys.reset(action);
          // The one moment worth a buzz: this glass reached the day's goal.
          if (before < waterGoal && before + ml >= waterGoal) {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
            setWaterGoalHit((h) => ({ date, n: h?.date === date ? h.n + 1 : 1 }));
          }
        },
        onError: (e) => setWaterError(errorMessage(e)),
      },
    );
  };

  // Three series, each in its meaning colour: movement apricot, food sage, water blue. Every ring is also named beside it, with its own glyph.
  // `of` is the goal after the number ("/ 30 min"); `empty` says what fills a ring with nothing in it yet.
  const rows: { label: string; value: string | null; of: string; goal: string; empty: string; progress: number; colors: [string, string]; icon: IconName; tone: Tone }[] = [
    { label: 'Move', value: moved ? String(moved) : null, of: `/ ${goal} min`, goal: `${goal} minutes`, empty: isToday ? 'Not started' : 'No movement', progress: moved / goal, colors: [METRIC.move.ink, METRIC.move.ink], icon: 'run', tone: 'move' },
    { label: 'Food', value: kcal ? kcal.toLocaleString() : null, of: `/ ${Math.round(kcalGoal).toLocaleString()} kcal`, goal: `${Math.round(kcalGoal).toLocaleString()} kcal${kcalTarget ? '' : ', a guide'}`, empty: isToday ? 'Log a meal' : 'Nothing logged', progress: kcal / kcalGoal, colors: [METRIC.food.ink, METRIC.food.ink], icon: 'food', tone: 'reward' },
    { label: 'Water', value: water ? waterValue : null, of: waterUnit === 'L' ? `/ ${(waterGoal / 1000).toFixed(1)} L` : `ml / ${formatMl(waterGoal)}`, goal: formatMl(waterGoal), empty: 'Add a glass', progress: water / waterGoal, colors: [METRIC.water.ink, METRIC.water.ink], icon: 'droplet', tone: 'action' },
  ];
  const overall = Math.round((rows.reduce((sum, r) => sum + Math.min(1, r.progress), 0) / rows.length) * 100);
  const fade = { in: FadeIn.duration(260).reduceMotion(ReduceMotion.System), out: FadeOut.duration(180).reduceMotion(ReduceMotion.System) };

  return (
    <Card level="hero" style={{ gap: 18, padding: 22 }}>
      <CardHeader header icon="target" size="lg" title={isToday ? 'Your goals today' : 'Your goals'} meta={streak > 0 ? `${pluralize(streak, 'day')} streak` : null} metaIcon="flame" metaTone="move" />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        {/* The skeleton and the rings crossfade: both sit in the same square, the one leaving fades out as the other fades in. */}
        <View accessible accessibilityLabel={day.isLoading ? 'Loading the day' : `${overall}% of the day's goals`} style={{ width: 140, height: 140 }}>
          {day.isLoading ? (
            <Animated.View key="skeleton" exiting={Platform.OS === 'web' ? fade.out : undefined} style={[StyleSheet.absoluteFill, styles.center]}>
              <Skeleton width={132} height={132} radius={66} />
            </Animated.View>
          ) : (
            <Animated.View key={`rings-${date}`} entering={fade.in} style={[StyleSheet.absoluteFill, styles.center]}>
              <BloomRings size={140} stroke={10} gap={4} rings={rows.map((r) => ({ progress: r.progress, colors: r.colors }))} />
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center]}>
                <Text variant="metric" style={{ fontSize: 24, lineHeight: 27 }}>
                  {overall}%
                </Text>
                <Text variant="caption" tone="subtle" style={{ fontSize: 13, lineHeight: 17 }}>
                  of goals
                </Text>
              </View>
            </Animated.View>
          )}
        </View>
        {/* Each ring named: its glyph and word in the ring's colour, then the number against the goal (or what fills it). */}
        <View style={{ flex: 1, minWidth: 0, gap: 10 }}>
          {rows.map((r) => {
            const done = r.progress >= 1;
            return (
              <View key={r.label} accessible accessibilityLabel={`${r.label}: ${r.value ? `${r.value} ${r.of.replace('/ ', 'of ')}` : `${r.empty}, goal ${r.goal}`}${done ? ', goal reached' : ''}`} style={{ gap: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {/* A glass just reached the goal: the drop fills up once (still with Reduce Motion). */}
                  {r.icon === 'droplet' && done && waterGoalHit?.date === date ? <AnimatedIcon key={waterGoalHit.n} preset="water" size={14} level={1} color={TONE[r.tone].ink} /> : <Icon name={r.icon} size={14} color={TONE[r.tone].ink} />}
                  <Text variant="caption" style={{ fontSize: 13, lineHeight: 17 }} tone="subtle">
                    {r.label}
                  </Text>
                  {done ? <Icon name="check" size={14} color={TONE.reward.ink} /> : null}
                </View>
                {r.value ? (
                  <View style={styles.tileValue}>
                    <Text variant="metric" style={{ fontSize: 20, lineHeight: 24 }}>
                      {r.value}
                    </Text>
                    <Text variant="caption" style={{ flexShrink: 1, fontSize: 13, lineHeight: 18 }} tone="muted">
                      {r.of}
                    </Text>
                  </View>
                ) : (
                  <Text variant="small" tone="muted" style={{ lineHeight: 24 }}>
                    {r.empty}
                  </Text>
                )}
              </View>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {[250, 500].map((ml) => (
            <NeuButton
              key={ml}
              label={logWater.isPending && logWater.variables?.ml === ml ? 'Adding…' : `+${ml} ml`}
              icon="droplet"
              height={50}
              accessibilityLabel={`Add ${ml} millilitres of water`}
              disabled={logWater.isPending}
              onPress={() => addWater(ml)}
              style={{ flex: 1 }}
            />
          ))}
        </View>
        {lastWater ? (
          <Button
            label={delWater.isPending ? 'Removing…' : `Undo last water (${formatMl(lastWater.ml)})`}
            variant="ghost"
            size="sm"
            loading={delWater.isPending}
            onPress={() => delWater.mutate({ id: lastWater.id, localDate: date }, { onError: (e) => Alert.alert("Couldn't remove", errorMessage(e)) })}
          />
        ) : null}
        {waterError ? <InlineMessage text={waterError} /> : null}
      </View>
    </Card>
  );
}

/** This week on glass: active days, streak, and minutes per day you can scrub. */
export function WeekCard({ activities }: { activities: Activity[] }) {
  const t = useTheme();
  const router = useRouter();
  const journey = useJourney();
  const { today } = useToday();
  const dates14 = useMemo(() => lastDates(today, 14), [today]);
  const mins14 = useMemo(() => minutesByDate(activities, dates14), [activities, dates14]);
  const lastWeek = mins14.slice(0, 7).filter((m) => m > 0).length;
  const thisWeek = journey.data?.week.activeDays ?? mins14.slice(7).filter((m) => m > 0).length;
  const diff = thisWeek - lastWeek;
  const streak = journey.data?.streak;

  return (
    <Card onPress={() => router.navigate('/you')} accessibilityLabel={`This week: ${thisWeek} of 7 days active`} style={{ gap: t.space[4] }}>
      <CardHead
        icon="calendar"
        progress={thisWeek / 7}
        title="This week"
        subtitle={`${thisWeek} of 7 days active`}
        right={
          <View style={[styles.pill, { backgroundColor: t.colors.surfaceRaised }]}>
            <Icon name="trend" size={14} color={t.colors.textMuted} />
            <Text variant="caption" style={{ fontSize: 13, lineHeight: 18, color: t.colors.textMuted, fontFamily: t.font.family.semibold }}>
              {diff === 0 ? 'Same' : `${diff > 0 ? '+' : ''}${diff}`} vs last
            </Text>
          </View>
        }
      />
      <ScrubBars
        values={mins14.slice(7)}
        labels={dates14.slice(7).map((d) => weekdayOf(d).slice(0, 1))}
        format={(v) => `${v} min`}
        a11yUnit="moving"
        height={118}
        barColor={t.colors.primary}
        dimColor="rgba(255,255,255,0.12)"
        labelColor={t.colors.textMuted}
        tipColor={t.colors.inverse}
        tipTextColor={t.colors.onInverse}
      />
      <View style={styles.footRow}>
        <Anim name="flame" width={20} height={26} />
        <Text variant="caption" tone="muted" style={{ fontSize: 13, lineHeight: 18, flex: 1 }}>
          {pluralize(streak?.current ?? 0, 'day')} streak · best {pluralize(streak?.best ?? 0, 'day')} · {pluralize(streak?.graceDaysLeft ?? 0, 'grace day')} left
        </Text>
      </View>
    </Card>
  );
}

/** The latest activity on a photo card, with a big distance and a round arrow. */
export function LatestActivityCard({ activities }: { activities: Activity[] }) {
  const t = useTheme();
  const router = useRouter();
  const last = activities[0];
  const km = last && last.distanceM > 0 ? (last.distanceM / 1000).toFixed(2) : null;
  const mins = last ? Math.round(last.movingSeconds / 60) : 0;
  const open = () => (last ? router.push(`/activity/${last.id}`) : router.navigate('/record'));

  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={last ? `Latest: ${last.title}. Open` : 'Start a workout'} haptic="light" onPress={open} style={[styles.photoCard, { borderColor: t.colors.hairline }]}>
      <Image source={PHOTOS.run} contentFit="cover" transition={300} style={StyleSheet.absoluteFill} accessible={false} />
      <LinearGradient colors={['rgba(20,21,25,0.55)', 'rgba(20,21,25,0.15)', 'rgba(20,21,25,0.85)']} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
      <View style={styles.head}>
        <View style={[styles.glassDisc, { borderColor: 'rgba(255,255,255,0.2)' }]}>
          <Icon name="run" size={20} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="subheading" style={{ color: '#FFFFFF' }} numberOfLines={1}>
            {last ? last.title : 'Morning run'}
          </Text>
          <Text variant="caption" style={{ fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.75)' }}>
            {last ? `${sportLabel(last.sport)} · your latest` : 'Start your day'}
          </Text>
        </View>
        <View style={[styles.arrow, { backgroundColor: '#FFFFFF' }]}>
          <Icon name="arrowRight" size={18} color={t.colors.onInverse} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
        <Text variant="hero" style={{ color: '#FFFFFF', fontSize: 52, lineHeight: 56 }}>
          {km ?? (last ? String(mins) : 'Go')}
        </Text>
        <Text variant="bodyStrong" style={{ color: 'rgba(255,255,255,0.8)' }}>
          {km ? 'km' : last ? 'min' : ''}
        </Text>
      </View>
    </PressableScale>
  );
}

/** Food on glass, with the day's intake as a marker sliding along a track. */
export function FoodCard() {
  const t = useTheme();
  const router = useRouter();
  const { today } = useToday();
  const day = useDay(today);
  const kcal = Math.round(day.data?.food.totals.kcal ?? 0);
  const target = day.data?.targets.find((x) => x.metric === 'kcal')?.value ?? null;
  const goal = target ?? 2000;
  const pct = Math.min(1, kcal / goal);
  const totals = day.data?.food.totals;
  const [w, setW] = useState(0);
  const x = useSharedValue(0);
  useEffect(() => {
    x.set(withTiming(pct, { duration: 900, easing: Easing.out(Easing.cubic) }));
  }, [pct, x]);
  const fill = useAnimatedStyle(() => ({ width: Math.max(0, x.get() * w) }));
  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: Math.max(0, Math.min(w - 64, x.get() * w - 32)) }] }));
  const macros: [string, number | null | undefined][] = [
    ['Protein', totals?.proteinG],
    ['Carbs', totals?.carbsG],
    ['Fat', totals?.fatG],
  ];

  return (
    <Card onPress={() => router.navigate('/track')} accessibilityLabel={day.data?.food.isEmpty ? 'Food: nothing logged today' : `Food: ${kcal} of ${Math.round(goal)} kcal today`}>
      <CardHead
        icon="food"
        progress={pct}
        title="Food"
        subtitle={day.data?.food.isEmpty ? 'Nothing logged yet today' : target ? 'Against your goal' : 'Against a 2,000 kcal guide'}
        right={
          <Text variant="caption" tone="muted" style={{ fontSize: 13, lineHeight: 18, fontFamily: t.font.family.semibold }}>
            {Math.round(goal).toLocaleString('en-IN')} kcal
          </Text>
        }
      />
      <View style={{ height: 64, justifyContent: 'center' }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        <View style={[styles.track, { backgroundColor: t.colors.track }]}>
          <Animated.View style={[{ height: 6, borderRadius: 3, backgroundColor: t.colors.accent }, fill]} />
        </View>
        {w > 0 ? (
          <Animated.View style={[styles.bubble, { backgroundColor: t.colors.inverse, borderColor: 'rgba(255,255,255,0.25)' }, knob]}>
            <Text variant="bodyStrong" style={{ color: t.colors.onInverse, fontFamily: t.font.family.display, fontSize: 17, lineHeight: 19 }}>
              {kcal.toLocaleString('en-IN')}
            </Text>
            <Text variant="caption" style={{ color: t.colors.inverseMuted, fontSize: 13, lineHeight: 17 }}>
              today
            </Text>
          </Animated.View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {macros.map(([label, g]) => (
          <View key={label} style={[styles.macro, { backgroundColor: t.colors.surface, borderColor: t.colors.hairline }]}>
            <Text variant="caption" style={{ fontSize: 13, lineHeight: 18 }} tone="subtle">
              {label}
            </Text>
            <Text variant="smallStrong">{g == null ? '–' : `${Math.round(g)} g`}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

/** Today's plan from the member's club, on glass. Members not in a club see nothing here: Clubs has its own tab. */
export function TodayPlanCard() {
  const t = useTheme();
  const router = useRouter();
  const journey = useJourney();
  const enrolmentId = journey.data?.enrolments[0]?.enrolmentId;
  const enrolment = useEnrolmentToday(enrolmentId);

  if (journey.isLoading || !enrolmentId) return null;

  const data = enrolment.data;
  const tasks = data?.tasks ?? [];
  const done = tasks.filter((x) => x.done).length;

  return (
    <Card
      onPress={() => router.push(`/enrolment/${enrolmentId}`)}
      accessibilityLabel={data ? `${data.club.name}, day ${data.dayIndex}. ${done} of ${tasks.length} tasks done` : 'Today in your club'}
    >
      <CardHead
        icon="target"
        progress={tasks.length ? done / tasks.length : 0}
        title={`Day ${data?.dayIndex ?? '–'} of ${data?.durationDays ?? 40}`}
        subtitle={data?.club.name ?? 'Your club'}
        right={
          <View style={[styles.pill, { backgroundColor: t.colors.surfaceRaised }]}>
            <Text variant="caption" style={{ fontSize: 13, lineHeight: 18, color: t.colors.textMuted, fontFamily: t.font.family.semibold }}>
              {done}/{tasks.length || '–'} done
            </Text>
          </View>
        }
      />
      {data ? <ProgressBar value={data.dayIndex} max={data.durationDays} label="Club progress" height={6} /> : null}
      <View style={{ gap: t.space[2] }}>
        {tasks.slice(0, 3).map((task) => (
          <View key={task.id} style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3] }}>
            <View style={[styles.check, { borderColor: task.done ? t.colors.primary : t.colors.borderStrong, backgroundColor: task.done ? t.colors.primary : 'transparent' }]}>
              {task.done ? <Icon name="check" size={13} color={t.colors.onPrimary} strokeWidth={2.4} /> : null}
            </View>
            <Text variant="small" style={{ flex: 1, textDecorationLine: task.done ? 'line-through' : 'none', opacity: task.done ? 0.55 : 1 }} numberOfLines={1}>
              {task.title}
            </Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

const QUICK: { label: string; icon: IconName; route: string }[] = [
  { label: 'Record', icon: 'run', route: '/record' },
  { label: 'Session', icon: 'dumbbell', route: '/move' },
  { label: 'Log meal', icon: 'food', route: '/track/add-food' },
  { label: 'Post', icon: 'edit', route: '/post/compose' },
];

/** Round glass shortcut buttons; Record is the bloom one. */
export function QuickActions() {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {QUICK.map((q, i) => (
        <PressableScale key={q.label} accessibilityRole="button" accessibilityLabel={q.label} haptic="light" scaleTo={0.9} onPress={() => router.push(q.route as never)} style={{ alignItems: 'center', gap: 8, width: 72 }}>
          <View style={[styles.quick, i === 0 ? { borderColor: 'transparent', boxShadow: `0 6px 20px ${t.colors.primaryGlow}` } : { backgroundColor: t.colors.surface, borderColor: t.colors.hairline }]}>
            {i === 0 ? <LinearGradient colors={t.colors.gradientPrimary} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} /> : null}
            {/* Positioned so it paints above the gradient on web too. */}
            <View>
              <Icon name={q.icon} size={22} color={i === 0 ? t.colors.onPrimary : t.colors.text} />
            </View>
          </View>
          <Text variant="caption" style={{ fontSize: 13, lineHeight: 18, fontFamily: t.font.family.medium, color: t.colors.textMuted }}>
            {q.label}
          </Text>
        </PressableScale>
      ))}
    </View>
  );
}

/** People from your feed as round bubbles, ending in "Find people". */
export function PeopleRow({ people }: { people: { id: string; handle: string; displayName: string; avatarUrl: string | null }[] }) {
  const t = useTheme();
  const router = useRouter();
  return (
    <View style={{ flexDirection: 'row', gap: t.space[2] }}>
      <PressableScale accessibilityRole="button" accessibilityLabel="Find people" haptic="selection" scaleTo={0.92} onPress={() => router.push('/people')} style={{ alignItems: 'center', gap: 6, width: 72 }}>
        <View style={[styles.findBubble, { borderColor: t.colors.borderStrong }]}>
          <Icon name="userPlus" size={22} color={t.colors.textMuted} />
        </View>
        <Text variant="caption" style={{ fontSize: 13, lineHeight: 18, color: t.colors.textMuted }}>
          Find
        </Text>
      </PressableScale>
      {people.slice(0, 8).map((p) => (
        <PersonBubble key={p.id} name={p.displayName} url={p.avatarUrl} label={p.displayName.split(' ')[0]!} active onPress={() => router.push(`/users/${p.handle}`)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, height: 28, borderRadius: 14 },
  legend: { flexDirection: 'row', justifyContent: 'center', gap: 18 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tileValue: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  center: { alignItems: 'center', justifyContent: 'center' },
  footRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  photoCard: { height: 200, borderRadius: 28, overflow: 'hidden', padding: 18, justifyContent: 'space-between', borderWidth: StyleSheet.hairlineWidth },
  glassDisc: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  arrow: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  bubble: { position: 'absolute', left: 0, width: 64, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', borderWidth: 4 },
  macro: { flex: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 9, gap: 2, borderWidth: StyleSheet.hairlineWidth },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  quick: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  findBubble: { width: 62, height: 62, borderRadius: 31, borderWidth: 1.5, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
});
