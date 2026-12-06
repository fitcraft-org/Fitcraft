import {
  addDays,
  CHALLENGE_TEMPLATES,
  daysBetween,
  INTEL_DOMAINS,
  localDateOf,
  type ActivitySource,
  type ChallengeGoal,
  type ChallengeProgress,
  type ChallengeUnit,
  type DataConfidence,
  type EnrolmentToday,
  type EvidenceRef,
  type InsightAction,
  type InsightCategory,
  type IntelDomain,
  type PersonalGoal,
  type SleepSource,
  type Sport,
} from '@fitcraft/shared';
import { amount } from '../challenges/rules';
import { LATE_WINDOW_DAYS } from '../clubs/progress.service';
import { isTimeGoal } from '../goals/goals';
import { computeStreak } from '../journey/streak';
import { computeRecords, type RecordActivity } from '../users/insights';
import { activityLabel, clock, day, duration, litres, median, num, plural, sourceLabel, span, sportLabel } from './format';

/**
 * FitCraft Intelligence rules. Each rule is a pure function over the member's
 * own records (`IntelFacts`) that returns one candidate observation or null.
 * No language model is involved: every number in the copy comes from the
 * facts, and every candidate names the records behind it.
 *
 * Copy rules: calm and neutral, never shaming, no causal claims, no
 * diagnosis, always qualified ("based on recorded sessions").
 */

// ---------------------------------------------------------------- facts

export interface FactActivity {
  id: string;
  sport: Sport;
  source: ActivitySource;
  trustLevel: string;
  startedAt: Date;
  /** Local date in the activity's own time zone. */
  localDate: string;
  movingSeconds: number;
  distanceM: number;
}

export type FactRecordActivity = RecordActivity & { source: ActivitySource; trustLevel: string };

export interface FactSleep {
  id: string;
  localDate: string;
  minutes: number;
  bedtime: string | null;
  wakeTime: string | null;
  source: SleepSource;
}

export interface FactChallenge {
  id: string;
  slug: string;
  title: string;
  organiser: string;
  startsAt: Date;
  endsAt: Date;
  joinedAt: Date;
  qualifyingDays: number;
  targetDays: number;
  qualifyingActivityIds: string[];
}

/** An active personalised challenge of the member's, with its progress. Body goals are never loaded. */
export interface FactPersonalChallenge {
  runId: string;
  title: string;
  goal: ChallengeGoal;
  unit: ChallengeUnit;
  startDate: string;
  endDate: string;
  progress: ChallengeProgress;
  /** Recorded activities that counted toward it. */
  activityIds: string[];
  /** Push-ups and pull-ups also count sets from GymCraft workouts. */
  countsGymcraft: boolean;
}

/**
 * Everything the rules read, loaded for one member. Lists for a domain the
 * member turned off are left empty by the loader, and the rules that need
 * that domain do not run either.
 */
export interface IntelFacts {
  now: Date;
  timeZone: string;
  /** The member's local date and hour at `now` (their `users.time_zone`). */
  today: string;
  localHour: number;
  domains: Record<IntelDomain, boolean>;
  /** Own activities (every visibility, not deleted) from `today - 34` on. */
  activities: FactActivity[];
  /** Every own activity with the columns personal records need. */
  recordActivities: FactRecordActivity[];
  /** Distinct local dates with an activity over the last 400 days (streaks). */
  activityDates: string[];
  /** Distinct local dates with a club check-in (member's time zone), last 400 days. */
  checkinDays: string[];
  /** Active club enrolments, as the clubs module computes them. */
  enrolments: EnrolmentToday[];
  /** Goals that are not archived, with progress. */
  goals: PersonalGoal[];
  /** Days with food entries from `today - 13`. */
  foodDays: { localDate: string; entries: number }[];
  /** Water per day from `today - 6`. */
  waterDays: { localDate: string; ml: number }[];
  waterTargetMl: number | null;
  /** Sleep logs from `today - 6`. */
  sleep: FactSleep[];
  /** Challenges the member joined that are running now. */
  challenges: FactChallenge[];
  /** The member's active personalised challenges (activity domain; never body goals). */
  personalChallenges: FactPersonalChallenge[];
}

// ---------------------------------------------------------------- candidates

export const RULE_KEYS = [
  'walk_consistency',
  'active_days',
  'club_today',
  'club_missed',
  'club_milestone',
  'goal_progress',
  'streak_open',
  'new_record',
  'food_logging_gap',
  'water_vs_target',
  'sleep_consistency',
  'challenge_progress',
  'personal_challenge',
] as const;
export type RuleKey = (typeof RULE_KEYS)[number];

export interface Candidate {
  ruleKey: RuleKey;
  category: InsightCategory;
  /** The kinds of records it read; turning any of them off withdraws it. */
  domains: IntelDomain[];
  title: string;
  observation: string;
  meaning: string | null;
  action: InsightAction;
  window: { start: string; end: string };
  confidence: DataConfidence;
  evidence: EvidenceRef[];
  why: string;
  limits: string | null;
  /** The facts the copy states. The fingerprint is the rule key plus these. */
  facts: Record<string, string | number>;
  /** 0–1: tied to an active goal, enrolment or challenge. */
  relevance: number;
  /** 0–1: there is one clear thing to do now. */
  actionability: number;
}

