import { z } from 'zod';

import type { UserSummary } from './dto';
import { VISIBILITY, type Sport } from './enums';
import type { Marathon, MarathonFormat, MarathonTier } from './web3';

/**
 * FitCraft Challenges (FitCraft 2.0 slides 1–4): two ways to take part.
 * - Marathons: scheduled FitCraft events. TGIF (every Friday) and Mandala
 *   (a recurring 24-day cycle), each as a free Mission and a paid Ambition.
 *   All four need a FitCraft Sneakers NFT. Only accepted (verified) sessions count.
 * - Personalised challenges: your own goal, schedule and completion rule,
 *   started from a template, from scratch, or from an Intelligence suggestion,
 *   alone or with friends, and joinable from a post with your own starting point.
 * Winning saves a badge in My Wins; marathon results also go to Marathon History.
 */

// ---------------------------------------------------------------- enums

/** The goals to choose from (slide 3). */
export const CHALLENGE_GOALS = ['weight_loss', 'fat_loss', 'six_pack', 'pushups', 'pullups', 'daily_walk', 'yoga_weekly', 'gym_weekly', 'custom'] as const;
export type ChallengeGoal = (typeof CHALLENGE_GOALS)[number];

/**
 * How a challenge is won (slide 4):
 * - `best_set`: reach the target in one go; separate sets never add together.
 * - `reach_down`: a measurement comes down to the target (weight, body fat).
 * - `weekly_sessions`: meet each week's number of sessions, every week.
 * - `total_sessions`: complete the agreed number of sessions.
 * - `daily_target`: meet the daily goal on each required day.
 */
export const CHALLENGE_RULES = ['best_set', 'reach_down', 'weekly_sessions', 'total_sessions', 'daily_target'] as const;
export type ChallengeRule = (typeof CHALLENGE_RULES)[number];

export const CHALLENGE_UNITS = ['reps', 'seconds', 'kg', 'percent', 'sessions', 'steps', 'minutes', 'km'] as const;
export type ChallengeUnit = (typeof CHALLENGE_UNITS)[number];

/** How a member started it (slide 3: template, create my own, suggested for me; or from a post). */
export const CHALLENGE_STARTS = ['template', 'custom', 'suggested', 'post', 'invite'] as const;
export type ChallengeStart = (typeof CHALLENGE_STARTS)[number];

export const CHALLENGE_STATES = ['active', 'won', 'ended', 'left'] as const;
export type ChallengeState = (typeof CHALLENGE_STATES)[number];

/** `set` for best_set, `check_in` for reach_down, `session` for session rules; daily_target counts recorded activity. */
export const CHALLENGE_LOG_KINDS = ['set', 'check_in', 'session'] as const;
export type ChallengeLogKind = (typeof CHALLENGE_LOG_KINDS)[number];

/** `club`: finished a 40-day program ("40-Day Transformation Finisher"). */
export const WIN_KINDS = ['personal', 'marathon', 'club'] as const;
export type WinKind = (typeof WIN_KINDS)[number];

// ---------------------------------------------------------------- templates

export interface ChallengeTemplate {
  goal: ChallengeGoal;
  title: string;
  /** The short line under the title on slide 3. */
  blurb: string;
  rule: ChallengeRule;
  unit: ChallengeUnit;
  /** Units a member may pick (daily walk: steps, time or distance). */
  units: ChallengeUnit[];
  defaultTarget: number;
  /** True when the target is an amount to change (lose 5 kg), not a value to reach. */
  targetIsChange: boolean;
  /** Ready-made choices (weight loss: 2, 5 or 10 kg). */
  targetOptions: number[];
  perWeek: number | null;
  weeks: number;
  /** ISO weekdays 1 (Mon) – 7 (Sun) that count by default. */
  days: number[];
  /** The variation that must stay the same ("Standard push-up"). */
  variation: string | null;
  /** The question for your starting point ("Your best set today?"). Null when the start isn't a number. */
  startQuestion: string | null;
  /** Body measurements: private, adults only, never shown to anyone else. */
  bodyData: boolean;
  adultOnly: boolean;
}

const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7];

