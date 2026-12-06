import type { Sport } from '@fitcraft/shared';

import Storage from '@/lib/kv';
import { newIdempotencyKey } from '@/lib/idempotency';

import { distanceFromSamples, DUPLICATE_WINDOW_MS, emitPointsAdded, type RecordingRow, type RecordingStore, type StoredPoint, type StoredSample, type StoredSet } from './recordingShared';

export { activeElapsedMs, onPointsAdded, toTrackPoints } from './recordingShared';
export type { RecordingRow, StoredPoint, StoredSample, StoredSet } from './recordingShared';

/**
 * The web preview's recording store: the same surface as the phone's SQLite
 * store, kept in memory and saved to this browser (so a reload keeps an open
 * recording, as a phone does after a crash). The browser's location (or a
 * recording saved earlier in this browser) fills it.
 */
interface WebRecording {
  row: RecordingRow;
  points: StoredPoint[];
  hr: { t: number; bpm: number }[];
  samples: StoredSample[];
  sets: StoredSet[];
  deviceName: string | null;
}

const KEY = 'fitcraft.webRecording';

function load(): WebRecording | null {
  try {
    const raw = Storage.getItemSync(KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<WebRecording>;
    if (!v.row?.id) return null;
    return { row: v.row, points: v.points ?? [], hr: v.hr ?? [], samples: v.samples ?? [], sets: v.sets ?? [], deviceName: v.deviceName ?? null };
  } catch {
    return null;
  }
}

let rec: WebRecording | null = load();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

/** Saved a moment later, so a fix a second doesn't rewrite the whole track each time. */
function persist(now = false) {
  const write = () => {
    saveTimer = null;
    if (rec) Storage.setItemSync(KEY, JSON.stringify(rec));
    else Storage.removeItemSync(KEY);
  };
  if (now) {
    if (saveTimer) clearTimeout(saveTimer);
    write();
    return;
  }
  if (!saveTimer) saveTimer = setTimeout(write, 3000);
}

const of = (id: string) => (rec && rec.row.id === id ? rec : null);

export const recordingDb: RecordingStore = {
  getActive: () => (rec ? { ...rec.row } : null),

  create(sport: Sport, timeZone: string, mode: RecordingRow['mode'], kind: RecordingRow['kind'] = 'gps') {
    const row: RecordingRow = { id: newIdempotencyKey(), sport, time_zone: timeZone, started_at: Date.now(), state: 'recording', paused_total_ms: 0, paused_at: null, mode, kind, steps: null };
    rec = { row, points: [], hr: [], samples: [], sets: [], deviceName: null };
    persist(true);
    return { ...row };
  },

  setMode(id, mode) {
    const r = of(id);
    if (r) r.row.mode = mode;
    persist(true);
  },

  pause(id) {
    const r = of(id);
    if (!r || r.row.state !== 'recording') return;
    r.row.state = 'paused';
    r.row.paused_at = Date.now();
    persist(true);
  },

  resume(id) {
    const r = of(id);
    if (!r || r.row.state !== 'paused') return;
    const now = Date.now();
    r.row.paused_total_ms += now - (r.row.paused_at ?? now);
    r.row.paused_at = null;
    r.row.state = 'recording';
    persist(true);
  },

  appendPoints(points) {
    if (!rec || rec.row.state !== 'recording' || !points.length) return 0;
    const stored: StoredPoint[] = [];
    for (const p of [...points].sort((a, b) => a.t - b.t)) {
      const t = Math.round(p.t);
      if (rec.points.some((q) => Math.abs(q.t - t) < DUPLICATE_WINDOW_MS)) continue;
      const point = { ...p, t };
      const at = rec.points.findIndex((q) => q.t > t);
      if (at < 0) rec.points.push(point);
      else rec.points.splice(at, 0, point);
      stored.push(point);
    }
    if (stored.length) {
      persist();
      emitPointsAdded(rec.row.id, stored);
    }
    return stored.length;
  },

  addHeartRate(bpm, deviceName, t = Date.now()) {
    if (!rec || rec.row.state !== 'recording' || bpm < 20 || bpm > 250) return;
    const at = Math.round(t / 1000) * 1000;
    if (!rec.hr.some((h) => h.t === at)) rec.hr.push({ t: at, bpm: Math.round(bpm) });
    rec.deviceName ??= deviceName;
    persist();
  },

  addSample(r, t = Date.now()) {
    if (!rec || rec.row.state !== 'recording') return;
    if (r.speed == null && r.cadence == null && r.power == null && r.distance == null) return;
    const at = Math.round(t / 1000) * 1000;
    rec.samples = rec.samples.filter((s) => s.t !== at).concat({ t: at, speed: r.speed ?? null, cadence: r.cadence ?? null, power: r.power ?? null, distance: r.distance ?? null });
    persist();
  },

  loadSamples: (id) => [...(of(id)?.samples ?? [])].sort((a, b) => a.t - b.t),

  addSet(id, s) {
    const r = of(id);
    if (!r) return 0;
    const next = (r.sets.reduce((n, x) => Math.max(n, x.set_no), 0) || 0) + 1;
    r.sets.push({ set_no: next, exercise: s.exercise, reps: s.reps, weight_kg: s.weightKg, t: Date.now() });
    persist(true);
    return next;
  },

  removeLastSet(id) {
    const r = of(id);
    if (!r || !r.sets.length) return;
    const last = r.sets.reduce((n, x) => Math.max(n, x.set_no), 0);
    r.sets = r.sets.filter((x) => x.set_no !== last);
    persist(true);
  },

  loadSets: (id) => [...(of(id)?.sets ?? [])].sort((a, b) => a.set_no - b.set_no),

  setSteps(id, steps) {
    const r = of(id);
    if (r) r.row.steps = Math.round(steps);
    persist();
  },

  loadHeartRate: (id) => [...(of(id)?.hr ?? [])].sort((a, b) => a.t - b.t),
  deviceName: (id) => of(id)?.deviceName ?? null,
  loadPoints: (id) => [...(of(id)?.points ?? [])],
  pointsSince: (id, afterT) => (of(id)?.points ?? []).filter((p) => p.t > afterT),
  lastPoint: (id) => {
    const pts = of(id)?.points ?? [];
    return pts[pts.length - 1] ?? null;
  },
  pointCount: (id) => of(id)?.points.length ?? 0,
  countSince: (id, fromT) => (of(id)?.points ?? []).filter((p) => p.t >= fromT).length,

  discard(id) {
    if (!of(id)) return;
    rec = null;
    persist(true);
  },

  finish(id, fn) {
    fn();
    recordingDb.discard(id);
  },
};

export function sessionDistance(id: string): number {
  return distanceFromSamples(recordingDb.loadSamples(id));
}