export interface Rule {
  key: RuleKey;
  /** Domains the rule cannot run without. */
  needs: IntelDomain[];
  run: (f: IntelFacts) => Candidate | null;
}

/** Evidence thresholds. Changing one changes when an observation is made, so each has a test at its edge. */
export const THRESHOLDS = {
  /** walk_consistency: days with a walk in the last 7 (4+ is SUFFICIENT). */
  walkDays: 3,
  walkSufficientDays: 4,
  /** active_days: each 7-day block needs at least this many active days. */
  activeDaysMin: 2,
  /** streak_open: a streak this long, nothing active today, from this local hour. */
  streakMin: 3,
  streakHour: 17,
  /** new_record: set today or in the 2 days before. */
  recordDays: 3,
  /** food_logging_gap: logged on at most this many of the last 7 days … */
  foodRecentMax: 2,
  /** … after at least this many of the 7 before. */
  foodBeforeMin: 4,
  /** water_vs_target: days with water logged in the last 7 (5+ is SUFFICIENT). */
  waterDays: 4,
  waterSufficientDays: 5,
  /** sleep_consistency: nights logged in the last 7 (6+ is SUFFICIENT). */
  sleepNights: 5,
  sleepSufficientNights: 6,
  /** club_milestone: the next milestone is at most this many days ahead. */
  milestoneWithin: 2,
  /** goal_progress: days into the period before the pace counts as SUFFICIENT. */
  goalSufficientDays: 3,
} as const;

const EVIDENCE_MAX = 20;

const newestFirst = <T extends { startedAt: Date; id: string }>(xs: readonly T[]) =>
  [...xs].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime() || (a.id < b.id ? -1 : 1));

function activityEvidence(a: FactActivity): EvidenceRef {
  return { kind: 'activity', id: a.id, label: activityLabel(a), localDate: a.localDate, source: sourceLabel(a.source, a.trustLevel) };
}

const inRange = (d: string, start: string, end: string) => d >= start && d <= end;

/** Distinct local dates in [start, end] among the items. */
const daysIn = (items: readonly { localDate: string }[], start: string, end: string) =>
  new Set(items.filter((i) => inRange(i.localDate, start, end)).map((i) => i.localDate));

// ---------------------------------------------------------------- 1. walk_consistency

const walkConsistency: Rule = {
  key: 'walk_consistency',
  needs: ['activity'],
  run(f) {
    const start = addDays(f.today, -6);
    const walks = newestFirst(f.activities.filter((a) => a.sport === 'walk' && inRange(a.localDate, start, f.today)));
    const days = new Set(walks.map((w) => w.localDate)).size;
    if (days < THRESHOLDS.walkDays) return null;
    const walkGoal = f.goals.some((g) => !g.done && (g.sport === 'walk' || g.sport == null) && !isTimeGoal(g.metric));
    return {
      ruleKey: 'walk_consistency',
      category: 'ACTIVITY',
      domains: ['activity'],
      title: 'Walking rhythm',
      observation: `You recorded walks on ${days} of the last 7 days.`,
      meaning: 'Based on recorded sessions. Want to plan next week around your schedule?',
      action: { label: 'Plan next week', type: 'OPEN_PLAN_BUILDER', targetId: null },
      window: { start, end: f.today },
      confidence: days >= THRESHOLDS.walkSufficientDays ? 'SUFFICIENT' : 'PARTIAL',
      evidence: walks.slice(0, EVIDENCE_MAX).map(activityEvidence),
      why: `From the ${plural(walks.length, 'walk')} you recorded from ${span(start, f.today)} (your time zone), counting each day with at least one walk.`,
      limits: "Walks recorded outside FitCraft, or not synced to it, aren't counted.",
      facts: { walkDays: days },
      relevance: walkGoal ? 0.6 : 0.3,
      actionability: 0.6,
    };
  },
};

// ---------------------------------------------------------------- 2. active_days

const activeDays: Rule = {
  key: 'active_days',
  needs: ['activity'],
  run(f) {
    const start = addDays(f.today, -6);
    const prevEnd = addDays(f.today, -7);
    const prevStart = addDays(f.today, -13);
    const recent = daysIn(f.activities, start, f.today).size;
    const before = daysIn(f.activities, prevStart, prevEnd).size;
    if (recent < THRESHOLDS.activeDaysMin || before < THRESHOLDS.activeDaysMin) return null;
    const acts = newestFirst(f.activities.filter((a) => inRange(a.localDate, prevStart, f.today)));
    return {
      ruleKey: 'active_days',
      category: 'ACTIVITY',
      domains: ['activity'],
      title: 'Active days',
      observation:
        recent === before
          ? `Active on ${recent} of the last 7 days, the same as the 7 days before.`
          : `Active on ${recent} of the last 7 days, compared with ${before} in the 7 days before.`,
      meaning: 'Based on recorded sessions. It shows your rhythm, not how hard you worked.',
      action: { label: 'See your activity', type: 'OPEN_ACTIVITY_TRACKER', targetId: null },
      window: { start: prevStart, end: f.today },
      confidence: recent + before >= 6 ? 'SUFFICIENT' : 'PARTIAL',
      evidence: acts.slice(0, EVIDENCE_MAX).map(activityEvidence),
      why: `Counts days with at least one recorded activity in two 7-day blocks in your time zone: ${span(prevStart, prevEnd)} and ${span(start, f.today)}.`,
      limits: "A day counts once however many sessions it had. Activities recorded outside FitCraft aren't counted.",
      facts: { recent, before },
      relevance: 0.2,
      actionability: 0.3,
    };
  },
};