export const CHALLENGE_TEMPLATES: Record<ChallengeGoal, ChallengeTemplate> = {
  weight_loss: { goal: 'weight_loss', title: 'Weight loss', blurb: '2 kg, 5 kg or 10 kg', rule: 'reach_down', unit: 'kg', units: ['kg'], defaultTarget: 5, targetIsChange: true, targetOptions: [2, 5, 10], perWeek: null, weeks: 10, days: [1], variation: null, startQuestion: 'Your weight today?', bodyData: true, adultOnly: true },
  fat_loss: { goal: 'fat_loss', title: 'Fat loss', blurb: 'Target body-fat percentage', rule: 'reach_down', unit: 'percent', units: ['percent'], defaultTarget: 20, targetIsChange: false, targetOptions: [], perWeek: null, weeks: 12, days: [1], variation: null, startQuestion: 'Your body fat today (%)?', bodyData: true, adultOnly: true },
  six_pack: { goal: 'six_pack', title: 'Six-pack training', blurb: 'Core sessions', rule: 'total_sessions', unit: 'sessions', units: ['sessions'], defaultTarget: 18, targetIsChange: false, targetOptions: [12, 18, 24], perWeek: 3, weeks: 6, days: [1, 3, 5], variation: null, startQuestion: null, bodyData: false, adultOnly: false },
  pushups: { goal: 'pushups', title: '25 push-ups', blurb: 'One consecutive set', rule: 'best_set', unit: 'reps', units: ['reps'], defaultTarget: 25, targetIsChange: false, targetOptions: [], perWeek: null, weeks: 8, days: [1, 3, 5], variation: 'Standard push-up', startQuestion: 'Your best set today?', bodyData: false, adultOnly: false },
  pullups: { goal: 'pullups', title: '10 pull-ups', blurb: 'One unassisted set', rule: 'best_set', unit: 'reps', units: ['reps'], defaultTarget: 10, targetIsChange: false, targetOptions: [], perWeek: null, weeks: 10, days: [1, 3, 5], variation: 'Unassisted pull-up', startQuestion: 'Your best unassisted set today?', bodyData: false, adultOnly: false },
  daily_walk: { goal: 'daily_walk', title: 'Daily walk', blurb: 'Steps, time or distance', rule: 'daily_target', unit: 'minutes', units: ['steps', 'minutes', 'km'], defaultTarget: 30, targetIsChange: false, targetOptions: [], perWeek: null, weeks: 4, days: ALL_DAYS, variation: null, startQuestion: null, bodyData: false, adultOnly: false },
  yoga_weekly: { goal: 'yoga_weekly', title: 'YogaCraft', blurb: 'Weekly sessions', rule: 'weekly_sessions', unit: 'sessions', units: ['sessions'], defaultTarget: 3, targetIsChange: false, targetOptions: [], perWeek: 3, weeks: 4, days: ALL_DAYS, variation: null, startQuestion: null, bodyData: false, adultOnly: false },
  gym_weekly: { goal: 'gym_weekly', title: 'GymCraft', blurb: 'Weekly sessions', rule: 'weekly_sessions', unit: 'sessions', units: ['sessions'], defaultTarget: 3, targetIsChange: false, targetOptions: [], perWeek: 3, weeks: 4, days: ALL_DAYS, variation: null, startQuestion: null, bodyData: false, adultOnly: false },
  custom: { goal: 'custom', title: 'Custom', blurb: 'Your own measurable routine', rule: 'best_set', unit: 'reps', units: ['reps', 'seconds', 'minutes', 'km', 'steps', 'sessions'], defaultTarget: 10, targetIsChange: false, targetOptions: [], perWeek: null, weeks: 4, days: ALL_DAYS, variation: null, startQuestion: 'Where are you starting from?', bodyData: false, adultOnly: false },
};

/** Weight-loss pace limit: never more than this many kg a week. */
export const MAX_KG_PER_WEEK = 1;

// ---------------------------------------------------------------- DTOs: personalised

