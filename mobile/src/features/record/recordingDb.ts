import type { Sport } from '@fitcraft/shared';

import { getDb } from '@/lib/db';
import { newIdempotencyKey } from '@/lib/idempotency';

import { distanceFromSamples, DUPLICATE_WINDOW_MS, emitPointsAdded, type RecordingRow, type RecordingStore, type StoredPoint, type StoredSample, type StoredSet } from './recordingShared';

export { activeElapsedMs, onPointsAdded, toTrackPoints } from './recordingShared';
export type { RecordingRow, StoredPoint, StoredSample, StoredSet } from './recordingShared';

/**
 * Crash-safe storage for an in-progress recording (GPS, or indoor without GPS). Every fix is written to
 * SQLite as it arrives (from the background task or a foreground watch), so a crash or the OS killing
 * the app loses at most the fix in flight. The recording id doubles as the
 * idempotency key of the eventual upload. The web preview keeps the same
 * surface in the browser (`recordingDb.web.ts`).
 */
function activeId(): string | null {
  return getDb().getFirstSync<{ id: string }>(`SELECT id FROM recording WHERE state = 'recording' LIMIT 1`)?.id ?? null;
}

function clear(id: string) {
  const db = getDb();
  for (const table of ['recording_point', 'recording_hr', 'recording_sample', 'recording_set']) db.runSync(`DELETE FROM ${table} WHERE recording_id = ?`, id);
  db.runSync(`DELETE FROM recording WHERE id = ?`, id);
}

