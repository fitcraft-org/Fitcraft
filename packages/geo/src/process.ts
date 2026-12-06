import { vincenty } from './distance';
import { elevationGainLoss } from './elevation';
import { filterPoints, SPORT_LIMITS } from './filter';
import { kalmanSmooth } from './kalman';
import { encodePolyline, simplify } from './polyline';
import { trimPrivacyZones } from './privacy';
import type { BestEffort, PrivacyZone, Split, TrackPoint, TrackSummary } from './types';

/** Below this speed a sample counts as stopped (auto-pause). */
const MOVING_THRESHOLD_MPS: Record<string, number> = {
  walk: 0.4,
  hike: 0.3,
  run: 0.8,
  ride: 1.4,
  default: 0.5,
};

/** Typical acceleration (m/s², 1σ) the smoother allows per sport. */
const ACCEL_STD_MPS2: Record<string, number> = {
  walk: 0.3,
  hike: 0.3,
  run: 0.6,
  ride: 1.0,
  default: 0.6,
};

/** A gap longer than this is a pause even if the positions moved (e.g. phone in a car). */
const MAX_MOVING_GAP_S = 30;

/** Standard best-effort distances for running-type sports. */
export const BEST_EFFORT_DISTANCES_M = [400, 1000, 1609.344, 5000, 10000, 21097.5, 42195];

export interface ProcessOptions {
  sport: string;
  privacyZones?: PrivacyZone[];
  /** Split length; 1000 for metric, 1609.344 for imperial. */
  splitLengthM?: number;
  /** Elevation hysteresis threshold (smaller when altitude is DEM-corrected or barometric). */
  elevationThresholdM?: number;
}

/** Quality filter + smoothing for a sport. Use for anything derived from raw fixes. */
export function cleanTrack(raw: readonly TrackPoint[], sport: string): { points: TrackPoint[]; rejected: number } {
  const limits = SPORT_LIMITS[sport] ?? SPORT_LIMITS.default!;
  const accelStd = ACCEL_STD_MPS2[sport] ?? ACCEL_STD_MPS2.default!;
  const { points, rejected } = filterPoints(raw, limits);
  return { points: kalmanSmooth(points, accelStd), rejected };
}

/**
 * Full pipeline for a recorded GPS track:
 * filter → Kalman smooth → distances → moving time → splits → best efforts → elevation → map polyline.
 * Statistics use the full smoothed track; the polyline is privacy-trimmed and simplified.
 */
export function processTrack(raw: readonly TrackPoint[], opts: ProcessOptions): TrackSummary {
  const movingThreshold = MOVING_THRESHOLD_MPS[opts.sport] ?? MOVING_THRESHOLD_MPS.default!;
  const splitLength = opts.splitLengthM ?? 1000;
  const { points: pts, rejected } = cleanTrack(raw, opts.sport);

  const empty: TrackSummary = {
    distanceM: 0,
    elapsedSeconds: 0,
    movingSeconds: 0,
    elevationGainM: 0,
    elevationLossM: 0,
    avgSpeedMps: 0,
    maxSpeedMps: 0,
    avgHr: null,
    maxHr: null,
    splits: [],
    bestEfforts: [],
    polyline: '',
    pointsKept: pts.length,
    pointsRejected: rejected,
  };
  if (pts.length < 2) return empty;

  // Cumulative moving distance and time per point.
  const cumDist = new Float64Array(pts.length);
  const cumMoving = new Float64Array(pts.length);
  let maxSpeed = 0;

  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const d = vincenty(a, b);
    const dt = (b.t - a.t) / 1000;
    const speed = dt > 0 ? d / dt : 0;
    const moving = dt > 0 && dt <= MAX_MOVING_GAP_S && speed >= movingThreshold;

    cumDist[i] = cumDist[i - 1]! + (moving ? d : 0);
    cumMoving[i] = cumMoving[i - 1]! + (moving ? dt : 0);
    if (moving && dt >= 2) maxSpeed = Math.max(maxSpeed, speed);
  }

  const distanceM = cumDist[pts.length - 1]!;
  const movingSeconds = cumMoving[pts.length - 1]!;
  const elapsedSeconds = (pts[pts.length - 1]!.t - pts[0]!.t) / 1000;

  // Heart rate (time-weighted would be ideal; sample mean is acceptable at 1 Hz).
  const hrs = pts.map((p) => p.hr).filter((h): h is number => h != null && h > 0);
  const avgHr = hrs.length ? Math.round(hrs.reduce((s, h) => s + h, 0) / hrs.length) : null;
  const maxHr = hrs.length ? Math.max(...hrs) : null;

  const { gain, loss } = elevationGainLoss(
    pts.map((p) => p.alt),
    opts.elevationThresholdM ?? 5,
  );

  return {
    distanceM,
    elapsedSeconds,
    movingSeconds,
    elevationGainM: Math.round(gain),
    elevationLossM: Math.round(loss),
    avgSpeedMps: movingSeconds > 0 ? distanceM / movingSeconds : 0,
    maxSpeedMps: maxSpeed,
    avgHr,
    maxHr,
    splits: computeSplits(pts, cumDist, cumMoving, splitLength),
    bestEfforts: computeBestEfforts(cumDist, cumMoving, distanceM),
    polyline: encodePolyline(simplify(trimPrivacyZones(pts, opts.privacyZones ?? []), 3)),
    pointsKept: pts.length,
    pointsRejected: rejected,
  };
}

