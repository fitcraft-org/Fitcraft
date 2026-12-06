/**
 * Pure maths behind GET /me/progress. Every date is a local date (YYYY-MM-DD)
 * in the member's time zone; `today` is the member's today.
 */
import { addDays, daysBetween, type ProgressRange, type ProgressWeek, type ProgressWindow, type Sport } from '@fitcraft/shared';

/** Sports that count as runs for pace and heart rate. */
export const RUN_SPORTS: ReadonlySet<Sport> = new Set<Sport>(['run', 'trail_run', 'treadmill']);

/** Number of 7-day blocks per range. */
export const RANGE_WEEKS: Record<ProgressRange, number> = { '4w': 4, '3m': 13, '1y': 52 };

/** Runs with heart rate in this many days set the typical pace. */
export const HR_PACE_DAYS = 180;
/** Fewer runs with heart rate than this and there is no typical pace. */
export const HR_PACE_MIN_RUNS = 3;
/** A run is "near" the typical pace within this many seconds per km either way. */
export const HR_PACE_BAND = 20;
/** The since-start windows are this many days long. */
export const START_WINDOW_DAYS = 28;

/** One session, as the progress maths needs it. */
export interface ProgressSession {
  localDate: string;
  sport: Sport;
  movingSeconds: number;
  distanceM: number;
  avgHr: number | null;
}

const minutes = (seconds: number) => Math.round(seconds / 60);
const km1 = (metres: number) => Math.round(metres / 100) / 10;

/** Sessions on local dates from `from` to `to`, both included. */
export function inRange<T extends { localDate: string }>(sessions: readonly T[], from: string, to: string): T[] {
  return sessions.filter((s) => s.localDate >= from && s.localDate <= to);
}

/** Seconds per km of one run; null for other sports or a run without distance or time. */
export function runPace(s: ProgressSession): number | null {
  if (!RUN_SPORTS.has(s.sport) || s.distanceM <= 0 || s.movingSeconds <= 0) return null;
  return s.movingSeconds / (s.distanceM / 1000);
}

/** Total run moving seconds over total run km, rounded; null without run distance. */
export function averageRunPace(sessions: readonly ProgressSession[]): number | null {
  let seconds = 0;
  let metres = 0;
  for (const s of sessions) {
    if (runPace(s) == null) continue;
    seconds += s.movingSeconds;
    metres += s.distanceM;
  }
  return metres > 0 ? Math.round(seconds / (metres / 1000)) : null;
}

/** Middle value (mean of the two middle values for an even count); null when empty. */
export function median(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Typical run pace for the heart comparison: the median pace of runs with
 * heart rate in the last 180 days, to the nearest 5 s; null under 3 such runs.
 */
export function typicalHrPace(sessions: readonly ProgressSession[], today: string): number | null {
  const paces = inRange(sessions, addDays(today, -(HR_PACE_DAYS - 1)), today)
    .filter((s) => s.avgHr != null)
    .map(runPace)
    .filter((p): p is number => p != null);
  if (paces.length < HR_PACE_MIN_RUNS) return null;
  return Math.round(median(paces)! / 5) * 5;
}

/** Average heart rate on runs within ±20 s/km of `pace`, rounded; null without such runs. */
export function hrAtPace(sessions: readonly ProgressSession[], pace: number | null): number | null {
  if (pace == null) return null;
  const hrs: number[] = [];
  for (const s of sessions) {
    const p = runPace(s);
    if (s.avgHr != null && p != null && Math.abs(p - pace) <= HR_PACE_BAND) hrs.push(s.avgHr);
  }
  return hrs.length ? Math.round(hrs.reduce((a, b) => a + b, 0) / hrs.length) : null;
}

/** Totals over a set of sessions. */
export function summarise(sessions: readonly ProgressSession[]): ProgressWindow {
  return {
    sessions: sessions.length,
    minutes: minutes(sessions.reduce((s, a) => s + a.movingSeconds, 0)),
    distanceKm: km1(sessions.reduce((s, a) => s + a.distanceM, 0)),
    activeDays: new Set(sessions.map((s) => s.localDate)).size,
    runPaceSecPerKm: averageRunPace(sessions),
  };
}

/** `count` 7-day blocks, oldest first; the last one ends today. */
export function weekBlocks(
  sessions: readonly ProgressSession[],
  today: string,
  count: number,
  hrPace: number | null,
): ProgressWeek[] {
  const first = addDays(today, -(7 * count - 1));
  const buckets: ProgressSession[][] = Array.from({ length: count }, () => []);
  for (const s of sessions) {
    const offset = daysBetween(first, s.localDate);
    if (offset >= 0 && s.localDate <= today) buckets[Math.floor(offset / 7)]!.push(s);
  }
  return buckets.map((inBlock, i) => {
    const { minutes: mins, distanceKm, activeDays, runPaceSecPerKm } = summarise(inBlock);
    return {
      start: addDays(first, 7 * i),
      minutes: mins,
      distanceKm,
      activeDays,
      runPaceSecPerKm,
      hrAtPace: hrAtPace(inBlock, hrPace),
    };
  });
}

/**
 * Your first 28 days against the last 28. `firstWindow` holds the sessions
 * from your first session on (at least its first 28 days); `recent` holds at
 * least the last 28 days. Null until today is 56 days after the first session.
 */
export function sinceStart(
  firstWindow: readonly ProgressSession[],
  recent: readonly ProgressSession[],
  today: string,
): { firstOn: string; then: ProgressWindow; now: ProgressWindow } | null {
  if (!firstWindow.length) return null;
  const firstOn = firstWindow.reduce((min, s) => (s.localDate < min ? s.localDate : min), firstWindow[0]!.localDate);
  if (daysBetween(firstOn, today) < 2 * START_WINDOW_DAYS) return null;
  return {
    firstOn,
    then: summarise(inRange(firstWindow, firstOn, addDays(firstOn, START_WINDOW_DAYS - 1))),
    now: summarise(inRange(recent, addDays(today, -(START_WINDOW_DAYS - 1)), today)),
  };
}

/**
 * Moving minutes in the last 7 days against the weekly average over the 28
 * days before them. Ratio has 2 decimals and is null when that average is 0.
 */
export function trainingLoad(sessions: readonly { localDate: string; movingSeconds: number }[], today: string) {
  const seconds = (from: string, to: string) => inRange(sessions, from, to).reduce((s, a) => s + a.movingSeconds, 0);
  const last7 = minutes(seconds(addDays(today, -6), today));
  const weeklyAvg = Math.round(seconds(addDays(today, -34), addDays(today, -7)) / 60 / 4);
  return { last7, weeklyAvg, ratio: weeklyAvg ? Math.round((last7 / weeklyAvg) * 100) / 100 : null };
}

/** Average of per-day totals from `from` to `to`, counting only days with a total, rounded; null with none. */
export function dailyAverage(days: readonly { localDate: string; total: number }[], from: string, to: string): number | null {
  const inside = inRange(days, from, to);
  return inside.length ? Math.round(inside.reduce((s, d) => s + d.total, 0) / inside.length) : null;
}

/** The last `count` days, oldest first: true when the day is in `dates`. */
export function dayFlags(dates: Iterable<string>, today: string, count: number): boolean[] {
  const set = new Set(dates);
  return Array.from({ length: count }, (_, i) => set.has(addDays(today, i - (count - 1))));
}
