import { z } from 'zod';

import type { UserSummary } from './dto';
import type { EnrolmentState } from './enums';
import { localDateSchema, timeZoneSchema } from './schemas';

/**
 * FitCraft Clubs (FitCraft 2.0 Clubs slides 1–2).
 *
 * What belongs inside Clubs:
 * - Community-run clubs: free to join. Members discuss a shared interest, post
 *   check-ins and encourage one another (e.g. Bengaluru Morning Walkers).
 * - Expert-led clubs: premium expert access. Who leads it, its focus and the
 *   session schedule; enrolled members follow the program and review progress
 *   with the expert.
 * - 40-Day Transformation clubs: one course, two ways to take part. "Join
 *   discussion" opens the free community; "View 40-day program" shows the
 *   premium expert-led cohort (fixed start dates). Checkpoints: Day 0 set a
 *   baseline, Day 10 review early progress, Day 20 adjust the plan, Day 40
 *   compare results.
 * - Circles inside clubs: invite-only, 10–20 members. A member creates a Circle
 *   and becomes its organiser; others request to join; the organiser approves
 *   or declines each request; only approved members can enter. Inside: private
 *   check-ins, discussion and peer support. A declined request leaves the
 *   Circle private.
 *
 * Landing (slide 2): new members start on Discover; returning members (in a
 * club or a Circle) start on My Clubs.
 *
 * Decisions: only FitCraft (admins) and verified experts create clubs; any club
 * member can create a Circle. Premium is a demo switch on the account: no
 * payment is ever taken in this build. Live sessions use the expert's own free
 * meeting link (Meet, Zoom or Jitsi). Pacts stay separate from Circles.
 *
 * Sample (demo) clubs are marked `sample` and labelled in the app; the demo
 * behaviours listed under DEMO below only ever apply to them.
 */

// ---------------------------------------------------------------- enums

export const CLUB_KINDS = ['community', 'expert', 'transformation'] as const;
export type ClubKind = (typeof CLUB_KINDS)[number];

/**
 * free: community clubs. premium: expert-led clubs.
 * free_premium: 40-day clubs (free discussion, premium cohort).
 */
export const CLUB_ACCESS = ['free', 'premium', 'free_premium'] as const;
export type ClubAccess = (typeof CLUB_ACCESS)[number];

/** Day 0 baseline, Day 10 review, Day 20 adjust, Day 40 compare (slide 1). */
export const CHECKPOINT_DAYS = [0, 10, 20, 40] as const;
export type CheckpointDay = (typeof CHECKPOINT_DAYS)[number];

export const CHECKPOINT_TITLES: Record<CheckpointDay, string> = {
  0: 'Set a baseline',
  10: 'Review early progress',
  20: 'Adjust the plan',
  40: 'Compare results',
};

/**
 * Each checkpoint opens on its program day and stays open until the next one
 * opens: Day 0 from enrolment (also before a cohort starts) to day 9, Day 10 on
 * days 10–19, Day 20 on days 20–39, Day 40 from day 40 until 7 days after the
 * program ends. After that it is `missed` (later checkpoints still work).
 */
export const CHECKPOINT_GRACE_DAYS_AFTER_END = 7;

export const CHECKPOINT_STATES = ['upcoming', 'open', 'done', 'missed'] as const;
export type CheckpointStatus = (typeof CHECKPOINT_STATES)[number];

/** Day 20: keep the plan, go lighter or go harder. */
export const PLAN_ADJUSTMENTS = ['keep', 'lighter', 'harder'] as const;
export type PlanAdjustment = (typeof PLAN_ADJUSTMENTS)[number];

/**
 * Lighter and harder scale the minutes on every task after day 20
 * (rounded to the nearest 5, never below 5).
 */
export const PLAN_FACTOR: Record<PlanAdjustment, number> = { keep: 1, lighter: 0.75, harder: 1.25 };

/** A Circle holds 10–20 members, the organiser included (slide 1). */
export const CIRCLE_CAPACITY = { min: 10, max: 20 } as const;

/** The viewer's place in a Circle. `none` covers never asked and left. */
export const CIRCLE_MY_STATUS = ['organiser', 'member', 'pending', 'declined', 'none'] as const;
export type CircleMyStatus = (typeof CIRCLE_MY_STATUS)[number];

