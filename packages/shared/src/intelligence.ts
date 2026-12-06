import { z } from 'zod';

/**
 * FitCraft Intelligence: the Profile Pulse, its evidence, the plan, sleep logs
 * and the AI permissions. Facts come from fixed rules over the member's own
 * records; the language model only explains them. See the Intelligence brief V1.
 */

// ---------------------------------------------------------------- enums

/** UNAVAILABLE is shown by the app when the request fails; the server never stores it. */
export const PULSE_STATES = ['INSIGHT_READY', 'LIMITED_DATA', 'NEW_USER', 'QUIET', 'UNAVAILABLE'] as const;
export type PulseState = (typeof PULSE_STATES)[number];

export const INSIGHT_CATEGORIES = ['ACTIVITY', 'SLEEP', 'NUTRITION', 'TRANSFORMATION', 'GOAL', 'COMMUNITY'] as const;
export type InsightCategory = (typeof INSIGHT_CATEGORIES)[number];

/** Where a Pulse action leads. The app maps each to a screen; `targetId` names the record when one is needed. */
export const INSIGHT_ACTIONS = [
  'OPEN_PLAN_BUILDER',
  'OPEN_ACTIVITY_TRACKER',
  'START_RECORDING',
  'OPEN_CLUB_TODAY',
  'OPEN_GOALS',
  'SET_FIRST_GOAL',
  'LOG_FOOD',
  'LOG_WATER',
  'LOG_SLEEP',
  'OPEN_CHALLENGE',
  'OPEN_RECORDS',
  'OPEN_INTELLIGENCE',
] as const;
export type InsightActionType = (typeof INSIGHT_ACTIONS)[number];

export const INSIGHT_FEEDBACK = ['useful', 'not_useful', 'dismissed', 'accepted'] as const;
export type InsightFeedback = (typeof INSIGHT_FEEDBACK)[number];

/** How much the records support the observation. LIMITED never produces an INSIGHT_READY Pulse. */
export const DATA_CONFIDENCE = ['SUFFICIENT', 'PARTIAL', 'LIMITED'] as const;
export type DataConfidence = (typeof DATA_CONFIDENCE)[number];

/** What Intelligence may read. Each can be turned off; insights that used it are withdrawn. */
export const INTEL_DOMAINS = ['activity', 'nutrition', 'sleep_water', 'body', 'community'] as const;
export type IntelDomain = (typeof INTEL_DOMAINS)[number];

export const SLEEP_SOURCES = ['manual', 'health_connect'] as const;
export type SleepSource = (typeof SLEEP_SOURCES)[number];

export const PLAN_ITEM_KINDS = ['activity', 'water', 'sleep', 'food', 'club'] as const;
export type PlanItemKind = (typeof PLAN_ITEM_KINDS)[number];

export const PLAN_ITEM_STATES = ['accepted', 'deferred', 'done', 'dropped'] as const;
export type PlanItemState = (typeof PLAN_ITEM_STATES)[number];

// ---------------------------------------------------------------- DTOs

/** One record behind an insight, as shown under "Why am I seeing this?". Owner only. */
export interface EvidenceRef {
  kind: 'activity' | 'food_day' | 'water_day' | 'sleep' | 'goal' | 'enrolment' | 'challenge' | 'record';
  id: string;
  /** "Walk · 32 min · 2.4 km" */
  label: string;
  localDate: string | null;
  /** Where it came from: "Recorded with GPS", "Health Connect", "Logged by you". */
  source: string | null;
}

export interface InsightAction {
  label: string;
  type: InsightActionType;
  targetId: string | null;
}

/**
 * GET /intelligence/pulse. At most one observation, its meaning and one action.
 * `id` is null for NEW_USER, LIMITED_DATA and QUIET.
 */