// ---------------------------------------------------------------- 3–5. clubs

const activeEnrolments = (f: IntelFacts) => [...f.enrolments].filter((e) => e.state === 'active').sort((a, b) => (a.enrolmentId < b.enrolmentId ? -1 : 1));

/** The enrolment with the highest score; ties go to the lowest id, so the choice is stable. */
function pickEnrolment<T>(f: IntelFacts, score: (e: EnrolmentToday) => T | null, size: (t: T) => number) {
  let best: { e: EnrolmentToday; t: T } | null = null;
  for (const e of activeEnrolments(f)) {
    const t = score(e);
    if (t == null || size(t) <= 0) continue;
    if (!best || size(t) > size(best.t)) best = { e, t };
  }
  return best;
}

const enrolmentEvidence = (e: EnrolmentToday): EvidenceRef => ({
  kind: 'enrolment',
  id: e.enrolmentId,
  label: `${e.club.name} · day ${e.dayIndex} of ${e.durationDays}`,
  localDate: e.todayLocalDate,
  source: 'Club programme',
});

const clubToday: Rule = {
  key: 'club_today',
  needs: ['community'],
  run(f) {
    const pick = pickEnrolment(f, (e) => e.tasks.filter((t) => !t.done), (open) => open.length);
    if (!pick) return null;
    const { e, t: open } = pick;
    const count = open.length === e.tasks.length ? `${plural(open.length, 'task')} today` : `${plural(open.length, 'task')} left today`;
    return {
      ruleKey: 'club_today',
      category: 'TRANSFORMATION',
      domains: ['community'],
      title: `Today in ${e.club.name}`,
      observation: `Day ${e.dayIndex} of ${e.durationDays} in ${e.club.name}: ${count}.`,
      meaning: 'Based on your check-ins. Checking a task in takes a moment from the club page.',
      action: { label: "Open today's tasks", type: 'OPEN_CLUB_TODAY', targetId: e.enrolmentId },
      window: { start: e.todayLocalDate, end: e.todayLocalDate },
      confidence: 'SUFFICIENT',
      evidence: [enrolmentEvidence(e)],
      why: `From your ${e.club.name} enrolment, which started on ${day(e.startLocalDate)}: today (${day(e.todayLocalDate)}) is day ${e.dayIndex}. Not checked in yet: ${open.map((t) => t.title).join(', ')}.`,
      limits: "A task done but not checked in can't be counted.",
      facts: { enrolmentId: e.enrolmentId, day: e.dayIndex, open: open.length },
      relevance: 1,
      actionability: 0.9,
    };
  },
};

const clubMissed: Rule = {
  key: 'club_missed',
  needs: ['community'],
  run(f) {
    // `missedTasks` holds only tasks still inside the late window; yesterday always is.
    const pick = pickEnrolment(
      f,
      (e) => (e.dayIndex >= 2 && LATE_WINDOW_DAYS >= 1 ? e.missedTasks.filter((t) => t.dayIndex === e.dayIndex - 1 && !t.done) : null),
      (open) => open.length,
    );
    if (!pick) return null;
    const { e, t: open } = pick;
    const yesterday = addDays(e.todayLocalDate, -1);
    return {
      ruleKey: 'club_missed',
      category: 'TRANSFORMATION',
      domains: ['community'],
      title: `Still open in ${e.club.name}`,
      observation:
        open.length === 1
          ? `Yesterday's task in ${e.club.name} is still open: ${open[0]!.title}.`
          : `${open.length} of yesterday's tasks in ${e.club.name} are still open.`,
      meaning: `You can still check ${open.length === 1 ? 'it' : 'them'} in; late check-ins still count.`,
      action: { label: 'Check in', type: 'OPEN_CLUB_TODAY', targetId: e.enrolmentId },
      window: { start: yesterday, end: yesterday },
      confidence: 'SUFFICIENT',
      evidence: [enrolmentEvidence(e)],
      why: `From your ${e.club.name} enrolment: day ${e.dayIndex - 1} was ${day(yesterday)}, and these tasks from it have no check-in: ${open.map((t) => t.title).join(', ')}.`,
      limits: `Tasks can be checked in up to ${plural(LATE_WINDOW_DAYS, 'day')} late.`,
      facts: { enrolmentId: e.enrolmentId, day: e.dayIndex - 1, open: open.length },
      relevance: 1,
      actionability: 0.8,
    };
  },
};

