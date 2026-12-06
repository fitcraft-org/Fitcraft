import type { SessionStep } from '@fitcraft/shared';
import * as Haptics from 'expo-haptics';
import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CardHeader, CardWell } from '@/components/frost/CardParts';
import { ACCENT, GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { EmptyState, IconButton, MetaChip, PressableScale, Rings, Text, TextField } from '@/components/ui';
import { useUnits } from '@/features/me/queries';
import { playerElapsedMs, usePlayer } from '@/features/move/playerStore';
import { displayFromKg, formatDuration, kgFromDisplay } from '@/lib/format';
import { useTheme } from '@/theme';

type Phase = { kind: 'work' | 'rest'; remaining: number } | { kind: 'idle' };

function initialPhase(step: SessionStep | undefined): Phase {
  if (step?.durationSeconds && !step.sets) return { kind: 'work', remaining: step.durationSeconds };
  return { kind: 'idle' };
}

function SetLogger({ step }: { step: SessionStep }) {
  const t = useTheme();
  const units = useUnits();
  const sets = usePlayer((s) => s.sets);
  const logSet = usePlayer((s) => s.logSet);
  const removeSet = usePlayer((s) => s.removeSet);
  const total = step.sets ?? 1;
  const logged = sets.filter((s) => s.exercise === step.title);
  const nextSetNo = Math.min(total, logged.length + 1);
  const [reps, setReps] = useState(String(step.reps ?? ''));
  const [weight, setWeight] = useState('');
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    const r = reps ? Number(reps) : undefined;
    const w = weight ? Number(weight.replace(',', '.')) : undefined;
    if ((r != null && (!Number.isInteger(r) || r < 0 || r > 500)) || (w != null && (!Number.isFinite(w) || w < 0))) {
      setError('Check reps (whole number) and weight');
      return;
    }
    const weightKg = w != null ? Math.round(kgFromDisplay(w, units) * 10) / 10 : undefined;
    if (weightKg != null && weightKg > 500) {
      setError('Weight is above the 500 kg limit');
      return;
    }
    setError(null);
    logSet({ exercise: step.title, setNo: logged.length >= total ? total : nextSetNo, reps: r, weightKg });
  };

  return (
    <GlassCard radius={28} blur={false} tone="move" style={{ padding: 20, gap: 14 }}>
      <CardHeader
        icon="dumbbell"
        tone="move"
        title={logged.length < total ? `Set ${nextSetNo} of ${total}` : 'All sets logged'}
        meta={`${logged.length} of ${total} logged`}
        metaIcon={logged.length ? 'check' : undefined}
        metaTone="reward"
      />
      <View accessible accessibilityRole="progressbar" accessibilityLabel={`Sets logged: ${logged.length} of ${total}`} style={{ flexDirection: 'row', gap: 6 }}>
        {Array.from({ length: total }, (_, i) => (
          <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i < logged.length ? TONE.move.ink : 'rgba(255,255,255,0.1)' }} />
        ))}
      </View>
      {logged.map((s) => (
        <Animated.View key={s.setNo} entering={FadeIn.duration(220)} exiting={FadeOut.duration(160)} layout={LinearTransition} style={[styles.setRow, { backgroundColor: 'rgba(255,255,255,0.05)' }]}>
          <Icon name="check" size={16} color={TONE.reward.ink} strokeWidth={2.6} />
          <Text variant="smallStrong" style={{ flex: 1 }}>
            Set {s.setNo}
            <Text variant="small" tone="muted">
              {'  '}
              {s.reps ?? '—'} reps{s.weightKg != null ? ` × ${displayFromKg(s.weightKg, units)} ${units === 'imperial' ? 'lb' : 'kg'}` : ''}
            </Text>
          </Text>
          <IconButton icon="trash" size={18} color={t.colors.textSubtle} accessibilityLabel={`Remove set ${s.setNo}`} onPress={() => removeSet(s.exercise, s.setNo)} />
        </Animated.View>
      ))}
      {logged.length < total ? (
        <>
          <View style={{ flexDirection: 'row', gap: t.space[3] }}>
            <TextField label="Reps" value={reps} onChangeText={(v) => setReps(v.replace(/\D/g, ''))} keyboardType="number-pad" containerStyle={{ flex: 1 }} />
            <TextField
              label={`Weight (${units === 'imperial' ? 'lb' : 'kg'}, optional)`}
              value={weight}
              onChangeText={setWeight}
              keyboardType="decimal-pad"
              containerStyle={{ flex: 1 }}
            />
          </View>
          {error ? (
            <Text variant="small" tone="danger" accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : null}
          <NeuButton label={`Log set ${nextSetNo}`} icon="check" wellIcon height={54} onPress={add} />
        </>
      ) : null}
    </GlassCard>
  );
}

