import {
  addDays,
  CHECKPOINT_DAYS,
  CHECKPOINT_GRACE_DAYS_AFTER_END,
  CHECKPOINT_TITLES,
  COHORT_LATE_JOIN_DAYS,
  daysBetween,
  PLAN_FACTOR,
  SESSION_JOIN_EARLY_MINUTES,
  type CheckpointAnswers,
  type CheckpointDay,
  type CheckpointMeasures,
  type CheckpointState,
  type CheckpointStatus,
  type CheckpointSummary,
  type CircleMyStatus,
  type ClubAccess,
  type ClubKind,
  type CohortSummary,
  type ComparisonRow,
  type PlanAdjustment,
  type SessionAccess,
  type SessionState,
} from '@fitcraft/shared';
import { z } from 'zod';
import type { ProgramPhase } from '../../db/schema';
import { day as dayLabel, listWords, plural } from '../intelligence/format';

/**
 * FitCraft Clubs: the fixed rules behind checkpoints, plans, cohorts, sessions
 * and the ready-to-show lines. Pure functions over a member's own records and
 * dates, so every number the app shows can be traced and tested. Every date is
 * the member's local date (their enrolment's time zone, else their account's).
 */

// ---------------------------------------------------------------- clubs

/** How each kind of club is joined: community clubs are free, expert-led ones premium, 40-day clubs both. */
export const ACCESS_OF: Record<ClubKind, ClubAccess> = { community: 'free', expert: 'premium', transformation: 'free_premium' };

/** `clubs.access_tier`, which older app builds read. Expert-led and 40-day programs are premium. */
export const accessTierOf = (kind: ClubKind): 'free' | 'paid' => (kind === 'community' ? 'free' : 'paid');

/** Static routes under /clubs. */
export const RESERVED_SLUGS: readonly string[] = ['home', 'discover'];

/** What 40-day members track when the club does not say. */
export const DEFAULT_TRACKS = ['Daily steps', 'Active minutes', 'How you feel'];

/** "Bengaluru Morning Walkers" → "bengaluru-morning-walkers"; reserved words get "-club". */
export function slugBase(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  const slug = base || 'club';
  return RESERVED_SLUGS.includes(slug) ? `${slug}-club` : slug;
}

const EXPERT_TITLES: Record<string, string> = {
  strength_coach: 'Strength coach',
  yoga_teacher: 'Yoga teacher',
  yoga_instructor: 'Yoga teacher',
  fitness_coach: 'Fitness coach',
  fitness_trainer: 'Fitness coach',
  running_coach: 'Running coach',
  dietician: 'Dietitian',
  dietitian: 'Dietitian',
  nutritionist: 'Nutritionist',
  physiotherapist: 'Physiotherapist',
};

/** "Strength coach" from the expert's discipline. */
export function expertTitleOf(discipline: string | null | undefined): string {
  if (!discipline) return 'Expert';
  const known = EXPERT_TITLES[discipline];
  if (known) return known;
  const words = discipline.replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'Expert';
}

// ---------------------------------------------------------------- checkpoints

/** A checkpoint day in a path: 0, 10, 20 or 40. */
export const checkpointDayParam = z.enum(['0', '10', '20', '40']).transform((d) => Number(d) as CheckpointDay);

/** Program days a checkpoint is open on: until the next one opens; Day 40 until 7 days after the end. */
export function checkpointWindow(day: CheckpointDay, durationDays: number): { opens: number; closes: number } {
  const next = CHECKPOINT_DAYS[CHECKPOINT_DAYS.indexOf(day) + 1];
  return { opens: day, closes: next != null ? next - 1 : Math.max(day, durationDays + CHECKPOINT_GRACE_DAYS_AFTER_END) };
}

/**
 * `rawDay` is the calendar day of the program (0 before a cohort starts; it
 * keeps counting after the end). A submitted checkpoint is `done`, even while
 * its window is still open.
 */
