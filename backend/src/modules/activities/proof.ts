import { DEVICE_SOURCES, type ActivitySource, type Sport, type TrustLevel } from '@fitcraft/shared';

/**
 * Proof of movement. Trust comes from where an activity was measured; checks
 * flag anything physically implausible. Flags never delete or hide an activity
 * — they only keep it out of rewards until reviewed.
 */

/** Fastest believable average speed (m/s) per sport; generous for elite athletes. */
const MAX_AVG_SPEED: Partial<Record<Sport, number>> = {
  walk: 3,
  hike: 3,
  wheelchair: 8,
  run: 7,
  trail_run: 6,
  treadmill: 7,
  ride: 20,
  indoor_ride: 20,
  skating: 12,
  swim: 2.5,
  open_water_swim: 2.5,
  rowing: 6.5,
  elliptical: 6,
};

export function trustFor(source: ActivitySource): TrustLevel {
  if (DEVICE_SOURCES.includes(source)) return 'device';
  if (source === 'recorded') return 'gps';
  if (source === 'session' || source === 'timer') return 'in_app';
  return 'self_reported';
}

export interface ProofInput {
  sport: Sport;
  source: ActivitySource;
  elapsedSeconds: number;
  movingSeconds: number;
  distanceM: number;
  avgSpeedMps: number | null;
  avgHr: number | null;
  maxHr: number | null;
  /** Minutes this activity overlaps another of the member's activities from a different source. */
  overlapMinutes: number;
  /** Share of a live sensor workout's duration covered by heart-rate samples (null when not applicable). */
  hrCoverage?: number | null;
}

/** Checks that failed, as stable codes the app can explain. */
export function proofFlags(p: ProofInput): string[] {
  const flags: string[] = [];
  const speed = p.avgSpeedMps ?? (p.distanceM > 0 && p.movingSeconds > 0 ? p.distanceM / p.movingSeconds : null);
  const limit = MAX_AVG_SPEED[p.sport];
  if (speed != null && limit != null && speed > limit) flags.push('speed_implausible');
  if (p.avgHr != null && (p.avgHr < 35 || p.avgHr > 220)) flags.push('heart_rate_implausible');
  if (p.avgHr != null && p.maxHr != null && p.maxHr < p.avgHr) flags.push('heart_rate_inconsistent');
  // Running faster than ~14 km/h for real takes effort the heart shows.
  if ((p.sport === 'run' || p.sport === 'treadmill') && speed != null && speed > 3.9 && p.avgHr != null && p.avgHr < 100 && p.movingSeconds > 600) {
    flags.push('heart_rate_pace_mismatch');
  }
  if (p.overlapMinutes >= Math.min(10, p.elapsedSeconds / 120)) flags.push('overlaps_other_activity');
  if (DEVICE_SOURCES.includes(p.source) && p.distanceM === 0 && p.avgHr == null && p.elapsedSeconds > 0) flags.push('no_device_signal');
  // A live sensor workout must carry heart rate for most of its length, not just a few readings.
  if (p.hrCoverage != null && p.hrCoverage < 0.6 && p.distanceM === 0) flags.push('sensor_gaps');
  return flags;
}

export function rewardEligible(trust: TrustLevel, flags: readonly string[]): boolean {
  return trust !== 'self_reported' && flags.length === 0;
}
