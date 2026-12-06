import { SPORTS, type Activity, type Craft, type Sport } from '@fitcraft/shared';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { CARD_HAIRLINE, CardHeader, StatBlock, type StatDelta } from '@/components/frost/CardParts';
import { SmokedGlass } from '@/components/frost/Materials';
import { HoldToStart } from '@/components/frost/HoldToStart';
import { ACCENT, GlassCard, NeuButton, TONE, type Tone } from '@/components/frost/Matte';
import { formatGoal, sessionGoal, SessionDial } from '@/components/frost/SessionDial';
import { Icon, type IconName } from '@/components/Icon';
import { AnimatedNumber, Enter, PressableScale, Rings, Skeleton, Text } from '@/components/ui';
import { useActivityTotals } from '@/features/crafts/queries';
import { useStepsToday } from '@/features/devices/sync';
import { useJourney, useMeData, useToday, useUnits } from '@/features/me/queries';
import { useDetailLevel } from '@/features/profile/detail';
import { recordingDb, type RecordingRow } from '@/features/record/recordingDb';
import { useStartSession } from '@/features/record/useStartSession';
import { useDay } from '@/features/track/queries';
import { distanceUnit, distanceValue, sportLabel } from '@/lib/format';
import { recentSports, SPORT_ICON, wheelSports } from '@/lib/sports';
import { useTheme } from '@/theme';

import { AllSportsSheet } from './AllSportsSheet';
import { AlsoOnFitCraft } from './AlsoOnFitCraft';
import { dayLabel, leadMetrics } from './format';
import { INK, PressCard, Section, StatGrid, type Stat } from './Parts';

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** One activity in a list: sport, title, when, and the two numbers its sport leads with. */
export function ActivityLine({ a, onPress }: { a: Activity; onPress: () => void }) {
  const t = useTheme();
  const units = useUnits();
  const metrics = leadMetrics(a, units);
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityLabel={`${a.title}, ${dayLabel(a.startedAt)}, ${metrics.map((m) => `${m.label} ${m.value} ${m.unit}`).join(', ')}${a.visibility === 'only_me' ? ', only you can see it' : ''}`}
      onPress={onPress}
      scaleTo={0.985}
      haptic="light"
      style={{ minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 10 }}
    >
      <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.move.soft }}>
        <Icon name={SPORT_ICON[a.sport]} size={20} color={TONE.move.ink} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
            {a.title}
          </Text>
          {a.visibility === 'only_me' ? <Icon name="lock" size={12} color={INK.faint} /> : null}
        </View>
        <Text numberOfLines={1} style={{ fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.meta, color: INK.meta }}>
          {dayLabel(a.startedAt)} · {sportLabel(a.sport)}
        </Text>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 1 }}>
        {metrics.map((m, i) => (
          <Text key={m.key} style={{ fontVariant: ['tabular-nums'] }}>
            <Text style={{ fontSize: i === 0 ? 17 : 13, lineHeight: i === 0 ? 21 : 17, fontFamily: i === 0 ? t.font.family.metric : t.font.family.meta, color: i === 0 ? INK.title : INK.muted }}>{m.value}</Text>
            {m.unit ? <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.meta }}> {m.unit}</Text> : null}
          </Text>
        ))}
      </View>
    </PressableScale>
  );
}

