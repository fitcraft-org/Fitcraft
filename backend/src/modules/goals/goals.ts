import { addDays, daysBetween, type GoalMetric, type GoalPeriod, type PersonalGoal, type Sport } from '@fitcraft/shared';
import { bestEffortSeconds, isoWeekday, RUN_SPORTS } from '../users/insights';

/**
 * Pure maths behind /me/goals. Every date is a local date (YYYY-MM-DD) in the
 * member's time zone and `today` is the member's today; nothing here reads the
 * database or the clock.
 */

/** At most this many goals that are not archived. */
export const MAX_ACTIVE_GOALS = 6;

/** Run-time goals and the effort distance they read from `best_efforts`. */
export const TIME_GOAL_DISTANCE_M: Partial<Record<GoalMetric, number>> = { run_5k_time: 5000, run_10k_time: 10000 };

export const isTimeGoal = (metric: GoalMetric): boolean => TIME_GOAL_DISTANCE_M[metric] != null;

/** A goal as stored. */
export interface GoalRecord {
  id: string;
  metric: GoalMetric;
  period: GoalPeriod;
  target: number;
  sport: Sport | null;
  /** The local day it was set. */
  startsOn: string;
  /** by_date only. */
  endsOn: string | null;
  createdAt: Date;
}

/** One of the member's own sessions, with the columns goals read. */
export interface GoalSession {
  localDate: string;
  sport: Sport;
  movingSeconds: number;
  distanceM: number;
  /** `activities.best_efforts`, unchecked. */
  bestEfforts: unknown;
}

export interface GoalWindow {
  start: string;
  end: string;
}

/** Monday of the Monday–Sunday week containing `date`. */
export function mondayOf(date: string): string {
  return addDays(date, 1 - isoWeekday(date));
}

/** First and last day of the calendar month containing `date`. */
export function monthBounds(date: string): GoalWindow {
  const start = `${date.slice(0, 7)}-01`;
  const next = addDays(start, 32);
  return { start, end: addDays(`${next.slice(0, 7)}-01`, -1) };
}

/** True for a real calendar date in YYYY-MM-DD form. */
export function isRealDate(date: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && addDays(date, 0) === date;
}

/**
 * The period a goal counts over: the week (Monday–Sunday) or calendar month
 * containing today, or from the day it was set to its date for `by_date`.
 */
export function goalWindow(goal: Pick<GoalRecord, 'period' | 'startsOn' | 'endsOn'>, today: string): GoalWindow {
  if (goal.period === 'week') {
    const start = mondayOf(today);
    return { start, end: addDays(start, 6) };
  }
  if (goal.period === 'month') return monthBounds(today);
  return { start: goal.startsOn, end: goal.endsOn ?? goal.startsOn };
}

const inWindow = (localDate: string, w: GoalWindow) => localDate >= w.start && localDate <= w.end;

/**
 * Progress in the window. Counts and sums use the goal's sport filter (if
 * any); run times are the best 5 km / 10 km effort on a run (run, trail run,
 * treadmill) in the window, in seconds, or null without one.
 */
export function goalCurrent(goal: Pick<GoalRecord, 'metric' | 'sport'>, sessions: readonly GoalSession[], w: GoalWindow): number | null {
  const effortM = TIME_GOAL_DISTANCE_M[goal.metric];
  if (effortM != null) {
    let best: number | null = null;
    for (const s of sessions) {
      if (!inWindow(s.localDate, w) || !RUN_SPORTS.has(s.sport)) continue;
      const t = bestEffortSeconds(s.bestEfforts, effortM);
      if (t != null && (best == null || t < best)) best = t;
    }
    return best;
  }

  const counted = sessions.filter((s) => inWindow(s.localDate, w) && (!goal.sport || s.sport === goal.sport));
  switch (goal.metric) {
    case 'distance_km':
      return Math.round(counted.reduce((m, s) => m + s.distanceM, 0) / 100) / 10;
    case 'sessions':
      return counted.length;
    case 'minutes':
      return Math.round(counted.reduce((m, s) => m + s.movingSeconds, 0) / 60);
    case 'active_days':
      return new Set(counted.map((s) => s.localDate)).size;
    default:
      return 0;
  }
}

/**
 * The local date a count or sum reaches `target` at the rate so far
 * (`current` over the days from `start` to `asOf`, both included). Null when
 * nothing has been done yet or the target is already reached.
 */
export function projectedDate(current: number, target: number, start: string, asOf: string): string | null {
  if (!(current > 0) || current >= target) return null;
  const elapsed = daysBetween(start, asOf) + 1;
  if (elapsed <= 0) return null;
  // rate × days ≥ target ⇔ days ≥ target × elapsed ÷ current; a hair of slack absorbs float noise.
  const days = Math.max(1, Math.ceil((target * elapsed) / current - 1e-9));
  return addDays(start, days - 1);
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;

/** A goal with its progress in the current period, as the API returns it. */
export function evaluateGoal(goal: GoalRecord, sessions: readonly GoalSession[], today: string): PersonalGoal {
  const w = goalWindow(goal, today);
  const current = goalCurrent(goal, sessions, w);
  const base = {
    id: goal.id,
    metric: goal.metric,
    period: goal.period,
    target: goal.target,
    sport: isTimeGoal(goal.metric) ? null : goal.sport,
    startsOn: w.start,
    endsOn: w.end,
    current,
    createdAt: goal.createdAt.toISOString(),
  };

  if (isTimeGoal(goal.metric)) {
    const done = current != null && current <= goal.target;
    const share = current != null && current > 0 ? round3(Math.min(1, goal.target / current)) : 0;
    return { ...base, share, done, projectedOn: null, onTrack: done };
  }

  const value = current ?? 0;
  const done = value >= goal.target;
  const share = goal.target > 0 ? round3(Math.min(1, value / goal.target)) : 0;
  const asOf = today < w.end ? today : w.end;
  const projectedOn = done ? null : projectedDate(value, goal.target, w.start, asOf);
  return { ...base, share, done, projectedOn, onTrack: done || (projectedOn != null && projectedOn <= w.end) };
}

/**
 * Whether reaching the goal now is news: it is done and was not already
 * marked reached in this period (`completedOn` is the local date of
 * `completed_at`). A by_date goal is reached at most once; week and month
 * goals once per period.
 */
export function newlyReached(done: boolean, completedOn: string | null, windowStart: string): boolean {
  return done && (completedOn == null || completedOn < windowStart);
}

/** The earliest window start among the goals, to load just enough sessions. */
export function earliestStart(goals: readonly Pick<GoalRecord, 'period' | 'startsOn' | 'endsOn'>[], today: string): string {
  return goals.reduce((min, g) => {
    const s = goalWindow(g, today).start;
    return s < min ? s : min;
  }, today);
}

/** Whether a new session on `localDate` in `sport` can move this goal at all (a cheap pre-check). */
export function sessionCounts(goal: Pick<GoalRecord, 'metric' | 'sport' | 'period' | 'startsOn' | 'endsOn'>, localDate: string, sport: Sport, today: string): boolean {
  if (!inWindow(localDate, goalWindow(goal, today))) return false;
  if (isTimeGoal(goal.metric)) return RUN_SPORTS.has(sport);
  return !goal.sport || goal.sport === sport;
}