/** Who can join an expert session (slide 2: "who has access"). */
export const SESSION_ACCESS = ['everyone', 'members', 'premium'] as const;
export type SessionAccess = (typeof SESSION_ACCESS)[number];

export const SESSION_ACCESS_LINE: Record<SessionAccess, string> = {
  everyone: 'Open to everyone',
  members: 'Club members',
  premium: 'Premium members',
};

/** "Join" opens this many minutes before the start, for eligible members only. */
export const SESSION_JOIN_EARLY_MINUTES = 10;

/**
 * upcoming: more than 10 minutes away. open: the join window is open before
 * the start. live: started and not yet ended. ended. cancelled.
 */
export const SESSION_STATES = ['upcoming', 'open', 'live', 'ended', 'cancelled'] as const;
export type SessionState = (typeof SESSION_STATES)[number];

/** A cohort takes enrolments until 3 days after it starts. */
export const COHORT_LATE_JOIN_DAYS = 3;

// ---------------------------------------------------------------- premium (demo)

/** Premium is a demo switch: it unlocks expert-led clubs, 40-day cohorts and premium sessions, with no payment. */
export interface PremiumState {
  active: boolean;
  /** When it was switched on; null when off. */
  since: string | null;
  /** Always true in this build: no payment is taken. */
  demo: true;
}

/** What Premium (demo) unlocks, ready to show in the upgrade sheet. */
export const PREMIUM_INCLUDES = [
  'Expert-led clubs and their programs',
  '40-day cohorts with expert reviews on Day 10, 20 and 40',
  'Live expert sessions for premium members',
] as const;

/** Demo tools on the account (sample clubs only). */
export interface DemoTools {
  /** Lets the member open the expert review for sample clubs, seeing sample members only. */
  expertView: boolean;
}

// ---------------------------------------------------------------- clubs

export interface ClubOrganiser {
  user: UserSummary;
  kind: 'fitcraft' | 'expert';
  /** "FitCraft", "Strength coach", "Yoga teacher", ready to show. */
  title: string;
  verified: boolean;
}

export interface CohortSummary {
  id: string;
  /** "December cohort". */
  label: string;
  /** Day 1, in each member's own time zone. */
  startsOn: string;
  /** Last local date to enrol (startsOn + COHORT_LATE_JOIN_DAYS). */
  enrolBy: string;
  /** Days until it starts for the viewer (0 = starts today; negative once started). */
  startsInDays: number;
  enrolled: number;
  /** null when the cohort has no limit. */
  seatsLeft: number | null;
  state: 'open' | 'started' | 'closed';
}

/** A club row in lists (slide 2: name, goal, organiser or expert, free or premium). */
export interface ClubCard {
  id: string;
  slug: string;
  name: string;
  /** One short line: "Walk before work, together". */
  goal: string;
  kind: ClubKind;
  access: ClubAccess;
  coverUrl: string | null;
  city: string | null;
  organiser: ClubOrganiser;
  memberCount: number;
  /** 40-day clubs: what members track ("Daily steps", "Active minutes", "How you feel"). Empty otherwise. */
  tracks: string[];
  /** Expert-led and 40-day clubs: the next cohort that takes enrolments. */
  nextCohort: CohortSummary | null;
  isPreview: boolean;
  sample: boolean;
  /** The viewer is a member or enrolled. */
  joined: boolean;
}

export interface ClubEnrolmentLine {
  id: string;
  /** 0 before the cohort starts. */
  dayIndex: number;
  durationDays: number;
  startsInDays: number | null;
  state: EnrolmentState;
  premium: boolean;
}

/** The club page (slide 2: who it is for, what is included, how to join). */
export interface ClubDetail extends ClubCard {
  description: string;
  forWho: string;
  includes: string[];
  /** Ready-to-show steps for this club and this viewer. */
  howToJoin: string[];
  /** The viewer joined the discussion (free membership). */
  member: boolean;
  enrolment: ClubEnrolmentLine | null;
  program: { title: string; description: string; durationDays: number; selfPaced: boolean; premium: boolean } | null;
  /** Upcoming sessions of this club, soonest first (up to 3). */
  sessions: ExpertSession[];
  circles: CircleSummary[];
  /** Up to 5 members to show as faces. */
  faces: UserSummary[];
  /** The organiser, the club's expert, or an admin. */
  canManage: boolean;
}

