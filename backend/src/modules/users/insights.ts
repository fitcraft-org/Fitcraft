import {
  addDays,
  CLUB_MILESTONES,
  daysBetween,
  programDay,
  type Achievement,
  type EnrolmentState,
  type InsightTotals,
  type PersonalRecord,
  type PersonalRecordKey,
  type ProfileInsights,
  type Sport,
} from '@fitcraft/shared';
import { computeStreak } from '../journey/streak';

/**
 * Pure maths behind GET /users/:id/insights. The service loads only the rows
 * the viewer may see; nothing here reads the database or the clock.
 */

/** One activity the viewer may see, with just the columns the insights need. */
export interface InsightActivity {
  id: string;
  sport: Sport;
  startedAt: Date;
  /** Local date in the activity's own time zone. */
  localDate: string;
  /** Local start hour (0–23) in the activity's own time zone. */
  hour: number;
  movingSeconds: number;
  distanceM: number;
  elevationGainM: number | null;
  /** `activities.best_efforts`: `{ distanceM, seconds }[]`, unchecked. */
  bestEfforts: unknown;
}

/** A club enrolment of the member themself (own profile only). */
export interface EnrolmentProgress {
  state: EnrolmentState;
  startLocalDate: string;
  /** Today in the enrolment's own time zone. */
  todayLocal: string;
  durationDays: number;
}

export interface InsightsInput {
  /** Today in the profile owner's time zone. */
  today: string;
  joinedOn: string;
  self: boolean;
  /** The owner's activities that the viewer may see (deleted ones already left out). */
  activities: InsightActivity[];
  /** Own profile only: local dates with a club check-in. */
  checkinDays: string[];
  /** Own profile only; null on someone else's profile. */
  enrolments: EnrolmentProgress[] | null;
  /** Own profile only: `health_profiles.minutes_per_day`. */
  minutesPerDay: number | null;
  /** Someone else's profile only: the viewer's own totals over the same 28 days. */
  viewerTotals: InsightTotals | null;
}

export const ORBIT_DAYS = 84;
export const RHYTHM_MIN_SESSIONS = 10;
export const RUN_SPORTS: ReadonlySet<Sport> = new Set<Sport>(['run', 'trail_run', 'treadmill']);
export const RIDE_SPORTS: ReadonlySet<Sport> = new Set<Sport>(['ride', 'indoor_ride']);

const minutesOf = (seconds: number) => Math.round(seconds / 60);
const kmOf = (metres: number) => Math.round(metres / 100) / 10;

/** Days from `localDate` back to `today`: 0 is today, 1 yesterday; negative for a later date. */
const ageInDays = (localDate: string, today: string) => daysBetween(localDate, today);
const within = (localDate: string, today: string, days: number) => {
  const age = ageInDays(localDate, today);
  return age >= 0 && age < days;
};