export interface Pulse {
  id: string | null;
  state: PulseState;
  category: InsightCategory | null;
  /** Which rule produced it, e.g. `walk_consistency`. */
  ruleKey: string | null;
  title: string;
  observation: string;
  meaning: string | null;
  action: InsightAction;
  /** Local dates the observation covers, shown as "Last 7 days". */
  observedWindow: { start: string; end: string } | null;
  dataConfidence: DataConfidence;
  updatedAt: string;
}

/** GET /intelligence/insights/:id. The Pulse plus the records behind it. Owner only. */
export interface InsightDetail extends Pulse {
  evidence: EvidenceRef[];
  /** Plain words: which records, which period, and what was compared. */
  why: string;
  /** What this can't tell you, e.g. "Walks recorded outside FitCraft aren't counted." */
  limits: string | null;
  myFeedback: InsightFeedback | null;
}

/** A night of sleep, dated by the morning you woke up (member's time zone). */
export interface SleepLog {
  id: string;
  localDate: string;
  minutes: number;
  /** "23:10" local, when known. */
  bedtime: string | null;
  wakeTime: string | null;
  source: SleepSource;
  createdAt: string;
}

/** A step in your Intelligent Plan. Created only when you accept it. */
export interface PlanItem {
  id: string;
  kind: PlanItemKind;
  title: string;
  detail: string | null;
  /** Day it's planned for (member's local date). */
  localDate: string;
  minutes: number | null;
  state: PlanItemState;
  sourceInsightId: string | null;
  createdAt: string;
  updatedAt: string;
}

/** POST /intelligence/plan/preview: suggested steps, not saved until you accept them. */
export interface PlanPreview {
  items: Omit<PlanItem, 'id' | 'state' | 'createdAt' | 'updatedAt'>[];
  /** How the suggestion was made: "From the days you usually walk (Mon, Wed, Sat) over the last 4 weeks." */
  basis: string;
}

export interface IntelPermissions {
  domains: Record<IntelDomain, boolean>;
  /** The "AI use of your records" consent: whether conversation may send your records to the AI model. */
  aiContext: boolean;
}

/** A featured photo on a profile: one large and up to four small, chosen by the member. */
export interface Moment {
  postId: string;
  mediaUrl: string;
  createdAt: string;
}

// ---------------------------------------------------------------- request schemas

const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const sleepLogSchema = z.object({
  localDate,
  /** 30 minutes to 16 hours. */
  minutes: z.number().int().min(30).max(16 * 60),
  bedtime: clock.optional(),
  wakeTime: clock.optional(),
  source: z.enum(SLEEP_SOURCES).default('manual'),
});
export type SleepLogInput = z.infer<typeof sleepLogSchema>;

export const sleepQuerySchema = z.object({ days: z.coerce.number().int().min(1).max(90).default(14) });

export const insightFeedbackSchema = z.object({ kind: z.enum(INSIGHT_FEEDBACK) });

export const planPreviewSchema = z.object({ insightId: z.string().uuid().optional(), kind: z.enum(PLAN_ITEM_KINDS).default('activity') });

export const planAcceptSchema = z.object({
  sourceInsightId: z.string().uuid().nullable().optional(),
  items: z
    .array(
      z.object({
        kind: z.enum(PLAN_ITEM_KINDS),
        title: z.string().trim().min(1).max(80),
        detail: z.string().trim().max(200).nullable().optional(),
        localDate,
        minutes: z.number().int().min(5).max(600).nullable().optional(),
      }),
    )
    .min(1)
    .max(14),
});

export const planItemPatchSchema = z
  .object({
    state: z.enum(PLAN_ITEM_STATES),
    title: z.string().trim().min(1).max(80),
    localDate,
    minutes: z.number().int().min(5).max(600).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');

export const intelPermissionsSchema = z.object({
  domains: z.object(Object.fromEntries(INTEL_DOMAINS.map((d) => [d, z.boolean()])) as Record<IntelDomain, z.ZodBoolean>).partial(),
});

/** Up to five of your own photo posts, in order: the first is the large one. */
export const momentsSchema = z.object({ postIds: z.array(z.string().uuid()).max(5) });