export const recordingDb: RecordingStore = {
  /** The unfinished recording, if any (only one at a time). */
  getActive(): RecordingRow | null {
    return getDb().getFirstSync<RecordingRow>(`SELECT * FROM recording ORDER BY started_at DESC LIMIT 1`);
  },

  create(sport: Sport, timeZone: string, mode: RecordingRow['mode'], kind: RecordingRow['kind'] = 'gps'): RecordingRow {
    const db = getDb();
    const row: RecordingRow = {
      id: newIdempotencyKey(),
      sport,
      time_zone: timeZone,
      started_at: Date.now(),
      state: 'recording',
      paused_total_ms: 0,
      paused_at: null,
      mode,
      kind,
      steps: null,
    };
    db.withTransactionSync(() => {
      // A new recording replaces nothing silently: callers must finish or discard first.
      db.runSync(
        `INSERT INTO recording (id, sport, time_zone, started_at, state, paused_total_ms, paused_at, mode, kind) VALUES (?, ?, ?, ?, 'recording', 0, NULL, ?, ?)`,
        row.id,
        row.sport,
        row.time_zone,
        row.started_at,
        row.mode,
        row.kind,
      );
    });
    return row;
  },

  setMode(id, mode) {
    getDb().runSync(`UPDATE recording SET mode = ? WHERE id = ?`, mode, id);
  },

  pause(id) {
    getDb().runSync(`UPDATE recording SET state = 'paused', paused_at = ? WHERE id = ? AND state = 'recording'`, Date.now(), id);
  },

  resume(id) {
    const now = Date.now();
    getDb().runSync(
      `UPDATE recording SET state = 'recording', paused_total_ms = paused_total_ms + (? - COALESCE(paused_at, ?)), paused_at = NULL
       WHERE id = ? AND state = 'paused'`,
      now,
      now,
      id,
    );
  },

  appendPoints(points) {
    if (points.length === 0) return 0;
    const db = getDb();
    const id = activeId();
    if (!id) return 0;
    const stored: StoredPoint[] = [];
    db.withTransactionSync(() => {
      for (const p of [...points].sort((a, b) => a.t - b.t)) {
        const t = Math.round(p.t);
        // The same moment from a second source (background task and foreground watch both running) is kept once.
        const near = db.getFirstSync<{ t: number }>(`SELECT t FROM recording_point WHERE recording_id = ? AND t > ? AND t < ? LIMIT 1`, id, t - DUPLICATE_WINDOW_MS, t + DUPLICATE_WINDOW_MS);
        if (near) continue;
        db.runSync(`INSERT OR IGNORE INTO recording_point (recording_id, t, lat, lng, alt, acc) VALUES (?, ?, ?, ?, ?, ?)`, id, t, p.lat, p.lng, p.alt, p.acc);
        stored.push({ ...p, t });
      }
    });
    if (stored.length) emitPointsAdded(id, stored);
    return stored.length;
  },

  /** A heart-rate reading from a connected device while recording (ignored when paused or idle). */
  addHeartRate(bpm, deviceName, t = Date.now()) {
    const db = getDb();
    const id = activeId();
    if (!id || bpm < 20 || bpm > 250) return;
    db.runSync(`INSERT OR IGNORE INTO recording_hr (recording_id, t, bpm) VALUES (?, ?, ?)`, id, Math.round(t / 1000) * 1000, Math.round(bpm));
    db.runSync(`UPDATE recording SET device_name = ? WHERE id = ? AND device_name IS NULL`, deviceName, id);
  },

  /** Speed, cadence, power and distance from a connected machine or sensor while recording. */
  addSample(r, t = Date.now()) {
    if (r.speed == null && r.cadence == null && r.power == null && r.distance == null) return;
    const id = activeId();
    if (!id) return;
    getDb().runSync(
      `INSERT OR REPLACE INTO recording_sample (recording_id, t, speed, cadence, power, distance) VALUES (?, ?, ?, ?, ?, ?)`,
      id,
      Math.round(t / 1000) * 1000,
      r.speed ?? null,
      r.cadence ?? null,
      r.power ?? null,
      r.distance ?? null,
    );
  },

  loadSamples(id) {
    return getDb().getAllSync<StoredSample>(`SELECT t, speed, cadence, power, distance FROM recording_sample WHERE recording_id = ? ORDER BY t ASC`, id);
  },

  addSet(id, s) {
    const db = getDb();
    const next = (db.getFirstSync<{ n: number | null }>(`SELECT MAX(set_no) AS n FROM recording_set WHERE recording_id = ?`, id)?.n ?? 0) + 1;
    db.runSync(`INSERT INTO recording_set (recording_id, set_no, exercise, reps, weight_kg, t) VALUES (?, ?, ?, ?, ?, ?)`, id, next, s.exercise, s.reps, s.weightKg, Date.now());
    return next;
  },

  removeLastSet(id) {
    getDb().runSync(`DELETE FROM recording_set WHERE recording_id = ? AND set_no = (SELECT MAX(set_no) FROM recording_set WHERE recording_id = ?)`, id, id);
  },

  loadSets(id) {
    return getDb().getAllSync<StoredSet>(`SELECT set_no, exercise, reps, weight_kg, t FROM recording_set WHERE recording_id = ? ORDER BY set_no ASC`, id);
  },

  setSteps(id, steps) {
    getDb().runSync(`UPDATE recording SET steps = ? WHERE id = ?`, Math.round(steps), id);
  },

  loadHeartRate(id) {
    return getDb().getAllSync<{ t: number; bpm: number }>(`SELECT t, bpm FROM recording_hr WHERE recording_id = ? ORDER BY t ASC`, id);
  },

  deviceName(id) {
    return getDb().getFirstSync<{ device_name: string | null }>(`SELECT device_name FROM recording WHERE id = ?`, id)?.device_name ?? null;
  },

  loadPoints(id) {
    return getDb().getAllSync<StoredPoint>(`SELECT t, lat, lng, alt, acc FROM recording_point WHERE recording_id = ? ORDER BY t ASC`, id);
  },

  pointsSince(id, afterT) {
    return getDb().getAllSync<StoredPoint>(`SELECT t, lat, lng, alt, acc FROM recording_point WHERE recording_id = ? AND t > ? ORDER BY t ASC`, id, Math.floor(afterT));
  },

  lastPoint(id) {
    return getDb().getFirstSync<StoredPoint>(`SELECT t, lat, lng, alt, acc FROM recording_point WHERE recording_id = ? ORDER BY t DESC LIMIT 1`, id);
  },

  pointCount(id) {
    return getDb().getFirstSync<{ n: number }>(`SELECT COUNT(*) AS n FROM recording_point WHERE recording_id = ?`, id)?.n ?? 0;
  },

  countSince(id, fromT) {
    return getDb().getFirstSync<{ n: number }>(`SELECT COUNT(*) AS n FROM recording_point WHERE recording_id = ? AND t >= ?`, id, Math.floor(fromT))?.n ?? 0;
  },

  discard(id) {
    getDb().withTransactionSync(() => clear(id));
  },

  finish(id, fn) {
    getDb().withTransactionSync(() => {
      fn();
      clear(id);
    });
  },
};

/** Machine distance this session: the device's running total since its first reading, or speed over time. */
export function sessionDistance(id: string): number {
  return distanceFromSamples(recordingDb.loadSamples(id));
}
