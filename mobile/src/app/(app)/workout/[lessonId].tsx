import type { SessionStep } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion } from 'react-native-reanimated';

import { Anim } from '@/components/Anim';
import { Cover, INK, Pill } from '@/components/activity/Parts';
import { PracticeShare } from '@/components/activity/PracticeShare';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { CardHeader } from '@/components/frost/CardParts';
import { GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { EmptyState, ErrorState, Rings, Skeleton, Text } from '@/components/ui';
import { useCompleteLesson, useExercise, useLastSet, useLesson } from '@/features/crafts/queries';
import { useUnits } from '@/features/me/queries';
import { playerElapsedMs, usePlayer, type LoggedSet } from '@/features/move/playerStore';
import { errorMessage } from '@/lib/api';
import { formatDuration, formatWeight, kgFromDisplay } from '@/lib/format';
import { deviceTimeZone } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { useTheme } from '@/theme';

/** − value + with a tick on every step. */
function Stepper({ label, value, unit, step, min = 0, onChange }: { label: string; value: number; unit: string; step: number; min?: number; onChange: (v: number) => void }) {
  const t = useTheme();
  const nudge = (d: number) => {
    void Haptics.selectionAsync().catch(() => undefined);
    onChange(Math.max(min, Math.round((value + d) * 10) / 10));
  };
  return (
    <View style={{ flex: 1, gap: 6 }}>
      <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: t.font.family.medium, color: INK.body, textAlign: 'center' }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
        <NeuButton round={44} icon="minus" accessibilityLabel={`Less ${label.toLowerCase()}`} onPress={() => nudge(-step)} />
        <View accessible accessibilityLabel={`${label}: ${value} ${unit}`} style={{ alignItems: 'center', minWidth: 54 }}>
          <Text style={{ fontFamily: t.font.family.dot, fontSize: 30, lineHeight: 34, color: INK.title, fontVariant: ['tabular-nums'] }}>{value}</Text>
          <Text style={{ fontSize: 13, lineHeight: 16, fontFamily: t.font.family.meta, color: INK.meta }}>{unit.toLowerCase() === label.toLowerCase() ? ' ' : unit}</Text>
        </View>
        <NeuButton round={44} icon="plus" accessibilityLabel={`More ${label.toLowerCase()}`} onPress={() => nudge(step)} />
      </View>
    </View>
  );
}

/** The rest between sets: a ring that empties, light ticks on 3-2-1 and a buzz at zero. */
function RestTimer({ until, total, onDone, onAdd }: { until: number; total: number; onDone: () => void; onAdd: () => void }) {
  const t = useTheme();
  const now = useNow(250);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  const ticked = useRef<number | null>(null);
  useEffect(() => {
    if (left === ticked.current) return;
    ticked.current = left;
    if (left > 0 && left <= 3) void Haptics.selectionAsync().catch(() => undefined);
    if (left === 0) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      onDone();
    }
  }, [left, onDone]);
  return (
    <Animated.View entering={FadeIn.duration(200).reduceMotion(ReduceMotion.System)}>
      <GlassCard radius={28} style={{ padding: 18, flexDirection: 'row', alignItems: 'center', gap: 18 }}>
        <Rings size={84} stroke={8} rings={[{ progress: total ? left / total : 0, color: TONE.calm.ink }]} accessibilityLabel={`Rest, ${left} seconds left`}>
          <Text style={{ fontFamily: t.font.family.dot, fontSize: 26, lineHeight: 29, color: INK.title, fontVariant: ['tabular-nums'] }}>{left}</Text>
          <Text style={{ fontSize: 13, lineHeight: 15, fontFamily: t.font.family.meta, color: INK.muted }}>sec</Text>
        </Rings>
        <View style={{ flex: 1, gap: 10 }}>
          <View style={{ gap: 2 }}>
            <Text style={{ fontSize: 17, lineHeight: 22, fontFamily: t.font.family.semibold, color: INK.title }}>Rest</Text>
            <Text style={{ fontSize: 13.5, lineHeight: 18, fontFamily: t.font.family.meta, color: INK.muted }}>Skip when you are ready</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <NeuButton label="+15 s" height={44} onPress={onAdd} style={{ flex: 1 }} />
            <NeuButton label="Skip" height={44} onPress={onDone} style={{ flex: 1 }} />
          </View>
        </View>
      </GlassCard>
    </Animated.View>
  );
}

