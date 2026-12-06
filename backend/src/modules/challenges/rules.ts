import {
  addDays,
  CHALLENGE_TEMPLATES,
  daysBetween,
  MAX_KG_PER_WEEK,
  type ChallengeGoal,
  type ChallengeLog,
  type ChallengeLogKind,
  type ChallengeProgress,
  type ChallengeRule,
  type ChallengeSuggestion,
  type ChallengeUnit,
  type Sport,
  type StartChallengeInput,
} from '@fitcraft/shared';
import { isRealDate } from '../goals/goals';
import { day, listWords, median, num, plural, WEEKDAYS, weekdayOf } from '../intelligence/format';

/**
 * Personalised challenges (slides 3 and 4): the fixed rules behind setup,
 * progress, winning and suggestions. Pure functions over a run and the
 * member's own records, so every number the app shows can be traced and
 * tested. All dates are the member's local dates (`users.time_zone`);
 * activities carry their own `local_date`.
 */

// ---------------------------------------------------------------- shapes

/** The fields of a challenge definition the rules read. Never anyone's body numbers. */
export interface DefFacts {
  goal: ChallengeGoal;
  rule: ChallengeRule;
  unit: ChallengeUnit;
  /** The value to reach, or the amount to change when `targetIsChange`. */
  target: number;
  targetIsChange: boolean;
  perWeek: number | null;
  weeks: number;
  days: number[];
  variation: string | null;
}

/** One member's run as the rules read it. */
export interface RunFacts {
  def: DefFacts;
  start: number | null;
  /** The absolute value to reach: 71 kg, 25 reps, 30 minutes a day, 3 sessions a week. */
  goalValue: number;
  startDate: string;
  endDate: string;
  /** The run's own days that count (daily targets: the required days). */
  days: number[];
}

/** A log the member added: a set, a check-in or a session (`health`: the phone's steps for a day). */
export interface LogFact {
  id: string;
  kind: ChallengeLogKind;
  value: number;
  localDate: string;
  source: 'manual' | 'health';
  note: string | null;
  createdAt: Date;
}

/** One of the member's recorded activities (any visibility, not deleted). */
export interface ActivityFact {
  id: string;
  sport: Sport;
  title: string;
  localDate: string;
  startedAt: Date;
  movingSeconds: number;
  distanceM: number;
  /** For FitCraft sessions: the session's kind (`gym` | `yoga`) and focus areas. */
  sessionKind: string | null;
  sessionFocus: readonly string[] | null;
}

/** A set from a GymCraft workout. */
export interface SetFact {
  id: string;
  activityId: string;
  exercise: string;
  reps: number | null;
  localDate: string;
  startedAt: Date;
}

export interface RunProgress {
  progress: ChallengeProgress;
  /** The local date the win condition was met; null while it isn't. */
  metOn: string | null;
  /** Recorded sessions and GymCraft sets that counted, as log rows. */
  counted: ChallengeLog[];
  /** Ids of the recorded activities that counted. */
  activityIds: string[];
}

export type Checked<T> = { ok: true; value: T } | { ok: false; code: string; message: string; details?: unknown };
const fail = (code: string, message: string, details?: unknown): { ok: false; code: string; message: string; details?: unknown } => ({ ok: false, code, message, details });

// ---------------------------------------------------------------- constants

const WALK_SPORTS: readonly Sport[] = ['walk', 'hike'];
const GYM_SPORTS: readonly Sport[] = ['gym', 'strength'];

/** Units each rule can be measured in (a template narrows this further). */
const RULE_UNITS: Record<ChallengeRule, readonly ChallengeUnit[]> = {
  best_set: ['reps', 'seconds', 'minutes', 'km', 'steps'],
  reach_down: ['kg', 'percent', 'seconds', 'minutes'],
  weekly_sessions: ['sessions'],
  total_sessions: ['sessions'],
  daily_target: ['steps', 'minutes', 'km', 'reps', 'seconds'],
};

/** How far ahead a challenge may be set to start. */
export const START_WINDOW_DAYS = 60;

/** What a body-data result shows anyone but its owner (and a shared post without numbers). */
export const PRIVATE_RESULT = 'Reached the goal.';

/** Thresholds for "Suggested for me". Changing one changes when a suggestion is made. */
export const SUGGEST = {
  /** Walks on at least this many of the last `walkWindow` days. */
  walkDays: 3,
  walkWindow: 14,
  /** Yoga: at least this many sessions a week on average over the last 4 weeks. */
  yogaPerWeek: 2,
  /** Gym or strength: at least this many sessions in the last 4 weeks. */
  gymSessions: 4,
  /** Push-up and pull-up sets are looked for this far back. */
  setsWindow: 90,
} as const;

// ---------------------------------------------------------------- small helpers