export default function Player() {
  useKeepAwake();
  const t = useTheme();
  const router = useRouter();
  const p = usePlayer();
  const steps = p.session?.steps ?? [];
  const step = steps[p.stepIndex];
  const running = p.runningSince != null;
  const [phase, setPhase] = useState<Phase>(() => initialPhase(step));
  const [now, setNow] = useState(() => Date.now());
  const loggedCount = useRef(0);

  // Reset the step timer when the step changes (adjusting state during render, per React docs).
  const [phaseStep, setPhaseStep] = useState(p.stepIndex);
  if (phaseStep !== p.stepIndex) {
    setPhaseStep(p.stepIndex);
    setPhase(initialPhase(step));
  }

  // Start a rest countdown after each logged set.
  const setsForStep = p.sets.filter((s) => s.exercise === step?.title).length;
  useEffect(() => {
    if (setsForStep > loggedCount.current && step?.restSeconds) setPhase({ kind: 'rest', remaining: step.restSeconds });
    loggedCount.current = setsForStep;
  }, [setsForStep, step?.restSeconds]);

  const phaseRef = useRef(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      const st = usePlayer.getState();
      const ph = phaseRef.current;
      if (!st.runningSince || ph.kind === 'idle') return;
      if (ph.remaining > 1) {
        setPhase({ ...ph, remaining: ph.remaining - 1 });
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const cur = st.session?.steps[st.stepIndex];
      if (ph.kind === 'work' && cur?.restSeconds) {
        setPhase({ kind: 'rest', remaining: cur.restSeconds });
        return;
      }
      setPhase({ kind: 'idle' });
      // A timed step (or the rest after it) has ended: move on automatically.
      if ((ph.kind === 'work' || !cur?.sets) && st.stepIndex < (st.session?.steps.length ?? 0) - 1) st.goTo(st.stepIndex + 1);
    }, 1000);
    return () => clearInterval(id);
  }, []);

  if (!p.session || !step) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: t.colors.background }}>
        <EmptyState icon="move" title="No session in progress" action={{ label: 'Browse sessions', onPress: () => router.replace('/move') }} />
      </SafeAreaView>
    );
  }

  const elapsed = playerElapsedMs(p, now) / 1000;
  const isLast = p.stepIndex === steps.length - 1;

  const exit = () =>
    Alert.alert('Leave the session?', 'Your progress is kept on this phone, so you can continue from the session page.', [
      { text: 'Stay', style: 'cancel' },
      {
        text: 'Leave',
        onPress: () => {
          p.pause();
          router.back();
        },
      },
    ]);

  const phaseTotal = phase.kind === 'rest' ? (step.restSeconds ?? phase.remaining) : phase.kind === 'work' ? (step.durationSeconds ?? phase.remaining) : 0;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.colors.background }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space[4], gap: t.space[2] }}>
        <IconButton glass icon="close" accessibilityLabel="Leave session" onPress={exit} />
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text variant="smallStrong" numberOfLines={1}>
            {p.session.title}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            {/* The session clock: the hand ticks once a second while it runs and rests at 12 when paused. */}
            <AnimatedIcon preset="stopwatch" active={running} size={14} color={running ? TONE.move.ink : t.colors.textMuted} />
            <Text variant="small" tone={running ? 'subtle' : 'muted'} accessibilityLabel={`Elapsed ${formatDuration(elapsed)}`} style={{ fontVariant: ['tabular-nums'] }}>
              {formatDuration(elapsed)} {running ? '' : '· Paused'}
            </Text>
          </View>
        </View>
        <View style={{ width: 44 }} />
      </View>
      <View style={{ paddingHorizontal: t.space[5], paddingTop: t.space[3] }} accessible accessibilityRole="progressbar" accessibilityLabel={`Step ${p.stepIndex + 1} of ${steps.length}`}>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {steps.map((_, i) => (
            <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < p.stepIndex ? t.colors.text : i === p.stepIndex ? ACCENT.ink : t.colors.surfaceRaised }} />
          ))}
        </View>
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: t.space[5], paddingTop: t.space[5], paddingBottom: t.space[8], gap: t.space[5] }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <Animated.View key={p.stepIndex} entering={FadeIn.duration(260)} style={{ gap: t.space[3] }}>
          <Text style={{ fontFamily: t.font.family.medium, fontSize: 14, lineHeight: 19, color: t.colors.textMuted }}>
            Step {p.stepIndex + 1} of {steps.length}
          </Text>
          <Text variant="display" style={{ fontSize: 38, lineHeight: 38 }} accessibilityRole="header">
            {step.title}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {step.sets ? <MetaChip tone="surface" label={`${step.sets} sets`} /> : null}
            {step.reps ? <MetaChip tone="surface" label={`${step.reps} reps`} /> : null}
            {step.durationSeconds ? <MetaChip tone="surface" icon="clock" label={formatDuration(step.durationSeconds)} /> : null}
            {step.restSeconds ? <MetaChip tone="surface" label={`Rest ${formatDuration(step.restSeconds)}`} /> : null}
          </View>
        </Animated.View>

        {phase.kind !== 'idle' ? (
          <Animated.View entering={FadeIn.duration(220)} style={{ alignItems: 'center', gap: t.space[2] }}>
            <View accessible accessibilityLabel={`${phase.kind === 'rest' ? 'Rest' : 'Work'} ${phase.remaining} seconds left`}>
              <Rings size={236} stroke={10} rings={[{ progress: phaseTotal > 0 ? phase.remaining / phaseTotal : 0, color: phase.kind === 'rest' ? TONE.calm.ink : TONE.move.ink }]}>
                <Text variant="smallStrong" tone="muted">
                  {phase.kind === 'rest' ? 'Rest' : 'Time left'}
                </Text>
                <Text variant="hero" style={{ fontSize: 68, lineHeight: 74 }}>
                  {formatDuration(phase.remaining)}
                </Text>
                {!running ? (
                  <Text variant="small" tone="muted">
                    Paused
                  </Text>
                ) : null}
              </Rings>
            </View>
            {phase.kind === 'rest' ? <NeuButton label="Skip rest" icon="skip" height={44} onPress={() => setPhase({ kind: 'idle' })} /> : null}
          </Animated.View>
        ) : step.durationSeconds && !step.sets ? (
          <NeuButton label="Restart timer" icon="refresh" height={48} onPress={() => setPhase({ kind: 'work', remaining: step.durationSeconds! })} />
        ) : null}

        <Text style={{ fontSize: 17, lineHeight: 26 }}>{step.instructions}</Text>
        {step.modification ? (
          <GlassCard radius={24} blur={false} level="row" style={{ padding: 18, flexDirection: 'row', gap: 12 }}>
            <CardWell icon="stretch" />
            <View style={{ flex: 1, gap: 3 }}>
              <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: '#EEF3F9' }}>Easier option</Text>
              <Text style={{ fontSize: 15, lineHeight: 21, color: '#A9B6C6' }}>{step.modification}</Text>
            </View>
          </GlassCard>
        ) : null}

        {p.session.kind === 'gym' && (step.sets || step.reps) ? <SetLogger step={step} /> : null}
      </ScrollView>

      <View style={[styles.controls, { borderTopColor: t.colors.hairline, backgroundColor: t.colors.background }]}>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="Back"
          accessibilityState={{ disabled: p.stepIndex === 0 }}
          disabled={p.stepIndex === 0}
          haptic="selection"
          scaleTo={0.9}
          onPress={() => p.goTo(p.stepIndex - 1)}
          style={[styles.side, { backgroundColor: t.colors.surfaceRaised, borderColor: t.colors.hairline, opacity: p.stepIndex === 0 ? 0.4 : 1 }]}
        >
          <Icon name="chevronLeft" size={24} color={t.colors.text} />
        </PressableScale>
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={running ? 'Pause session' : 'Resume session'}
          haptic="medium"
          scaleTo={0.9}
          onPress={() => (running ? p.pause() : p.resume())}
          style={[styles.play, { backgroundColor: running ? t.colors.inverse : t.colors.primary, shadowColor: '#000' }]}
        >
          <Icon name={running ? 'pause' : 'play'} size={30} color={running ? t.colors.onInverse : t.colors.onPrimary} filled />
        </PressableScale>
        {isLast ? (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Finish"
            haptic="light"
            scaleTo={0.9}
            onPress={() => {
              p.pause();
              router.replace('/move/complete');
            }}
            style={[styles.side, styles.finish, { backgroundColor: t.colors.primary }]}
          >
            <Text variant="smallStrong" style={{ color: t.colors.onPrimary }}>
              Finish
            </Text>
          </PressableScale>
        ) : (
          <PressableScale
            accessibilityRole="button"
            accessibilityLabel="Next"
            haptic="selection"
            scaleTo={0.9}
            onPress={() => p.goTo(p.stepIndex + 1)}
            style={[styles.side, { backgroundColor: t.colors.surfaceRaised, borderColor: t.colors.hairline }]}
          >
            <Icon name="chevronRight" size={24} color={t.colors.text} />
          </PressableScale>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  setRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 14, borderRadius: 16, minHeight: 48 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 28, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth },
  side: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth },
  finish: { width: 96, borderWidth: 0 },
  play: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', shadowOpacity: 0.35, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 6 },
});