/** One exercise: form cues, your last set, and its sets with "Log this set". */
function ExercisePanel({ step, lessonId, onRest }: { step: SessionStep; lessonId: string; onRest: (seconds: number) => void }) {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const slug = step.exerciseSlug ?? '';
  const ex = useExercise(slug);
  const last = useLastSet(slug);
  const sets = usePlayer((s) => s.sets);
  const logSet = usePlayer((s) => s.logSet);
  const removeSet = usePlayer((s) => s.removeSet);
  const name = ex.data?.name ?? step.title;
  const measure = ex.data?.measure ?? (step.durationSeconds && !step.reps ? 'time' : 'weight_reps');
  const total = step.sets ?? 3;
  const mine = sets.filter((s) => s.exercise === name);
  const nextNo = mine.length + 1;
  const imperial = units === 'imperial';
  const lastKg = last.data?.weightKg ?? null;
  const [weight, setWeight] = useState<number | null>(null);
  const [reps, setReps] = useState<number | null>(null);
  const [secs, setSecs] = useState<number | null>(null);
  // Start from your last set (or the lesson's suggestion) until you change it.
  const w = weight ?? (lastKg != null ? Math.round((imperial ? lastKg / 0.45359237 : lastKg) * 2) / 2 : imperial ? 10 : 5);
  const r = reps ?? last.data?.reps ?? step.reps ?? 10;
  const d = secs ?? last.data?.durationSeconds ?? step.durationSeconds ?? 30;

  const log = () => {
    const s: LoggedSet = { exercise: name, setNo: nextNo };
    if (measure === 'time') s.durationSeconds = d;
    else {
      s.reps = r;
      if (measure === 'weight_reps') s.weightKg = Math.round(kgFromDisplay(w, units) * 10) / 10;
    }
    logSet(s);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    if (nextNo < total && step.restSeconds) onRest(step.restSeconds);
  };

  const describe = (s: LoggedSet) => (s.durationSeconds != null ? `${s.durationSeconds} s` : [s.weightKg != null ? formatWeight(s.weightKg, units) : null, s.reps != null ? `${s.reps} reps` : null].filter(Boolean).join(' × '));

  return (
    <View style={{ gap: 20 }}>
      <Cover uri={ex.data?.posterUrl ?? null} height={190} radius={26}>
        {slug ? (
          <View style={{ position: 'absolute', right: 12, top: 12 }}>
            <NeuButton label="Watch form" icon="play" height={44} blur onPress={() => router.push({ pathname: '/exercises/[slug]', params: { slug, lessonId } })} />
          </View>
        ) : null}
        <View style={{ position: 'absolute', left: 16, right: 16, bottom: 14, gap: 3 }}>
          <Text accessibilityRole="header" numberOfLines={2} style={{ fontSize: 26, lineHeight: 31, letterSpacing: -0.4, fontFamily: t.font.family.semibold, color: INK.title }}>
            {name}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 13.5, lineHeight: 18, color: INK.body, fontVariant: ['tabular-nums'] }}>
            {last.data ? `Last session · ${describe({ exercise: name, setNo: 0, weightKg: last.data.weightKg ?? undefined, reps: last.data.reps ?? undefined, durationSeconds: last.data.durationSeconds ?? undefined })}` : `${total} sets${step.reps ? ` of ${step.reps}` : ''}`}
          </Text>
        </View>
      </Cover>

      {ex.data?.cues.length ? (
        <View accessibilityRole="list" style={{ gap: 8, paddingHorizontal: 2 }}>
          {ex.data.cues.map((c, i) => (
            <View key={c} accessible accessibilityLabel={`${i + 1}. ${c}`} style={{ flexDirection: 'row', gap: 10 }}>
              <Text style={{ width: 16, fontSize: 15, lineHeight: 22, fontFamily: t.font.family.metric, color: INK.meta, fontVariant: ['tabular-nums'] }}>{i + 1}</Text>
              <Text style={{ flex: 1, fontSize: 15, lineHeight: 22, color: INK.body }}>{c}</Text>
            </View>
          ))}
        </View>
      ) : (
        <Text style={{ marginHorizontal: 2, fontSize: 15, lineHeight: 22, color: INK.body }}>{step.instructions}</Text>
      )}

      <GlassCard radius={30} tone="move" style={{ padding: 20, gap: 16 }}>
        <CardHeader icon="dumbbell" tone="move" title={nextNo <= total ? `Set ${nextNo} of ${total}` : 'All sets done'} meta={mine.length ? `${mine.length} logged` : 'Nothing logged yet'} metaIcon={mine.length ? 'check' : undefined} metaTone="reward" />
        {mine.map((s) => (
          <Animated.View key={s.setNo} entering={FadeIn.duration(220).reduceMotion(ReduceMotion.System)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <View style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft }}>
              <Icon name="check" size={15} color={TONE.reward.ink} />
            </View>
            <Text style={{ flex: 1, fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title, fontVariant: ['tabular-nums'] }}>
              Set {s.setNo} · {describe(s)}
            </Text>
            <NeuButton round={44} icon="close" accessibilityLabel={`Undo set ${s.setNo}`} onPress={() => removeSet(s.exercise, s.setNo)} />
          </Animated.View>
        ))}
        {nextNo <= total ? (
          <>
            <View style={{ flexDirection: 'row', gap: 12 }}>
              {measure === 'time' ? (
                <Stepper label="Time" value={d} unit="seconds" step={5} min={5} onChange={setSecs} />
              ) : (
                <>
                  {measure === 'weight_reps' ? <Stepper label="Weight" value={w} unit={imperial ? 'lb' : 'kg'} step={imperial ? 5 : 2.5} onChange={setWeight} /> : null}
                  <Stepper label="Reps" value={r} unit="reps" step={1} min={1} onChange={setReps} />
                </>
              )}
            </View>
            <NeuButton label="Log this set" icon="check" wellIcon height={54} onPress={log} />
          </>
        ) : (
          <Text style={{ fontSize: 15, lineHeight: 21, color: INK.body }}>All {total} sets logged. Nice and steady.</Text>
        )}
      </GlassCard>
    </View>
  );
}