const round2 = (n: number) => Math.round(n * 100) / 100;
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const group = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const pluralise = (s: string) => (s.endsWith('s') ? s : `${s}s`);
const byDateThenCreated = <T extends { localDate: string; createdAt: Date }>(a: T, b: T) =>
  a.localDate < b.localDate ? -1 : a.localDate > b.localDate ? 1 : a.createdAt.getTime() - b.createdAt.getTime();

export const isBodyGoal = (goal: ChallengeGoal) => CHALLENGE_TEMPLATES[goal].bodyData;

/** "25", "60 s", "30 min", "5 km", "8,000 steps", "71 kg", "20 %", "3 sessions". */
export function amount(v: number, unit: ChallengeUnit): string {
  switch (unit) {
    case 'reps':
      return num(v);
    case 'seconds':
      return `${num(v)} s`;
    case 'minutes':
      return `${num(v)} min`;
    case 'km':
      return `${num(v)} km`;
    case 'steps':
      return `${group(v)} steps`;
    case 'kg':
      return `${num(v)} kg`;
    case 'percent':
      return `${num(v)} %`;
    case 'sessions':
      return plural(v, 'session');
  }
}

/** The last day of a run: `weeks` whole weeks from the start date. */
export function endDateOf(startDate: string, weeks: number): string {
  return addDays(startDate, weeks * 7 - 1);
}

/** An adult by the year only, as at onboarding: this year minus the birth year is 18 or more. Unknown is not. */
export function isAdult(birthYear: number | null | undefined, year: number): boolean {
  return birthYear != null && year - birthYear >= 18;
}

const sortedDays = (days: readonly number[]) => [...new Set(days)].sort((a, b) => a - b);
const daysWords = (days: readonly number[]) => (days.length >= 7 ? 'every day' : `every ${listWords(sortedDays(days).map((d) => WEEKDAYS[d - 1]!))}`);

/** Push-ups and pull-ups also count sets from GymCraft workouts, when the variation is the standard one. */
export function usesGymcraftSets(def: Pick<DefFacts, 'goal' | 'variation'>): boolean {
  if (def.goal !== 'pushups' && def.goal !== 'pullups') return false;
  const standard = CHALLENGE_TEMPLATES[def.goal].variation;
  return def.variation == null || def.variation.trim().toLowerCase() === standard?.toLowerCase();
}

const PUSH_UP = /\bpush[\s-]?ups?\b/i;
const PULL_UP = /\bpull[\s-]?ups?\b/i;
/** Variations that are not the standard movement (the variation must stay the same). */
const PUSH_OTHER = /\b(knees?|kneeling|wall|incline|decline|assisted|box|bench|negatives?)\b/i;
const PULL_OTHER = /\b(assisted|band|banded|negatives?|jumping|australian|inverted|machine|chin)\b/i;

/** Whether a GymCraft exercise name is the standard push-up or unassisted pull-up. */
export function matchesExercise(goal: ChallengeGoal, name: string): boolean {
  if (goal === 'pushups') return PUSH_UP.test(name) && !PUSH_OTHER.test(name);
  if (goal === 'pullups') return PULL_UP.test(name) && !PULL_OTHER.test(name);
  return false;
}

/** Recorded sessions that count for the session rules (custom challenges count only what you log). */
export function countsAsSession(def: Pick<DefFacts, 'goal'>, a: Pick<ActivityFact, 'sport' | 'sessionKind' | 'sessionFocus'>): boolean {
  switch (def.goal) {
    case 'yoga_weekly':
      return a.sport === 'yoga';
    case 'gym_weekly':
      return GYM_SPORTS.includes(a.sport) || a.sessionKind === 'gym';
    case 'six_pack':
      // GymCraft sessions with a core focus.
      return a.sessionKind === 'gym' && (a.sessionFocus ?? []).some((f) => /\bcore\b/i.test(f));
    default:
      return false;
  }
}

/** Whether this run reads recorded activities at all. */
export function readsActivities(def: Pick<DefFacts, 'goal' | 'rule' | 'unit' | 'variation'>): boolean {
  if (def.goal === 'custom') return false;
  if (def.rule === 'best_set') return usesGymcraftSets(def);
  if (def.rule === 'daily_target') return def.unit !== 'steps';
  return def.rule === 'weekly_sessions' || def.rule === 'total_sessions';
}

/** The log kind a run takes; null when recorded sessions count by themselves (daily walks in minutes or km). */
export function logKindFor(def: Pick<DefFacts, 'goal' | 'rule' | 'unit'>): ChallengeLogKind | null {
  switch (def.rule) {
    case 'best_set':
      return 'set';
    case 'reach_down':
      return 'check_in';
    case 'weekly_sessions':
    case 'total_sessions':
      return 'session';
    case 'daily_target':
      return def.unit === 'steps' || def.goal !== 'daily_walk' ? 'session' : null;
  }
}

