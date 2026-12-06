import { useKeepAwake } from 'expo-keep-awake';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { Pedometer } from 'expo-sensors';
import { useEffect, useRef, useState } from 'react';
import { Alert, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK } from '@/components/activity/Parts';
import { Canvas, canvasBase } from '@/components/frost/Canvas';
import { LiquidButton } from '@/components/frost/Liquid';
import { ACCENT, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { AnimatedIcon } from '@/components/motion';
import { Hairline, LeadMetric, MetricRow, QuietAction, RecordControls, StateLine, type Metric } from '@/components/record/Parts';
import { ActionMenu, PressableScale, Sheet, Stepper, Text, TextField } from '@/components/ui';
import { useBle } from '@/features/devices/ble';
import { stopLive, useLiveShare } from '@/features/live/queries';
import { useMeData, useUnits } from '@/features/me/queries';
import { discardRecording, pauseIndoor, resumeIndoor } from '@/features/record/engine';
import { activeElapsedMs, recordingDb, sessionDistance, type RecordingRow, type StoredSet } from '@/features/record/recordingDb';
import { formatDistance, formatDuration, formatPace, formatSpeed, sportLabel } from '@/lib/format';
import { recordingProfile } from '@/lib/recordingProfiles';
import { useTheme } from '@/theme';

/** Work and rest seconds for round-based sports. */
const ROUNDS: Record<string, { work: number; rest: number }> = {
  hiit: { work: 40, rest: 20 },
  boxing: { work: 180, rest: 60 },
  martial_arts: { work: 180, rest: 60 },
};
const REST_SECONDS = 90;

/** "5.2 km" as a metric: the number, and its unit beside the label. */
function metric(label: string, formatted: string | null, unit?: string): Metric {
  if (!formatted) return { label, value: '—', unit };
  const [value, u] = formatted.split(' ');
  return { label, value: value ?? '—', unit: u ?? unit };
}

/**
 * Live recording for sports without GPS: smart machines, strength sets, rounds,
 * and timed sports. A connected heart-rate strap or watch makes it device-measured.
 */
export default function IndoorRecording() {
  useKeepAwake();
  const t = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const units = useUnits();
  const me = useMeData();
  const ble = useBle();
  const [row, setRow] = useState<RecordingRow | null>(() => recordingDb.getActive());
  const [now, setNow] = useState(() => Date.now());
  const [sets, setSets] = useState<StoredSet[]>(() => (row ? recordingDb.loadSets(row.id) : []));
  const [restUntil, setRestUntil] = useState<number | null>(null);
  const [logging, setLogging] = useState(false);
  const [exercise, setExercise] = useState(() => sets[sets.length - 1]?.exercise ?? '');
  const [reps, setReps] = useState(() => sets[sets.length - 1]?.reps ?? 10);
  const [weight, setWeight] = useState(() => sets[sets.length - 1]?.weight_kg ?? 20);
  const [steps, setSteps] = useState(() => row?.steps ?? 0);
  const [distance, setDistance] = useState(0);
  const [menu, setMenu] = useState(false);
  const [locked, setLocked] = useState(false);
  const stepBase = useRef(row?.steps ?? 0);

  useEffect(() => {
    if (!row) router.replace('/record');
    else if (row.kind !== 'indoor') router.replace('/record/live');
  }, [row, router]);

  // One tick a second: the clock, machine distance, and round changes.
  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
      if (row) setDistance(sessionDistance(row.id));
    }, 1000);
    return () => clearInterval(id);
  }, [row]);

  const profile = row ? recordingProfile(row.sport) : null;
  const paused = row?.state === 'paused';

  // Phone steps for timed sports (court sports, dance, skipping); saved with the recording.
  useEffect(() => {
    if (!row || profile?.mode !== 'timer' || paused || Platform.OS === 'web') return;
    let sub: { remove: () => void } | null = null;
    let alive = true;
    void (async () => {
      try {
        if (!(await Pedometer.isAvailableAsync())) return;
        const perm = await Pedometer.requestPermissionsAsync();
        if (!perm.granted || !alive) return;
        const base = stepBase.current;
        sub = Pedometer.watchStepCount((r) => {
          const total = base + r.steps;
          setSteps(total);
          recordingDb.setSteps(row.id, total);
        });
      } catch {
        // Steps are a bonus; the workout records without them.
      }
    })();
    return () => {
      alive = false;
      sub?.remove();
      stepBase.current = recordingDb.getActive()?.steps ?? stepBase.current;
    };
  }, [row, profile?.mode, paused]);

  const elapsedMs = row ? activeElapsedMs(row, now) : 0;
  const hr = ble.connected && ble.reading.heartRate && !ble.stale ? ble.reading.heartRate : null;

  useLiveShare(row ? { sport: row.sport, startedAt: row.started_at, movingSeconds: elapsedMs / 1000, distanceM: distance, recording: row.state === 'recording' } : null, me.shareLive);

  // Rounds: which round, work or rest, and a buzz at every change.
  const cfg = row ? ROUNDS[row.sport] : undefined;
  const cycle = cfg ? cfg.work + cfg.rest : 0;
  const secs = Math.floor(elapsedMs / 1000);
  const round = cfg ? Math.floor(secs / cycle) + 1 : 0;
  const inCycle = cfg ? secs % cycle : 0;
  const working = cfg ? inCycle < cfg.work : false;
  const phaseLeft = cfg ? (working ? cfg.work - inCycle : cycle - inCycle) : 0;
  const phaseKey = cfg ? `${round}-${working}` : '';
  const lastPhase = useRef(phaseKey);
  useEffect(() => {
    if (cfg && !paused && lastPhase.current !== phaseKey) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    lastPhase.current = phaseKey;
  }, [phaseKey, cfg, paused]);

  const restLeft = restUntil ? Math.max(0, Math.ceil((restUntil - now) / 1000)) : 0;
  useEffect(() => {
    if (restUntil && restLeft === 0) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const id = setTimeout(() => setRestUntil(null), 0);
      return () => clearTimeout(id);
    }
  }, [restUntil, restLeft]);

  if (!row || !profile || row.kind !== 'indoor') return null;

  const togglePause = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    if (paused) resumeIndoor(row.id);
    else pauseIndoor(row.id);
    setRow(recordingDb.getActive());
  };
  const finish = () => {
    if (!paused) pauseIndoor(row.id);
    stopLive();
    router.replace('/record/save');
  };
  const discard = () =>
    Alert.alert('Discard this workout?', 'It will be deleted from this phone. This cannot be undone.', [
      { text: 'Keep going', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          stopLive();
          void discardRecording(row.id).then(() => router.replace('/record'));
        },
      },
    ]);

  const logSet = () => {
    const name = exercise.trim() || 'Set';
    recordingDb.addSet(row.id, { exercise: name, reps, weightKg: weight > 0 ? weight : null });
    setSets(recordingDb.loadSets(row.id));
    setLogging(false);
    setRestUntil(Date.now() + REST_SECONDS * 1000);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const volume = sets.reduce((v, s) => v + (s.reps ?? 0) * (s.weight_kg ?? 0), 0);
  const speed = ble.reading.speed && !ble.stale ? ble.reading.speed : null;
  const usesPace = row.sport === 'treadmill';

  // The supporting numbers this workout has right now, three to a row at most. A number with
  // nothing behind it yet is left out (the rows below say what fills it), never shown as a dash.
  const heart: Metric | null = hr ? { label: 'Heart rate', value: String(hr), unit: 'bpm' } : null;
  const machine: (Metric | null)[] = [
    heart,
    distance > 0 ? metric('Distance', formatDistance(distance, units)) : null,
    speed ? metric(usesPace ? 'Pace' : 'Speed', usesPace ? formatPace(1000 / speed, units) : formatSpeed(speed, units)) : null,
    ble.reading.cadence && !ble.stale ? { label: row.sport === 'rowing' ? 'Strokes' : 'Cadence', value: String(Math.round(ble.reading.cadence)), unit: 'per min' } : null,
    ble.reading.power && !ble.stale ? { label: 'Power', value: String(ble.reading.power), unit: 'W' } : null,
  ];
  const present = (
    profile.mode === 'machine'
      ? machine
      : profile.mode === 'strength'
        ? [heart, sets.length ? { label: 'Sets', value: String(sets.length) } : null, volume ? { label: 'Volume', value: Math.round(volume).toLocaleString(), unit: 'kg' } : null]
        : profile.mode === 'timer'
          ? [heart, steps ? { label: 'Steps', value: steps.toLocaleString() } : null]
          : [heart]
  ).filter((m): m is Metric => !!m);
  const rows: Metric[][] = present.length > 3 ? [present.slice(0, 3), present.slice(3)] : present.length ? [present] : [];

  return (
    <View style={{ flex: 1, backgroundColor: canvasBase('base') }}>
      <Canvas scene="base" />
      {/* While locked nothing above the controls takes a touch; the numbers stay readable. */}
      <View pointerEvents={locked ? 'none' : 'auto'} style={{ flex: 1, paddingTop: insets.top + 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 20 }}>
          <View style={{ flex: 1, gap: 8 }}>
            <Text accessibilityRole="header" numberOfLines={1} style={{ fontSize: 26, lineHeight: 32, fontFamily: t.font.family.semibold, color: INK.title }}>
              {sportLabel(row.sport)}
            </Text>
            <View style={{ gap: 4 }} accessibilityLiveRegion="polite">
              {paused ? <StateLine strong icon="pause" text="Paused" /> : <StateLine strong icon="record" text="Recording" leading={<AnimatedIcon preset="stopwatch" active size={16} color={TONE.move.ink} />} />}
              {ble.connected ? <StateLine icon="check" text={`Device-measured · ${ble.connected.name}`} /> : <StateLine icon="info" text="Timed only · connect a sensor for BurnCredits" />}
              {locked ? <StateLine icon="lock" text="Screen locked" /> : null}
            </View>
          </View>
          <LiquidButton icon={ble.connected ? 'bluetoothOn' : 'bluetooth'} accessibilityLabel="Watches and sensors" disabled={locked} onPress={() => router.push('/devices')} />
          <LiquidButton icon="more" accessibilityLabel="Workout options" disabled={locked} onPress={() => setMenu(true)} />
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 28, paddingBottom: 24, gap: 28 }}>
          {/* The big number: the round clock for interval sports, otherwise total time. */}
          {cfg ? (
            <LeadMetric label={`Round ${round} · ${working ? 'Work' : 'Rest'}`} value={formatDuration(phaseLeft)} note={`Total ${formatDuration(secs)} · ${cfg.work}s work / ${cfg.rest}s rest`} dim={paused} />
          ) : (
            <LeadMetric label="Time" value={formatDuration(secs)} note={profile.hint} dim={paused} />
          )}

          {rows.length ? (
            <View style={{ gap: 20 }}>
              {rows.map((items) => (
                <MetricRow key={items[0]!.label} items={items} />
              ))}
            </View>
          ) : null}

          {!ble.connected ? (
            <View>
              <Hairline />
              <PressableScale accessibilityRole="button" accessibilityLabel="Connect a heart-rate strap or watch" onPress={() => router.push('/devices')} haptic="light" scaleTo={0.985} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, minHeight: 72 }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.action.soft }}>
                  <Icon name="watch" size={20} color={TONE.action.ink} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>Connect a heart-rate strap or watch</Text>
                  <Text style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.meta }}>{profile.sensors}. Device-measured workouts earn full $ProFit and BurnCredits.</Text>
                </View>
                <Icon name="chevronRight" size={16} color={INK.faint} />
              </PressableScale>
              <Hairline />
            </View>
          ) : null}

          {profile.mode === 'strength' ? (
            <View style={{ gap: 14 }}>
              {restLeft > 0 ? (
                <View accessible accessibilityLabel={`Rest ${formatDuration(restLeft)}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 }}>
                  <Icon name="timer" size={18} color={ACCENT.ink} />
                  <Text style={{ flex: 1, fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title, fontVariant: ['tabular-nums'] }}>Rest {formatDuration(restLeft)}</Text>
                  <QuietAction label="Skip" accessibilityLabel="Skip rest" onPress={() => setRestUntil(null)} />
                </View>
              ) : null}
              <NeuButton label="Log a set" icon="plus" height={52} disabled={paused} onPress={() => setLogging(true)} />
              {sets.length ? (
                <View>
                  {sets
                    .slice()
                    .reverse()
                    .map((s, i) => (
                      <View key={s.set_no}>
                        {i ? <Hairline /> : null}
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 }}>
                          <Text style={{ width: 28, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.metric, color: INK.muted, fontVariant: ['tabular-nums'] }}>{s.set_no}</Text>
                          <Text numberOfLines={1} style={{ flex: 1, fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.title }}>
                            {s.exercise}
                          </Text>
                          <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.muted }}>
                            {s.reps ?? 0} × {s.weight_kg ? `${s.weight_kg} kg` : 'body weight'}
                          </Text>
                        </View>
                      </View>
                    ))}
                  <QuietAction
                    label="Undo last set"
                    onPress={() => {
                      recordingDb.removeLastSet(row.id);
                      setSets(recordingDb.loadSets(row.id));
                    }}
                  />
                </View>
              ) : (
                <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.muted, textAlign: 'center' }}>Your sets show up here as you log them.</Text>
              )}
            </View>
          ) : null}
        </ScrollView>
      </View>

      <RecordControls
        noun="workout"
        paused={!!paused}
        locked={locked}
        live={!paused}
        note="Pause to finish or discard. Keep FitCraft open for sensor data."
        onLock={() => setLocked(true)}
        onUnlock={() => setLocked(false)}
        onToggle={togglePause}
        onFinish={finish}
        onDiscard={discard}
      />

      <Sheet visible={logging} onClose={() => setLogging(false)} title={`Set ${sets.length + 1}`}>
        <View style={{ gap: 14 }}>
          <TextField label="Exercise" value={exercise} onChangeText={setExercise} placeholder="e.g. Squat, Bench press, Push-ups" />
          <Stepper label="Reps" value={reps} onChange={setReps} min={0} max={200} />
          <Stepper label="Weight" value={weight} onChange={setWeight} step={2.5} min={0} max={500} format={(v) => (v ? `${v} kg` : 'Body weight')} />
          <NeuButton label="Save set and rest" icon="check" wellIcon height={54} onPress={logSet} />
        </View>
      </Sheet>
      <ActionMenu
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: 'Minimise (keeps timing)', icon: 'chevronDown', onPress: () => router.replace('/record') },
          { label: 'Discard workout', icon: 'trash', destructive: true, onPress: discard },
        ]}
      />
    </View>
  );
}