/**
 * A GymCraft workout: one exercise at a time with your last set, weight and
 * rep steppers, a rest timer, Watch form, and a private save at the end.
 * Weights and logs are only yours unless you choose to share.
 */
export default function WorkoutScreen() {
  const t = useTheme();
  const router = useRouter();
  const params = useLocalSearchParams<{ lessonId: string; adjusted?: string }>();
  const adjusted = params.adjusted === '1';
  const q = useLesson(params.lessonId);
  const complete = useCompleteLesson(params.lessonId);
  const player = usePlayer();
  const now = useNow(1000);
  const [rest, setRest] = useState<{ until: number; total: number } | null>(null);
  const [done, setDone] = useState(false);
  const [share, setShare] = useState(false);
  const l = q.data;
  const session = l?.session ?? null;

  // Start (or resume) this lesson's session in the player store.
  useEffect(() => {
    if (session) usePlayer.getState().start(session);
  }, [session]);

  const steps = session?.steps ?? [];
  const i = Math.min(player.stepIndex, Math.max(0, steps.length - 1));
  const step = steps[i];
  const elapsed = playerElapsedMs(player, now);

  const finish = () => {
    if (!l || !player.startedAt || !player.idempotencyKey) return;
    complete.mutate(
      {
        idempotencyKey: player.idempotencyKey,
        startedAt: player.startedAt.toISOString(),
        timeZone: deviceTimeZone(),
        elapsedSeconds: Math.min(6 * 3600, Math.max(30, Math.round(elapsed / 1000))),
        adjusted,
        sets: player.sets.map((s) => ({ exercise: s.exercise, setNo: s.setNo, reps: s.reps, weightKg: s.weightKg, durationSeconds: s.durationSeconds })),
        visibility: 'only_me',
      },
      {
        onSuccess: (res) => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
          usePlayer.getState().markCompleted(res.activityId);
          setDone(true);
        },
        onError: (e) => Alert.alert("Couldn't save the workout", errorMessage(e)),
      },
    );
  };

  const go = (to: number) => {
    void Haptics.selectionAsync().catch(() => undefined);
    setRest(null);
    player.goTo(to);
  };
  const last = i >= steps.length - 1;

  return (
    <FrostPage
      scene="activity"
      title={l ? `Exercise ${i + 1} of ${steps.length || 1}` : 'Workout'}
      right={session ? <LiquidButton size={44} icon="share" accessibilityLabel="Share this routine" onPress={() => setShare(true)} /> : null}
      fallback="/"
      footer={
        l && session && !done ? (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <NeuButton label="Back" icon="chevronLeft" height={52} disabled={i === 0} onPress={() => go(i - 1)} style={{ flex: 1 }} />
            {last ? (
              <NeuButton label={complete.isPending ? 'Saving…' : 'Finish workout'} icon="check" wellIcon height={52} disabled={complete.isPending} onPress={finish} style={{ flex: 2 }} />
            ) : (
              <NeuButton label="Next" icon="chevronRight" iconAfter wellIcon height={52} onPress={() => go(i + 1)} style={{ flex: 2 }} />
            )}
          </View>
        ) : null
      }
      footerSpace={70}
    >
      {q.isError && !l ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.isLoading || !l ? (
        <View style={{ gap: 20 }}>
          <Skeleton width="60%" height={18} />
          <Skeleton height={190} radius={26} />
          <Skeleton height={16} />
          <Skeleton width="80%" height={16} />
          <Skeleton height={230} radius={30} />
        </View>
      ) : !session ? (
        <EmptyState icon="dumbbell" title="No workout steps yet" body="This lesson has no workout steps yet." action={{ label: 'Go back', onPress: () => router.back() }} />
      ) : done ? (
        <Animated.View entering={FadeIn.duration(260).reduceMotion(ReduceMotion.System)}>
          <GlassCard radius={32} tone="reward" style={{ padding: 24, gap: 16, alignItems: 'center' }}>
            <Anim name="celebrate" width={120} loop={false} />
            <Text accessibilityRole="header" style={{ fontSize: 28, lineHeight: 33, letterSpacing: -0.4, fontFamily: t.font.family.semibold, color: INK.title }}>
              Workout saved
            </Text>
            <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body, textAlign: 'center' }}>
              {player.sets.length} {player.sets.length === 1 ? 'set' : 'sets'} in {formatDuration(Math.round(elapsed / 1000))}. Your weights and logs are only yours.
            </Text>
            <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 4 }}>
              {l.nextLesson && !adjusted ? <NeuButton label={`Next lesson: ${l.nextLesson.title}`} icon="play" wellIcon height={54} onPress={() => router.replace({ pathname: '/workout/[lessonId]', params: { lessonId: l.nextLesson!.id } })} /> : null}
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <NeuButton label="Share routine" icon="share" height={48} onPress={() => setShare(true)} style={{ flex: 1 }} />
                <NeuButton label="Done" height={48} onPress={() => router.back()} style={{ flex: 1 }} />
              </View>
            </View>
          </GlassCard>
        </Animated.View>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 2 }}>
            <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, lineHeight: 19, color: INK.meta }}>
              {l.course.title} · {l.title}
            </Text>
            {/* The session clock: its hand ticks once a second while the session runs, and rests at 12 when paused. */}
            <Pill label={formatDuration(Math.round(elapsed / 1000))} leading={<AnimatedIcon preset="stopwatch" active={player.runningSince != null} size={12} color={TONE.move.ink} />} />
          </View>
          {adjusted ? <Pill label="Adjusted practice · your course stays put" icon="sparkle" /> : null}
          {rest ? <RestTimer until={rest.until} total={rest.total} onDone={() => setRest(null)} onAdd={() => setRest((r) => (r ? { until: r.until + 15_000, total: r.total + 15 } : r))} /> : null}
          {step?.exerciseSlug ? (
            <ExercisePanel key={i} step={step} lessonId={l.id} onRest={(s) => setRest({ until: Date.now() + s * 1000, total: s })} />
          ) : step ? (
            <GlassCard radius={30} tone="move" style={{ padding: 22, gap: 12 }}>
              <Text accessibilityRole="header" style={{ fontSize: 26, lineHeight: 31, letterSpacing: -0.4, fontFamily: t.font.family.semibold, color: INK.title }}>
                {step.title}
              </Text>
              <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body }}>{step.instructions}</Text>
              {step.durationSeconds ? <Pill label={`${Math.round(step.durationSeconds / 60) || 1} min`} icon="timer" /> : null}
            </GlassCard>
          ) : null}
        </>
      )}
      {session ? <PracticeShare visible={share} onClose={() => setShare(false)} type="routine" id={session.id} title={session.title} /> : null}
    </FrostPage>
  );
}