/** Oldest first; ties broken by id so the walk is stable. */
function chronological<T extends Pick<InsightActivity, 'startedAt' | 'id'>>(acts: readonly T[]): T[] {
  return [...acts].sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** ISO weekday of a YYYY-MM-DD date: 1 = Monday … 7 = Sunday. */
export function isoWeekday(localDate: string): number {
  const dow = new Date(Date.UTC(+localDate.slice(0, 4), +localDate.slice(5, 7) - 1, +localDate.slice(8, 10))).getUTCDay();
  return dow === 0 ? 7 : dow;
}

export function totalsOf(acts: readonly Pick<InsightActivity, 'movingSeconds' | 'distanceM'>[]): InsightTotals {
  let seconds = 0;
  let metres = 0;
  for (const a of acts) {
    seconds += a.movingSeconds;
    metres += a.distanceM;
  }
  return { sessions: acts.length, minutes: minutesOf(seconds), distanceKm: kmOf(metres) };
}

/** Index of the first largest value. */
const argmax = (values: readonly number[]) => values.reduce((best, v, i) => (v > values[best]! ? i : best), 0);

// ---------------------------------------------------------------- momentum

/** 12 weekly blocks of moving minutes (oldest first, the last ending today), plus the last 28 days and the 28 before. */
export function computeMomentum(
  acts: readonly Pick<InsightActivity, 'localDate' | 'movingSeconds'>[],
  today: string,
): ProfileInsights['momentum'] {
  const weekly = new Array<number>(12).fill(0);
  let last28 = 0;
  let prev28 = 0;
  for (const a of acts) {
    const age = ageInDays(a.localDate, today);
    if (age < 0) continue;
    if (age < ORBIT_DAYS) weekly[11 - Math.floor(age / 7)]! += a.movingSeconds;
    if (age < 28) last28 += a.movingSeconds;
    else if (age < 56) prev28 += a.movingSeconds;
  }
  return { weekly: weekly.map(minutesOf), last28: minutesOf(last28), prev28: minutesOf(prev28) };
}

// ---------------------------------------------------------------- rhythm

/** Most active local start hour and ISO weekday over the last 90 days; null under 10 sessions. */
export function computeRhythm(acts: readonly Pick<InsightActivity, 'localDate' | 'hour'>[], today: string): ProfileInsights['rhythm'] {
  const recent = acts.filter((a) => within(a.localDate, today, 90));
  if (recent.length < RHYTHM_MIN_SESSIONS) return null;
  const hours = new Array<number>(24).fill(0);
  const weekdays = new Array<number>(7).fill(0);
  for (const a of recent) {
    hours[Math.min(23, Math.max(0, Math.trunc(a.hour)))]! += 1;
    weekdays[isoWeekday(a.localDate) - 1]! += 1;
  }
  return { hour: argmax(hours), weekday: argmax(weekdays) + 1, hours };
}

// ---------------------------------------------------------------- sports

/** Moving seconds per sport over the last `days` days, largest first, zeros dropped. */
function sportSeconds(acts: readonly InsightActivity[], today: string, days: number): [Sport, number][] {
  const by = new Map<Sport, number>();
  for (const a of acts) {
    if (within(a.localDate, today, days)) by.set(a.sport, (by.get(a.sport) ?? 0) + a.movingSeconds);
  }
  return [...by.entries()].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
}

export function computeTopSports(acts: readonly InsightActivity[], today: string): Sport[] {
  return sportSeconds(acts, today, 90)
    .slice(0, 3)
    .map(([sport]) => sport);
}

export function computeSportMix(acts: readonly InsightActivity[], today: string): ProfileInsights['sportMix'] {
  return sportSeconds(acts, today, 30)
    .map(([sport, seconds]) => ({ sport, minutes: minutesOf(seconds) }))
    .filter((s) => s.minutes > 0);
}

// ---------------------------------------------------------------- records

/** Fastest stored effort over `distanceM` in an activity; null when there is none. */
export function bestEffortSeconds(bestEfforts: unknown, distanceM: number): number | null {
  if (!Array.isArray(bestEfforts)) return null;
  let best: number | null = null;
  for (const e of bestEfforts as unknown[]) {
    if (!e || typeof e !== 'object') continue;
    const { distanceM: d, seconds } = e as { distanceM?: unknown; seconds?: unknown };
    if (typeof d !== 'number' || typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) continue;
    // Tracks store the half as 21097.5 m; match within a metre.
    if (Math.abs(d - distanceM) >= 1) continue;
    if (best == null || seconds < best) best = seconds;
  }
  return best;
}

/** The columns `computeRecords` reads. */
export type RecordActivity = Pick<InsightActivity, 'id' | 'sport' | 'startedAt' | 'localDate' | 'distanceM' | 'elevationGainM' | 'bestEfforts'>;

interface RecordDef {
  key: PersonalRecordKey;
  lowerIsBetter: boolean;
  value: (a: RecordActivity) => number | null;
}

const effort = (key: PersonalRecordKey, distanceM: number): RecordDef => ({
  key,
  lowerIsBetter: true,
  value: (a) => (RUN_SPORTS.has(a.sport) ? bestEffortSeconds(a.bestEfforts, distanceM) : null),
});

const RECORD_DEFS: readonly RecordDef[] = [
  effort('run_1k', 1000),
  effort('run_5k', 5000),
  effort('run_10k', 10000),
  effort('run_half', 21097),
  { key: 'longest_run', lowerIsBetter: false, value: (a) => (RUN_SPORTS.has(a.sport) ? a.distanceM : null) },
  { key: 'longest_ride', lowerIsBetter: false, value: (a) => (RIDE_SPORTS.has(a.sport) ? a.distanceM : null) },
  {
    key: 'biggest_climb',
    lowerIsBetter: false,
    value: (a) => (a.elevationGainM == null ? null : Math.round(a.elevationGainM * 10) / 10),
  },
];

/**
 * Personal records, walking activities oldest → newest. `previous` is the best
 * mark standing just before the record was set (null for the first one).
 * Only keys with a value are returned, in a fixed order.
 */
export function computeRecords(acts: readonly RecordActivity[]): PersonalRecord[] {
  const sorted = chronological(acts);
  const out: PersonalRecord[] = [];
  for (const def of RECORD_DEFS) {
    let best: PersonalRecord | undefined;
    for (const a of sorted) {
      const v = def.value(a);
      if (v == null || !Number.isFinite(v) || v <= 0) continue;
      const standing: number | null = best ? best.value : null;
      if (standing == null || (def.lowerIsBetter ? v < standing : v > standing)) {
        best = { key: def.key, value: v, previous: standing, activityId: a.id, localDate: a.localDate };
      }
    }
    if (best) out.push(best);
  }
  return out;
}

// ---------------------------------------------------------------- achievements

const FIVE_K_M = 5000;
const HALF_M = 21097;
const EARLY_HOUR = 7;
const EARLY_TARGET = 10;
const STREAK_TARGET = 28;
const KM_TARGET = 500;
/** Shown on profiles with no club to measure against: the 40-day club (its last milestone). */
const DEFAULT_CLUB_DAYS: number = CLUB_MILESTONES[3];

/**
 * The first active day on which a streak reached `target` days, using the same
 * rule as `computeStreak` (a single missed day is forgiven).
 */
export function streakReachedOn(activeDays: ReadonlySet<string>, today: string, target: number): string | null {
  const sorted = [...activeDays].filter((d) => d <= today).sort();
  let run = 0;
  let prev: string | null = null;
  for (const d of sorted) {
    run = prev && daysBetween(prev, d) <= 2 ? run + 1 : 1;
    if (run >= target) return d;
    prev = d;
  }
  return null;
}

/** Club finisher: a finished programme earns it; otherwise progress is the furthest day reached in an active one. */
export function clubFinisher(enrolments: readonly EnrolmentProgress[] | null): Achievement {
  const base: Achievement = { key: 'club_finisher', earned: false, earnedOn: null, current: 0, target: DEFAULT_CLUB_DAYS };
  if (!enrolments?.length) return base;

  // An active enrolment past its last day reads as completed, as in ClubsService.today.
  const finished = enrolments
    .filter((e) => e.state === 'completed' || (e.state === 'active' && programDay(e.startLocalDate, e.todayLocal) > e.durationDays))
    .map((e) => {
      const lastDay = addDays(e.startLocalDate, Math.max(0, e.durationDays - 1));
      return { on: lastDay < e.todayLocal ? lastDay : e.todayLocal, days: e.durationDays };
    })
    .sort((a, b) => (a.on < b.on ? -1 : a.on > b.on ? 1 : 0));
  const first = finished[0];
  if (first) return { ...base, earned: true, earnedOn: first.on, current: first.days, target: first.days };

  let best: { day: number; days: number } | null = null;
  for (const e of enrolments) {
    if (e.state !== 'active') continue;
    const day = Math.min(programDay(e.startLocalDate, e.todayLocal), e.durationDays);
    if (!best || day > best.day || (day === best.day && e.durationDays < best.days)) best = { day, days: e.durationDays };
  }
  return best ? { ...base, current: best.day, target: best.days } : base;
}

/** All six achievements, always in the same order. `enrolments` is null on someone else's profile. */
export function computeAchievements(
  acts: readonly InsightActivity[],
  activeDays: ReadonlySet<string>,
  today: string,
  enrolments: readonly EnrolmentProgress[] | null,
): Achievement[] {
  const sorted = chronological(acts);

  let first5kOn: string | null = null;
  let halfOn: string | null = null;
  let longestRunM = 0;
  let early = 0;
  let earlyOn: string | null = null;
  let metres = 0;
  let kmOn: string | null = null;
  for (const a of sorted) {
    if (RUN_SPORTS.has(a.sport)) {
      if (a.distanceM >= FIVE_K_M) first5kOn ??= a.localDate;
      if (a.distanceM >= HALF_M) halfOn ??= a.localDate;
      longestRunM = Math.max(longestRunM, a.distanceM);
    }
    if (a.hour < EARLY_HOUR) {
      early += 1;
      if (early === EARLY_TARGET) earlyOn = a.localDate;
    }
    metres += a.distanceM;
    if (metres >= KM_TARGET * 1000) kmOn ??= a.localDate;
  }

  const { best } = computeStreak(activeDays, today);
  const streakOn = best >= STREAK_TARGET ? streakReachedOn(activeDays, today, STREAK_TARGET) : null;

  return [
    { key: 'first_5k', earned: first5kOn != null, earnedOn: first5kOn, current: first5kOn ? 1 : 0, target: 1 },
    { key: 'early_riser', earned: earlyOn != null, earnedOn: earlyOn, current: Math.min(early, EARLY_TARGET), target: EARLY_TARGET },
    { key: 'streak_4w', earned: streakOn != null, earnedOn: streakOn, current: Math.min(best, STREAK_TARGET), target: STREAK_TARGET },
    { key: 'km_500', earned: kmOn != null, earnedOn: kmOn, current: Math.round(metres / 1000), target: KM_TARGET },
    clubFinisher(enrolments),
    { key: 'half_marathon', earned: halfOn != null, earnedOn: halfOn, current: kmOf(longestRunM), target: 21.1 },
  ];
}

// ---------------------------------------------------------------- goal

/** Days in the last 84 whose moving minutes met the daily goal. */
export function goalDaysMet(
  acts: readonly Pick<InsightActivity, 'localDate' | 'movingSeconds'>[],
  today: string,
  minutesPerDay: number,
): number {
  const byDay = new Map<string, number>();
  for (const a of acts) {
    if (within(a.localDate, today, ORBIT_DAYS)) byDay.set(a.localDate, (byDay.get(a.localDate) ?? 0) + a.movingSeconds);
  }
  return [...byDay.values()].filter((s) => minutesOf(s) >= minutesPerDay).length;
}

// ---------------------------------------------------------------- assembly

export function buildInsights(input: InsightsInput): ProfileInsights {
  const { today, activities: acts } = input;

  // Own profile: club check-in days count as active too, as in JourneyService.
  const activeDays = new Set<string>([...acts.map((a) => a.localDate), ...(input.self ? input.checkinDays : [])]);
  const { current, best } = computeStreak(activeDays, today);

  const lifetime = totalsOf(acts);
  const firstOn = acts.reduce<string | null>((min, a) => (min == null || a.localDate < min ? a.localDate : min), null);

  const minutesPerDay = input.self && input.minutesPerDay != null && input.minutesPerDay > 0 ? input.minutesPerDay : null;

  return {
    joinedOn: input.joinedOn,
    sessions: lifetime.sessions,
    orbit: Array.from({ length: ORBIT_DAYS }, (_, i) => activeDays.has(addDays(today, i - (ORBIT_DAYS - 1)))),
    streak: { current, best },
    topSports: computeTopSports(acts, today),
    momentum: computeMomentum(acts, today),
    rhythm: computeRhythm(acts, today),
    sportMix: computeSportMix(acts, today),
    lifetime: { ...lifetime, firstOn },
    records: computeRecords(acts),
    achievements: computeAchievements(acts, activeDays, today, input.self ? input.enrolments : null),
    goal: minutesPerDay != null ? { minutesPerDay, daysMet: goalDaysMet(acts, today, minutesPerDay) } : null,
    versus:
      !input.self && input.viewerTotals
        ? { you: input.viewerTotals, them: totalsOf(acts.filter((a) => within(a.localDate, today, 28))) }
        : null,
    // Section privacy is applied afterwards by `maskInsights` (privacy.ts).
    hidden: { orbit: false, insights: false, records: false },
  };
}