const clubMilestone: Rule = {
  key: 'club_milestone',
  needs: ['community'],
  run(f) {
    const pick = pickEnrolment(
      f,
      (e) => {
        // The next checkpoint still to do. Day 0 is open from enrolment, so only later ones are announced ahead.
        if (e.nextMilestone == null || e.nextMilestone === 0) return null;
        const daysTo = e.nextMilestone - e.dayIndex;
        return daysTo >= 0 && daysTo <= THRESHOLDS.milestoneWithin ? { m: e.nextMilestone, daysTo } : null;
      },
      // Sooner milestones first: 0 days away scores highest.
      (x) => THRESHOLDS.milestoneWithin + 1 - x.daysTo,
    );
    if (!pick) return null;
    const { e, t } = pick;
    const date = addDays(e.startLocalDate, t.m - 1);
    const club = e.club.name;
    return {
      ruleKey: 'club_milestone',
      category: 'TRANSFORMATION',
      domains: ['community'],
      title: `Day ${t.m} checkpoint`,
      observation:
        t.daysTo === 0
          ? `Your Day ${t.m} checkpoint in ${club} opens today.`
          : t.daysTo === 1
            ? `Your Day ${t.m} checkpoint in ${club} opens tomorrow.`
            : `Your Day ${t.m} checkpoint in ${club} opens in ${plural(t.daysTo, 'day')}.`,
      meaning: 'Checkpoints follow the calendar, so it opens whatever happened on other days.',
      action: { label: 'Open club', type: 'OPEN_CLUB_TODAY', targetId: e.enrolmentId },
      window: { start: e.startLocalDate, end: date },
      confidence: 'SUFFICIENT',
      evidence: [enrolmentEvidence(e)],
      why: `From your ${club} enrolment, which started on ${day(e.startLocalDate)}: day ${t.m} falls on ${day(date)}, and today is day ${e.dayIndex}.`,
      limits: 'It marks time in the programme, not how many tasks you checked in.',
      facts: { enrolmentId: e.enrolmentId, milestone: t.m, daysTo: t.daysTo },
      relevance: 1,
      actionability: 0.5,
    };
  },
};

// ---------------------------------------------------------------- 6. goal_progress

function goalAmount(g: PersonalGoal, value: number): string {
  switch (g.metric) {
    case 'distance_km':
      return `${num(value)} km`;
    case 'sessions':
      return plural(value, 'session');
    case 'minutes':
      return `${value} minutes`;
    case 'active_days':
      return plural(value, 'active day');
    default:
      return num(value);
  }
}

function goalPeriod(g: PersonalGoal): string {
  return g.period === 'week' ? 'this week' : g.period === 'month' ? 'this month' : `by ${day(g.endsOn)}`;
}

function goalHow(g: PersonalGoal, from: string, to: string): string {
  const range = span(from, to);
  const sport = g.sport ? ` (${sportLabel(g.sport).toLowerCase()} only)` : '';
  switch (g.metric) {
    case 'distance_km':
      return `Adds up the distance of sessions you recorded from ${range}${sport}`;
    case 'sessions':
      return `Counts the sessions you recorded from ${range}${sport}`;
    case 'minutes':
      return `Adds up the moving time of sessions you recorded from ${range}${sport}`;
    default:
      return `Counts the days with a recorded session from ${range}${sport}`;
  }
}

const goalProgress: Rule = {
  key: 'goal_progress',
  needs: ['activity'],
  run(f) {
    const g = [...f.goals]
      .filter((x) => !x.done && !isTimeGoal(x.metric) && x.current != null && x.endsOn >= f.today && x.target > 0)
      .sort((a, b) => (a.endsOn < b.endsOn ? -1 : a.endsOn > b.endsOn ? 1 : a.createdAt < b.createdAt ? -1 : 1))[0];
    if (!g) return null;
    const current = g.current ?? 0;
    const daysLeft = daysBetween(f.today, g.endsOn);
    const asOf = f.today < g.endsOn ? f.today : g.endsOn;
    const elapsed = daysBetween(g.startsOn, asOf) + 1;
    const remaining = g.metric === 'distance_km' ? Math.round((g.target - current) * 10) / 10 : Math.ceil(g.target - current);
    const counts = g.sport ? `every recorded ${sportLabel(g.sport).toLowerCase()} counts toward it` : 'every recorded session counts toward it';
    const sessions = newestFirst(
      f.activities.filter((a) => inRange(a.localDate, g.startsOn, asOf) && (!g.sport || a.sport === g.sport)),
    );
    return {
      ruleKey: 'goal_progress',
      category: 'GOAL',
      domains: ['activity'],
      title: 'Your goal',
      observation: `${g.metric === 'distance_km' ? num(current) : Math.round(current)} of ${goalAmount(g, g.target)} ${goalPeriod(g)}, ${daysLeft <= 0 ? 'and today is the last day' : `${plural(daysLeft, 'day')} left`}.`,
      meaning:
        g.onTrack && g.projectedOn
          ? `Based on recorded sessions. If the pace so far holds, you'd reach it around ${day(g.projectedOn)}.`
          : `Based on recorded sessions. ${goalAmount(g, remaining)} to go, and ${counts}.`,
      action: { label: 'Open goals', type: 'OPEN_GOALS', targetId: g.id },
      window: { start: g.startsOn, end: g.endsOn },
      confidence: elapsed >= THRESHOLDS.goalSufficientDays ? 'SUFFICIENT' : 'PARTIAL',
      evidence: [
        { kind: 'goal', id: g.id, label: `${goalAmount(g, g.target)} ${goalPeriod(g)}`, localDate: null, source: 'Set by you' },
        ...sessions.slice(0, EVIDENCE_MAX - 1).map(activityEvidence),
      ],
      why: `${goalHow(g, g.startsOn, asOf)}, toward your goal of ${goalAmount(g, g.target)} ${goalPeriod(g)}.`,
      limits: 'Only sessions recorded in FitCraft count toward goals.',
      facts: { goalId: g.id, start: g.startsOn, current, target: g.target },
      relevance: 1,
      actionability: 0.7,
    };
  },
};