export function checkpointStatus(day: CheckpointDay, rawDay: number, durationDays: number, submitted: boolean): CheckpointStatus {
  if (submitted) return 'done';
  const w = checkpointWindow(day, durationDays);
  if (rawDay < w.opens) return 'upcoming';
  return rawDay <= w.closes ? 'open' : 'missed';
}

/** Answers can be saved (or changed) while the window is open. */
export function checkpointEditable(day: CheckpointDay, rawDay: number, durationDays: number): boolean {
  const w = checkpointWindow(day, durationDays);
  return rawDay >= w.opens && rawDay <= w.closes;
}

/** Local date a checkpoint opens. Day 0 opens from enrolment, also before a cohort starts. */
export function checkpointOpensOn(day: CheckpointDay, startLocalDate: string, enrolledOn: string): string {
  if (day === 0) return enrolledOn < startLocalDate ? enrolledOn : startLocalDate;
  return addDays(startLocalDate, day - 1);
}

export interface CheckpointRowFact {
  day: CheckpointDay;
  submittedAt: Date;
  hasNote: boolean;
}

export function checkpointStates(f: {
  startLocalDate: string;
  enrolledOn: string;
  rawDay: number;
  durationDays: number;
  rows: readonly CheckpointRowFact[];
}): CheckpointState[] {
  return CHECKPOINT_DAYS.map((day) => {
    const row = f.rows.find((r) => r.day === day);
    const w = checkpointWindow(day, f.durationDays);
    return {
      day,
      title: CHECKPOINT_TITLES[day],
      state: checkpointStatus(day, f.rawDay, f.durationDays, !!row),
      opensOnDay: w.opens,
      closesOnDay: w.closes,
      opensOn: checkpointOpensOn(day, f.startLocalDate, f.enrolledOn),
      submittedAt: row ? row.submittedAt.toISOString() : null,
      hasNote: row?.hasNote ?? false,
    };
  });
}

/** The next checkpoint day still to do (open or upcoming); null when none is left. */
export function nextCheckpointDay(states: readonly Pick<CheckpointState, 'day' | 'state'>[]): CheckpointDay | null {
  return states.find((s) => s.state === 'open' || s.state === 'upcoming')?.day ?? null;
}

export const CHECKPOINT_PURPOSE: Record<CheckpointDay, string> = {
  0: 'Record where you start, so Day 40 has an honest comparison.',
  10: 'Look back at your first ten days and how you feel.',
  20: 'Halfway: keep the plan, go lighter or go harder for the second half.',
  40: 'Measure again and compare with your Day 0 baseline.',
};

/** What each checkpoint involves, for the program page. */
export const CHECKPOINT_BODY: Record<CheckpointDay, string> = {
  0: 'Active minutes, steps, energy and sleep, with weight kept private. Prefilled from your own records where FitCraft has them.',
  10: 'See how many days you checked in and rate your energy.',
  20: 'See your check-in rate and choose to keep the plan, go lighter or go harder. Task minutes after day 20 follow your choice.',
  40: 'Measure again and see Day 0 next to Day 40. Finishing adds a badge to My Wins.',
};

// ---------------------------------------------------------------- plan

/** Lighter and harder change the task minutes after this day. */
export const PLAN_FROM_DAY = 20;

/** A task's minutes under the Day 20 choice: rounded to the nearest 5, never below 5. */
export function taskMinutes(taskDay: number, minutes: number | null, plan: PlanAdjustment): number | null {
  if (minutes == null || plan === 'keep' || taskDay <= PLAN_FROM_DAY) return minutes;
  return Math.max(5, Math.round((minutes * PLAN_FACTOR[plan]) / 5) * 5);
}

/**
 * The Day 20 suggestion: lighter under a 50% check-in rate, harder only from
 * 85% with the latest energy at 4 or more, otherwise keep.
 */