/** The one action on a run: "Log a set", "Add a check-in", "Log a session"; null when recorded sessions count by themselves. */
export function logLabelFor(def: Pick<DefFacts, 'goal' | 'rule' | 'unit'>): string | null {
  switch (def.rule) {
    case 'best_set':
      return 'Log a set';
    case 'reach_down':
      return 'Add a check-in';
    case 'weekly_sessions':
    case 'total_sessions':
      return 'Log a session';
    case 'daily_target':
      return def.unit === 'steps' ? "Add today's steps" : def.goal === 'daily_walk' ? null : 'Log today';
  }
}

/** Sensible limits for a logged value, by unit. Null when it is fine. */
export function checkLogValue(def: Pick<DefFacts, 'unit' | 'rule'>, value: number): string | null {
  if (def.rule === 'weekly_sessions' || def.rule === 'total_sessions') return null; // a session counts once, whatever the number
  if (!(value > 0)) return 'Enter a value above zero';
  if ((def.unit === 'reps' || def.unit === 'steps') && !Number.isInteger(value)) return 'Enter a whole number';
  if (def.unit === 'kg' && (value < 25 || value > 350)) return 'Enter a weight between 25 and 350 kg';
  if (def.unit === 'percent' && (value < 3 || value > 70)) return 'Enter a body-fat percentage between 3 and 70';
  return null;
}

// ---------------------------------------------------------------- setup

export interface NewDefinition extends DefFacts {
  title: string;
  bodyData: boolean;
}

export interface NewRun {
  start: number | null;
  goalValue: number;
  startDate: string;
  endDate: string;
  days: number[];
}

/** A start date is today or later (member's day), within `START_WINDOW_DAYS`. */
export function checkStartDate(startDate: string, today: string): Checked<string> {
  if (!isRealDate(startDate)) return fail('invalid_date', 'That start date is not a real date');
  if (startDate < today) return fail('invalid_date', 'A challenge can start today or later');
  if (daysBetween(today, startDate) > START_WINDOW_DAYS) return fail('invalid_date', `Choose a start within the next ${START_WINDOW_DAYS} days`);
  return { ok: true, value: startDate };
}

/**
 * A member's own starting point against the shared goal: the absolute goal
 * value, start and end dates and days. Used when creating and when joining
 * (`mode` only changes which code a start at or past the goal gets).
 */
export function checkRunStart(
  def: DefFacts,
  input: { start: number | null; startDate: string; days?: number[] | undefined },
  today: string,
  mode: 'create' | 'join',
): Checked<NewRun> {
  const date = checkStartDate(input.startDate, today);
  if (!date.ok) return date;
  const start = input.start;
  const pastGoal = (create: string, join: string) => (mode === 'create' ? fail('invalid_target', create) : fail('invalid_start', join));
  let goalValue: number;
  switch (def.rule) {
    case 'best_set': {
      if (start != null && def.unit === 'reps' && !Number.isInteger(start)) return fail('invalid_start', 'Enter your best set as a whole number');
      if (start != null && start >= def.target) return pastGoal('The goal has to be above your starting point', 'Your starting point is already at the goal');
      goalValue = def.target;
      break;
    }
    case 'reach_down': {
      if (start == null) return fail('start_required', 'Add your starting point');
      if (def.goal === 'weight_loss') {
        if (start < 25 || start > 350) return fail('invalid_start', 'Enter a weight between 25 and 350 kg');
        goalValue = round2(start - def.target);
        if (goalValue < 25) return fail('invalid_target', 'That would take you below a safe weight');
      } else if (def.goal === 'fat_loss') {
        if (start < 3 || start > 70) return fail('invalid_start', 'Enter a body-fat percentage between 3 and 70');
        if (def.target >= start) return pastGoal('The target has to be below your starting point', 'You are already at or below this target');
        goalValue = def.target;
      } else {
        goalValue = def.targetIsChange ? round2(start - def.target) : def.target;
        if (!(goalValue > 0)) return fail('invalid_target', 'The goal has to stay above zero');
        if (goalValue >= start) return pastGoal('The goal has to be below your starting point', 'Your starting point is already at the goal');
      }
      break;
    }
    case 'weekly_sessions':
      goalValue = def.perWeek ?? def.target;
      break;
    default:
      goalValue = def.target;
  }
  const keepsStart = def.rule === 'best_set' || def.rule === 'reach_down';
  return {
    ok: true,
    value: { start: keepsStart ? start : null, goalValue, startDate: input.startDate, endDate: endDateOf(input.startDate, def.weeks), days: sortedDays(input.days ?? def.days) },
  };
}

/**
 * Checks one setup screen against its template and writes the definition
 * and the creator's run. Codes: `invalid_rule`, `invalid_unit`,
 * `invalid_target`, `adult_only`, `pace_too_fast` (with `details.minWeeks`),
 * `invalid_date`, `start_required`, `invalid_start`.
 */
