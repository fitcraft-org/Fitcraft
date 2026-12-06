import { processTrack, type TrackSummary } from '@fitcraft/geo';
import type { Units } from '@fitcraft/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { splitLengthM } from '@/lib/format';

import { recLog } from './diagnostics';
import { activeElapsedMs, onPointsAdded, recordingDb, type RecordingRow, type StoredPoint } from './recordingDb';

export type GpsQuality = 'searching' | 'poor' | 'fair' | 'good' | 'lost' | 'paused';

export interface LiveStats {
  elapsedMs: number;
  summary: TrackSummary | null;
  /** Moving speed over the last ~20 s, m/s (0 when stopped). */
  currentSpeedMps: number;
  /** True when recent fixes show no movement (geo moving-speed thresholds). */
  autoPaused: boolean;
  gps: GpsQuality;
  lastAccuracyM: number | null;
  pointCount: number;
  /** The newest fix: your dot on the map. */
  last: StoredPoint | null;
  /** Current (incomplete) split: distance and pace so far. */
  currentSplit: { index: number; distanceM: number; paceSecPerKm: number } | null;
}

const RECENT_WINDOW_MS = 20_000;
/** How often stored fixes are read back, whoever stored them. */
const POLL_MS = 1_000;
/** How often the stored count is checked against what is shown (catches fixes stored out of order). */
const RECOUNT_MS = 10_000;

function gpsQuality(last: StoredPoint | undefined, now: number): GpsQuality {
  if (!last) return 'searching';
  if (now - last.t > 15_000) return 'lost';
  if (last.acc == null) return 'fair';
  if (last.acc <= 10) return 'good';
  if (last.acc <= 25) return 'fair';
  return 'poor';
}

/**
 * Live view of the active recording. It reads new fixes back from the
 * crash-safe store about once a second (and at once when this context stores
 * one), so the screen updates whether the fix came from the background task
 * or the foreground watch, in this JavaScript context or another. Stats are
 * recomputed with @fitcraft/geo (the same pipeline the server uses), throttled
 * to keep long recordings smooth.
 */
/** The stats for a recording and its stored fixes at `now` (pure; `summary` is the latest full-track summary). */
function statsFor(r: RecordingRow | null, pts: StoredPoint[], summary: TrackSummary | null, units: Units, now: number): LiveStats {
  const recent = pts.filter((p) => p.t >= now - RECENT_WINDOW_MS);
  const recentSummary = r && recent.length >= 3 ? processTrack(recent, { sport: r.sport }) : null;
  const currentSpeedMps = recentSummary && recentSummary.movingSeconds > 0 ? recentSummary.avgSpeedMps : 0;
  const autoPaused = !!r && r.state === 'recording' && recent.length >= 3 && (recentSummary?.movingSeconds ?? 0) === 0;
  const last = pts[pts.length - 1];
  const splitLen = splitLengthM(units);
  const lastSplit = summary?.splits[summary.splits.length - 1];
  const currentSplit =
    lastSplit && lastSplit.distanceM < splitLen - 1
      ? { index: lastSplit.index, distanceM: lastSplit.distanceM, paceSecPerKm: lastSplit.paceSecPerKm }
      : summary
        ? { index: (summary.splits.length || 0) + 1, distanceM: 0, paceSecPerKm: 0 }
        : null;
  return {
    elapsedMs: r ? activeElapsedMs(r, now) : 0,
    summary,
    currentSpeedMps,
    autoPaused,
    gps: r?.state === 'paused' ? 'paused' : gpsQuality(last, now),
    lastAccuracyM: last?.acc ?? null,
    pointCount: pts.length,
    last: last ?? null,
    currentSplit,
  };
}

const summarise = (r: RecordingRow | null, pts: StoredPoint[], units: Units) => (r && pts.length >= 2 ? processTrack(pts, { sport: r.sport, splitLengthM: splitLengthM(units) }) : null);

export function useLiveRecording(units: Units, onPoints?: (added: StoredPoint[]) => void) {
  // Read once on open: the recording, its fixes so far and the first stats.
  const [initial] = useState(() => {
    const r = recordingDb.getActive();
    const pts = r ? recordingDb.loadPoints(r.id) : [];
    const summary = summarise(r, pts, units);
    return { r, pts, summary, stats: statsFor(r, pts, summary, units, Date.now()) };
  });
  const [row, setRow] = useState<RecordingRow | null>(initial.r);
  const points = useRef<StoredPoint[]>(initial.pts);
  const forId = useRef<string | null>(initial.r?.id ?? null);
  const dirty = useRef(false);
  const lastSummary = useRef<TrackSummary | null>(initial.summary);
  const lastRecount = useRef(0);
  const handler = useRef(onPoints);
  useEffect(() => {
    handler.current = onPoints;
  });

  /** Read fixes stored since the newest one shown. */
  const sync = useCallback(() => {
    const r = recordingDb.getActive();
    if (!r) {
      if (points.current.length) {
        points.current = [];
        dirty.current = true;
      }
      forId.current = null;
      return;
    }
    const now = Date.now();
    if (r.id !== forId.current || now - lastRecount.current > RECOUNT_MS) {
      lastRecount.current = now;
      if (r.id !== forId.current || recordingDb.pointCount(r.id) !== points.current.length) {
        forId.current = r.id;
        points.current = recordingDb.loadPoints(r.id);
        dirty.current = true;
        const last = points.current[points.current.length - 1];
        if (last) handler.current?.([last]);
        return;
      }
    }
    const newest = points.current[points.current.length - 1]?.t ?? 0;
    const added = recordingDb.pointsSince(r.id, newest);
    if (!added.length) return;
    if (!newest) recLog('first fix on screen', added[0]);
    points.current = points.current.concat(added);
    dirty.current = true;
    handler.current?.(added);
  }, []);

  const compute = useCallback(
    (heavy: boolean): LiveStats => {
      const r = recordingDb.getActive();
      if (heavy && dirty.current && r) {
        lastSummary.current = summarise(r, points.current, units);
        dirty.current = false;
      }
      return statsFor(r, points.current, lastSummary.current, units, Date.now());
    },
    [units],
  );

  const [stats, setStats] = useState<LiveStats>(initial.stats);

  const reload = useCallback(() => {
    const r = recordingDb.getActive();
    setRow(r);
    forId.current = r?.id ?? null;
    points.current = r ? recordingDb.loadPoints(r.id) : [];
    dirty.current = true;
  }, []);

  useEffect(() => {
    // Fixes stored in this context show at once; the poll below catches every other way they arrive.
    const unsub = onPointsAdded(() => sync());
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') reload();
    });
    // Elapsed time ticks every second; geo stats recompute at most every 2 s.
    let n = 0;
    const timer = setInterval(() => {
      n += 1;
      try {
        sync();
      } catch (e) {
        recLog('read failed', e);
      }
      setStats(compute(n % 2 === 0));
    }, POLL_MS);
    return () => {
      unsub();
      sub.remove();
      clearInterval(timer);
    };
  }, [reload, sync, compute]);

  return { row, stats, reload, refreshRow: () => setRow(recordingDb.getActive()) };
}