/** One fact of today beside the ring: a small mark, what it is, and its value. */
function FactRow({ icon, tone, label, value, unit }: { icon: IconName; tone: Tone; label: string; value: string; unit: string }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 26 }}>
      <Icon name={icon} size={15} color={TONE[tone].ink} />
      <Text numberOfLines={1} style={{ flex: 1, fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.meta, color: INK.meta }}>
        {label}
      </Text>
      <Text style={{ fontVariant: ['tabular-nums'] }}>
        <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.metric, color: INK.title }}>{value}</Text>
        {unit ? <Text style={{ fontSize: 13, lineHeight: 17, fontFamily: t.font.family.meta, color: INK.muted }}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

/**
 * Today, the hero: moving minutes against your goal on a ring, and beside it
 * only the facts that have something in them (distance, energy, steps, your
 * streak). With nothing yet, a sentence says what fills it. (The week is its
 * own card below.)
 */
function TodayFocus() {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const units = useUnits();
  const { today } = useToday();
  const day = useDay(today);
  const journey = useJourney();
  const steps = useStepsToday();
  const goal = me.health.minutesPerDay ?? 30;
  const moved = day.data?.activity.movingMinutes ?? 0;
  const distanceM = (day.data?.activity.items ?? []).reduce((s, a) => s + (a.distanceM ?? 0), 0);
  const kcal = day.data?.activity.kcalEstimate ?? 0;
  const streak = journey.data?.streak.current ?? 0;
  const left = Math.max(0, goal - moved);
  const reached = moved >= goal;

  const facts: { icon: IconName; tone: Tone; label: string; value: string; unit: string }[] = [];
  if (distanceM > 0) facts.push({ icon: 'navigation', tone: 'action', label: 'Distance', value: distanceValue(distanceM, units, 1), unit: distanceUnit(units) });
  if (kcal > 0) facts.push({ icon: 'zap', tone: 'move', label: 'Energy', value: `${day.data?.activity.kcalSource === 'device' ? '' : '≈'}${kcal}`, unit: 'kcal' });
  if (steps.data) facts.push({ icon: 'walk', tone: 'move', label: 'Steps', value: steps.data.toLocaleString('en-IN'), unit: '' });
  if (streak > 0) facts.push({ icon: 'flame', tone: 'move', label: 'Streak', value: String(streak), unit: streak === 1 ? 'day' : 'days' });

  // No bare zeros: what fills an empty day, or keeps a streak alive.
  const nudge =
    streak === 0
      ? moved > 0
        ? 'Your streak starts once today counts as active.'
        : facts.length
          ? 'Start a session to begin your streak.'
          : 'Nothing recorded yet today. Start a session below to begin your streak.'
      : moved === 0
        ? `Move today to keep your ${streak}-day streak going.`
        : null;

  return (
    <PressCard
      onPress={() => router.push('/progress')}
      label={`Today: ${moved} of ${goal} moving minutes${reached ? ', goal reached' : `, ${left} to go`}. ${facts.map((r) => `${r.label} ${r.value} ${r.unit}`).join('. ')}${nudge ? `. ${nudge}` : ''}`}
      hint="Opens your progress"
      style={{ padding: 22, gap: 18 }}
      radius={32}
      tone="move"
      level="hero"
    >
      <CardHeader icon="run" tone="move" title="Today" meta={reached ? 'Goal reached' : `${left} min to your goal`} metaIcon={reached ? 'check' : undefined} metaTone="reward" trailing={<Icon name="chevronRight" size={18} color={INK.faint} />} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
        {day.isLoading ? (
          <Skeleton width={124} height={124} radius={62} />
        ) : (
          <Rings size={124} stroke={11} rings={[{ progress: Math.min(1, moved / Math.max(1, goal)), color: TONE.move.ink }]} accessibilityLabel={`${moved} of ${goal} minutes`}>
            <View style={{ alignItems: 'center' }}>
              <AnimatedNumber value={moved} style={{ fontFamily: t.font.family.dot, fontSize: 36, lineHeight: 40, color: INK.title, fontVariant: ['tabular-nums'] }} />
              <Text style={{ fontSize: 13, lineHeight: 16, fontFamily: t.font.family.meta, color: INK.muted }}>of {goal} min</Text>
            </View>
          </Rings>
        )}
        <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
          {day.isLoading || journey.isLoading ? (
            <View style={{ gap: 12 }}>
              <Skeleton height={16} radius={8} />
              <Skeleton height={16} radius={8} />
              <Skeleton height={16} width="70%" radius={8} />
            </View>
          ) : (
            <>
              {facts.map((r) => (
                <FactRow key={r.label} {...r} />
              ))}
              {nudge ? <Text style={{ marginTop: facts.length ? 4 : 0, fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.muted }}>{nudge}</Text> : null}
            </>
          )}
        </View>
      </View>
    </PressCard>
  );
}

/** "1 more", "2 fewer", "Same": this week's active days against the week before (the card above it says which week). */
function activeDelta(now: number, before: number): StatDelta {
  const d = now - before;
  if (d > 0) return { trend: 'up', label: `${d} more`, spoken: `${d} more than the week before` };
  if (d < 0) return { trend: 'down', label: `${-d} fewer`, spoken: `${-d} fewer than the week before` };
  return { trend: 'flat', label: 'Same', spoken: 'the same as the week before' };
}

/**
 * The last seven days against the seven before, as its own section: moving
 * time and how it changed, the minutes of each day as bars, then active days
 * (with their change) and distance. Hidden while both weeks are empty: the
 * Today card already says how to start.
 */
function WeekCard({ moved }: { moved: number }) {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const { today } = useToday();
  const journey = useJourney();
  const j = journey.data;
  const days = j?.days ?? [];
  // Today from the day itself, so the last bar matches the ring above.
  const last = days.slice(-7).map((d) => (d.localDate === today ? { ...d, minutes: Math.max(d.minutes, moved), active: d.active || moved > 0 } : d));
  const prev = days.length >= 14 ? days.slice(-14, -7) : [];
  const weekTotal = last.reduce((s, d) => s + d.minutes, 0);
  const before = prev.reduce((s, d) => s + d.minutes, 0);
  const active = last.filter((d) => d.active).length;
  const activeBefore = prev.filter((d) => d.active).length;
  const change = before > 0 ? Math.round(((weekTotal - before) / before) * 100) : null;
  const delta: StatDelta | null =
    weekTotal === 0
      ? null
      : change == null
        ? prev.length
          ? { trend: 'up', label: 'Up on the week before', spoken: 'up from no moving minutes the week before' }
          : null
        : change > 0
          ? { trend: 'up', label: `${change}% more than the week before`, spoken: `${change} percent more than the 7 days before` }
          : change < 0
            ? { trend: 'down', label: `${-change}% less than the week before`, spoken: `${-change} percent less than the 7 days before` }
            : { trend: 'flat', label: 'Same as the week before', spoken: 'the same as the 7 days before' };

  if (journey.isLoading) {
    return (
      <Section title="Last 7 days">
        <Skeleton height={250} radius={26} />
      </Section>
    );
  }
  if (!j || (weekTotal === 0 && before === 0)) return null;

  const max = Math.max(20, ...last.map((d) => d.minutes));
  const letters = last.map((d) => new Date(`${d.localDate}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'narrow' }));
  const km = j.week.distanceKm;
  const stats: Stat[] = [
    { value: String(active), unit: 'of 7', label: 'Active days', icon: 'calendar', tone: 'move', delta: prev.length ? activeDelta(active, activeBefore) : null },
    ...(km > 0 ? [{ value: distanceValue(km * 1000, units, 1), unit: distanceUnit(units), label: 'Distance', icon: 'navigation' as const, tone: 'action' as const }] : []),
  ];

  return (
    <Section title="Last 7 days">
      <PressCard
        onPress={() => router.push('/progress')}
        label={`Last 7 days: ${weekTotal} moving minutes${delta ? `, ${delta.spoken}` : ''}. ${stats.map((s) => `${s.label} ${s.value} ${s.unit ?? ''}${s.delta ? `, ${s.delta.spoken}` : ''}`).join('. ')}`}
        hint="Opens your progress"
        style={{ padding: 22, gap: 20 }}
      >
        {weekTotal > 0 ? (
          <StatBlock value={weekTotal.toLocaleString('en-IN')} unit="min" label="Moving time" icon="clock" tone="move" delta={delta} size={32} />
        ) : (
          <Text style={{ fontSize: 15, lineHeight: 21, fontFamily: t.font.family.regular, color: INK.body }}>No moving minutes in the last 7 days, after {before} min the week before. One session starts it again.</Text>
        )}
        <View accessible accessibilityRole="image" accessibilityLabel={`Moving minutes on each of the last 7 days, ${active} of them active`} style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10, height: 78 }}>
          {last.map((d, i) => (
            <View key={d.localDate} style={{ flex: 1, alignItems: 'center', gap: 6 }}>
              <View style={{ width: '100%', height: 56, justifyContent: 'flex-end' }}>
                <View style={{ height: d.active ? Math.max(8, Math.round((d.minutes / max) * 56)) : 4, borderRadius: 6, backgroundColor: d.active ? TONE.move.ink : 'rgba(255,255,255,0.12)', opacity: d.active && i !== last.length - 1 ? 0.72 : 1 }} />
              </View>
              <Text style={{ fontSize: 13, lineHeight: 16, fontFamily: i === last.length - 1 ? t.font.family.semibold : t.font.family.meta, color: i === last.length - 1 ? INK.title : INK.faint }}>{letters[i]}</Text>
            </View>
          ))}
        </View>
        <View style={{ height: 1, backgroundColor: CARD_HAIRLINE, marginTop: -4 }} />
        <StatGrid items={stats} columns={2} size={22} />
      </PressCard>
    </Section>
  );
}

/** "2 h 14" and "min", so hours and minutes read as one number with one unit. */
function splitMinutes(min: number): { value: string; unit: string } {
  if (min < 60) return { value: String(min), unit: 'min' };
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? { value: `${h} h ${m}`, unit: 'min' } : { value: String(h), unit: 'h' };
}

/**
 * Detailed view: the longer spans in one card, grouped by period, so each
 * number says what it is. (The last 7 days are the card above.)
 */
function MetricTiles() {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const j = useJourney().data;
  const totals = useActivityTotals({});
  const tot = totals.data;
  const monthMoving = splitMinutes(j?.month.movingMinutes ?? 0);
  const groups: { title: string; stats: Stat[] }[] = [
    {
      title: 'Last 30 days',
      stats: [
        { value: String(j?.month.activities ?? tot?.month.activities ?? 0), label: 'Activities', icon: 'run', tone: 'move' },
        { value: String(j?.month.activeDays ?? 0), unit: 'of 30', label: 'Active days', icon: 'calendar', tone: 'move' },
        { value: distanceValue((j?.month.distanceKm ?? 0) * 1000, units, 0), unit: distanceUnit(units), label: 'Distance', icon: 'navigation', tone: 'action' },
        { value: monthMoving.value, unit: monthMoving.unit, label: 'Moving time', icon: 'clock', tone: 'move' },
      ],
    },
    {
      title: 'All time',
      stats: [
        { value: tot ? tot.activities.toLocaleString('en-IN') : '—', label: 'Activities', icon: 'run', tone: 'move' },
        { value: tot ? Number(distanceValue(tot.distanceM, units, 0)).toLocaleString('en-IN') : '—', unit: distanceUnit(units), label: 'Distance', icon: 'navigation', tone: 'action' },
        { value: tot ? Math.round(units === 'imperial' ? tot.elevationGainM * 3.28084 : tot.elevationGainM).toLocaleString('en-IN') : '—', unit: units === 'imperial' ? 'ft' : 'm', label: 'Climbed', icon: 'mountains', tone: 'move' },
        { value: tot?.kcalEstimate != null ? `≈${Math.round(tot.kcalEstimate / 1000)}k` : '—', unit: 'kcal', label: 'Energy', icon: 'zap', tone: 'move' },
      ],
    },
  ];
  return (
    <PressCard
      onPress={() => router.push('/progress')}
      label={groups.map((g) => `${g.title}: ${g.stats.map((s) => `${s.label} ${s.value} ${s.unit ?? ''}`).join(', ')}`).join('. ')}
      hint="Opens your progress"
      style={{ padding: 22, gap: 18 }}
    >
      {groups.map((g, i) => (
        <View key={g.title} style={{ gap: 12 }}>
          {i ? <View style={{ height: 1, backgroundColor: CARD_HAIRLINE, marginBottom: 6 }} /> : null}
          <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.medium, color: INK.body }}>{g.title}</Text>
          <StatGrid items={g.stats} columns={2} size={20} rowGap={14} />
        </View>
      ))}
    </PressCard>
  );
}

/**
 * Sports: the Activity page itself, in reading order: today (the hero), the
 * sport wheel to start a session, your week against the week before, your
 * activities, then YogaCraft and GymCraft as one compact card. Detailed view
 * adds the longer spans.
 */
export function SportsTab({ width, onOpenCraft }: { width: number; onOpenCraft: (c: Craft) => void }) {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const journey = useJourney();
  const { today } = useToday();
  const day = useDay(today);
  const detail = useDetailLevel();
  const startSession = useStartSession();
  // Every sport, your recent ones first; the wheel starts on the most recent.
  const [sports, setSports] = useState<Sport[]>(() => wheelSports(recentSports()));
  const [sport, setSport] = useState<Sport>(() => sports[0] ?? 'run');
  const [open, setOpen] = useState<RecordingRow | null>(null);
  const [all, setAll] = useState(false);

  useFocusEffect(
    useCallback(() => {
      setOpen(recordingDb.getActive());
      setSports(wheelSports(recentSports()));
    }, []),
  );

  const recent = useMemo(() => (journey.data?.recentActivities ?? []).slice(0, 3), [journey.data]);
  const goal = sessionGoal(sport);
  const dial = Math.min(300, width - 88);
  const items = day.data?.activity.items;
  // Today's amount for a sport, in its goal's unit (km or minutes), for the ring round the wheel's hub.
  const progressOf = useCallback(
    (s: Sport) => {
      const unit = sessionGoal(s).unit;
      return (items ?? []).filter((a) => a.sport === s).reduce((sum, a) => sum + (unit === 'km' ? a.distanceM / 1000 : a.movingSeconds / 60), 0);
    },
    [items],
  );
  const openAll = useCallback(() => setAll(true), []);

  return (
    <View style={{ gap: 34 }}>
      <Enter index={0}>
        <View style={{ gap: 18 }}>
          <Text accessibilityRole="header" style={{ marginHorizontal: 2, fontSize: 30, lineHeight: 36, letterSpacing: -0.5, fontFamily: t.font.family.serif, color: INK.title }}>
            {greeting()}, {me.displayName.split(' ')[0]}
          </Text>
          {open ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`${sportLabel(open.sport)} in progress. Open it`} onPress={() => router.push(open.kind === 'indoor' ? '/record/indoor' : '/record/live')}>
              <SmokedGlass radius={22} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, height: 52, paddingHorizontal: 16 }}>
                <Icon name="record" size={16} color={ACCENT.ink} />
                <Text style={{ flex: 1, fontSize: 14, fontFamily: t.font.family.medium, color: INK.title }}>
                  {sportLabel(open.sport)} {open.state === 'recording' ? 'is recording' : 'is paused'}
                </Text>
                <Icon name="chevronRight" size={18} color={INK.muted} />
              </SmokedGlass>
            </Pressable>
          ) : null}
          <TodayFocus />
        </View>
      </Enter>

      <Enter index={1}>
        <Section title="Start" action={`All ${SPORTS.length} sports`} onAction={openAll}>
          <GlassCard radius={32} style={{ paddingTop: 26, paddingBottom: 22, paddingHorizontal: 20, gap: 22, alignItems: 'center' }}>
            <SessionDial size={dial} sports={sports} value={sport} onChange={setSport} onOpenAll={openAll} progressOf={progressOf} />
            <View style={{ alignSelf: 'stretch' }}>
              <HoldToStart label={`Hold to start a ${sportLabel(sport).toLowerCase()}, goal ${formatGoal(goal)} ${goal.unit}`} onStart={() => startSession(sport)} disabled={!!open} />
            </View>
            <View style={{ alignSelf: 'stretch', flexDirection: 'row', gap: 10 }}>
              <NeuButton label="Log past" icon="edit" height={48} onPress={() => router.push('/record/manual')} style={{ flex: 1 }} />
              <NeuButton label="From watch" icon="watch" height={48} onPress={() => router.push('/devices')} style={{ flex: 1 }} />
            </View>
          </GlassCard>
        </Section>
      </Enter>

      <Enter index={2}>
        <WeekCard moved={day.data?.activity.movingMinutes ?? 0} />
      </Enter>

      <Enter index={3}>
        <Section title="Your activities" action="All activities" onAction={() => router.push('/activities')}>
          <View>
            {journey.isLoading ? (
              <View style={{ gap: 12, paddingVertical: 12 }}>
                <Skeleton height={44} />
                <Skeleton height={44} />
              </View>
            ) : recent.length ? (
              recent.map((a, i) => (
                <View key={a.id}>
                  {i ? <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.06)', marginLeft: 60 }} /> : null}
                  <ActivityLine a={a} onPress={() => router.push(`/activity/${a.id}`)} />
                </View>
              ))
            ) : (
              <Text style={{ paddingVertical: 16, fontSize: 14, lineHeight: 20, color: INK.muted }}>Your first session shows up here, with its own numbers: pace for runs, speed for rides, sets for strength.</Text>
            )}
          </View>
        </Section>
      </Enter>

      <Enter index={4}>
        <Section title="Also on FitCraft">
          <AlsoOnFitCraft onOpen={onOpenCraft} />
        </Section>
      </Enter>

      {detail === 'detailed' ? (
        <Enter index={5}>
          <Section title="Metrics" action="Progress" onAction={() => router.push('/progress')}>
            <MetricTiles />
          </Section>
        </Enter>
      ) : null}

      <AllSportsSheet
        visible={all}
        onClose={() => setAll(false)}
        onPick={(s) => {
          setAll(false);
          // It starts straight away, as before; the wheel shows it when you come back.
          setSport(s);
          startSession(s);
        }}
      />
    </View>
  );
}