export function checkStart(input: StartChallengeInput, ctx: { today: string; birthYear: number | null; year: number }): Checked<{ def: NewDefinition; run: NewRun }> {
  const t = CHALLENGE_TEMPLATES[input.goal];
  const custom = input.goal === 'custom';
  if (!custom && input.rule !== t.rule) return fail('invalid_rule', `${t.title} uses the ${t.rule.replace(/_/g, ' ')} rule`);
  if (!t.units.includes(input.unit) || !RULE_UNITS[input.rule].includes(input.unit)) return fail('invalid_unit', `This challenge can't be measured in ${input.unit}`);
  if (!custom && input.targetIsChange !== t.targetIsChange) return fail('invalid_target', t.targetIsChange ? 'Set the amount to lose' : 'Set the value to reach');
  if (custom && input.targetIsChange && input.rule !== 'reach_down') return fail('invalid_target', 'Only a challenge to bring something down can set an amount to change');
  if (t.adultOnly && !isAdult(ctx.birthYear, ctx.year)) {
    return fail('adult_only', `${t.title} challenges are for adults (18+). Add your birth year in your profile to start one.`);
  }

  let target = input.target;
  let perWeek = input.perWeek;
  switch (input.rule) {
    case 'weekly_sessions': {
      // `perWeek` is the number each week (`target` when it is not given); both are stored as that number.
      const n = input.perWeek ?? input.target;
      if (!Number.isInteger(n) || n < 1 || n > 14) return fail('invalid_target', 'Choose 1 to 14 sessions a week');
      target = n;
      perWeek = n;
      break;
    }
    case 'total_sessions':
      if (!Number.isInteger(target) || target > input.weeks * 14) return fail('invalid_target', `Choose a whole number of sessions, up to ${input.weeks * 14}`);
      break;
    case 'best_set':
      if (input.unit === 'reps' && !Number.isInteger(target)) return fail('invalid_target', 'Choose a whole number of reps');
      break;
    case 'daily_target':
      if (input.unit === 'steps' && !Number.isInteger(target)) return fail('invalid_target', 'Choose a whole number of steps');
      if (input.unit === 'minutes' && target > 600) return fail('invalid_target', 'Choose up to 600 minutes a day');
      if (input.unit === 'km' && target > 100) return fail('invalid_target', 'Choose up to 100 km a day');
      break;
    case 'reach_down':
      if (input.goal === 'weight_loss' && (target < 0.5 || target > 25)) return fail('invalid_target', 'Choose to lose between 0.5 and 25 kg');
      if (input.goal === 'fat_loss' && (target < 10 || target > 40)) return fail('invalid_target', 'Choose a body-fat target between 10 and 40 %');
      break;
  }

  if (input.goal === 'weight_loss') {
    const minWeeks = Math.ceil(target / MAX_KG_PER_WEEK);
    if (input.weeks < minWeeks) {
      return fail(
        'pace_too_fast',
        `Losing ${num(target)} kg safely takes at least ${plural(minWeeks, 'week')}: no more than ${MAX_KG_PER_WEEK} kg a week. Choose ${minWeeks} weeks or more.`,
        { minWeeks },
      );
    }
  }

  const def: NewDefinition = {
    goal: input.goal,
    title: input.title,
    rule: input.rule,
    unit: input.unit,
    target,
    targetIsChange: input.targetIsChange,
    perWeek,
    weeks: input.weeks,
    days: sortedDays(input.days),
    variation: input.variation?.trim() || t.variation,
    bodyData: t.bodyData,
  };
  const run = checkRunStart(def, { start: input.start, startDate: input.startDate, days: input.days }, ctx.today, 'create');
  if (!run.ok) return run;
  return { ok: true, value: { def, run: run.value } };
}

// ---------------------------------------------------------------- words

/** The movement in the plural: "standard push-ups", "unassisted pull-ups", "reps". */
function movementOf(def: Pick<DefFacts, 'goal' | 'variation'>): string {
  const v = def.variation?.trim();
  if (v) return pluralise(lowerFirst(v));
  return def.goal === 'pushups' ? 'push-ups' : def.goal === 'pullups' ? 'pull-ups' : 'reps';
}

/** A short noun for labels: "push-ups" for the standard variation. */
function shortMovementOf(def: Pick<DefFacts, 'goal' | 'variation'>): string {
  if ((def.goal === 'pushups' || def.goal === 'pullups') && usesGymcraftSets(def)) return def.goal === 'pushups' ? 'push-ups' : 'pull-ups';
  return movementOf(def);
}

const sessionLabel = (goal: ChallengeGoal) => (goal === 'yoga_weekly' ? 'YogaCraft session' : goal === 'gym_weekly' ? 'GymCraft session' : goal === 'six_pack' ? 'core session' : 'session');

/**
 * The exact win condition, fixed at the start. With an end date it reads
 * "… logged by 18 Jan."; without one (a preview before you join) it counts
 * the weeks from your own start.
 */
