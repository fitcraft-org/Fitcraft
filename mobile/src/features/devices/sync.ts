import type { Activity, CreateActivityInput } from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { invalidateActivitySummaries } from '@/features/activities/queries';
import { api } from '@/lib/api';
import Storage from '@/lib/kv';
import { deviceTimeZone, isoWithOffset } from '@/lib/time';

import { health } from './health';
import type { ImportedWorkout } from './types';

const LAST_SYNC = 'fitcraft.health.lastSync';
const FIRST_SYNC_DAYS = 30;

export function lastHealthSync(): Date | null {
  try {
    const v = Storage.getItemSync(LAST_SYNC);
    return v ? new Date(v) : null;
  } catch {
    return null;
  }
}

function toInput(w: ImportedWorkout, source: 'healthkit' | 'health_connect'): CreateActivityInput {
  return {
    // Stable per record, so a retried sync is idempotent even before the server dedupes by externalId.
    idempotencyKey: `${source}-${w.externalId}`.slice(0, 64).padEnd(16, '0'),
    sport: w.sport,
    source,
    title: w.title,
    startedAt: isoWithOffset(w.startedAt),
    timeZone: deviceTimeZone(),
    elapsedSeconds: Math.max(1, Math.min(7 * 24 * 3600, w.elapsedSeconds)),
    distanceMeters: w.distanceM && w.distanceM > 0 ? Math.min(1_000_000, w.distanceM) : undefined,
    avgHr: w.avgHr && w.avgHr >= 25 && w.avgHr <= 250 ? w.avgHr : undefined,
    maxHr: w.maxHr && w.maxHr >= 25 && w.maxHr <= 250 ? w.maxHr : undefined,
    deviceKcal: w.kcal && w.kcal > 0 ? Math.min(20_000, w.kcal) : undefined,
    externalId: w.externalId,
    device: { ...w.device, name: w.device.name.slice(0, 80) },
    visibility: 'followers',
    hideMap: false,
  };
}

export interface SyncResult {
  found: number;
  imported: number;
  alreadyHad: number;
  failed: number;
  latest: Activity[];
}

/**
 * Imports workouts from Apple Health or Health Connect since the last sync
 * (the first sync looks back 30 days). Safe to run repeatedly: the server
 * keeps one activity per source record.
 */
export async function syncHealth(): Promise<SyncResult> {
  if (!health.source) return { found: 0, imported: 0, alreadyHad: 0, failed: 0, latest: [] };
  const last = lastHealthSync();
  const since = last ? new Date(last.getTime() - 24 * 3600_000) : new Date(Date.now() - FIRST_SYNC_DAYS * 24 * 3600_000);
  const startedSync = new Date();
  const workouts = await health.workouts(since);
  const result: SyncResult = { found: workouts.length, imported: 0, alreadyHad: 0, failed: 0, latest: [] };
  for (const w of workouts) {
    try {
      const before = Date.now();
      const a = await api.post<Activity>('/activities', toInput(w, health.source));
      if (new Date(a.createdAt).getTime() >= before - 60_000) result.imported += 1;
      else result.alreadyHad += 1;
      if (result.latest.length < 5) result.latest.push(a);
    } catch {
      result.failed += 1;
    }
  }
  if (result.failed === 0) {
    try {
      Storage.setItemSync(LAST_SYNC, startedSync.toISOString());
    } catch {
      // Without the marker the next sync looks back further; the server still dedupes.
    }
  }
  return result;
}

export function useHealthSync() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: syncHealth,
    onSuccess: () => {
      invalidateActivitySummaries(qc);
      void qc.invalidateQueries({ queryKey: ['health', 'steps'] });
    },
  });
}

export function useHealthAvailability() {
  return useQuery({ queryKey: ['health', 'availability'], queryFn: () => health.availability(), staleTime: 60_000 });
}

export function useStepsToday() {
  return useQuery({ queryKey: ['health', 'steps'], queryFn: () => health.stepsToday(), staleTime: 60_000 });
}
