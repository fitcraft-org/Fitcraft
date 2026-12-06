import { haversine } from './distance';
import type { TrackPoint } from './types';

export interface FilterOptions {
  /** Reject fixes worse than this horizontal accuracy (metres). */
  maxAccuracyM: number;
  /** Reject jumps implying a speed above this (m/s). */
  maxSpeedMps: number;
}

/** Physically plausible limits per sport, generous enough for elite athletes. */
export const SPORT_LIMITS: Record<string, FilterOptions> = {
  walk: { maxAccuracyM: 30, maxSpeedMps: 4 },
  hike: { maxAccuracyM: 35, maxSpeedMps: 4 },
  run: { maxAccuracyM: 30, maxSpeedMps: 12.5 },
  ride: { maxAccuracyM: 30, maxSpeedMps: 33 },
  trail_run: { maxAccuracyM: 35, maxSpeedMps: 10 },
  skating: { maxAccuracyM: 30, maxSpeedMps: 15 },
  open_water_swim: { maxAccuracyM: 40, maxSpeedMps: 3 },
  wheelchair: { maxAccuracyM: 30, maxSpeedMps: 12 },
  default: { maxAccuracyM: 30, maxSpeedMps: 12.5 },
};

export interface FilterResult {
  points: TrackPoint[];
  rejected: number;
}

/**
 * Removes unordered, duplicate, inaccurate and impossible fixes.
 * Speed is checked against the last accepted point so one bad fix
 * cannot cause its good neighbours to be dropped.
 */
export function filterPoints(input: readonly TrackPoint[], opts: FilterOptions): FilterResult {
  const sorted = [...input].sort((a, b) => a.t - b.t);
  const out: TrackPoint[] = [];
  let rejected = 0;

  for (const p of sorted) {
    if (p.acc != null && p.acc > opts.maxAccuracyM) {
      rejected++;
      continue;
    }
    const last = out[out.length - 1];
    if (last) {
      const dt = (p.t - last.t) / 1000;
      if (dt <= 0) {
        rejected++;
        continue;
      }
      const speed = haversine(last, p) / dt;
      if (speed > opts.maxSpeedMps) {
        rejected++;
        continue;
      }
    }
    out.push(p);
  }
  return { points: out, rejected };
}
