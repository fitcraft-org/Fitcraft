import { z } from 'zod';
import { ITEM_KINDS, SNEAKER_CLASSES, TRANSFERABLE_ASSETS, WEB3_ASSETS } from './web3';
import {
  ACTIVITY_SOURCES,
  DEVICE_KINDS,
  DEVICE_SOURCES,
  CONSENT_PURPOSES,
  DETAIL_LEVELS,
  DIET_PREFS,
  DM_AUDIENCE,
  EXPERIENCE,
  FOOD_ENTRY_SOURCES,
  GOAL_METRICS,
  GOAL_PERIODS,
  GOALS,
  INBOX_FILTERS,
  MEALS,
  MOVEMENT_PREFS,
  POST_TYPES,
  REACTIONS,
  SECTION_AUDIENCE,
  SHARE_TYPES,
  SPORTS,
  UNITS,
  VISIBILITY,
} from './enums';

/** IANA time zone, e.g. "Asia/Kolkata". */
export const timeZoneSchema = z.string().refine(
  (tz) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  },
  { message: 'Invalid IANA time zone' },
);

/** Calendar date in the member's time zone: YYYY-MM-DD. */
export const localDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

/** Client-generated key that makes a write safe to retry. */
export const idempotencyKeySchema = z.string().min(16).max(64);

export const handleSchema = z
  .string()
  .min(3)
  .max(30)
  .regex(/^[a-z0-9_.]+$/, 'Use lowercase letters, numbers, dots and underscores');

// ---------------------------------------------------------------- profile

export const onboardingSchema = z.object({
  displayName: z.string().trim().min(1).max(60),
  handle: handleSchema,
  timeZone: timeZoneSchema,
  units: z.enum(UNITS).default('metric'),
  goal: z.enum(GOALS),
  experience: z.enum(EXPERIENCE),
  movementPrefs: z.array(z.enum(MOVEMENT_PREFS)).min(1).max(MOVEMENT_PREFS.length),
  minutesPerDay: z.number().int().min(5).max(240),
  dietPref: z.enum(DIET_PREFS),
  /** Adults-only pilot. Store only the year. */
  birthYear: z
    .number()
    .int()
    .min(1900)
    .refine((y) => new Date().getFullYear() - y >= 18, { message: 'FitCraft is for adults (18+)' }),
});
export type OnboardingInput = z.infer<typeof onboardingSchema>;

/** Optional body metrics — asked only when a feature needs them, always skippable. */
export const bodyMetricsSchema = z.object({
  sex: z.enum(['female', 'male', 'prefer_not_to_say']).optional(),
  heightCm: z.number().min(100).max(250).optional(),
  weightKg: z.number().min(25).max(350).optional(),
  maxHeartRate: z.number().int().min(120).max(230).optional(),
});
export type BodyMetricsInput = z.infer<typeof bodyMetricsSchema>;

export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(60),
    bio: z.string().max(280),
    isPrivate: z.boolean(),
    /** Let followers and club-mates see when you're working out right now. */
    shareLive: z.boolean(),
    units: z.enum(UNITS),
    timeZone: timeZoneSchema,
    /**
     * Storage keys from a direct upload (see `mediaKey`); null removes the photo.
     * The server answers 400 `invalid_media_key` unless the key is in the member's own folder.
     */
    avatarKey: z.string().nullable(),
    coverKey: z.string().nullable(),
    /** Who sees each profile section. Private accounts still limit everything to approved followers. */
    profilePrivacy: z
      .object({ orbit: z.enum(SECTION_AUDIENCE), insights: z.enum(SECTION_AUDIENCE), records: z.enum(SECTION_AUDIENCE) })
      .partial(),
    /** Simple or Detailed profile and Progress; follows the account to a new phone. */
    detailLevel: z.enum(DETAIL_LEVELS),
    /** Chat settings; any subset, merged into the stored settings. */
    messaging: z.object({ audience: z.enum(DM_AUDIENCE), readReceipts: z.boolean(), previews: z.boolean() }).partial(),
  })
  .partial();
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

// ---------------------------------------------------------------- messaging (Share)

export const MESSAGE_MAX = 2000;
export const GROUP_MAX_MEMBERS = 50;
export const MESSAGE_PHOTOS_MAX = 4;
/** Own messages can be edited for this long. */
export const MESSAGE_EDIT_MINUTES = 15;