// ---------------------------------------------------------------- 7. streak_open

/** First day of the current run, using the streak's rule (one missed day in a row is forgiven). */
function runStart(days: ReadonlySet<string>, today: string): string | null {
  const sorted = [...days].filter((d) => d <= today).sort();
  let start: string | null = null;
  let prev: string | null = null;
  for (const d of sorted) {
    if (!prev || daysBetween(prev, d) > 2) start = d;
    prev = d;
  }
  return start;
}

const streakOpen: Rule = {
  key: 'streak_open',
  needs: ['activity'],
  run(f) {
    if (f.localHour < THRESHOLDS.streakHour) return null;
    const useCheckins = f.domains.community && f.checkinDays.length > 0;
    const days = new Set([...f.activityDates, ...(useCheckins ? f.checkinDays : [])]);
    if (days.has(f.today)) return null;
    const streak = computeStreak(days, f.today);
    if (streak.current < THRESHOLDS.streakMin) return null;
    const start = runStart(days, f.today) ?? f.today;
    const last = [...days].filter((d) => d <= f.today).sort().pop() ?? f.today;
    const checkinsInRun = useCheckins && f.checkinDays.some((d) => inRange(d, start, f.today));
    const acts = newestFirst(f.activities.filter((a) => inRange(a.localDate, start, f.today)));
    return {
      ruleKey: 'streak_open',
      category: 'ACTIVITY',
      domains: checkinsInRun ? ['activity', 'community'] : ['activity'],
      title: 'Your streak',
      observation: `Your ${streak.current}-day streak is still open today.`,
      meaning:
        streak.graceDaysLeft > 0
          ? "Any recorded session today keeps it going, and one rest day won't end it."
          : 'Any recorded session today keeps it going.',
      action: { label: 'Start a session', type: 'START_RECORDING', targetId: null },
      window: { start, end: f.today },
      confidence: 'SUFFICIENT',
      evidence: acts.slice(0, EVIDENCE_MAX).map(activityEvidence),
      why: `Counts days with a recorded activity${checkinsInRun ? ' or club check-in' : ''} in your time zone, from ${span(start, last)}. A single missed day doesn't break a streak.`,
      limits: "Sessions recorded outside FitCraft aren't counted.",
      facts: { streak: streak.current, today: f.today },
      relevance: 0.5,
      actionability: 0.9,
    };
  },
};

// ---------------------------------------------------------------- 8. new_record

const EFFORT_LABEL: Record<string, string> = { run_1k: '1 km', run_5k: '5 km', run_10k: '10 km', run_half: 'half marathon' };

const gain = (seconds: number) => (seconds < 60 ? `${Math.round(seconds)} s` : clock(seconds));

function recordCopy(key: string, value: number, previous: number): { observation: string; label: string } {
  const effort = EFFORT_LABEL[key];
  if (effort) {
    return {
      observation: `New ${effort} best: ${clock(value)}, ${gain(previous - value)} faster than your previous best.`,
      label: `${effort} best · ${clock(value)}`,
    };
  }
  if (key === 'biggest_climb') {
    return { observation: `Your biggest climb so far: ${Math.round(value)} m, up from ${Math.round(previous)} m.`, label: `Climb · ${Math.round(value)} m` };
  }
  const what = key === 'longest_ride' ? 'ride' : 'run';
  return {
    observation: `Your longest ${what} so far: ${num(value / 1000)} km, up from ${num(previous / 1000)} km.`,
    label: `Longest ${what} · ${num(value / 1000)} km`,
  };
}

