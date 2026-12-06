import type { DeviceKind } from '@fitcraft/shared';
import { Linking } from 'react-native';

import Storage from '@/lib/kv';

import { HEALTHKIT_SPORT, kcal, metres } from './sportMap';
import { inExpoGo, startOfToday, type HealthPlatform, type ImportedWorkout } from './types';

type HealthKit = typeof import('@kingstinct/react-native-healthkit');

/** Loaded on first use so Expo Go (which lacks the native module) never crashes. */
function hk(): HealthKit | null {
  if (inExpoGo) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('@kingstinct/react-native-healthkit') as HealthKit;
  } catch {
    return null;
  }
}

const READ = [
  'HKWorkoutTypeIdentifier',
  'HKQuantityTypeIdentifierHeartRate',
  'HKQuantityTypeIdentifierStepCount',
  'HKQuantityTypeIdentifierActiveEnergyBurned',
  'HKQuantityTypeIdentifierDistanceWalkingRunning',
  'HKQuantityTypeIdentifierDistanceCycling',
  'HKQuantityTypeIdentifierDistanceSwimming',
] as const;

const ASKED = 'fitcraft.healthkit.asked';

function kindOf(name: string, model?: string): DeviceKind | undefined {
  const s = `${name} ${model ?? ''}`.toLowerCase();
  if (s.includes('watch')) return 'watch';
  if (s.includes('iphone')) return 'phone';
  if (s.includes('band') || s.includes('fitbit') || s.includes('whoop')) return 'band';
  return undefined;
}

export const health: HealthPlatform = {
  id: 'apple_health',
  name: 'Apple Health',
  source: 'healthkit',

  async availability() {
    if (inExpoGo) return 'needs_dev_build';
    const mod = hk();
    if (!mod) return 'needs_dev_build';
    return mod.isHealthDataAvailable() ? 'available' : 'unsupported';
  },

  async connect() {
    const mod = hk();
    if (!mod) return false;
    const ok = await mod.requestAuthorization({ toRead: READ });
    try {
      Storage.setItemSync(ASKED, '1');
    } catch {
      // Remembering the prompt is a convenience only.
    }
    return ok;
  },

  async workouts(since) {
    const mod = hk();
    if (!mod) return [];
    const list = await mod.queryWorkoutSamples({ filter: { date: { startDate: since } }, limit: 200, ascending: false });
    const out: ImportedWorkout[] = [];
    for (const w of list) {
      const sport = HEALTHKIT_SPORT[Number(w.workoutActivityType)] ?? 'other';
      const elapsed = Math.round((w.endDate.getTime() - w.startDate.getTime()) / 1000);
      if (elapsed < 60) continue;
      let avgHr: number | undefined;
      let maxHr: number | undefined;
      try {
        const hr = await w.getStatistic('HKQuantityTypeIdentifierHeartRate', 'count/min');
        avgHr = hr?.averageQuantity ? Math.round(hr.averageQuantity.quantity) : undefined;
        maxHr = hr?.maximumQuantity ? Math.round(hr.maximumQuantity.quantity) : undefined;
      } catch {
        // Heart rate is optional; many workouts have none.
      }
      const sourceName = w.sourceRevision?.source?.name ?? 'Apple Health';
      const name = w.device?.name ?? sourceName;
      out.push({
        externalId: w.uuid,
        sport,
        startedAt: w.startDate,
        elapsedSeconds: elapsed,
        distanceM: w.totalDistance ? Math.round(metres(w.totalDistance.quantity, w.totalDistance.unit)) : undefined,
        kcal: w.totalEnergyBurned ? Math.round(kcal(w.totalEnergyBurned.quantity, w.totalEnergyBurned.unit)) : undefined,
        avgHr,
        maxHr,
        device: { name, manufacturer: w.device?.manufacturer, model: w.device?.model, kind: kindOf(name, w.device?.model) },
      });
    }
    return out;
  },

  async stepsToday() {
    const mod = hk();
    if (!mod) return null;
    try {
      const r = await mod.queryStatisticsForQuantity('HKQuantityTypeIdentifierStepCount', ['cumulativeSum'], { filter: { date: { startDate: startOfToday() } }, unit: 'count' });
      return r.sumQuantity ? Math.round(r.sumQuantity.quantity) : null;
    } catch {
      return null;
    }
  },

  openSettings() {
    void Linking.openURL('x-apple-health://');
  },
};