/** Start a chat: find-or-create a direct chat, or create a group with you as owner. */
export const createConversationSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('direct'), userId: z.string().uuid() }),
  z.object({
    kind: z.literal('group'),
    title: z.string().trim().min(1).max(60),
    memberIds: z.array(z.string().uuid()).min(1).max(GROUP_MAX_MEMBERS - 1),
  }),
]);
export type CreateConversationInput = z.infer<typeof createConversationSchema>;

/** Your own view of a chat (pin, mute, archive); title and photo for group owners and admins. */
export const conversationPatchSchema = z
  .object({
    pinned: z.boolean(),
    muted: z.boolean(),
    archived: z.boolean(),
    title: z.string().trim().min(1).max(60),
    /** Storage key in your own folder, or null to remove. */
    photoKey: z.string().nullable(),
  })
  .partial();
export type ConversationPatch = z.infer<typeof conversationPatchSchema>;

export const shareRefSchema = z.object({ type: z.enum(SHARE_TYPES), id: z.string().min(1).max(120) });
export type ShareRef = z.infer<typeof shareRefSchema>;

export const sendMessageSchema = z
  .object({
    /** Chosen by the phone (uuid) so retries never double-send. */
    clientId: z.string().uuid(),
    kind: z.enum(['text', 'photo', 'share']),
    body: z.string().max(MESSAGE_MAX).default(''),
    /** Storage keys in your own folder (`users/{you}/chat/…`). */
    photoKeys: z.array(z.string()).max(MESSAGE_PHOTOS_MAX).default([]),
    share: shareRefSchema.nullable().default(null),
    replyToId: z.string().uuid().nullable().default(null),
  })
  .refine((m) => m.kind !== 'text' || m.body.trim().length > 0, { message: 'A text message needs text', path: ['body'] })
  .refine((m) => m.kind !== 'photo' || m.photoKeys.length > 0, { message: 'A photo message needs a photo', path: ['photoKeys'] })
  .refine((m) => m.kind !== 'share' || !!m.share, { message: 'A share needs something to share', path: ['share'] });
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

export const editMessageSchema = z.object({ body: z.string().trim().min(1).max(MESSAGE_MAX) });
export const reactionSchema = z.object({ reaction: z.enum(REACTIONS) });
export const readMarkSchema = z.object({ messageId: z.string().uuid() });
export const addMembersSchema = z.object({ userIds: z.array(z.string().uuid()).min(1).max(GROUP_MAX_MEMBERS - 1) });

/** Messages someone outside your audience may send before you accept (then 403 `request_pending`). */
export const REQUEST_MESSAGES_MAX = 3;
/** Chats you can pin at once (then 400 `too_many_pinned`). */
export const PINNED_CONVERSATIONS_MAX = 3;

/** GET /conversations. */
export const inboxQuerySchema = z.object({
  filter: z.enum(INBOX_FILTERS).default('all'),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type InboxQuery = z.infer<typeof inboxQuerySchema>;

/**
 * GET /conversations/:id/messages. `before` (or neither): newest first, up to 100.
 * `after`: oldest first for catching up, up to 200. Not both.
 */
export const messagesQuerySchema = z
  .object({
    before: z.string().uuid().optional(),
    after: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(200).optional(),
  })
  .refine((q) => !(q.before && q.after), { message: 'Use before or after, not both' });
export type MessagesQuery = z.infer<typeof messagesQuerySchema>;

/** POST /conversations/:id/messages/:mid/report. The body is optional; `reason` defaults to `other`. */
export const reportMessageSchema = z
  .object({
    reason: z.enum(['spam', 'harassment', 'hate', 'nudity', 'self_harm', 'misinformation', 'other']).default('other'),
    details: z.string().max(1000).optional(),
  })
  .default({ reason: 'other' });
export type ReportMessageInput = z.infer<typeof reportMessageSchema>;

/** PATCH /conversations/:id/members/:userId (group owner only). */
export const memberRoleSchema = z.object({ role: z.enum(['admin', 'member']) });

// ---------------------------------------------------------------- goals

export const goalInputSchema = z
  .object({
    metric: z.enum(GOAL_METRICS),
    period: z.enum(GOAL_PERIODS),
    /** distance_km in km; sessions, minutes, active_days as counts; run_5k_time and run_10k_time in seconds. */
    target: z.number().positive().max(100_000),
    /** Only sessions of this sport count; null for all. Ignored for run times. */
    sport: z.enum(SPORTS).nullable().default(null),
    /** Required for `by_date`: the local date to reach it by. */
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null),
  })
  .refine((g) => g.period !== 'by_date' || !!g.endsOn, { message: 'endsOn is required for by_date goals', path: ['endsOn'] })
  .refine((g) => !(g.metric === 'run_5k_time' || g.metric === 'run_10k_time') || g.period === 'by_date', { message: 'Run-time goals use by_date', path: ['period'] });
export type GoalInput = z.infer<typeof goalInputSchema>;

export const goalPatchSchema = z.object({ target: z.number().positive().max(100_000), endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(), archived: z.boolean() }).partial();
export type GoalPatch = z.infer<typeof goalPatchSchema>;

export const recapMonthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);