export function planSuggestion(f: { daysCheckedIn: number; daysSoFar: number; latestEnergy: number | null }): { plan: PlanAdjustment; reason: string } {
  const so = `You checked in on ${f.daysCheckedIn} of ${plural(f.daysSoFar, 'day')} so far`;
  const rate = f.daysSoFar > 0 ? f.daysCheckedIn / f.daysSoFar : 0;
  if (rate < 0.5) return { plan: 'lighter', reason: `${so}. A lighter plan for the second half makes it easier to keep going.` };
  if (rate >= 0.85 && f.latestEnergy != null && f.latestEnergy >= 4) {
    return { plan: 'harder', reason: `${so} and rated your energy ${f.latestEnergy} of 5 at your last checkpoint, so you could take on a little more.` };
  }
  if (rate >= 0.85) {
    return {
      plan: 'keep',
      reason:
        f.latestEnergy == null
          ? `${so}. Without an energy rating to go on, keeping the plan steady is the safer choice.`
          : `${so}, with your energy at ${f.latestEnergy} of 5. Keeping the plan steady is the safer choice.`,
    };
  }
  return { plan: 'keep', reason: `${so}. That is a steady pace, so keeping the plan as it is fits.` };
}

// ---------------------------------------------------------------- summaries and measures

const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function summarize(f: {
  daysCheckedIn: number;
  daysSoFar: number;
  tasksDone: number;
  tasksAvailable: number;
  /** Moving minutes from the member's own activities since the start; null when there were none. */
  movingMinutes: number | null;
  /** Step counts the member's phone sent, one per day. */
  stepDays: readonly number[];
}): CheckpointSummary {
  return {
    daysCheckedIn: f.daysCheckedIn,
    daysSoFar: f.daysSoFar,
    tasksDone: f.tasksDone,
    tasksAvailable: f.tasksAvailable,
    activeMinutesPerDay: f.movingMinutes != null && f.daysSoFar > 0 ? Math.round(f.movingMinutes / f.daysSoFar) : null,
    stepsPerDay: f.stepDays.length ? Math.round(mean(f.stepDays)) : null,
    headline: `Checked in ${f.daysCheckedIn} of ${plural(f.daysSoFar, 'day')}`,
  };
}

/** Day 0 and 40 prefill: the last 14 days of the member's own records. */
export const SUGGEST_WINDOW_DAYS = 14;

export function suggestMeasures(f: {
  /** Moving minutes over the window; null when there were no activities. */
  movingMinutes: number | null;
  stepDays: readonly number[];
  /** One value per night. */
  sleepMinutes: readonly number[];
  latestWeightKg: number | null;
}): CheckpointMeasures {
  const weight = f.latestWeightKg;
  return {
    activeMinutes: f.movingMinutes != null ? clamp(Math.round(f.movingMinutes / SUGGEST_WINDOW_DAYS), 0, 600) : null,
    steps: f.stepDays.length ? clamp(Math.round(mean(f.stepDays)), 0, 100_000) : null,
    energy: null,
    sleepHours: f.sleepMinutes.length ? clamp(Math.round((mean(f.sleepMinutes) / 60) * 10) / 10, 0, 16) : null,
    weightKg: weight != null && weight >= 25 && weight <= 350 ? Math.round(weight * 10) / 10 : null,
  };
}

type Measured = Extract<CheckpointAnswers, { day: 0 | 40 }>;

const COMPARED: { key: ComparisonRow['key']; label: string; unit: string }[] = [
  { key: 'activeMinutes', label: 'Active minutes', unit: 'min/day' },
  { key: 'steps', label: 'Steps', unit: 'steps/day' },
  { key: 'energy', label: 'Energy', unit: 'of 5' },
  { key: 'sleepHours', label: 'Sleep', unit: 'h' },
  { key: 'weightKg', label: 'Weight', unit: 'kg' },
];

export const isMeasured = (a: CheckpointAnswers | null | undefined): a is Measured => !!a && (a.day === 0 || a.day === 40);