/** A challenge definition: the goal and rule everyone who joins shares. Never carries anyone's body numbers. */
export interface ChallengeDefinition {
  id: string;
  creator: UserSummary;
  goal: ChallengeGoal;
  /** "25 Push-Ups", "Lose 5 kg", "Daily walk · 30 min". */
  title: string;
  rule: ChallengeRule;
  unit: ChallengeUnit;
  /** The value to reach, or the amount to change when `targetIsChange`. */
  target: number;
  targetIsChange: boolean;
  perWeek: number | null;
  weeks: number;
  days: number[];
  variation: string | null;
  bodyData: boolean;
  /** The exact win condition in plain words, fixed at the start. */
  winCondition: string;
  participants: number;
  createdAt: string;
}

export type ChallengeProgress =
  | { rule: 'best_set'; start: number | null; best: number | null; target: number; share: number }
  | { rule: 'reach_down'; start: number; latest: number | null; target: number; changed: number; goalChange: number; share: number }
  | { rule: 'weekly_sessions'; week: number; weeks: number; thisWeek: number; perWeek: number; weeksMet: number; share: number }
  | { rule: 'total_sessions'; done: number; target: number; share: number }
  | { rule: 'daily_target'; daysMet: number; daysRequiredSoFar: number; daysRequired: number; today: 'met' | 'not_yet' | 'not_required'; todayValue: number | null; target: number; share: number };

/** Your run of a challenge: your own starting point, dates and progress. Owner only. */
export interface MyChallenge {
  id: string;
  challenge: ChallengeDefinition;
  /** Your starting point (body values are only ever returned to you). */
  start: number | null;
  /** Your absolute target: 71 kg, 25 reps, 30 minutes a day. */
  goalValue: number;
  startDate: string;
  endDate: string;
  days: number[];
  state: ChallengeState;
  startedFrom: ChallengeStart;
  sourcePostId: string | null;
  withFriends: boolean;
  progress: ChallengeProgress;
  /** The one action: "Log a set", "Add a check-in", "Log a session"; null when recorded sessions count by themselves. */
  logLabel: string | null;
  wonOn: string | null;
  winId: string | null;
  createdAt: string;
}

export interface ChallengeLog {
  id: string;
  kind: ChallengeLogKind;
  value: number;
  localDate: string;
  /** manual: logged by you; activity: a recorded session; gymcraft: a set from a GymCraft workout; health: today's steps from your phone. */
  source: 'manual' | 'activity' | 'gymcraft' | 'health';
  activityId: string | null;
  note: string | null;
  createdAt: string;
}

/** Someone in a shared challenge. Progress is against their own start; body numbers are never included. */
export interface ChallengeFriend {
  user: UserSummary;
  share: number;
  state: ChallengeState;
  isMe: boolean;
  /** "Best set 15", "2 of 3 this week"; null for body goals. */
  line: string | null;
}

export interface MyChallengeDetail extends MyChallenge {
  logs: ChallengeLog[];
  friends: ChallengeFriend[];
}

/** What the swords button on a post opens: the challenge, never the creator's body numbers. */
export interface ChallengePreview {
  challenge: ChallengeDefinition;
  fromPost: { id: string; author: UserSummary } | null;
  /** Your run, if you already joined. */
  mine: MyChallenge | null;
  /** False once the creator has left or it can't be joined (adults-only goal for a younger member). */
  open: boolean;
  closedReason: string | null;
  startQuestion: string | null;
}

/** "Suggested for me": from your own records, with the reason. Never weight or body-fat goals. */
export interface ChallengeSuggestion {
  goal: ChallengeGoal;
  title: string;
  /** "You walked on 4 of the last 7 days, usually about 30 minutes." */
  reason: string;
  unit: ChallengeUnit;
  target: number;
  start: number | null;
  perWeek: number | null;
  weeks: number;
  days: number[];
}

// ---------------------------------------------------------------- DTOs: wins and marathons

/** A badge in My Wins. */
export interface Win {
  id: string;
  kind: WinKind;
  /** "25 Push-Ups Challenge Winner", "Mandala Ambition Marathon Challenge Winner". */
  title: string;
  /** "Started at 8. Completed 25 in one set." Body numbers only for the owner. */
  result: string;
  completedOn: string;
  marathon: { format: MarathonFormat; tier: MarathonTier; rank: number | null; entrants: number } | null;
  refId: string;
  sharedPostId: string | null;
  bodyData: boolean;
}