export const consentUpdateSchema = z.object({
  purpose: z.enum(CONSENT_PURPOSES),
  granted: z.boolean(),
  /** Version of the consent text the member saw. */
  version: z.string().min(1).max(20),
});
export type ConsentUpdateInput = z.infer<typeof consentUpdateSchema>;

// ---------------------------------------------------------------- activities

export const trackPointSchema = z.object({
  /** Unix epoch milliseconds. */
  t: z.number().int().positive(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  alt: z.number().nullable().optional(),
  /** Horizontal accuracy in metres as reported by the OS. */
  acc: z.number().nonnegative().nullable().optional(),
  hr: z.number().int().min(20).max(250).nullable().optional(),
});
export type TrackPointInput = z.infer<typeof trackPointSchema>;

export const createActivitySchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  sport: z.enum(SPORTS),
  source: z.enum(ACTIVITY_SOURCES),
  title: z.string().trim().max(120).optional(),
  description: z.string().max(2000).optional(),
  startedAt: z.iso.datetime({ offset: true }),
  timeZone: timeZoneSchema,
  /** Required for manual entries; computed from the track for recorded ones. */
  elapsedSeconds: z.number().int().min(1).max(7 * 24 * 3600).optional(),
  distanceMeters: z.number().min(0).max(1_000_000).optional(),
  visibility: z.enum(VISIBILITY).default('followers'),
  hideMap: z.boolean().default(false),
  perceivedEffort: z.number().int().min(1).max(10).optional(),
  gearId: z.uuid().optional(),
  sessionId: z.uuid().optional(),
  points: z.array(trackPointSchema).max(200_000).optional(),
  /** The record's id in its source (Apple Health, Health Connect, a device); imports are deduplicated by it. */
  externalId: z.string().min(1).max(200).optional(),
  /** The device that measured it, when known. */
  device: z
    .object({
      name: z.string().trim().min(1).max(80),
      manufacturer: z.string().trim().max(80).optional(),
      model: z.string().trim().max(80).optional(),
      kind: z.enum(DEVICE_KINDS).optional(),
    })
    .optional(),
  /** Heart rate measured by a device, for activities without a track. */
  avgHr: z.number().int().min(25).max(250).optional(),
  maxHr: z.number().int().min(25).max(250).optional(),
  /** Active energy measured by the device (kcal), used instead of an estimate. */
  deviceKcal: z.number().min(0).max(20_000).optional(),
  /** Heart-rate samples from a connected device, for live workouts without a GPS track (t = epoch ms). */
  heartRate: z.array(z.object({ t: z.number().int().min(0), bpm: z.number().int().min(20).max(250) })).max(50_000).optional(),
  /** Sets logged during a live strength workout. */
  sets: z
    .array(
      z.object({
        exercise: z.string().trim().min(1).max(80),
        setNo: z.number().int().min(1).max(500),
        reps: z.number().int().min(0).max(1000).optional(),
        weightKg: z.number().min(0).max(1000).optional(),
        durationSeconds: z.number().int().min(0).max(7200).optional(),
      }),
    )
    .max(500)
    .optional(),
}).refine((v) => !DEVICE_SOURCES.includes(v.source) || !!v.externalId, { message: 'Imported activities need the source record id', path: ['externalId'] });
export type CreateActivityInput = z.infer<typeof createActivitySchema>;

/** Completing a GymCraft/YogaCraft session creates exactly one activity per key. */
export const completeSessionSchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  startedAt: z.iso.datetime({ offset: true }),
  timeZone: timeZoneSchema,
  elapsedSeconds: z.number().int().min(30).max(6 * 3600),
  perceivedEffort: z.number().int().min(1).max(10).optional(),
  sets: z
    .array(
      z.object({
        exercise: z.string().min(1).max(80),
        setNo: z.number().int().min(1).max(50),
        reps: z.number().int().min(0).max(500).optional(),
        weightKg: z.number().min(0).max(500).optional(),
        durationSeconds: z.number().int().min(0).max(3600).optional(),
      }),
    )
    .max(200)
    .default([]),
});
export type CompleteSessionInput = z.infer<typeof completeSessionSchema>;