/** "View 40-day program": the schedule and premium enrolment details (slide 2). */
export interface ProgramDetail {
  club: { slug: string; name: string; kind: ClubKind; sample: boolean };
  program: { title: string; description: string; durationDays: number };
  expert: ClubOrganiser | null;
  cohorts: CohortSummary[];
  /** "Days 1–10 · Build the habit". */
  phases: { from: number; to: number; title: string; body: string }[];
  checkpoints: { day: CheckpointDay; title: string; body: string }[];
  tracks: string[];
  premium: { included: string[]; note: string };
  myEnrolmentId: string | null;
}

// ---------------------------------------------------------------- landing

export interface ProgramFocus {
  enrolmentId: string;
  club: { slug: string; name: string; kind: ClubKind };
  /** 0 before the cohort starts. */
  dayIndex: number;
  durationDays: number;
  startsInDays: number | null;
  /** The first open task today; null when today's tasks are done. */
  nextTask: { id: string; title: string; targetMinutes: number | null } | null;
  tasksLeftToday: number;
  /** The checkpoint that is open, else the next one. */
  checkpoint: { day: CheckpointDay; title: string; state: 'open' | 'upcoming'; inDays: number } | null;
  /** Where "Continue my program" goes: the open checkpoint, else today's tasks. */
  continueTo: { kind: 'checkpoint'; day: CheckpointDay } | { kind: 'today' };
}

export interface MyClubRow {
  club: ClubCard;
  enrolmentId: string | null;
  /** "Day 14 of 40 · next check-in today", "Cohort starts in 5 days", "Member since 2 Nov". */
  status: string;
}

export interface MyCircleRow {
  circle: CircleSummary;
  /** "Open Circle", "Pending approval", "2 requests to review". */
  status: string;
}

export interface ClubsHome {
  /** 'mine' when the member is in a club or a Circle, else 'discover'. */
  landing: 'mine' | 'discover';
  focus: ProgramFocus | null;
  clubs: MyClubRow[];
  /** Circles you organise, belong to, or asked to join (pending). */
  circles: MyCircleRow[];
  /** Next for you: up to 2 sessions you can join, soonest first. */
  sessions: ExpertSession[];
  /** Pending requests across the Circles you organise. */
  requestsToReview: number;
  premium: PremiumState;
  /** Admins (FitCraft) and verified experts. */
  canCreateClub: boolean;
  /** When you lead clubs as an expert, or Expert view (demo) is on. */
  expert: { clubs: number; notesDue: number; demo: boolean } | null;
}

export interface ClubsDiscover {
  /** The 40-day club with the soonest open cohort. */
  featured: ClubCard | null;
  /** Every published club except the featured one: joined clubs last, previews at the end. */
  clubs: ClubCard[];
  /** Upcoming expert sessions in the next 14 days, soonest first (up to 5). */
  sessions: ExpertSession[];
}

// ---------------------------------------------------------------- checkpoints

export interface CheckpointState {
  day: CheckpointDay;
  title: string;
  state: CheckpointStatus;
  /** Program days it is open on (inclusive). */
  opensOnDay: number;
  closesOnDay: number;
  /** Local date it opens, in the member's time zone. */
  opensOn: string;
  submittedAt: string | null;
  /** The expert left a note (premium enrolments). */
  hasNote: boolean;
}

export interface CheckpointMeasures {
  /** Typical active minutes a day. */
  activeMinutes: number | null;
  /** Typical steps a day. */
  steps: number | null;
  /** 1 (low) to 5 (great): how you feel day to day. */
  energy: number | null;
  sleepHours: number | null;
  /** Private: only the member sees it, and their expert when `shareWeight` is on. */
  weightKg: number | null;
}

export interface CheckpointSummary {
  daysCheckedIn: number;
  daysSoFar: number;
  tasksDone: number;
  tasksAvailable: number;
  /** From the member's own records since the start; null when there are none. */
  activeMinutesPerDay: number | null;
  stepsPerDay: number | null;
  /** "Checked in 8 of 10 days", ready to show. */
  headline: string;
}