/** One finished marathon edition in Marathon History. */
export interface MarathonResult {
  marathonId: string;
  title: string;
  format: MarathonFormat;
  tier: MarathonTier;
  /** "Friday 20 Nov", "Cycle 14 Nov – 7 Dec". */
  edition: string;
  completed: boolean;
  rank: number | null;
  entrants: number;
  /** "5.4 km accepted", "17 qualifying days". */
  result: string;
  endedOn: string;
}

/** Live progress for a marathon you're in, in your own time zone. */
export type MarathonProgress =
  | {
      kind: 'tgif';
      /** Your Friday (local date) and when it closes for you. */
      localDate: string;
      closesAt: string;
      unit: 'km' | 'minutes';
      accepted: number;
      target: number;
      remaining: number;
      /** Sessions recorded but still waiting for verification; they don't count yet. */
      pending: number;
      acceptedSports: Sport[];
    }
  | {
      kind: 'mandala';
      cycleStart: string;
      cycleEnd: string;
      cycleDay: number;
      cycleDays: number;
      qualifyingDays: number;
      requiredDays: number;
      /** A qualifying day needs this many accepted minutes. */
      minMinutes: number;
      today: 'qualified' | 'not_yet' | 'ended';
      pending: number;
    };

/** The challenges tab in one request. */
export interface ChallengesHub {
  /** The four current marathon editions (TGIF and Mandala, Mission and Ambition). */
  marathons: Marathon[];
  /** Your active personalised challenges. */
  personal: MyChallenge[];
  /** Your latest wins (up to 6). */
  wins: Win[];
  /** You own at least one FitCraft Sneakers NFT. */
  hasSneaker: boolean;
}

// ---------------------------------------------------------------- request schemas

const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const weekdays = z.array(z.number().int().min(1).max(7)).min(1).max(7);

/** One setup screen (slide 3). The server writes the win condition from these choices. */
export const startChallengeSchema = z.object({
  goal: z.enum(CHALLENGE_GOALS),
  title: z.string().trim().min(2).max(60),
  rule: z.enum(CHALLENGE_RULES),
  unit: z.enum(CHALLENGE_UNITS),
  target: z.number().positive().max(100_000),
  targetIsChange: z.boolean().default(false),
  start: z.number().min(0).max(100_000).nullable().default(null),
  perWeek: z.number().int().min(1).max(14).nullable().default(null),
  weeks: z.number().int().min(1).max(52),
  startDate: localDate,
  days: weekdays,
  variation: z.string().trim().max(60).nullable().default(null),
  withFriends: z.boolean().default(false),
  /** People you follow to invite (they still choose to join). */
  invite: z.array(z.string().uuid()).max(20).default([]),
  startedFrom: z.enum(['template', 'custom', 'suggested']).default('template'),
});
export type StartChallengeInput = z.infer<typeof startChallengeSchema>;

/** Join someone's challenge (from a post or an invite) with your own starting point. */
export const joinChallengeSchema = z.object({
  start: z.number().min(0).max(100_000).nullable().default(null),
  startDate: localDate,
  days: weekdays.optional(),
  sourcePostId: z.string().uuid().optional(),
});
export type JoinChallengeInput = z.infer<typeof joinChallengeSchema>;

export const challengeLogSchema = z.object({
  kind: z.enum(CHALLENGE_LOG_KINDS),
  value: z.number().min(0).max(100_000),
  localDate: localDate.optional(),
  note: z.string().trim().max(140).optional(),
  /** `health`: the phone sent today's steps for a daily step goal (one per day, replaced, never added). */
  source: z.enum(['manual', 'health']).default('manual'),
});
export type ChallengeLogInput = z.infer<typeof challengeLogSchema>;

/** Share My Win: your own caption; numbers from body goals only if you include them. */
export const shareWinSchema = z.object({
  caption: z.string().trim().max(500).default(''),
  visibility: z.enum(VISIBILITY).default('followers'),
  includeNumbers: z.boolean().default(false),
});
export type ShareWinInput = z.infer<typeof shareWinSchema>;

/** Ambition entry: you confirm you've read the fee, ranking and prize terms. */
export const marathonEntrySchema = z.object({ acceptTerms: z.boolean().optional() });