// ---------------------------------------------------------------- live

/** Sent about once a minute while a recording is running. */
export const liveHeartbeatSchema = z.object({
  sport: z.enum(SPORTS),
  startedAt: z.iso.datetime({ offset: true }),
  movingSeconds: z.number().int().min(0).max(24 * 3600),
  distanceM: z.number().min(0).max(500_000),
});
export type LiveHeartbeat = z.infer<typeof liveHeartbeatSchema>;

// ---------------------------------------------------------------- pacts

export const createPactSchema = z.object({
  name: z.string().trim().min(2).max(60),
  /** Active days each member commits to per week (Monday–Sunday). */
  daysPerWeek: z.number().int().min(1).max(7),
  /** Minutes of activity that make a day count. */
  minMinutes: z.number().int().min(10).max(120).default(20),
});
export type CreatePactInput = z.infer<typeof createPactSchema>;

export const joinPactSchema = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/) });

// ---------------------------------------------------------------- food

export const nutrientsSchema = z.object({
  kcal: z.number().min(0),
  proteinG: z.number().min(0).nullable(),
  carbsG: z.number().min(0).nullable(),
  fatG: z.number().min(0).nullable(),
  fiberG: z.number().min(0).nullable().optional(),
});
export type Nutrients = z.infer<typeof nutrientsSchema>;

export const createFoodEntrySchema = z
  .object({
    idempotencyKey: idempotencyKeySchema,
    localDate: localDateSchema,
    meal: z.enum(MEALS),
    eatenAt: z.iso.datetime({ offset: true }).optional(),
    foodId: z.uuid().optional(),
    customName: z.string().trim().min(1).max(120).optional(),
    /** Quantity in the chosen measure, e.g. 2 (rotis) or 150 (g). */
    quantity: z.number().positive().max(10_000),
    measureId: z.uuid().optional(),
    unit: z.string().min(1).max(30),
    grams: z.number().positive().max(10_000),
    nutrients: nutrientsSchema,
    source: z.enum(FOOD_ENTRY_SOURCES),
    isEstimate: z.boolean(),
    aiEstimateId: z.uuid().optional(),
    note: z.string().max(500).optional(),
  })
  .refine((v) => v.foodId || v.customName, { message: 'Provide foodId or customName' });
export type CreateFoodEntryInput = z.infer<typeof createFoodEntrySchema>;

export const updateFoodEntrySchema = z
  .object({
    meal: z.enum(MEALS).optional(),
    localDate: localDateSchema.optional(),
    /** When it was eaten; null clears it (the entry then sorts by when it was logged). */
    eatenAt: z.iso.datetime({ offset: true }).nullable().optional(),
    quantity: z.number().positive().max(10_000).optional(),
    unit: z.string().min(1).max(30).optional(),
    grams: z.number().positive().max(10_000).optional(),
    nutrients: nutrientsSchema.optional(),
    note: z.string().max(500).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });
export type UpdateFoodEntryInput = z.infer<typeof updateFoodEntrySchema>;

export const waterLogSchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  localDate: localDateSchema,
  ml: z.number().int().min(10).max(5000),
});
export type WaterLogInput = z.infer<typeof waterLogSchema>;

// ---------------------------------------------------------------- social

export const createPostSchema = z.object({
  type: z.enum(POST_TYPES).default('text'),
  body: z.string().trim().max(5000),
  /** Keys under `users/{me}/post/`; anything else is 400 `invalid_media_key`. */
  mediaKeys: z.array(z.string().max(300)).max(10).default([]),
  visibility: z.enum(VISIBILITY).default('followers'),
  linkedType: z.enum(['activity', 'session', 'club', 'milestone', 'challenge', 'personal_challenge', 'course', 'lesson', 'live_class', 'routine']).optional(),
  linkedId: z.uuid().optional(),
});
export type CreatePostInput = z.infer<typeof createPostSchema>;

export const createCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});
export type CreateCommentInput = z.infer<typeof createCommentSchema>;