const newRecord: Rule = {
  key: 'new_record',
  needs: ['activity'],
  run(f) {
    const recent = computeRecords(f.recordActivities).filter((r) => {
      const age = daysBetween(r.localDate, f.today);
      return r.previous != null && age >= 0 && age < THRESHOLDS.recordDays;
    });
    // Newest first; for the same day the fixed record order decides.
    const r = recent.reduce<(typeof recent)[number] | null>((best, x) => (!best || x.localDate > best.localDate ? x : best), null);
    if (!r || r.previous == null) return null;
    const a = f.recordActivities.find((x) => x.id === r.activityId);
    const copy = recordCopy(r.key, r.value, r.previous);
    const effort = EFFORT_LABEL[r.key] != null;
    return {
      ruleKey: 'new_record',
      category: 'ACTIVITY',
      domains: ['activity'],
      title: 'New personal best',
      observation: copy.observation,
      meaning: 'Based on your recorded sessions; it is now the best your records compare against.',
      action: { label: 'See your records', type: 'OPEN_RECORDS', targetId: r.activityId },
      window: { start: r.localDate, end: r.localDate },
      confidence: 'SUFFICIENT',
      evidence: [{ kind: 'record', id: r.activityId, label: copy.label, localDate: r.localDate, source: a ? sourceLabel(a.source, a.trustLevel) : null }],
      why: `Compares the session you recorded on ${day(r.localDate)} with all your earlier recorded sessions.`,
      limits: effort ? 'Best efforts come from GPS or device data, so a weak signal can affect them.' : "Sessions recorded outside FitCraft aren't compared.",
      facts: { key: r.key, activityId: r.activityId },
      relevance: 0.4,
      actionability: 0.4,
    };
  },
};

// ---------------------------------------------------------------- 9. food_logging_gap

const foodLoggingGap: Rule = {
  key: 'food_logging_gap',
  needs: ['nutrition'],
  run(f) {
    const start = addDays(f.today, -6);
    const prevEnd = addDays(f.today, -7);
    const prevStart = addDays(f.today, -13);
    const logged = f.foodDays.filter((d) => d.entries > 0);
    const recent = daysIn(logged, start, f.today).size;
    const before = daysIn(logged, prevStart, prevEnd).size;
    if (recent > THRESHOLDS.foodRecentMax || before < THRESHOLDS.foodBeforeMin) return null;
    return {
      ruleKey: 'food_logging_gap',
      category: 'NUTRITION',
      domains: ['nutrition'],
      title: 'Food log',
      observation: `Food logged on ${recent} of the last 7 days.`,
      meaning: `The 7 days before, it was ${before} of 7. Totals are only as complete as the log.`,
      action: { label: 'Log a meal', type: 'LOG_FOOD', targetId: null },
      window: { start: prevStart, end: f.today },
      confidence: 'SUFFICIENT',
      evidence: logged
        .filter((d) => inRange(d.localDate, prevStart, f.today))
        .sort((a, b) => (a.localDate < b.localDate ? 1 : -1))
        .map((d) => ({ kind: 'food_day' as const, id: d.localDate, label: plural(d.entries, 'entry', 'entries'), localDate: d.localDate, source: 'Your food log' })),
      why: `Counts days with at least one food entry in two 7-day blocks in your time zone: ${span(prevStart, prevEnd)} and ${span(start, f.today)}.`,
      limits: 'It counts days with a log, not what or how much you ate.',
      facts: { recent, before },
      relevance: 0.2,
      actionability: 0.7,
    };
  },
};

// ---------------------------------------------------------------- 10. water_vs_target

const waterVsTarget: Rule = {
  key: 'water_vs_target',
  needs: ['sleep_water'],
  run(f) {
    const target = f.waterTargetMl;
    if (target == null || !(target > 0)) return null;
    const start = addDays(f.today, -6);
    const days = f.waterDays.filter((d) => d.ml > 0 && inRange(d.localDate, start, f.today)).sort((a, b) => (a.localDate < b.localDate ? 1 : -1));
    if (days.length < THRESHOLDS.waterDays) return null;
    const avg = days.reduce((s, d) => s + d.ml, 0) / days.length;
    return {
      ruleKey: 'water_vs_target',
      category: 'NUTRITION',
      domains: ['sleep_water'],
      title: 'Water',
      observation: `Water averaged ${litres(avg)} on the ${days.length} days you logged it, against a ${litres(target)} target.`,
      meaning: 'Based on what you logged; days without a log are left out, not counted as zero.',
      action: { label: 'Log water', type: 'LOG_WATER', targetId: null },
      window: { start, end: f.today },
      confidence: days.length >= THRESHOLDS.waterSufficientDays ? 'SUFFICIENT' : 'PARTIAL',
      evidence: days.map((d) => ({ kind: 'water_day' as const, id: d.localDate, label: litres(d.ml), localDate: d.localDate, source: 'Logged by you' })),
      why: `Averages the water you logged on each of ${plural(days.length, 'day')} from ${span(start, f.today)}, compared with your daily target.`,
      limits: "Drinks you didn't log aren't included.",
      facts: { days: days.length, avgL: num(avg / 1000), targetL: num(target / 1000) },
      relevance: 0.3,
      actionability: 0.6,
    };
  },
};

// ---------------------------------------------------------------- 11. sleep_consistency

/** One log per night: a manual entry wins over an import of the same night. */
export function nightsOf(sleep: readonly FactSleep[]): FactSleep[] {
  const by = new Map<string, FactSleep>();
  for (const s of [...sleep].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    const cur = by.get(s.localDate);
    if (!cur || (cur.source !== 'manual' && s.source === 'manual')) by.set(s.localDate, s);
  }
  return [...by.values()].sort((a, b) => (a.localDate < b.localDate ? 1 : -1));
}

