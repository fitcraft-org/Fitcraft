import type { DeviceKind } from '@fitcraft/shared';

import { HEALTH_CONNECT_SPORT, kcal, metres } from './sportMap';
import { inExpoGo, startOfToday, type HealthPlatform, type ImportedSleep, type ImportedWorkout } from './types';

type HealthConnect = typeof import('react-native-health-connect');

/** Loaded on first use so Expo Go (which lacks the native module) never crashes. */
function hc(): HealthConnect | null {
  if (inExpoGo) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-health-connect') as HealthConnect;
  } catch {
    return null;
  }
}

let ready: Promise<boolean> | null = null;
function init(mod: HealthConnect) {
  ready ??= mod.initialize().catch(() => false);
  return ready;
}

const READ = ['ExerciseSession', 'HeartRate', 'Steps', 'Distance', 'ActiveCaloriesBurned', 'TotalCaloriesBurned', 'SleepSession'] as const;

/** Health Connect device types (androidx.health.connect.client.records.metadata.Device). */
function kindOf(type: number | undefined): DeviceKind | undefined {
  switch (type) {
    case 1:
      return 'watch';
    case 2:
      return 'phone';
    case 4:
    case 6:
      return 'band';
    case 7:
      return 'chest_strap';
    default:
      return undefined;
  }
}

/** Friendly names for a few well-known data origins (the app that wrote the workout). */
const ORIGIN_NAME: Record<string, string> = {
  'com.google.android.apps.fitness': 'Google Fit',
  'com.sec.android.app.shealth': 'Samsung Health',
  'com.fitbit.FitbitMobile': 'Fitbit',
  'com.garmin.android.apps.connectmobile': 'Garmin Connect',
  'com.huami.watch.hmwatchmanager': 'Zepp (Amazfit)',
  'fi.polar.polarflow': 'Polar Flow',
  'com.strava': 'Strava',
};

/** Any other origin: its package name, e.g. "com.example.watchapp" → "Watchapp". */
function originName(pkg: string): string {
  if (ORIGIN_NAME[pkg]) return ORIGIN_NAME[pkg];
  const last = pkg.split('.').pop() ?? pkg;
  return last.charAt(0).toUpperCase() + last.slice(1);
}

export const health: HealthPlatform = {
  id: 'health_connect',
  name: 'Health Connect',
  source: 'health_connect',

  async availability() {
    if (inExpoGo) return 'needs_dev_build';
    const mod = hc();
    if (!mod) return 'needs_dev_build';
    const status = await mod.getSdkStatus().catch(() => 1);
    if (status === 3) return 'available';
    if (status === 2) return 'not_installed';
    return 'unsupported';
  },

  async connect() {
    const mod = hc();
    if (!mod || !(await init(mod))) return false;
    const granted = await mod.requestPermission(READ.map((recordType) => ({ accessType: 'read' as const, recordType })));
    return granted.length > 0;
  },

  async workouts(since) {
    const mod = hc();
    if (!mod || !(await init(mod))) return [];
    const range = { operator: 'between' as const, startTime: since.toISOString(), endTime: new Date().toISOString() };
    const { records } = await mod.readRecords('ExerciseSession', { timeRangeFilter: range, ascendingOrder: false, pageSize: 200 });
    const out: ImportedWorkout[] = [];
    for (const s of records) {
      const start = new Date(s.startTime);
      const end = new Date(s.endTime);
      const elapsed = Math.round((end.getTime() - start.getTime()) / 1000);
      if (elapsed < 60 || !s.metadata?.id) continue;
      const window = { operator: 'between' as const, startTime: s.startTime, endTime: s.endTime };
      const origin = s.metadata.dataOrigin ? [s.metadata.dataOrigin] : undefined;
      const [dist, energy, hr] = await Promise.all([
        mod.aggregateRecord({ recordType: 'Distance', timeRangeFilter: window, dataOriginFilter: origin }).catch(() => null),
        mod.aggregateRecord({ recordType: 'ActiveCaloriesBurned', timeRangeFilter: window, dataOriginFilter: origin }).catch(() => null),
        mod.aggregateRecord({ recordType: 'HeartRate', timeRangeFilter: window, dataOriginFilter: origin }).catch(() => null),
      ]);
      const device = s.metadata.device;
      const from = s.metadata.dataOrigin ? originName(s.metadata.dataOrigin) : 'Health Connect';
      const name = device?.model ? [device.manufacturer, device.model].filter(Boolean).join(' ') : from;
      out.push({
        externalId: s.metadata.id,
        sport: HEALTH_CONNECT_SPORT[s.exerciseType] ?? 'other',
        title: s.title || undefined,
        startedAt: start,
        elapsedSeconds: elapsed,
        distanceM: dist?.DISTANCE?.inMeters ? Math.round(metres(dist.DISTANCE.inMeters, 'm')) : undefined,
        kcal: energy?.ACTIVE_CALORIES_TOTAL?.inKilocalories ? Math.round(kcal(energy.ACTIVE_CALORIES_TOTAL.inKilocalories, 'kcal')) : undefined,
        avgHr: hr?.BPM_AVG ? Math.round(hr.BPM_AVG) : undefined,
        maxHr: hr?.BPM_MAX ? Math.round(hr.BPM_MAX) : undefined,
        device: { name, manufacturer: device?.manufacturer, model: device?.model, kind: kindOf(device?.type as number | undefined) },
      });
    }
    return out;
  },

  async stepsToday() {
    const mod = hc();
    if (!mod || !(await init(mod))) return null;
    try {
      const r = await mod.aggregateRecord({ recordType: 'Steps', timeRangeFilter: { operator: 'between', startTime: startOfToday().toISOString(), endTime: new Date().toISOString() } });
      return r.COUNT_TOTAL ?? null;
    } catch {
      return null;
    }
  },

  async sleep(since) {
    const mod = hc();
    if (!mod || !(await init(mod))) return [];
    try {
      const range = { operator: 'between' as const, startTime: since.toISOString(), endTime: new Date().toISOString() };
      const { records } = await mod.readRecords('SleepSession', { timeRangeFilter: range, ascendingOrder: false, pageSize: 60 });
      // One night per morning: the longest session that ended that day.
      const byDay = new Map<string, ImportedSleep>();
      for (const r of records) {
        const start = new Date(r.startTime);
        const end = new Date(r.endTime);
        const minutes = Math.round((end.getTime() - start.getTime()) / 60_000);
        if (minutes < 30 || minutes > 16 * 60) continue;
        const night: ImportedSleep = { localDate: localDay(end), minutes, bedtime: hhmm(start), wakeTime: hhmm(end) };
        const had = byDay.get(night.localDate);
        if (!had || had.minutes < minutes) byDay.set(night.localDate, night);
      }
      return [...byDay.values()];
    } catch {
      return [];
    }
  },

  openSettings() {
    hc()?.openHealthConnectSettings();
  },
};

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const localDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