export function winConditionOf(def: DefFacts, endDate: string | null): string {
  const t = def.target;
  const by = endDate ? `by ${day(endDate)}` : `within ${plural(def.weeks, 'week')} of your start`;
  const until = endDate ? `until ${day(endDate)}` : `for ${plural(def.weeks, 'week')} from your start`;
  switch (def.rule) {
    case 'best_set':
      return def.unit === 'reps'
        ? `Win by doing ${num(t)} consecutive ${movementOf(def)} in one set, logged ${by}. Separate sets don't add together.`
        : `Win by reaching ${amount(t, def.unit)} in one go${def.variation ? ` (${def.variation})` : ''}, logged ${by}. Separate attempts don't add together.`;
    case 'reach_down':
      if (def.goal === 'weight_loss') {
        return `Win by losing ${amount(t, 'kg')} from your own starting weight, with a check-in at or below your target ${by}. No more than ${MAX_KG_PER_WEEK} kg a week; your weight stays private.`;
      }
      if (def.goal === 'fat_loss') return `Win with a body-fat check-in at or below ${amount(t, 'percent')} ${by}. Your measurements stay private.`;
      return def.targetIsChange
        ? `Win by bringing it down by ${amount(t, def.unit)} from your own start, in a check-in ${by}. The latest check-in counts.`
        : `Win with a check-in at or below ${amount(t, def.unit)} ${by}. The latest check-in counts.`;
    case 'weekly_sessions': {
      const n = def.perWeek ?? t;
      return `Win by completing ${plural(n, sessionLabel(def.goal))} every week for ${plural(def.weeks, 'week')}${endDate ? `, until ${day(endDate)}` : ' from your start'}. Each session counts once.`;
    }
    case 'total_sessions':
      return `Win by completing ${plural(t, sessionLabel(def.goal))} ${by}. Each session counts once.`;
    case 'daily_target':
      if (def.unit === 'steps') return `Win by reaching ${amount(t, 'steps')} ${daysWords(def.days)} ${until}. Each day's step count counts once; days never add up.`;
      if (def.goal === 'daily_walk') {
        return `Win by walking at least ${def.unit === 'km' ? amount(t, 'km') : `${num(t)} minutes`} ${daysWords(def.days)} ${until}. Recorded walks and hikes count.`;
      }
      return `Win by reaching ${amount(t, def.unit)} ${daysWords(def.days)} ${until}.`;
  }
}

/** The goal in a few words, for a post: "25 push-ups in one set", "Lose 5 kg in 10 weeks". */
export function goalLabelOf(def: DefFacts): string {
  const t = def.target;
  const everyDay = def.days.length >= 7;
  switch (def.rule) {
    case 'best_set':
      return def.unit === 'reps' ? `${num(t)} ${shortMovementOf(def)} in one set` : `${amount(t, def.unit)} in one go`;
    case 'reach_down':
      if (def.goal === 'weight_loss') return `Lose ${amount(t, 'kg')} in ${plural(def.weeks, 'week')}`;
      if (def.goal === 'fat_loss') return `Reach ${amount(t, 'percent')} body fat`;
      return def.targetIsChange ? `Down by ${amount(t, def.unit)}` : `Down to ${amount(t, def.unit)}`;
    case 'weekly_sessions':
      return `${plural(def.perWeek ?? t, sessionLabel(def.goal))} a week for ${plural(def.weeks, 'week')}`;
    case 'total_sessions':
      return `${plural(t, sessionLabel(def.goal))} in ${plural(def.weeks, 'week')}`;
    case 'daily_target': {
      const what = def.goal === 'daily_walk' && def.unit !== 'steps' ? `Walk ${amount(t, def.unit)}` : amount(t, def.unit);
      return everyDay ? `${what} a day` : `${what} on ${plural(def.days.length, 'day')} a week`;
    }
  }
}

// ---------------------------------------------------------------- progress

const derivedFromActivity = (a: ActivityFact, value: number): ChallengeLog => ({
  id: a.id,
  kind: 'session',
  value,
  localDate: a.localDate,
  source: 'activity',
  activityId: a.id,
  note: a.title,
  createdAt: a.startedAt.toISOString(),
});

/**
 * Progress of one run from the member's own records, in their time zone
 * (`today`). Records outside the run's dates never count.
 * - best_set: the best single value; separate sets never add together.
 * - reach_down: the latest check-in against the start; going up is shown as is.
 * - weekly_sessions: weeks run from the start date; every week needs its own sessions.
 * - total_sessions: sessions in the run, each counted once.
 * - daily_target: each required day on its own; steps are one reading per day, never added.
 */
