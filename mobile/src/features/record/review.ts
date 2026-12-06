import type { TrackSummary } from '@fitcraft/geo';
import { estimateActivityKcal, type KcalMethod, type Sex } from '@fitcraft/nutrition';
import type { Activity, PersonalRecord, PersonalRecordKey, Sport, Units } from '@fitcraft/shared';

import { clock, spokenSeconds } from '@/features/profile/insights';
import { formatDistance, formatElevation, formatSpeed, sportLabel, usesSpeed } from '@/lib/format';

import type { StoredPoint } from './recordingDb';

/**
 * The review before saving a GPS recording: how this session compares with
 * your records, your month and your last session of the same sport, the
 * energy estimate, and an elevation profile from the phone's altitudes. Pure
 * functions; the save screen draws them.
 */

const MILE = 1609.344;
const HALF = 21097.5;
const FULL = 42195;
const RECORD_KEY: Partial<Record<number, PersonalRecordKey>> = { 1000: 'run_1k', 5000: 'run_5k', 10000: 'run_10k', [HALF]: 'run_half' };
const RUNS: Sport[] = ['run', 'trail_run'];

export function effortLabel(m: number): string {
  if (Math.abs(m - MILE) < 1) return '1 mile';
  if (Math.abs(m - HALF) < 1) return 'half marathon';
  if (Math.abs(m - FULL) < 1) return 'marathon';
  return m >= 1000 ? `${m / 1000} km` : `${m} m`;
}

/** The best-effort distances worth a line: 1 km (or 1 mile), 5 km, 10 km, half and full. */
function shown(m: number, units: Units) {
  if (Math.abs(m - MILE) < 1) return units === 'imperial';
  if (m === 1000) return units !== 'imperial';
  return m >= 5000;
}

export interface Comparison {
  key: string;
  kind: 'record' | 'month' | 'longest' | 'climb';
  title: string;
  detail: string;
}

export interface VsLast {
  activity: Activity;
  distance: { text: string; trend: 'up' | 'down' | 'flat' };
  pace: { text: string; trend: 'up' | 'down' | 'flat' } | null;
}

export interface Review {
  comparisons: Comparison[];
  vsLast: VsLast | null;
  /** No earlier session of this sport in your history. */
  first: boolean;
}

const sameSport = (a: Activity, s: Sport) => a.sport === s || (RUNS.includes(s) && RUNS.includes(a.sport));

/**
 * Compares the session with what you've done before.
 * `history` is your latest activities (newest first); `complete` says it reaches back
 * past the start of this month, so "this month" claims are true.
 */
export function reviewSession(p: { sport: Sport; summary: TrackSummary; units: Units; month: string; history: Activity[]; complete: boolean; records: PersonalRecord[] | null }): Review {
  const { sport, summary, units, month, history, complete, records } = p;
  const runLike = RUNS.includes(sport);
  const mine = history.filter((a) => sameSport(a, sport));
  const out: Comparison[] = [];

  for (const e of summary.bestEfforts.filter((x) => shown(x.distanceM, units))) {
    const label = effortLabel(e.distanceM);
    const key = runLike ? RECORD_KEY[e.distanceM] : undefined;
    const rec = key && records ? records.find((r) => r.key === key) : undefined;
    if (key && records && !rec) {
      out.push({ key: `rec-${e.distanceM}`, kind: 'record', title: `First ${label} on record`, detail: `${clock(e.seconds)}. This is your ${label} time to beat now.` });
      continue;
    }
    if (rec && e.seconds < rec.value - 0.5) {
      out.push({ key: `rec-${e.distanceM}`, kind: 'record', title: `New ${label} record`, detail: `${clock(e.seconds)}, ${spokenSeconds(rec.value - e.seconds)} faster than your best of ${clock(rec.value)}` });
      continue;
    }
    // Your best at this distance among this month's sessions (or the latest ones you have loaded).
    const pool = complete ? mine.filter((a) => a.localDate.startsWith(month)) : mine;
    let best: number | null = null;
    for (const a of pool) for (const b of a.bestEfforts) if (Math.abs(b.distanceM - e.distanceM) < 1 && (best == null || b.seconds < best)) best = b.seconds;
    if (best != null && e.seconds < best - 0.5) {
      const where = complete ? 'this month' : `in your last ${pool.length} ${sportLabel(sport).toLowerCase()}s`;
      out.push({ key: `month-${e.distanceM}`, kind: 'month', title: `Fastest ${label} ${where}`, detail: `${clock(e.seconds)}, ${spokenSeconds(best - e.seconds)} faster than ${clock(best)}` });
    }
  }

  if (records) {
    const longKey: PersonalRecordKey | null = runLike ? 'longest_run' : sport === 'ride' ? 'longest_ride' : null;
    const long = longKey ? records.find((r) => r.key === longKey) : undefined;
    if (long && summary.distanceM > long.value + 50) {
      out.push({ key: 'longest', kind: 'longest', title: `Your longest ${sportLabel(sport).toLowerCase()} yet`, detail: `${formatDistance(summary.distanceM, units, { decimals: 1 })}, ${formatDistance(summary.distanceM - long.value, units, { decimals: 1 })} more than before` });
    }
    const climb = records.find((r) => r.key === 'biggest_climb');
    if (climb && summary.elevationGainM > climb.value + 5) {
      out.push({ key: 'climb', kind: 'climb', title: 'Your biggest climb yet', detail: `${formatElevation(summary.elevationGainM, units)} up, ${formatElevation(summary.elevationGainM - climb.value, units)} more than before` });
    }
  }

  // Records first, then month bests; four lines at most.
  const order = { record: 0, longest: 1, climb: 2, month: 3 } as const;
  const comparisons = out.sort((a, b) => order[a.kind] - order[b.kind]).slice(0, 4);

  const last = mine[0];
  let vsLast: VsLast | null = null;
  if (last) {
    const dd = summary.distanceM - last.distanceM;
    const distance =
      Math.abs(dd) < 50
        ? { text: 'About the same distance', trend: 'flat' as const }
        : { text: `${formatDistance(Math.abs(dd), units, { decimals: 1 })} ${dd > 0 ? 'farther' : 'shorter'}`, trend: dd > 0 ? ('up' as const) : ('down' as const) };
    let pace: VsLast['pace'] = null;
    if (last.avgSpeedMps && summary.avgSpeedMps > 0) {
      if (usesSpeed(sport)) {
        const dv = summary.avgSpeedMps - last.avgSpeedMps;
        pace = Math.abs(dv) < 0.05 ? { text: 'Same speed', trend: 'flat' } : { text: `${formatSpeed(Math.abs(dv), units)} ${dv > 0 ? 'faster' : 'slower'}`, trend: dv > 0 ? 'up' : 'down' };
      } else {
        const unitM = units === 'imperial' ? MILE : 1000;
        const ds = Math.round(unitM / last.avgSpeedMps - unitM / summary.avgSpeedMps);
        const per = units === 'imperial' ? 'mi' : 'km';
        pace = Math.abs(ds) < 2 ? { text: 'Same pace', trend: 'flat' } : { text: `${spokenSeconds(ds)} per ${per} ${ds > 0 ? 'faster' : 'slower'}`, trend: ds > 0 ? 'up' : 'down' };
      }
    }
    vsLast = { activity: last, distance, pace };
  }

  return { comparisons, vsLast, first: mine.length === 0 };
}