const sleepConsistency: Rule = {
  key: 'sleep_consistency',
  needs: ['sleep_water'],
  run(f) {
    const start = addDays(f.today, -6);
    const nights = nightsOf(f.sleep.filter((s) => inRange(s.localDate, start, f.today)));
    if (nights.length < THRESHOLDS.sleepNights) return null;
    const mins = nights.map((n) => n.minutes);
    const typical = median(mins);
    const lo = Math.min(...mins);
    const hi = Math.max(...mins);
    return {
      ruleKey: 'sleep_consistency',
      category: 'SLEEP',
      domains: ['sleep_water'],
      title: 'Sleep pattern',
      observation: `You logged ${nights.length} of the last 7 nights: typically ${duration(typical)}, from ${duration(lo)} to ${duration(hi)}.`,
      meaning: "One week of logs can't tell us about your health; it only shows your pattern.",
      action: { label: 'Log last night', type: 'LOG_SLEEP', targetId: null },
      window: { start, end: f.today },
      confidence: nights.length >= THRESHOLDS.sleepSufficientNights ? 'SUFFICIENT' : 'PARTIAL',
      evidence: nights.map((n) => ({
        kind: 'sleep' as const,
        id: n.id,
        label: n.bedtime && n.wakeTime ? `${duration(n.minutes)} · ${n.bedtime} to ${n.wakeTime}` : duration(n.minutes),
        localDate: n.localDate,
        source: n.source === 'health_connect' ? 'Health Connect' : 'Logged by you',
      })),
      why: `From the ${plural(nights.length, 'night')} of sleep you logged from ${span(start, f.today)}, each dated by the morning you woke up. "Typically" is the middle value.`,
      limits: "Logged times are estimates, and nights you didn't log are left out.",
      facts: { nights: nights.length, typical, lo, hi },
      relevance: 0.2,
      actionability: 0.4,
    };
  },
};

// ---------------------------------------------------------------- 12. challenge_progress

const challengeProgress: Rule = {
  key: 'challenge_progress',
  needs: ['community', 'activity'],
  run(f) {
    const c = [...f.challenges]
      .filter((x) => x.startsAt <= f.now && f.now <= x.endsAt)
      .sort((a, b) => a.endsAt.getTime() - b.endsAt.getTime() || (a.id < b.id ? -1 : 1))[0];
    if (!c) return null;
    const endDay = localDateOf(c.endsAt, f.timeZone);
    const joinDay = localDateOf(c.joinedAt > c.startsAt ? c.joinedAt : c.startsAt, f.timeZone);
    const daysLeft = daysBetween(f.today, endDay);
    const ids = new Set(c.qualifyingActivityIds);
    const acts = newestFirst(f.activities.filter((a) => ids.has(a.id)));
    return {
      ruleKey: 'challenge_progress',
      category: 'COMMUNITY',
      domains: ['community', 'activity'],
      title: 'Challenge progress',
      observation: `${c.title}: ${c.qualifyingDays} of ${plural(c.targetDays, 'qualifying day')}, ${daysLeft <= 0 ? 'and it ends today' : `${plural(daysLeft, 'day')} left`}.`,
      meaning: 'Only days that meet the challenge rules count, once per day.',
      action: { label: 'Open challenge', type: 'OPEN_CHALLENGE', targetId: c.slug },
      window: { start: joinDay, end: endDay },
      confidence: 'SUFFICIENT',
      evidence: [
        { kind: 'challenge', id: c.id, label: c.title, localDate: null, source: c.organiser },
        ...acts.slice(0, EVIDENCE_MAX - 1).map(activityEvidence),
      ],
      why: `Counts the days since you joined on ${day(joinDay)} with a session that meets the rules of ${c.title}, until it ends on ${day(endDay)}.`,
      limits: "Sessions that don't meet the rules (sport, source or minimum minutes) aren't counted.",
      facts: { challengeId: c.id, days: c.qualifyingDays },
      relevance: 0.7,
      actionability: 0.6,
    };
  },
};

// ---------------------------------------------------------------- 13. personal_challenge

interface PersonalCopy {
  observation: string;
  meaning: string;
  limits: string;
  facts: Record<string, string | number>;
}

const SESSION_LIMITS = "Sessions recorded outside FitCraft aren't counted unless you log them.";