export function computeProgress(
  run: RunFacts,
  logs: readonly LogFact[],
  activities: readonly ActivityFact[],
  sets: readonly SetFact[],
  today: string,
): RunProgress {
  const def = run.def;
  const inRun = (d: string) => d >= run.startDate && d <= run.endDate;
  const myLogs = logs.filter((l) => inRun(l.localDate));
  const acts = def.goal === 'custom' ? [] : activities.filter((a) => inRun(a.localDate));

  switch (def.rule) {
    case 'best_set': {
      const entries = myLogs.filter((l) => l.kind === 'set').map((l) => ({ value: l.value, localDate: l.localDate, createdAt: l.createdAt }));
      const counted: ChallengeLog[] = [];
      const activityIds = new Set<string>();
      if (usesGymcraftSets(def)) {
        for (const s of sets) {
          if (s.reps == null || s.reps <= 0 || !inRun(s.localDate) || !matchesExercise(def.goal, s.exercise)) continue;
          entries.push({ value: s.reps, localDate: s.localDate, createdAt: s.startedAt });
          counted.push({ id: s.id, kind: 'set', value: s.reps, localDate: s.localDate, source: 'gymcraft', activityId: s.activityId, note: s.exercise, createdAt: s.startedAt.toISOString() });
          activityIds.add(s.activityId);
        }
      }
      // Each set stands alone: the best one counts, never a sum.
      const best = entries.length ? Math.max(...entries.map((e) => e.value)) : null;
      const reached = [...entries].sort(byDateThenCreated).find((e) => e.value >= run.goalValue);
      const start = run.start;
      let share = 0;
      if (reached) share = 1;
      else if (best != null) share = start != null && run.goalValue > start ? clamp01((best - start) / (run.goalValue - start)) : clamp01(best / run.goalValue);
      return {
        progress: { rule: 'best_set', start, best, target: run.goalValue, share: round2(share) },
        metOn: reached?.localDate ?? null,
        counted,
        activityIds: [...activityIds],
      };
    }

    case 'reach_down': {
      const checks = myLogs.filter((l) => l.kind === 'check_in').sort(byDateThenCreated);
      const last = checks[checks.length - 1] ?? null;
      const latest = last?.value ?? null;
      const start = run.start ?? checks[0]?.value ?? run.goalValue;
      const changed = latest == null ? 0 : round2(start - latest);
      const goalChange = round2(start - run.goalValue);
      const share = latest == null || goalChange <= 0 ? 0 : clamp01(changed / goalChange);
      return {
        progress: { rule: 'reach_down', start, latest, target: run.goalValue, changed, goalChange, share: round2(share) },
        metOn: last && last.value <= run.goalValue ? last.localDate : null,
        counted: [],
        activityIds: [],
      };
    }

    case 'weekly_sessions':
    case 'total_sessions': {
      const recorded = acts.filter((a) => countsAsSession(def, a));
      // Each recorded activity counts once; each logged session counts once.
      const sessions = [
        ...myLogs.filter((l) => l.kind === 'session').map((l) => ({ localDate: l.localDate, createdAt: l.createdAt })),
        ...recorded.map((a) => ({ localDate: a.localDate, createdAt: a.startedAt })),
      ].sort(byDateThenCreated);
      const counted = recorded.map((a) => derivedFromActivity(a, 1));
      const activityIds = recorded.map((a) => a.id);

      if (def.rule === 'total_sessions') {
        const target = run.goalValue;
        const done = sessions.length;
        return {
          progress: { rule: 'total_sessions', done, target, share: round2(clamp01(done / target)) },
          metOn: done >= target ? sessions[target - 1]!.localDate : null,
          counted,
          activityIds,
        };
      }

      const perWeek = run.goalValue;
      const weeks = def.weeks;
      const byWeek: { localDate: string }[][] = Array.from({ length: weeks }, () => []);
      for (const s of sessions) {
        const w = Math.floor(daysBetween(run.startDate, s.localDate) / 7);
        if (w >= 0 && w < weeks) byWeek[w]!.push(s);
      }
      const current = Math.min(weeks - 1, Math.max(0, Math.floor(daysBetween(run.startDate, today) / 7)));
      const weeksMet = byWeek.filter((w) => w.length >= perWeek).length;
      const share = byWeek.reduce((sum, w) => sum + Math.min(w.length, perWeek), 0) / (perWeek * weeks);
      // Won once every week has met its number: on the day the last of them did.
      const metOn = weeksMet === weeks ? byWeek.map((w) => w[perWeek - 1]!.localDate).sort().pop()! : null;
      return {
        progress: { rule: 'weekly_sessions', week: current + 1, weeks, thisWeek: byWeek[current]!.length, perWeek, weeksMet, share: round2(clamp01(share)) },
        metOn,
        counted,
        activityIds,
      };
    }

    case 'daily_target': {
      const target = run.goalValue;
      const steps = def.unit === 'steps';
      const walk = def.goal === 'daily_walk' && !steps;
      const walks = walk ? acts.filter((a) => WALK_SPORTS.includes(a.sport)) : [];
      const walkValue = (a: ActivityFact) => (def.unit === 'km' ? round2(a.distanceM / 1000) : Math.round(a.movingSeconds / 6) / 10);
      const valueOn = (d: string): number | null => {
        if (steps) {
          // One reading per day: the phone's (replaced on each post) or yours, whichever is higher; never added.
          const health = myLogs.find((l) => l.localDate === d && l.source === 'health')?.value ?? null;
          const manual = myLogs.filter((l) => l.localDate === d && l.source === 'manual').sort(byDateThenCreated).pop()?.value ?? null;
          return health == null && manual == null ? null : Math.max(health ?? 0, manual ?? 0);
        }
        if (walk) {
          const those = walks.filter((a) => a.localDate === d);
          return those.length ? round2(those.reduce((sum, a) => sum + (def.unit === 'km' ? a.distanceM / 1000 : a.movingSeconds / 60), 0)) : null;
        }
        const those = myLogs.filter((l) => l.localDate === d && l.kind === 'session');
        return those.length ? round2(those.reduce((sum, l) => sum + l.value, 0)) : null;
      };
      const met = (d: string) => (valueOn(d) ?? 0) >= target;
      const required: string[] = [];
      for (let d = run.startDate; d <= run.endDate; d = addDays(d, 1)) if (run.days.includes(weekdayOf(d))) required.push(d);
      const soFar = required.filter((d) => d <= today);
      const daysMet = soFar.filter(met).length;
      const inside = inRun(today);
      const todayState = !inside || !required.includes(today) ? 'not_required' : met(today) ? 'met' : 'not_yet';
      const todayValue = inside ? valueOn(today) : null;
      return {
        progress: {
          rule: 'daily_target',
          daysMet,
          daysRequiredSoFar: soFar.length,
          daysRequired: required.length,
          today: todayState,
          todayValue: todayValue == null ? null : steps ? Math.round(todayValue) : round2(todayValue),
          target,
          share: required.length ? round2(daysMet / required.length) : 0,
        },
        // Won on the last required day, once every required day has met the goal.
        metOn: required.length && required.every(met) ? required[required.length - 1]! : null,
        counted: walks.map((a) => derivedFromActivity(a, walkValue(a))),
        activityIds: walks.map((a) => a.id),
      };
    }
  }
}

