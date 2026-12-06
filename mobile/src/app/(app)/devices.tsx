import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { ActivityIndicator, Linking, Platform, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';

import { INK, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { ACCENT, GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { Button, Enter, InlineMessage, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { Hairline, NavRow, Tag, Well, useVaultType } from '@/components/vault/VaultUi';
import { bleAvailability, connect, disconnect, SENSOR_LABEL, startScan, stopScan, useBle, type FoundDevice } from '@/features/devices/ble';
import type { SensorKind } from '@/features/devices/bleParsers';
import { health } from '@/features/devices/health';
import { lastHealthSync, useHealthAvailability, useHealthSync, useStepsToday } from '@/features/devices/sync';
import { useUnits } from '@/features/me/queries';
import { errorMessage } from '@/lib/api';
import { formatDistance } from '@/lib/format';
import { useTheme } from '@/theme';

const KIND_ICON: Record<SensorKind, IconName> = {
  heart_rate: 'heartbeat',
  foot_pod: 'sneaker',
  bike_sensor: 'bike',
  power_meter: 'zap',
  treadmill: 'run',
  bike_trainer: 'bike',
  rower: 'boat',
  cross_trainer: 'sneaker',
  fitness_machine: 'dumbbell',
};

const WATCHES = ['Apple Watch', 'Galaxy Watch', 'Pixel Watch', 'Fitbit', 'Garmin', 'Amazfit', 'Mi Band', 'boAt', 'Noise', 'Polar', 'COROS', 'Strava'];

/** Four bars for signal strength (closer devices have stronger signals). */
function Signal({ rssi }: { rssi: number | null }) {
  const level = rssi == null ? 0 : rssi > -60 ? 4 : rssi > -70 ? 3 : rssi > -80 ? 2 : 1;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2 }} accessible accessibilityLabel={`Signal ${level} of 4`}>
      {[1, 2, 3, 4].map((i) => (
        <View key={i} style={{ width: 4, height: 4 + i * 3, borderRadius: 2, backgroundColor: i <= level ? ACCENT.ink : 'rgba(255,255,255,0.1)' }} />
      ))}
    </View>
  );
}

/** A beating heart for live heart rate (still with Reduce Motion). */
function Beat({ bpm }: { bpm: number }) {
  const reduce = useReducedMotion();
  const s = useSharedValue(1);
  useEffect(() => {
    if (reduce) return;
    const ms = Math.max(250, Math.min(1500, 60000 / Math.max(bpm, 40)));
    s.set(withRepeat(withSequence(withTiming(1.18, { duration: ms * 0.25 }), withTiming(1, { duration: ms * 0.75 })), -1));
  }, [bpm, s, reduce]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return (
    <Animated.View style={style}>
      <Icon name="heart" size={28} color={TONE.move.ink} filled />
    </Animated.View>
  );
}

function NeedsBuild({ what }: { what: string }) {
  return (
    <InlineMessage
      tone="info"
      text={`${what} works in the FitCraft app build. You're using Expo Go, which can't reach health data or Bluetooth devices. Everything else works here.`}
    />
  );
}

/** The hero: your watch or health app, and when it last synced. */
function HealthCard() {
  const type = useVaultType();
  const availability = useHealthAvailability();
  const sync = useHealthSync();
  const steps = useStepsToday();
  const last = lastHealthSync();
  const state = availability.data;

  return (
    <GlassCard tone="action" radius={30} style={{ padding: 22, gap: 18 }}>
      <View style={styles.head}>
        <Well icon="watch" tone="action" />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[type.rowTitle, { fontSize: 18, lineHeight: 24 }]}>{Platform.OS === 'web' ? 'Watches and health apps' : health.name}</Text>
          <Text style={type.meta}>Workouts, heart rate, distance and energy from your watch or band</Text>
        </View>
        {state === 'available' && last ? <Tag label="Connected" icon="check" /> : null}
      </View>

      {availability.isLoading ? (
        <SkeletonOut style={{ gap: 12 }} accessible accessibilityRole="progressbar" accessibilityLabel="Checking health access">
          <Skeleton width="90%" height={15} />
          <Skeleton height={52} radius={26} />
        </SkeletonOut>
      ) : (
        // The skeleton fades out as the answer fades in.
        <Animated.View entering={FadeIn.duration(260).reduceMotion(ReduceMotion.System)} style={{ gap: 18 }}>
          {state === 'needs_dev_build' ? (
            <NeedsBuild what={health.name} />
          ) : state === 'not_installed' ? (
            <>
              <Text style={type.body}>Health Connect needs installing or updating from Google Play first.</Text>
              <Button label="Get Health Connect" icon="upload" onPress={() => void Linking.openURL('market://details?id=com.google.android.apps.healthdata')} />
            </>
          ) : state === 'unsupported' ? (
            <Text style={type.body}>{Platform.OS === 'web' ? 'Open FitCraft on your phone to connect a watch or health app.' : 'Health data is not available on this device.'}</Text>
          ) : (
            <>
              {steps.data != null ? (
                <View accessible accessibilityLabel={`${steps.data.toLocaleString('en-IN')} steps today, from ${health.name}`}>
                  <Text style={[type.number, { fontSize: 40, lineHeight: 46 }]}>{steps.data.toLocaleString('en-IN')}</Text>
                  <Text style={type.meta}>Steps today, from {health.name}</Text>
                </View>
              ) : null}
              <Text style={type.body}>
                {last
                  ? `Last synced ${last.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. Each workout is imported once.`
                  : `Choose what to share. FitCraft imports your last 30 days of workouts, then new ones each time you sync.`}
              </Text>
              <View style={{ gap: 10 }}>
                {!last ? (
                  <Button
                    label={sync.isPending ? 'Connecting…' : `Connect ${health.name}`}
                    icon="watch"
                    loading={sync.isPending}
                    loadingIcon="sync"
                    onPress={async () => {
                      if (await health.connect()) sync.mutate();
                    }}
                  />
                ) : (
                  // While syncing, the refresh glyph turns in place of a spinner, and finishes its turn when done.
                  <Button label={sync.isPending ? 'Syncing…' : 'Sync now'} icon="refresh" loading={sync.isPending} loadingIcon="sync" onPress={() => sync.mutate()} />
                )}
                {last && health.openSettings ? <NeuButton label="What's shared" icon="settings" onPress={() => health.openSettings?.()} /> : null}
              </View>
              {sync.data ? (
                <Animated.View entering={FadeIn}>
                  <InlineMessage
                    tone={sync.data.failed ? 'warning' : 'success'}
                    text={
                      sync.data.found === 0
                        ? 'No new workouts found.'
                        : `${sync.data.imported} imported · ${sync.data.alreadyHad} already in FitCraft${sync.data.failed ? ` · ${sync.data.failed} couldn't be saved; try again` : ''}`
                    }
                  />
                </Animated.View>
              ) : null}
              {sync.isError ? <InlineMessage text={errorMessage(sync.error)} /> : null}
            </>
          )}
        </Animated.View>
      )}
    </GlassCard>
  );
}

/** The brands that share workouts through the phone's health app. */
function WorksWith() {
  const type = useVaultType();
  return (
    <Section title="Works with">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {WATCHES.map((w) => (
          <Tag key={w} label={w} />
        ))}
      </View>
      <Text style={type.meta}>
        Any watch, band or app that shares workouts with {Platform.OS === 'ios' ? 'Apple Health' : Platform.OS === 'android' ? 'Health Connect' : 'Apple Health or Health Connect'}. Turn sharing on in that brand&apos;s own app first.
      </Text>
    </Section>
  );
}

function Metric({ value, unit }: { value: string; unit: string }) {
  const type = useVaultType();
  return (
    <View style={styles.metric} accessible accessibilityLabel={`${value} ${unit}`}>
      <Text style={[type.number, { fontSize: 28, lineHeight: 34 }]}>{value}</Text>
      <Text style={type.meta}>{unit}</Text>
    </View>
  );
}

function BluetoothSection() {
  const t = useTheme();
  const type = useVaultType();
  const units = useUnits();
  const { scanning, found, connecting, connected, reading, stale, error } = useBle();
  const availability = bleAvailability();
  const list = Object.values(found).sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999));
  const fresh = !stale;
  useEffect(() => () => stopScan(), []);

  return (
    <Section title="Bluetooth devices">
      <Text style={[type.body, { marginTop: -6 }]}>Heart-rate straps, sensors and smart gym machines.</Text>

      {availability === 'needs_dev_build' ? (
        <NeedsBuild what="Bluetooth" />
      ) : availability === 'unsupported' ? (
        <Text style={type.body}>Open FitCraft on your phone to connect a Bluetooth device.</Text>
      ) : (
        <>
          {connected ? (
            <GlassCard radius={26} style={{ padding: 18, gap: 16 }}>
              <View style={styles.head}>
                <Well icon={KIND_ICON[connected.kind]} tone="move" size={42} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text numberOfLines={1} style={type.rowTitle}>
                    {connected.name}
                  </Text>
                  <Text style={type.meta}>
                    {SENSOR_LABEL[connected.kind]} · {fresh ? 'live' : 'waiting for data…'}
                  </Text>
                </View>
                <NeuButton label="Disconnect" height={44} onPress={() => void disconnect()} />
              </View>
              <View style={styles.metrics}>
                {reading.heartRate ? (
                  <View style={styles.metric} accessible accessibilityLabel={`Heart rate ${reading.heartRate} beats per minute`}>
                    <Beat bpm={reading.heartRate} />
                    <Text style={{ fontFamily: t.font.family.dot, fontSize: 44, lineHeight: 50, color: INK.title, fontVariant: ['tabular-nums'] }}>{reading.heartRate}</Text>
                    <Text style={type.meta}>bpm</Text>
                  </View>
                ) : null}
                {reading.speed != null ? <Metric value={(reading.speed * 3.6).toFixed(1)} unit="km/h" /> : null}
                {reading.cadence != null ? <Metric value={String(Math.round(reading.cadence))} unit="cadence" /> : null}
                {reading.power != null ? <Metric value={String(reading.power)} unit="watts" /> : null}
                {reading.distance != null ? <Metric value={formatDistance(reading.distance, units)} unit="distance" /> : null}
              </View>
              <Text style={type.meta}>Heart rate is saved with any GPS recording you start while connected.</Text>
            </GlassCard>
          ) : null}

          <NeuButton label={scanning ? 'Searching… tap to stop' : 'Find nearby devices'} icon="search" height={52} wellIcon onPress={() => (scanning ? stopScan() : void startScan())} />
          {error ? <InlineMessage tone="warning" text={error} /> : null}

          {list.length ? (
            <View>
              {list.map((d: FoundDevice, i) => {
                const isConnected = connected?.id === d.id;
                return (
                  <View key={d.id}>
                    {i ? <Hairline inset={56} /> : null}
                    <PressableScale
                      accessibilityRole="button"
                      accessibilityLabel={`${d.name}, ${SENSOR_LABEL[d.kind]}. ${isConnected ? 'Connected' : connecting === d.id ? 'Connecting' : 'Connect'}`}
                      accessibilityState={{ disabled: !!connecting, busy: connecting === d.id }}
                      haptic="light"
                      disabled={!!connecting}
                      onPress={() => void connect(d)}
                      style={styles.found}
                    >
                      <Well icon={KIND_ICON[d.kind]} size={42} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text numberOfLines={1} style={type.rowTitle}>
                          {d.name}
                        </Text>
                        <Text style={type.meta}>{SENSOR_LABEL[d.kind]}</Text>
                      </View>
                      <Signal rssi={d.rssi} />
                      {connecting === d.id ? (
                        <ActivityIndicator color={t.colors.primaryText} />
                      ) : (
                        <Text style={[type.label, { color: isConnected ? INK.muted : ACCENT.ink }]}>{isConnected ? 'Connected' : 'Connect'}</Text>
                      )}
                    </PressableScale>
                  </View>
                );
              })}
            </View>
          ) : scanning ? (
            <Text style={[type.body, { textAlign: 'center' }]}>Wake your device (start a workout on your watch, or wear your strap) and keep it close.</Text>
          ) : null}
        </>
      )}
      <Text style={type.meta}>
        Works with standard Bluetooth fitness devices: heart-rate straps, speed, cadence and power sensors, and smart treadmills, bikes and rowers. Many watches can broadcast heart rate from
        their workout settings.
      </Text>
    </Section>
  );
}