/** Day 0 next to Day 40. Weight only where the viewer may see it. */
export function comparisonRows(day0: Measured | null, day40: Measured | null, showWeight: { day0: boolean; day40: boolean }): ComparisonRow[] {
  const value = (a: Measured | null, key: ComparisonRow['key'], show: boolean): number | null => {
    if (!a || (key === 'weightKg' && !show)) return null;
    return a[key] ?? null;
  };
  return COMPARED.map((c) => ({ ...c, day0: value(day0, c.key, showWeight.day0), day40: value(day40, c.key, showWeight.day40) }));
}

// ---------------------------------------------------------------- cohorts

export function cohortView(c: { id: string; label: string; startsOn: string; capacity: number | null }, enrolled: number, today: string): CohortSummary {
  const enrolBy = addDays(c.startsOn, COHORT_LATE_JOIN_DAYS);
  return {
    id: c.id,
    label: c.label,
    startsOn: c.startsOn,
    enrolBy,
    startsInDays: daysBetween(today, c.startsOn),
    enrolled,
    seatsLeft: c.capacity == null ? null : Math.max(0, c.capacity - enrolled),
    state: today > enrolBy ? 'closed' : today >= c.startsOn ? 'started' : 'open',
  };
}

export const takesEnrolments = (c: CohortSummary) => c.state !== 'closed' && (c.seatsLeft == null || c.seatsLeft > 0);

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "December cohort"; "December 14 cohort" when the month is already taken. */
export function cohortLabel(startsOn: string, taken: readonly string[] = []): string {
  const month = MONTH_NAMES[Number(startsOn.slice(5, 7)) - 1] ?? 'New';
  const label = `${month} cohort`;
  return taken.includes(label) ? `${month} ${Number(startsOn.slice(8, 10))} cohort` : label;
}

// ---------------------------------------------------------------- program days

/** Days to jump to (demo, sample clubs): the next of these above today's day. */
export const JUMP_DAYS = [1, 10, 20, 40] as const;
export const jumpTarget = (rawDay: number): number | null => JUMP_DAYS.find((d) => d > rawDay) ?? null;

const FORTY_DAY_PHASES: ProgramPhase[] = [
  { from: 1, to: 10, title: 'Build the habit', body: 'Short daily movement and one small habit. Showing up matters more than effort.' },
  { from: 11, to: 20, title: 'Find your rhythm', body: 'A little more time each day, at a time that suits you. Day 20 is your chance to adjust the plan.' },
  { from: 21, to: 30, title: 'Make progress', body: 'Your Day 20 choice sets the minutes: keep the plan, go lighter or go harder.' },
  { from: 31, to: 40, title: 'Make it last', body: 'Turn the routine into something you keep after Day 40, then compare with your baseline.' },
];

/** The program page's phases when the program does not define its own. */
export function defaultPhases(durationDays: number): ProgramPhase[] {
  if (durationDays === 40) return FORTY_DAY_PHASES;
  const n = Math.max(1, Math.min(4, durationDays));
  const size = Math.ceil(durationDays / n);
  const out: ProgramPhase[] = [];
  for (let i = 0, from = 1; from <= durationDays; i++, from += size) {
    const p = FORTY_DAY_PHASES[Math.min(i, FORTY_DAY_PHASES.length - 1)]!;
    out.push({ from, to: Math.min(durationDays, from + size - 1), title: p.title, body: p.body });
  }
  return out;
}

// ---------------------------------------------------------------- finishing

export const finisherTitle = (kind: ClubKind, clubName: string) => (kind === 'transformation' ? '40-Day Transformation Finisher' : `${clubName} Finisher`);
export const finisherResult = (daysCheckedIn: number, durationDays: number) => `Checked in ${daysCheckedIn} of ${plural(durationDays, 'day')}`;

// ---------------------------------------------------------------- sessions

/** A session can be scheduled at most this far ahead. */
export const SESSION_MAX_DAYS_AHEAD = 90;