// ---------------------------------------------------------------- winning and friends

/** "25 Push-Ups Challenge Winner". */
export const winTitleOf = (title: string) => `${title} Challenge Winner`;

/**
 * The badge's result, with the member's own numbers ("Started at 8. Completed
 * 25 in one set."). For body goals this is shown only to the owner.
 */
export function winResultOf(run: Pick<RunFacts, 'def' | 'start' | 'goalValue'>, p: ChallengeProgress): string {
  const unit = run.def.unit;
  switch (p.rule) {
    case 'best_set': {
      const started = run.start != null ? `Started at ${amount(run.start, unit)}. ` : '';
      const best = p.best ?? run.goalValue;
      return unit === 'reps' ? `${started}Completed ${num(best)} in one set.` : `${started}Reached ${amount(best, unit)} in one go.`;
    }
    case 'reach_down':
      return `Started at ${amount(p.start, unit)}. Reached ${amount(p.latest ?? run.goalValue, unit)}.`;
    case 'weekly_sessions':
      return `Completed ${plural(p.perWeek, sessionLabel(run.def.goal))} every week for ${plural(p.weeks, 'week')}.`;
    case 'total_sessions':
      return `Completed ${plural(p.target, sessionLabel(run.def.goal))}.`;
    case 'daily_target':
      return `Met ${amount(p.target, unit)} on all ${plural(p.daysRequired, 'required day')}.`;
  }
}

/** A friend's line on a shared board: "Best set 15", "2 of 3 this week". Never for body goals. */
export function friendLine(def: Pick<DefFacts, 'goal' | 'unit'>, p: ChallengeProgress): string | null {
  if (isBodyGoal(def.goal)) return null;
  switch (p.rule) {
    case 'best_set':
      return p.best == null ? 'No set yet' : def.unit === 'reps' ? `Best set ${num(p.best)}` : `Best ${amount(p.best, def.unit)}`;
    case 'reach_down':
      return p.latest == null ? 'No check-in yet' : `Latest ${amount(p.latest, def.unit)}`;
    case 'weekly_sessions':
      return `${p.thisWeek} of ${p.perWeek} this week`;
    case 'total_sessions':
      return `${p.done} of ${plural(p.target, 'session')}`;
    case 'daily_target':
      return `${p.daysMet} of ${plural(p.daysRequiredSoFar, 'day')} met`;
  }
}

// ---------------------------------------------------------------- suggestions

export interface SuggestFacts {
  today: string;
  /** Own activities (not deleted) from the last 28 local days. */
  activities: readonly { sport: Sport; localDate: string; movingSeconds: number; sessionKind: string | null }[];
  /** Own GymCraft sets from the last `SUGGEST.setsWindow` days. */
  sets: readonly { exercise: string; reps: number | null; localDate: string }[];
  /** Goals the member already has an active run of: not suggested again. */
  activeGoals: readonly ChallengeGoal[];
}

const roundTo5 = (n: number) => Math.max(5, Math.round(n / 5) * 5);

