import type { Sport, TrackPointInput } from '@fitcraft/shared';

/**
 * What the phone (SQLite, `recordingDb.ts`) and the web preview (`recordingDb.web.ts`)
 * store for an in-progress recording, and the helpers both use.
 */
export interface RecordingRow {
  id: string;
  sport: Sport;
  time_zone: string;
  started_at: number;
  state: 'recording' | 'paused';
  paused_total_ms: number;
  paused_at: number | null;
  mode: 'background' | 'foreground';
  /** gps: a route; indoor: a live workout without GPS (machines, strength, rounds, timed sports). */
  kind: 'gps' | 'indoor';
  steps: number | null;
}

export interface StoredSample {
  t: number;
  speed: number | null;
  cadence: number | null;
  power: number | null;
  distance: number | null;
}

export interface StoredSet {
  set_no: number;
  exercise: string;
  reps: number | null;
  weight_kg: number | null;
  t: number;
}

export interface StoredPoint {
  t: number;
  lat: number;
  lng: number;
  alt: number | null;
  acc: number | null;
}

/** Two sources (the background task and a foreground watch) can deliver the same moment; fixes closer than this to a stored one are dropped. */
export const DUPLICATE_WINDOW_MS = 700;

/** The storage surface both platforms implement. */
export interface RecordingStore {
  getActive(): RecordingRow | null;
  create(sport: Sport, timeZone: string, mode: RecordingRow['mode'], kind?: RecordingRow['kind']): RecordingRow;
  setMode(id: string, mode: RecordingRow['mode']): void;
  pause(id: string): void;
  resume(id: string): void;
  /** Append fixes while recording (not paused). Returns how many were stored (duplicates and near-duplicates are dropped). */
  appendPoints(points: StoredPoint[]): number;
  addHeartRate(bpm: number, deviceName: string, t?: number): void;
  addSample(r: { speed?: number; cadence?: number; power?: number; distance?: number }, t?: number): void;
  loadSamples(id: string): StoredSample[];
  addSet(id: string, s: { exercise: string; reps: number | null; weightKg: number | null }): number;
  removeLastSet(id: string): void;
  loadSets(id: string): StoredSet[];
  setSteps(id: string, steps: number): void;
  loadHeartRate(id: string): { t: number; bpm: number }[];
  deviceName(id: string): string | null;
  loadPoints(id: string): StoredPoint[];
  /** Fixes stored after `afterT` (ms), oldest first: the live screen reads these about once a second. */
  pointsSince(id: string, afterT: number): StoredPoint[];
  /** The newest stored fix. */
  lastPoint(id: string): StoredPoint | null;
  pointCount(id: string): number;
  /** Fixes stored at or after `fromT` (ms). */
  countSince(id: string, fromT: number): number;
  /** Delete the recording and everything stored with it. */
  discard(id: string): void;
  /**
   * Run `fn` and clear the recording in one transaction (on the phone), so an
   * upload is queued and the recording removed together or not at all.
   */
  finish(id: string, fn: () => void): void;
}

type PointsListener = (recordingId: string, points: StoredPoint[]) => void;
const pointListeners = new Set<PointsListener>();

/**
 * Told when fixes are stored in this JavaScript context. The live screen also
 * reads new rows itself, so nothing is missed if a fix arrives elsewhere.
 */
export function onPointsAdded(l: PointsListener): () => void {
  pointListeners.add(l);
  return () => pointListeners.delete(l);
}

export function emitPointsAdded(recordingId: string, points: StoredPoint[]) {
  pointListeners.forEach((l) => {
    try {
      l(recordingId, points);
    } catch {
      // A listener's problem never stops a fix being stored.
    }
  });
}

/** Machine distance from sensor samples: the device's running total since its first reading, or speed over time. */
export function distanceFromSamples(samples: StoredSample[]): number {
  const withDist = samples.filter((s) => s.distance != null);
  if (withDist.length >= 2) return Math.max(0, withDist[withDist.length - 1]!.distance! - withDist[0]!.distance!);
  let m = 0;
  for (let i = 1; i < samples.length; i++) {
    const a = samples[i - 1]!;
    const b = samples[i]!;
    if (a.speed != null) m += a.speed * Math.min(5, (b.t - a.t) / 1000);
  }
  return m;
}

/** Elapsed time excluding manual pauses. */
export function activeElapsedMs(r: RecordingRow, now = Date.now()): number {
  const pausedNow = r.state === 'paused' && r.paused_at ? now - r.paused_at : 0;
  return Math.max(0, now - r.started_at - r.paused_total_ms - pausedNow);
}

/** Track points for upload, each with the heart rate measured within 5 s of it (if a device was connected). */
export function toTrackPoints(points: StoredPoint[], hr: { t: number; bpm: number }[] = []): TrackPointInput[] {
  let j = 0;
  return points.map((p) => {
    while (j < hr.length - 1 && Math.abs(hr[j + 1]!.t - p.t) <= Math.abs(hr[j]!.t - p.t)) j += 1;
    const near = hr[j] && Math.abs(hr[j]!.t - p.t) <= 5000 ? hr[j]!.bpm : null;
    return {
      t: p.t,
      lat: p.lat,
      lng: p.lng,
      alt: p.alt,
      acc: p.acc != null && p.acc >= 0 ? p.acc : null,
      hr: near,
    };
  });
}