export interface ComparisonRow {
  key: 'activeMinutes' | 'steps' | 'energy' | 'sleepHours' | 'weightKg';
  label: string;
  /** "min/day", "steps/day", "of 5", "h", "kg". */
  unit: string;
  day0: number | null;
  day40: number | null;
}

export interface ExpertNote {
  body: string;
  author: UserSummary;
  at: string;
  /** Written for a sample club (demo). */
  sample: boolean;
}

/** One checkpoint's saved answers. */
export type CheckpointAnswers = z.infer<typeof checkpointSchema>;

export interface CheckpointDetail {
  enrolmentId: string;
  day: CheckpointDay;
  title: string;
  /** One line on what this checkpoint is for. */
  purpose: string;
  state: CheckpointStatus;
  /** The member can save or change answers now: true while the window is open, also after submitting (state may be `done`). */
  canEdit: boolean;
  /** Days 0 and 40: values from the member's own records over the last 14 days, to prefill. */
  suggested: CheckpointMeasures | null;
  answers: CheckpointAnswers | null;
  /** Days 10, 20 and 40: what the records show since the start. */
  summary: CheckpointSummary | null;
  /** Day 20: the suggested adjustment, from check-in rate and energy. */
  suggestion: { plan: PlanAdjustment; reason: string } | null;
  /** Day 40 (once submitted): Day 0 next to Day 40. */
  comparison: ComparisonRow[] | null;
  /** Premium enrolments. */
  expertNote: ExpertNote | null;
  /** Premium enrolments: who reviews it. */
  reviewer: UserSummary | null;
}

// ---------------------------------------------------------------- circles

export interface CircleSummary {
  id: string;
  name: string;
  purpose: string;
  capacity: number;
  /** Approved members, the organiser included. */
  memberCount: number;
  club: { slug: string; name: string };
  organiser: UserSummary;
  myStatus: CircleMyStatus;
  isFull: boolean;
  /** Organiser only; 0 for everyone else. */
  pendingRequests: number;
  sample: boolean;
}

export interface CircleRequest {
  user: UserSummary;
  note: string | null;
  at: string;
  sample: boolean;
}

export interface CircleCheckin {
  id: string;
  user: UserSummary;
  body: string;
  minutes: number | null;
  at: string;
  cheers: number;
  cheeredByMe: boolean;
  mine: boolean;
}

export interface CircleDetail extends CircleSummary {
  /** Inside only (organiser and approved members); null otherwise. */
  members: UserSummary[] | null;
  checkins: CircleCheckin[] | null;
  /** The Circle's private chat in Share; inside only. */
  conversationId: string | null;
  /** Organiser only: pending requests, oldest first. */
  requests: CircleRequest[] | null;
  /** When the viewer asked (pending or declined). */
  requestedAt: string | null;
}

// ---------------------------------------------------------------- expert sessions

export interface ExpertSession {
  id: string;
  topic: string;
  description: string | null;
  expert: UserSummary;
  /** e.g. "Strength coach". */
  expertTitle: string;
  club: { slug: string; name: string } | null;
  startsAt: string;
  durationMin: number;
  access: SessionAccess;
  /** "Premium members", ready to show. */
  accessLine: string;
  eligible: boolean;
  /** Why not, when not eligible: "Join the club to take part", "Premium members only". */
  ineligibleReason: string | null;
  state: SessionState;
  /** Only for eligible members while the session is open or live. */
  joinUrl: string | null;
  reminded: boolean;
  sample: boolean;
}

// ---------------------------------------------------------------- expert review

export interface ExpertHome {
  /** True when this is Expert view (demo) over sample clubs. */
  demo: boolean;
  clubs: { club: ClubCard; enrolled: number; notesDue: number; nextSession: ExpertSession | null }[];
}

export interface ExpertMemberRow {
  enrolmentId: string;
  user: UserSummary;
  dayIndex: number;
  durationDays: number;
  checkinDays: number;
  checkpoints: { day: CheckpointDay; state: CheckpointStatus; noted: boolean }[];
  /** The earliest submitted checkpoint without a note. */
  noteDue: CheckpointDay | null;
  sample: boolean;
}

export interface ExpertMemberDetail {
  enrolmentId: string;
  user: UserSummary;
  club: { slug: string; name: string };
  dayIndex: number;
  durationDays: number;
  checkinDays: number;
  plan: PlanAdjustment;
  /** Weight is null unless the member chose to share it. */
  checkpoints: CheckpointDetail[];
}