/** The copy for one run, or null while it has nothing recorded or logged yet. */
function personalCopy(c: FactPersonalChallenge): PersonalCopy | null {
  const p = c.progress;
  switch (p.rule) {
    case 'best_set':
      if (p.best == null) return null;
      return {
        observation: c.unit === 'reps' ? `${c.title}: best set ${num(p.best)} of ${num(p.target)}.` : `${c.title}: best ${amount(p.best, c.unit)} of ${amount(p.target, c.unit)}.`,
        meaning: c.countsGymcraft
          ? "Based on the sets you logged and your GymCraft workouts. Separate sets don't add together."
          : "Based on the sets you logged. Separate sets don't add together.",
        limits: 'Each set counts on its own; sets are never added together.',
        facts: { best: p.best, target: p.target },
      };
    case 'reach_down':
      if (p.latest == null) return null;
      return {
        observation: `${c.title}: latest check-in ${amount(p.latest, c.unit)}, aiming for ${amount(p.target, c.unit)}.`,
        meaning: 'Based on your check-ins; the latest one counts.',
        limits: 'Only the check-ins you add count.',
        facts: { latest: p.latest, target: p.target },
      };
    case 'weekly_sessions':
      if (p.share <= 0) return null;
      return {
        observation: `${c.title}: ${p.thisWeek} of ${plural(p.perWeek, 'session')} this week, week ${p.week} of ${p.weeks}.`,
        meaning: 'Based on recorded sessions and the ones you logged. Each week needs its own sessions.',
        limits: SESSION_LIMITS,
        facts: { week: p.week, thisWeek: p.thisWeek, weeksMet: p.weeksMet },
      };
    case 'total_sessions':
      if (p.done <= 0) return null;
      return {
        observation: `${c.title}: ${p.done} of ${plural(p.target, 'session')} done.`,
        meaning: 'Based on recorded sessions and the ones you logged; each counts once.',
        limits: SESSION_LIMITS,
        facts: { done: p.done, target: p.target },
      };
    case 'daily_target':
      if (p.daysRequiredSoFar <= 0 || (p.daysMet <= 0 && p.todayValue == null)) return null;
      return {
        observation: `${c.title}: goal met on ${p.daysMet} of ${plural(p.daysRequiredSoFar, 'required day')} so far.`,
        meaning:
          c.unit === 'steps'
            ? 'Based on the step counts from your phone. Each required day counts once.'
            : 'Based on recorded walks and hikes. Each required day counts once.',
        limits: "Days follow your time zone. A day with no recorded walk or step count doesn't count.",
        facts: { daysMet: p.daysMet, soFar: p.daysRequiredSoFar },
      };
  }
}

const personalChallenge: Rule = {
  key: 'personal_challenge',
  needs: ['activity'],
  run(f) {
    const pick = [...f.personalChallenges]
      // Body goals are never loaded; this keeps them out even if they were.
      .filter((x) => !CHALLENGE_TEMPLATES[x.goal].bodyData && x.startDate <= f.today && f.today <= x.endDate)
      .sort((a, b) => (a.endDate < b.endDate ? -1 : a.endDate > b.endDate ? 1 : a.runId < b.runId ? -1 : 1))
      .map((x) => ({ x, copy: personalCopy(x) }))
      .find((y) => y.copy != null);
    if (!pick?.copy) return null;
    const { x, copy } = pick;
    const ids = new Set(x.activityIds);
    const acts = newestFirst(f.activities.filter((a) => ids.has(a.id)));
    return {
      ruleKey: 'personal_challenge',
      category: 'GOAL',
      domains: ['activity'],
      title: 'Your challenge',
      observation: copy.observation,
      meaning: copy.meaning,
      action: { label: 'Open challenge', type: 'OPEN_CHALLENGE', targetId: x.runId },
      window: { start: x.startDate, end: f.today },
      confidence: 'SUFFICIENT',
      evidence: [
        { kind: 'challenge', id: x.runId, label: x.title, localDate: null, source: 'Your challenge' },
        ...acts.slice(0, EVIDENCE_MAX - 1).map(activityEvidence),
      ],
      why: `From what you logged and recorded since ${x.title} started on ${day(x.startDate)}, in your time zone. It ends on ${day(x.endDate)}.`,
      limits: copy.limits,
      facts: { runId: x.runId, ...copy.facts },
      relevance: 0.8,
      actionability: 0.6,
    };
  },
};

// ---------------------------------------------------------------- running them

export const RULES: readonly Rule[] = [
  walkConsistency,
  activeDays,
  clubToday,
  clubMissed,
  clubMilestone,
  goalProgress,
  streakOpen,
  newRecord,
  foodLoggingGap,
  waterVsTarget,
  sleepConsistency,
  challengeProgress,
  personalChallenge,
];

/** Every domain on (the default for new members). */
export const ALL_DOMAINS_ON = Object.fromEntries(INTEL_DOMAINS.map((d) => [d, true])) as Record<IntelDomain, boolean>;

/**
 * Runs the rules whose domains are all on. LIMITED candidates are dropped
 * here: they are never shown.
 */
export function runRules(f: IntelFacts, rules: readonly Rule[] = RULES): Candidate[] {
  const out: Candidate[] = [];
  for (const rule of rules) {
    if (!rule.needs.every((d) => f.domains[d])) continue;
    let c: Candidate | null;
    try {
      c = rule.run(f);
    } catch {
      // One rule meeting malformed data must not take the whole Pulse down; it simply makes no observation.
      c = null;
    }
    if (c && c.confidence !== 'LIMITED' && c.domains.every((d) => f.domains[d])) out.push(c);
  }
  return out;
}

/** Rule key plus the facts it states, in a stable order. */
export function fingerprintOf(c: Pick<Candidate, 'ruleKey' | 'facts'>): string {
  const facts = Object.keys(c.facts)
    .sort()
    .map((k) => `${k}=${c.facts[k]}`)
    .join('|');
  return `${c.ruleKey}|${facts}`;
}