/** Watches, health apps and Bluetooth sensors, with what each connection proves. */
export default function Devices() {
  const t = useTheme();
  const type = useVaultType();
  const router = useRouter();
  return (
    <FrostPage title="Devices" fallback="/settings" contentStyle={{ gap: 34 }}>
      <Enter>
        <View style={{ gap: 18 }}>
          <View style={{ gap: 8, paddingHorizontal: 2 }}>
            <Text accessibilityRole="header" style={{ fontFamily: t.font.family.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.5, color: INK.title }}>
              Connect your devices
            </Text>
            <Text style={[type.body, { fontSize: 16, lineHeight: 24 }]}>Activities measured by a device are your strongest proof of movement. FitCraft keeps the device name with each one.</Text>
          </View>
          <HealthCard />
        </View>
      </Enter>
      <Enter index={1}>
        <BluetoothSection />
      </Enter>
      <Enter index={2}>
        <WorksWith />
      </Enter>
      <Enter index={3}>
        <NavRow icon="shield" title="How proof of movement works" body="What each kind of evidence counts for" onPress={() => router.push('/settings/proof-of-movement')} />
      </Enter>
    </FrostPage>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 22, alignItems: 'flex-end' },
  metric: { alignItems: 'center', gap: 2 },
  found: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 64, paddingVertical: 10 },
});