/** Linear interpolation of cumulative time at a given cumulative distance. */
function timeAtDistance(cumDist: Float64Array, cumMoving: Float64Array, target: number, from = 1): {
  time: number;
  index: number;
} {
  for (let i = Math.max(1, from); i < cumDist.length; i++) {
    if (cumDist[i]! >= target) {
      const d0 = cumDist[i - 1]!;
      const d1 = cumDist[i]!;
      const f = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
      return { time: cumMoving[i - 1]! + f * (cumMoving[i]! - cumMoving[i - 1]!), index: i };
    }
  }
  return { time: cumMoving[cumMoving.length - 1]!, index: cumDist.length - 1 };
}

function computeSplits(
  pts: readonly TrackPoint[],
  cumDist: Float64Array,
  cumMoving: Float64Array,
  splitLength: number,
): Split[] {
  const total = cumDist[cumDist.length - 1]!;
  const splits: Split[] = [];
  let prevTime = 0;
  let prevIndex = 0;

  for (let n = 1; (n - 1) * splitLength < total; n++) {
    const target = Math.min(n * splitLength, total);
    const { time, index } = timeAtDistance(cumDist, cumMoving, target, prevIndex);
    const distanceM = target - (n - 1) * splitLength;
    if (distanceM < 10) break; // ignore a meaningless sliver at the end

    const seg = pts.slice(prevIndex, index + 1);
    const hrs = seg.map((p) => p.hr).filter((h): h is number => h != null && h > 0);
    const startAlt = seg.find((p) => p.alt != null)?.alt;
    const endAlt = [...seg].reverse().find((p) => p.alt != null)?.alt;
    const movingSeconds = time - prevTime;

    splits.push({
      index: n,
      distanceM,
      movingSeconds,
      paceSecPerKm: distanceM > 0 ? (movingSeconds / distanceM) * 1000 : 0,
      elevationDeltaM: startAlt != null && endAlt != null ? Math.round(endAlt - startAlt) : 0,
      avgHr: hrs.length ? Math.round(hrs.reduce((s, h) => s + h, 0) / hrs.length) : null,
    });
    prevTime = time;
    prevIndex = index;
  }
  return splits;
}

/**
 * Fastest moving time over each standard distance, using a two-pointer sweep with
 * interpolation at the window start so efforts are not quantised to GPS samples.
 */
function computeBestEfforts(cumDist: Float64Array, cumMoving: Float64Array, total: number): BestEffort[] {
  const efforts: BestEffort[] = [];
  for (const target of BEST_EFFORT_DISTANCES_M) {
    if (target > total) break;
    let best: BestEffort | null = null;
    let j = 0;
    for (let i = 0; i < cumDist.length; i++) {
      // Move j to the first point at least `target` beyond point i.
      if (j < i) j = i;
      while (j < cumDist.length && cumDist[j]! - cumDist[i]! < target) j++;
      if (j >= cumDist.length) break;
      // Interpolate the exact end within segment j-1 → j.
      const d0 = cumDist[j - 1]! - cumDist[i]!;
      const d1 = cumDist[j]! - cumDist[i]!;
      const f = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
      const endTime = cumMoving[j - 1]! + f * (cumMoving[j]! - cumMoving[j - 1]!);
      const seconds = endTime - cumMoving[i]!;
      if (seconds > 0 && (!best || seconds < best.seconds)) {
        best = { distanceM: target, seconds, startIndex: i, endIndex: j };
      }
    }
    if (best) efforts.push(best);
  }
  return efforts;
}