/**
 * "Suggested for me": fixed rules over the member's own records, each with
 * the reason in real numbers. Never weight or body-fat goals. The member
 * reviews and edits a suggestion before starting it.
 */
export function suggestChallenges(f: SuggestFacts): ChallengeSuggestion[] {
  const out: ChallengeSuggestion[] = [];
  const active = new Set(f.activeGoals);
  const inLast = (n: number) => (d: string) => d >= addDays(f.today, -(n - 1)) && d <= f.today;

  // Daily walk: walks on 3+ of the last 14 days, on their usual weekdays at their typical minutes.
  const walks = f.activities.filter((a) => WALK_SPORTS.includes(a.sport) && inLast(SUGGEST.walkWindow)(a.localDate));
  const walkDays = new Set(walks.map((w) => w.localDate));
  if (walkDays.size >= SUGGEST.walkDays && !active.has('daily_walk')) {
    const typical = Math.min(120, Math.max(10, roundTo5(median(walks.map((w) => w.movingSeconds / 60)))));
    const weekdays = sortedDays([...walkDays].map(weekdayOf));
    const t = CHALLENGE_TEMPLATES.daily_walk;
    out.push({
      goal: 'daily_walk',
      title: `Daily walk · ${typical} min`,
      reason: `You walked on ${walkDays.size} of the last ${SUGGEST.walkWindow} days, usually about ${typical} minutes${weekdays.length < 7 ? `, on ${listWords(weekdays.map((d) => WEEKDAYS[d - 1]!))}` : ''}.`,
      unit: 'minutes',
      target: typical,
      start: null,
      perWeek: null,
      weeks: t.weeks,
      days: weekdays,
    });
  }

  // YogaCraft: 2+ yoga sessions a week over the last 4 weeks.
  const last28 = f.activities.filter((a) => inLast(28)(a.localDate));
  const yoga = last28.filter((a) => a.sport === 'yoga').length;
  if (yoga >= SUGGEST.yogaPerWeek * 4 && !active.has('yoga_weekly')) {
    const perWeek = Math.min(7, Math.max(SUGGEST.yogaPerWeek, Math.round(yoga / 4)));
    out.push({
      goal: 'yoga_weekly',
      title: `YogaCraft · ${perWeek} a week`,
      reason: `You recorded ${plural(yoga, 'yoga session')} in the last 4 weeks, about ${num(yoga / 4)} a week.`,
      unit: 'sessions',
      target: perWeek,
      start: null,
      perWeek,
      weeks: CHALLENGE_TEMPLATES.yoga_weekly.weeks,
      days: [...CHALLENGE_TEMPLATES.yoga_weekly.days],
    });
  }

  // GymCraft: gym, strength or GymCraft sessions in the last 4 weeks.
  const gym = last28.filter((a) => GYM_SPORTS.includes(a.sport) || a.sessionKind === 'gym').length;
  if (gym >= SUGGEST.gymSessions && !active.has('gym_weekly')) {
    const perWeek = Math.min(6, Math.max(2, Math.round(gym / 4)));
    out.push({
      goal: 'gym_weekly',
      title: `GymCraft · ${perWeek} a week`,
      reason: `You recorded ${plural(gym, 'gym or strength session')} in the last 4 weeks, about ${num(gym / 4)} a week.`,
      unit: 'sessions',
      target: perWeek,
      start: null,
      perWeek,
      weeks: CHALLENGE_TEMPLATES.gym_weekly.weeks,
      days: [...CHALLENGE_TEMPLATES.gym_weekly.days],
    });
  }

  // Push-ups and pull-ups: the best set from GymCraft workouts is the starting point.
  for (const goal of ['pushups', 'pullups'] as const) {
    if (active.has(goal)) continue;
    const matching = f.sets.filter((s) => s.reps != null && s.reps > 0 && inLast(SUGGEST.setsWindow)(s.localDate) && matchesExercise(goal, s.exercise));
    if (!matching.length) continue;
    const best = matching.reduce((b, s) => (s.reps! > b.reps! || (s.reps === b.reps && s.localDate > b.localDate) ? s : b));
    const t = CHALLENGE_TEMPLATES[goal];
    const step = goal === 'pushups' ? 5 : 2;
    const target = best.reps! < t.defaultTarget ? t.defaultTarget : Math.ceil((best.reps! + step) / step) * step;
    const noun = goal === 'pushups' ? 'push-ups' : 'pull-ups';
    out.push({
      goal,
      title: `${target} ${noun}`,
      reason: `Your best set of ${goal === 'pushups' ? 'standard push-ups' : 'unassisted pull-ups'} in a GymCraft workout was ${best.reps}, on ${day(best.localDate)}.`,
      unit: 'reps',
      target,
      start: best.reps!,
      perWeek: null,
      weeks: t.weeks,
      days: [...t.days],
    });
  }

  // Never weight or body-fat goals, whatever the records say.
  return out.filter((s) => !isBodyGoal(s.goal));
}