export function sessionState(s: { startsAt: Date; durationMin: number; cancelledAt: Date | null }, now: Date): SessionState {
  if (s.cancelledAt) return 'cancelled';
  const start = s.startsAt.getTime();
  const t = now.getTime();
  if (t < start - SESSION_JOIN_EARLY_MINUTES * 60_000) return 'upcoming';
  if (t < start) return 'open';
  if (t < start + s.durationMin * 60_000) return 'live';
  return 'ended';
}

/** Who may join: everyone; club members (or enrolled); premium members. The session's expert always may. */
export function sessionEligibility(access: SessionAccess, v: { isExpert: boolean; member: boolean; premium: boolean }): { eligible: boolean; reason: string | null } {
  if (v.isExpert || access === 'everyone') return { eligible: true, reason: null };
  if (access === 'members') return v.member ? { eligible: true, reason: null } : { eligible: false, reason: 'Join the club to take part' };
  return v.premium ? { eligible: true, reason: null } : { eligible: false, reason: 'Premium members only' };
}

/** The meeting link, only for eligible members while the session is open or live. */
export const joinUrlFor = (state: SessionState, eligible: boolean, url: string): string | null => (eligible && (state === 'open' || state === 'live') ? url : null);

/** Null when the start time is acceptable; otherwise the error code. */
export function checkSessionStart(startsAt: Date, now: Date): 'starts_in_past' | 'too_far_ahead' | null {
  if (startsAt.getTime() <= now.getTime()) return 'starts_in_past';
  if (startsAt.getTime() > now.getTime() + SESSION_MAX_DAYS_AHEAD * 86_400_000) return 'too_far_ahead';
  return null;
}

// ---------------------------------------------------------------- ready-to-show lines

export function myClubStatus(f: {
  enrolment: {
    dayIndex: number;
    durationDays: number;
    startsInDays: number | null;
    finished: boolean;
    tasksToday: number;
    tasksLeftToday: number;
    openCheckpoint: CheckpointDay | null;
  } | null;
  /** Local date the member joined the discussion. */
  memberSince: string | null;
}): string {
  const e = f.enrolment;
  if (!e) return f.memberSince ? `Member since ${dayLabel(f.memberSince)}` : 'Member';
  if (e.startsInDays != null && e.startsInDays > 0) return e.startsInDays === 1 ? 'Cohort starts tomorrow' : `Cohort starts in ${e.startsInDays} days`;
  const checkpoint = e.openCheckpoint != null ? `Day ${e.openCheckpoint} checkpoint open` : null;
  if (e.finished) return checkpoint ? `Finished all ${e.durationDays} days · ${checkpoint}` : `Finished all ${e.durationDays} days`;
  const next = checkpoint ?? (e.tasksLeftToday > 0 ? 'next check-in today' : e.tasksToday > 0 ? 'checked in today' : null);
  return next ? `Day ${e.dayIndex} of ${e.durationDays} · ${next}` : `Day ${e.dayIndex} of ${e.durationDays}`;
}

export function circleRowStatus(myStatus: CircleMyStatus, pendingRequests: number): string {
  if (myStatus === 'pending') return 'Pending approval';
  if (myStatus === 'organiser' && pendingRequests > 0) return pendingRequests === 1 ? '1 request to review' : `${pendingRequests} requests to review`;
  return 'Open Circle';
}