/** Append-only. `privacy`: filmed or shown without agreeing; `child_safety`: a child at risk or the focus of a video. */
export const REPORT_REASONS = ['spam', 'harassment', 'hate', 'nudity', 'self_harm', 'misinformation', 'other', 'eating_disorder', 'dangerous', 'privacy', 'copyright', 'child_safety'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const reportSchema = z.object({
  /** A reel is a post. `story` is a 24-hour story; `life_story` a real story; `kind_word` a note sent on one. */
  targetType: z.enum(['post', 'comment', 'user', 'activity', 'story', 'life_story', 'kind_word']),
  targetId: z.uuid(),
  reason: z.enum(REPORT_REASONS),
  details: z.string().max(1000).optional(),
});
export type ReportInput = z.infer<typeof reportSchema>;

// ---------------------------------------------------------------- clubs & experts

export const checkinSchema = z.object({
  idempotencyKey: idempotencyKeySchema,
  taskId: z.uuid(),
  note: z.string().max(500).optional(),
  sourceRecordId: z.uuid().optional(),
});
export type CheckinInput = z.infer<typeof checkinSchema>;

export const expertRequestSchema = z.object({
  question: z.string().trim().min(10).max(2000),
  contactPref: z.enum(['in_app', 'email', 'phone']),
});
export type ExpertRequestInput = z.infer<typeof expertRequestSchema>;

export const enquirySchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email(),
  interest: z.enum(['member', 'expert', 'partner', 'investor']),
  message: z.string().trim().min(1).max(3000),
  phone: z.string().max(20).optional(),
});
export type EnquiryInput = z.infer<typeof enquirySchema>;

// ---------------------------------------------------------------- pagination

export const cursorQuerySchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type CursorQuery = z.infer<typeof cursorQuerySchema>;

// ---------------------------------------------------------------- my progress

/** `ProgressRange` in dto.ts: 4 weeks, 13 weeks or 52 weeks. */
export const PROGRESS_RANGES = ['4w', '3m', '1y'] as const;

/** GET /me/progress query. */
export const progressQuerySchema = z.object({
  range: z.enum(PROGRESS_RANGES).default('3m'),
  sport: z.enum(SPORTS).optional(),
});
export type ProgressQuery = z.infer<typeof progressQuerySchema>;

// ------------------------------------------------------------------ vault (Web3 demo)

export const claimStarterSchema = z.object({ class: z.enum(SNEAKER_CLASSES) });
export type ClaimStarterInput = z.infer<typeof claimStarterSchema>;

export const listSneakerSchema = z.object({ priceFtc: z.number().min(10).max(1_000_000) });

export const projenateSchema = z.object({
  parentA: z.string().uuid(),
  parentB: z.string().uuid(),
  postToFeed: z.boolean().default(true),
});
export type ProjenateInput = z.infer<typeof projenateSchema>;

export const buyItemSchema = z.object({ kind: z.enum(ITEM_KINDS), qty: z.number().int().min(1).max(10).default(1) });
export const useItemSchema = z.object({ kind: z.enum(ITEM_KINDS), sneakerId: z.string().uuid().optional() });

export const stakeSchema = z.object({ amount: z.number().positive().max(100_000_000) });

export const sendTokensSchema = z.object({
  asset: z.enum(TRANSFERABLE_ASSETS),
  amount: z.number().positive().max(100_000_000),
  handle: z.string().min(2).max(40),
});
export type SendTokensInput = z.infer<typeof sendTokensSchema>;

export const voteSchema = z.object({ choice: z.number().int().min(0).max(9) });

export const createProposalSchema = z.object({
  title: z.string().trim().min(6).max(120),
  body: z.string().trim().min(10).max(2000),
  days: z.number().int().min(1).max(30).default(7),
});
export type CreateProposalInput = z.infer<typeof createProposalSchema>;

export const ledgerQuerySchema = cursorQuerySchema.extend({ asset: z.enum(WEB3_ASSETS).optional() });

// ------------------------------------------------------------------ stories

export const STORY_BACKGROUNDS = ['bloom', 'dusk', 'mint', 'sunrise'] as const;

export const createStorySchema = z
  .object({
    kind: z.enum(['photo', 'text', 'activity']),
    mediaKey: z.string().min(1).max(300).optional(),
    body: z.string().trim().max(280).default(''),
    background: z.enum(STORY_BACKGROUNDS).optional(),
    activityId: z.string().uuid().optional(),
    visibility: z.enum(['everyone', 'followers']).default('followers'),
  })
  .refine((v) => (v.kind === 'photo' ? !!v.mediaKey : v.kind === 'activity' ? !!v.activityId : v.body.length > 0), {
    message: 'A photo story needs a photo, a text story needs text and an activity story needs an activity',
  });
export type CreateStoryInput = z.infer<typeof createStorySchema>;