// ---------------------------------------------------------------- inputs

export const clubMembershipSchema = z.object({ timeZone: timeZoneSchema });
export type ClubMembershipInput = z.infer<typeof clubMembershipSchema>;

/** Premium enrolment; `consent` confirms the expert sees check-ins and checkpoints. */
export const clubEnrolSchema = z.object({
  cohortId: z.uuid().optional(),
  timeZone: timeZoneSchema,
  consent: z.literal(true),
});
export type ClubEnrolInput = z.infer<typeof clubEnrolSchema>;

const measures = {
  activeMinutes: z.number().int().min(0).max(600).nullable(),
  steps: z.number().int().min(0).max(100_000).nullable(),
  energy: z.number().int().min(1).max(5),
  sleepHours: z.number().min(0).max(16).nullable().optional(),
  weightKg: z.number().min(25).max(350).nullable().optional(),
  /** Let the expert see weight. Off by default. */
  shareWeight: z.boolean().optional(),
};
const checkpointNote = z.string().trim().max(280).optional();

export const checkpointSchema = z.discriminatedUnion('day', [
  z.object({ day: z.literal(0), ...measures, note: checkpointNote }),
  z.object({ day: z.literal(10), energy: z.number().int().min(1).max(5), note: checkpointNote }),
  z.object({ day: z.literal(20), plan: z.enum(PLAN_ADJUSTMENTS), note: checkpointNote }),
  z.object({ day: z.literal(40), ...measures, note: checkpointNote }),
]);
export type CheckpointInput = z.infer<typeof checkpointSchema>;

export const createCircleSchema = z.object({
  name: z.string().trim().min(3).max(40),
  purpose: z.string().trim().min(10).max(160),
  capacity: z.number().int().min(CIRCLE_CAPACITY.min).max(CIRCLE_CAPACITY.max),
});
export type CreateCircleInput = z.infer<typeof createCircleSchema>;

export const circleRequestSchema = z.object({ note: z.string().trim().max(200).optional() });
export type CircleRequestInput = z.infer<typeof circleRequestSchema>;

export const circleCheckinSchema = z.object({
  body: z.string().trim().min(1).max(280),
  minutes: z.number().int().min(1).max(600).optional(),
});
export type CircleCheckinInput = z.infer<typeof circleCheckinSchema>;

export const toggleSchema = z.object({ on: z.boolean() });
export type ToggleInput = z.infer<typeof toggleSchema>;

export const premiumSchema = z.object({ active: z.boolean() });
export type PremiumInput = z.infer<typeof premiumSchema>;

export const demoToolsSchema = z.object({ expertView: z.boolean() });
export type DemoToolsInput = z.infer<typeof demoToolsSchema>;

export const expertNoteSchema = z.object({ body: z.string().trim().min(10).max(1000) });
export type ExpertNoteInput = z.infer<typeof expertNoteSchema>;

export const createSessionSchema = z.object({
  topic: z.string().trim().min(4).max(80),
  description: z.string().trim().max(500).optional(),
  startsAt: z.iso.datetime({ offset: true }),
  durationMin: z.number().int().min(15).max(180),
  access: z.enum(SESSION_ACCESS),
  /** The expert's own meeting link (Google Meet, Zoom or Jitsi). https only. */
  meetingUrl: z.url({ protocol: /^https$/ }).max(300),
});
export type CreateSessionInput = z.infer<typeof createSessionSchema>;

/** Admins (as FitCraft) and verified experts. */
export const createClubSchema = z.object({
  kind: z.enum(CLUB_KINDS),
  name: z.string().trim().min(3).max(60),
  goal: z.string().trim().min(6).max(90),
  description: z.string().trim().min(20).max(600),
  forWho: z.string().trim().min(10).max(200),
  includes: z.array(z.string().trim().min(3).max(80)).min(1).max(4),
  city: z.string().trim().max(40).optional(),
  /** 40-day clubs: what members track (up to 5). */
  tracks: z.array(z.string().trim().min(3).max(40)).max(5).optional(),
  /** Expert-led and 40-day clubs: the first cohort's start date. */
  cohortStartsOn: localDateSchema.optional(),
});
export type CreateClubInput = z.infer<typeof createClubSchema>;