/** "How to join", for this club and this viewer. */
export function howToJoin(
  c: { kind: ClubKind; isPreview: boolean; durationDays: number | null; expertName: string | null },
  v: { member: boolean; enrolled: boolean; premium: boolean },
): string[] {
  if (c.isPreview) return ['This club is a preview and opens soon.'];
  const expert = c.expertName ?? 'your expert';
  const premiumStep = v.premium ? null : 'Turn on Premium (demo) in your account. No payment is taken.';
  if (c.kind === 'community') {
    const program = c.durationDays ? `Your ${c.durationDays}-day program starts on the day you join, on your own calendar.` : null;
    if (v.member || v.enrolled) {
      return ['You are a member.', program ? 'Check in each day; a missed day never resets your progress.' : 'Post check-ins and cheer on other members.', 'Start or join a Circle for a smaller group.'];
    }
    return ['Tap Join. It is free.', program ?? 'Say hello in the club discussion.', 'Post check-ins and cheer on other members.'];
  }
  if (c.kind === 'expert') {
    if (v.enrolled) return ['You are enrolled.', 'Check in each day and complete your checkpoints.', `Review your progress with ${expert} on Day 10, 20 and 40.`];
    return [
      ...(premiumStep ? [premiumStep] : []),
      'Enrol and confirm that your expert may see your check-ins and checkpoints.',
      `Follow the program and review your progress with ${expert} on Day 10, 20 and 40.`,
    ];
  }
  if (v.enrolled) return ['You are enrolled in the 40-day program.', 'Set your baseline on Day 0, then check in on Day 10, 20 and 40.', 'Compare your results on Day 40.'];
  return [
    v.member ? 'You are in the free discussion.' : 'Join the discussion for free.',
    ...(premiumStep ? [premiumStep] : []),
    'Choose a cohort for the 40-day program. Day 1 is its start date, in your own time zone.',
    'Set your baseline on Day 0, then check in on Day 10, 20 and 40.',
  ];
}

// ---------------------------------------------------------------- sample expert notes (demo)

const group = (n: number) => new Intl.NumberFormat('en-US').format(Math.round(n));
const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/**
 * A sample expert's note for a sample club (demo), written from the member's
 * own numbers. Never mentions weight.
 */
export function sampleExpertNote(f: { name: string; answers: CheckpointAnswers; summary: CheckpointSummary | null; comparison: ComparisonRow[] | null }): string {
  const name = firstName(f.name);
  const a = f.answers;
  const s = f.summary;
  const checked = s ? `you checked in on ${s.daysCheckedIn} of ${plural(s.daysSoFar, 'day')}` : null;
  const rate = s && s.daysSoFar > 0 ? s.daysCheckedIn / s.daysSoFar : 0;
  if (a.day === 0) {
    const parts = [
      a.activeMinutes != null ? `about ${a.activeMinutes} active minutes a day` : null,
      a.steps != null ? `${group(a.steps)} steps` : null,
      `energy at ${a.energy} of 5`,
    ].filter((x): x is string => !!x);
    return `Thanks for setting your baseline, ${name}. You are starting at ${listWords(parts)}. For the first ten days, aim to check in every day and keep the sessions comfortable.`;
  }
  if (a.day === 10) {
    const advice = rate >= 0.7 ? 'That is a solid start, so keep the same rhythm.' : 'Pick one fixed time for your check-in each day; it makes the next ten days easier.';
    return `Ten days in, ${name}: ${checked ?? 'your first stretch is done'}, with your energy at ${a.energy} of 5. ${advice}`;
  }
  if (a.day === 20) {
    const chose = a.plan === 'keep' ? 'keep the plan as it is' : a.plan === 'lighter' ? 'go lighter for the second half' : 'go harder for the second half';
    const advice =
      a.plan === 'lighter'
        ? 'Shorter sessions you actually do beat longer ones you skip.'
        : a.plan === 'harder'
          ? 'Add the extra minutes gradually and keep one easy day a week.'
          : 'Stay with what is working.';
    return `Halfway there, ${name}: ${checked ?? 'twenty days done'}. You chose to ${chose}. ${advice}`;
  }
  const rows = f.comparison ?? [];
  const change = (key: ComparisonRow['key'], what: string, fmt: (n: number) => string) => {
    const r = rows.find((x) => x.key === key);
    return r && r.day0 != null && r.day40 != null ? `${what} went from ${fmt(r.day0)} to ${fmt(r.day40)} a day.` : null;
  };
  const lines = [change('activeMinutes', 'Active minutes', (n) => String(n)), change('steps', 'Steps', group)].filter((x): x is string => !!x);
  return [`You finished, ${name}: ${checked ?? 'all forty days are behind you'}.`, ...lines, 'Keep the routine going after Day 40.'].join(' ');
}
