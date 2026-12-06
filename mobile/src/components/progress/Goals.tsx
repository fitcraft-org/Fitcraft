import type { GoalMetric, GoalPeriod, PersonalGoal, Sport } from '@fitcraft/shared';
import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { GlassCard, NeuButton, NeuSegment, TONE, WELL } from '@/components/frost/Matte';
import { SectionLabel } from '@/components/frost/SectionLabel';
import { Icon } from '@/components/Icon';
import { ErrorState, Skeleton, Text } from '@/components/ui';
import { GOAL_META, goalTarget, goalTitle, useCreateGoal, useDeleteGoal, useGoals } from '@/features/goals/queries';
import { shortDate } from '@/features/profile/insights';
import { errorMessage } from '@/lib/api';
import { sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

function day(localDate: string) {
  const [d, m] = shortDate(localDate).split(' ');
  return `${d} ${m ? m.charAt(0) + m.slice(1).toLowerCase() : ''}`;
}

/** One sentence on where a goal stands, in plain words. */
export function goalStatus(g: PersonalGoal): string {
  if (g.done) return 'Done. Well earned.';
  const m = GOAL_META[g.metric];
  if (m.time) return g.current ? `Best so far ${goalTarget(g.metric, g.current)}.` : 'No time yet. Your next run counts.';
  if (g.projectedOn && g.onTrack) return `On track. At this pace, done by ${day(g.projectedOn)}.`;
  if (g.projectedOn) return `At this pace, done by ${day(g.projectedOn)}, after the end date.`;
  return 'Not started yet. One session gets it moving.';
}

/** A goal on glass: title, how far in white, one apricot bar (sage once it is done) and the projection in plain grey words. */
export function GoalCard({ goal, simple, onLongPress }: { goal: PersonalGoal; simple?: boolean; onLongPress?: () => void }) {
  const t = useTheme();
  const m = GOAL_META[goal.metric];
  const so = m.time ? (goal.current ? goalTarget(goal.metric, goal.current) : '--') : goalTarget(goal.metric, goal.current ?? 0);
  // Movement towards a goal is apricot; a goal reached turns sage, with a tick so it never reads by colour alone.
  const ink = goal.done ? TONE.reward.ink : TONE.move.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${goalTitle(goal)}. ${goalStatus(goal)}`} accessibilityHint={onLongPress ? 'Long press to remove' : undefined} onLongPress={onLongPress} delayLongPress={400}>
      <GlassCard radius={26} style={{ padding: 20, gap: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10 }}>
          <Text numberOfLines={2} style={{ flex: 1, fontSize: simple ? 18 : 17, lineHeight: simple ? 24 : 23, fontFamily: t.font.family.semibold, color: '#F4F8FC' }}>
            {goalTitle(goal)}
            {goal.sport ? <Text style={{ color: '#A9B6C6' }}> · {sportLabel(goal.sport)}</Text> : null}
          </Text>
          <Text style={{ fontFamily: t.font.family.metric, fontSize: simple ? 17 : 16, lineHeight: 22, color: '#EEF3F9', fontVariant: ['tabular-nums'] }}>
            {m.time ? so : so.split(' ')[0]}
            {m.time ? null : <Text style={{ color: '#8B97A8' }}> of {goalTarget(goal.metric, goal.target)}</Text>}
          </Text>
        </View>
        <View style={styles.track}>
          <View style={{ width: `${Math.max(2, Math.round(goal.share * 100))}%`, height: 6, borderRadius: 3, backgroundColor: ink }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {goal.done ? <Icon name="check" size={15} color={TONE.reward.ink} /> : null}
          <Text style={{ flex: 1, fontSize: simple ? 15 : 14, lineHeight: simple ? 22 : 20, fontFamily: t.font.family.regular, color: goal.done ? '#C8D3E0' : '#A9B6C6' }}>{goalStatus(goal)}</Text>
        </View>
      </GlassCard>
    </Pressable>
  );
}

// ---------------------------------------------------------------- new goal

const METRIC_CHOICES: { key: GoalMetric; label: string }[] = [
  { key: 'distance_km', label: 'Distance' },
  { key: 'sessions', label: 'Sessions' },
  { key: 'minutes', label: 'Minutes' },
  { key: 'active_days', label: 'Days' },
];
const TIME_CHOICES: { key: GoalMetric; label: string }[] = [
  { key: 'run_5k_time', label: '5 km time' },
  { key: 'run_10k_time', label: '10 km time' },
];
const PERIODS: { key: GoalPeriod; label: string }[] = [
  { key: 'week', label: 'Each week' },
  { key: 'month', label: 'This month' },
  { key: 'by_date', label: 'By a date' },
];
const WEEKS = [4, 8, 12, 16];
const SPORTS: (Sport | null)[] = [null, 'run', 'walk', 'ride', 'yoga'];

function isoInWeeks(weeks: number) {
  const d = new Date();
  d.setDate(d.getDate() + weeks * 7);
  return d.toISOString().slice(0, 10);
}

/** A sheet for a new goal: what to count, over what time, and how much. No typing needed. */
export function GoalSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const create = useCreateGoal();
  const [kind, setKind] = useState<'amount' | 'time'>('amount');
  const [metric, setMetric] = useState<GoalMetric>('distance_km');
  const [period, setPeriod] = useState<GoalPeriod>('month');
  const [weeks, setWeeks] = useState(8);
  const [sport, setSport] = useState<Sport | null>(null);
  const [target, setTarget] = useState(GOAL_META.distance_km.start.month);
  const meta = GOAL_META[metric];
  const effPeriod: GoalPeriod = meta.time ? 'by_date' : period;

  const pickMetric = (m: GoalMetric) => {
    setMetric(m);
    setTarget(GOAL_META[m].start[GOAL_META[m].time ? 'by_date' : period]);
  };
  const pickPeriod = (p: GoalPeriod) => {
    setPeriod(p);
    setTarget(meta.start[p]);
  };
  const step = (dir: 1 | -1) => setTarget((v) => Math.max(meta.min, v + dir * meta.step * (meta.time ? -1 : 1)));

  const save = () =>
    create.mutate(
      { metric, period: effPeriod, target, sport: meta.time ? null : sport, endsOn: effPeriod === 'by_date' ? isoInWeeks(weeks) : null },
      { onSuccess: onClose, onError: (e) => Alert.alert("Couldn't save the goal", errorMessage(e)) },
    );

  const label = (s: string) => <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: '#C8D3E0' }}>{s}</Text>;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={styles.scrim} />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + 14 }]}>
        <GlassCard radius={32} style={{ padding: 22 }}>
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 20 }}>
            <Text accessibilityRole="header" style={{ fontSize: 22, lineHeight: 28, fontFamily: t.font.family.semibold, color: '#F4F8FC' }}>
              New goal
            </Text>

            <NeuSegment
              options={[
                { key: 'amount', label: 'How much' },
                { key: 'time', label: 'How fast' },
              ]}
              value={kind}
              onChange={(k) => {
                setKind(k);
                pickMetric(k === 'time' ? 'run_5k_time' : 'distance_km');
              }}
              height={44}
            />

            <View style={{ gap: 10 }}>
              {label('What to count')}
              <NeuSegment options={kind === 'time' ? TIME_CHOICES : METRIC_CHOICES} value={metric} onChange={pickMetric} height={44} />
            </View>

            {!meta.time ? (
              <View style={{ gap: 10 }}>
                {label('Over what time')}
                <NeuSegment options={PERIODS} value={period} onChange={pickPeriod} height={44} />
              </View>
            ) : null}

            {effPeriod === 'by_date' ? (
              <View style={{ gap: 10 }}>
                {label('By when')}
                <NeuSegment options={WEEKS.map((w) => ({ key: String(w), label: `${w} weeks` }))} value={String(weeks)} onChange={(w) => setWeeks(Number(w))} height={44} />
              </View>
            ) : null}

            <View style={{ gap: 10 }}>
              {label(meta.time ? 'Target time' : 'Target')}
              <View style={styles.stepper}>
                <NeuButton round={50} icon="minus" accessibilityLabel={meta.time ? 'Slower' : 'Less'} onPress={() => step(-1)} />
                <View style={{ flex: 1, alignItems: 'center' }}>
                  <Text style={{ fontFamily: t.font.family.dot, fontSize: 40, lineHeight: 46, color: '#F4F8FC' }}>{goalTarget(metric, target).split(' ')[0]}</Text>
                  <Text style={{ fontFamily: t.font.family.meta, fontSize: 14, lineHeight: 19, color: '#A9B6C6' }}>{meta.time ? 'min:sec' : meta.unit}</Text>
                </View>
                <NeuButton round={50} icon="plus" accessibilityLabel={meta.time ? 'Faster' : 'More'} onPress={() => step(1)} />
              </View>
            </View>

            {!meta.time ? (
              <View style={{ gap: 10 }}>
                {label('Which sessions count')}
                <NeuSegment options={SPORTS.map((s) => ({ key: s ?? 'all', label: s ? sportLabel(s) : 'All' }))} value={sport ?? 'all'} onChange={(k) => setSport(k === 'all' ? null : (k as Sport))} height={44} />
              </View>
            ) : null}

            <NeuButton label={create.isPending ? 'Saving…' : 'Set goal'} icon="target" wellIcon height={56} disabled={create.isPending} onPress={save} style={{ marginTop: 4 }} />
          </ScrollView>
        </GlassCard>
      </View>
    </Modal>
  );
}

/** "Your goals": every active goal, with a button for a new one. Long press removes. */
export function YourGoals({ simple }: { simple?: boolean }) {
  const t = useTheme();
  const goals = useGoals();
  const remove = useDeleteGoal();
  const [open, setOpen] = useState(false);
  const list = goals.data ?? [];
  const confirmRemove = (g: PersonalGoal) =>
    Alert.alert('Remove this goal?', goalTitle(g), [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(g.id) },
    ]);

  return (
    <View style={{ gap: 14 }}>
      <SectionLabel title="Your goals" right={list.length ? `${list.filter((g) => g.done).length} of ${list.length} done` : undefined} style={{ marginHorizontal: 2 }} />
      {goals.isLoading ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading your goals" style={{ gap: 14 }}>
          <Skeleton height={124} radius={26} />
          <Skeleton height={124} radius={26} />
        </View>
      ) : goals.isError && !goals.data ? (
        <ErrorState error={goals.error} onRetry={() => void goals.refetch()} title="Couldn't load your goals" />
      ) : (
        <>
          {list.map((g) => (
            <GoalCard key={g.id} goal={g} simple={simple} onLongPress={() => confirmRemove(g)} />
          ))}
          {list.length ? (
            <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 18, fontFamily: t.font.family.meta, color: INK.meta }}>{remove.isPending ? 'Removing…' : 'Press and hold a goal to remove it.'}</Text>
          ) : (
            <GlassCard radius={26} style={{ padding: 20 }}>
              <Text style={{ fontSize: 17, lineHeight: 23, fontFamily: t.font.family.semibold, color: '#EEF3F9' }}>Set a goal you can see</Text>
              <Text style={{ marginTop: 4, fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: '#A9B6C6' }}>
                60 km this month, 4 sessions a week or a faster 5 km. FitCraft shows when you will get there at your pace.
              </Text>
            </GlassCard>
          )}
          {list.length < 6 ? <NeuButton label="New goal" icon="plus" height={52} onPress={() => setOpen(true)} style={{ marginTop: 4 }} /> : null}
        </>
      )}
      <GoalSheet visible={open} onClose={() => setOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.08)', boxShadow: WELL, overflow: 'hidden' },
  scrim: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(3,6,10,0.66)' },
  sheet: { position: 'absolute', left: 12, right: 12, bottom: 0, maxHeight: '88%' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