/** Active energy for the session, the way the server estimates it; null without a body weight. */
export function sessionEnergy(p: { sport: Sport; summary: TrackSummary; weightKg: number | null; birthYear: number | null; sex: string | null; now?: Date }): { kcal: number | null; method: KcalMethod } {
  const age = p.birthYear ? (p.now ?? new Date()).getFullYear() - p.birthYear : undefined;
  const sex = p.sex === 'male' || p.sex === 'female' || p.sex === 'prefer_not_to_say' ? (p.sex as Sex) : undefined;
  return estimateActivityKcal({
    sport: p.sport,
    minutes: p.summary.movingSeconds / 60,
    weightKg: p.weightKg ?? undefined,
    age,
    sex,
    avgHr: p.summary.avgHr,
    avgSpeedKmh: p.summary.avgSpeedMps * 3.6,
  });
}

/**
 * Altitude at even steps along the recorded track (for the elevation
 * profile), or null when the phone recorded too little altitude to draw one.
 */
export function elevationSamples(points: readonly StoredPoint[], max = 160): { coords: [number, number][]; elevation: number[] } | null {
  const withAlt = points.filter((p) => p.alt != null && Number.isFinite(p.alt) && (p.acc == null || p.acc <= 40));
  if (withAlt.length < 10 || withAlt.length < points.length * 0.6) return null;
  const cum = [0];
  for (let i = 1; i < withAlt.length; i++) {
    const a = withAlt[i - 1]!;
    const b = withAlt[i]!;
    const dy = (b.lat - a.lat) * 110_540;
    const dx = (b.lng - a.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180);
    cum.push(cum[i - 1]! + Math.hypot(dx, dy));
  }
  const total = cum[cum.length - 1]!;
  if (total < 200) return null;
  const n = Math.min(max, withAlt.length);
  const elevation: number[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const m = (k / (n - 1)) * total;
    while (j < cum.length - 2 && cum[j + 1]! < m) j++;
    const seg = cum[j + 1]! - cum[j]! || 1;
    const f = Math.max(0, Math.min(1, (m - cum[j]!) / seg));
    elevation.push(withAlt[j]!.alt! + (withAlt[j + 1]!.alt! - withAlt[j]!.alt!) * f);
  }
  // Smooth the phone's altitude noise a little (a 5-sample running mean).
  const smooth = elevation.map((_, i) => {
    const w = elevation.slice(Math.max(0, i - 2), i + 3);
    return Math.round((w.reduce((s, v) => s + v, 0) / w.length) * 10) / 10;
  });
  if (Math.max(...smooth) - Math.min(...smooth) < 3) return null;
  return { coords: withAlt.map((p) => [p.lng, p.lat] as [number, number]), elevation: smooth };
}
