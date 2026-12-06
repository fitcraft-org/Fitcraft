/**
 * FitCraft relational schema (PostgreSQL + PostGIS).
 *
 * Rules enforced here, not just in the UI:
 * - every private record has an owner (`ownerId`) and is queried by owner;
 * - writes that create completions or scores carry a unique idempotency key;
 * - provenance (`source`) and verification are stored separately from totals;
 * - UTC instants plus the member's time zone / local date are both stored.
 */
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  date,
} from 'drizzle-orm/pg-core';
import {
  type AwarenessChapter,
  type AwarenessFormat,
  type AwarenessKind,
  type AwarenessSection,
  type RecipeDetail,
  type ChallengeGoal,
  type ChallengeLogKind,
  type ChallengeRule,
  type ChallengeStart,
  type ChallengeState,
  type ChallengeUnit,
  type CheckpointDay,
  type CheckpointInput,
  type ClassLanguage,
  type ClubKind,
  type Craft,
  type CraftAccess,
  type Equipment,
  type LessonChapter,
  type ConversationKind,
  type PlanAdjustment,
  type SessionAccess,
  type DetailLevel,
  type LifeStoryHelped,
  type LifeStoryMilestone,
  type LifeStoryPromptKey,
  type LifeStoryState,
  type LifeStoryTheme,
  type ReelExploreState,
  type ReelNextStepType,
  type ReelTopic,
  type TranslatedLifeStory,
  type DmAudience,
  type EvidenceRef,
  type MarathonFormat,
  type MarathonTier,
  type WinKind,
  type GoalMetric,
  type GoalPeriod,
  type InsightAction,
  type IntelDomain,
  type PlanItemKind,
  type PlanItemState,
  type ProfilePrivacy,
  type SleepSource,
  type Reaction,
  type SharedCard,
  ACTIVITY_SOURCES,
  CONSENT_PURPOSES,
  CONTENT_STATES,
  DIET_PREFS,
  ENROLMENT_STATES,
  EXPERIENCE,
  EXPERT_REQUEST_STATES,
  FOOD_ENTRY_SOURCES,
  GOALS,
  MEALS,
  MODERATION_STATES,
  POST_TYPES,
  SPORTS,
  TARGET_PROVENANCE,
  UNITS,
  USER_ROLES,
  VERIFICATION_STATES,
  VISIBILITY,
} from '@fitcraft/shared';

/** PostGIS geography line for routes (segment matching, heatmaps). */
const geographyLine = customType<{ data: string }>({
  dataType: () => 'geography(LineString, 4326)',
});

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () =>
  timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

// ------------------------------------------------------------------ enums

export const sportEnum = pgEnum('sport', SPORTS);
export const activitySourceEnum = pgEnum('activity_source', ACTIVITY_SOURCES);
export const verificationEnum = pgEnum('verification_state', VERIFICATION_STATES);
export const visibilityEnum = pgEnum('visibility', VISIBILITY);
export const goalEnum = pgEnum('goal', GOALS);
export const experienceEnum = pgEnum('experience', EXPERIENCE);
export const dietEnum = pgEnum('diet_pref', DIET_PREFS);
export const mealEnum = pgEnum('meal', MEALS);
export const foodSourceEnum = pgEnum('food_entry_source', FOOD_ENTRY_SOURCES);
export const consentPurposeEnum = pgEnum('consent_purpose', CONSENT_PURPOSES);
export const provenanceEnum = pgEnum('target_provenance', TARGET_PROVENANCE);
export const roleEnum = pgEnum('user_role', USER_ROLES);
export const contentStateEnum = pgEnum('content_state', CONTENT_STATES);
export const postTypeEnum = pgEnum('post_type', POST_TYPES);
export const moderationEnum = pgEnum('moderation_state', MODERATION_STATES);
export const expertRequestStateEnum = pgEnum('expert_request_state', EXPERT_REQUEST_STATES);
export const enrolmentStateEnum = pgEnum('enrolment_state', ENROLMENT_STATES);
export const unitsEnum = pgEnum('units', UNITS);
export const followStatusEnum = pgEnum('follow_status', ['pending', 'accepted']);
export const reportStateEnum = pgEnum('report_state', ['open', 'actioned', 'dismissed']);

// ------------------------------------------------------------------ users

/** `id` equals the auth provider's user id (Supabase auth.users.id). */
export const users = pgTable(
  'users',
  {
    id: uuid('id').primaryKey(),
    handle: text('handle').notNull(),
    displayName: text('display_name').notNull(),
    bio: text('bio'),
    avatarKey: text('avatar_key'),
    /** Profile cover photo; a key in the public `media` bucket, like `avatarKey`. */
    coverKey: text('cover_key'),
    role: roleEnum('role').notNull().default('member'),
    timeZone: text('time_zone').notNull().default('Asia/Kolkata'),
    units: unitsEnum('units').notNull().default('metric'),
    isPrivate: boolean('is_private').notNull().default(false),
    shareLive: boolean('share_live').notNull().default(true),
    /** Who sees each profile section (orbit, insights, records): everyone | followers | only_me. */
    profilePrivacy: jsonb('profile_privacy')
      .$type<ProfilePrivacy>()
      .notNull()
      .default(sql`'{"orbit":"everyone","insights":"everyone","records":"everyone"}'::jsonb`),
    /** simple | detailed; null until the member chooses. */
    detailLevel: text('detail_level').$type<DetailLevel>(),
    /** Who can start a chat with you directly: following (people you follow) | followers | everyone. Others land in Requests. */
    dmAudience: text('dm_audience').$type<DmAudience>().notNull().default('following'),
    /** Others see "Seen" on their messages; off also hides theirs from you. */
    readReceipts: boolean('read_receipts').notNull().default(true),
    /** Push notifications show the message text; off shows "New message". */
    messagePreviews: boolean('message_previews').notNull().default(true),
    /** Which kinds of records FitCraft Intelligence may read; all on until the member turns one off. */
    intelDomains: jsonb('intel_domains')
      .$type<Partial<Record<IntelDomain, boolean>>>()
      .notNull()
      .default(sql`'{"activity":true,"nutrition":true,"sleep_water":true,"body":true,"community":true}'::jsonb`),
    /** My Moments: up to five of the member's own photo post ids, in order (the first is the large one). */
    momentPostIds: jsonb('moment_post_ids').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** Demo and staff accounts are excluded from product metrics. */
    isDemo: boolean('is_demo').notNull().default(false),
    /** Premium (demo switch, no payment): when it was switched on; null when off. */
    premiumSince: timestamp('premium_since', { withTimezone: true }),
    /** Demo tools: Expert view over sample clubs (sample members only). */
    demoExpertView: boolean('demo_expert_view').notNull().default(false),
    onboardedAt: timestamp('onboarded_at', { withTimezone: true }),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('users_handle_uq').on(sql`lower(${t.handle})`)],
);

/** Private profile data. Never joined into public responses. */
export const healthProfiles = pgTable('health_profiles', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  goal: goalEnum('goal'),
  experience: experienceEnum('experience'),
  movementPrefs: text('movement_prefs').array().notNull().default(sql`'{}'::text[]`),
  minutesPerDay: smallint('minutes_per_day'),
  dietPref: dietEnum('diet_pref'),
  birthYear: smallint('birth_year'),
  sex: text('sex'),
  heightCm: real('height_cm'),
  maxHeartRate: smallint('max_heart_rate'),
  restingHeartRate: smallint('resting_heart_rate'),
  updatedAt: updatedAt(),
});

/** Append-only consent history; the latest row per purpose is current. */
export const consents = pgTable(
  'consents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    purpose: consentPurposeEnum('purpose').notNull(),
    granted: boolean('granted').notNull(),
    version: text('version').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('consents_user_purpose_idx').on(t.userId, t.purpose, t.createdAt)],
);

export const follows = pgTable(
  'follows',
  {
    followerId: uuid('follower_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    followeeId: uuid('followee_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: followStatusEnum('status').notNull().default('accepted'),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.followerId, t.followeeId] }), index('follows_followee_idx').on(t.followeeId)],
);

export const blocks = pgTable(
  'blocks',
  {
    blockerId: uuid('blocker_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    blockedId: uuid('blocked_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.blockerId, t.blockedId] })],
);

export const privacyZones = pgTable('privacy_zones', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  radiusM: integer('radius_m').notNull().default(200),
  createdAt: createdAt(),
});

// ------------------------------------------------------------------ activities

export const gear = pgTable('gear', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), // shoes | bike
  name: text('name').notNull(),
  distanceM: doublePrecision('distance_m').notNull().default(0),
  retiredAt: timestamp('retired_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const activities = pgTable(
  'activities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull(),
    sport: sportEnum('sport').notNull(),
    source: activitySourceEnum('source').notNull(),
    verification: verificationEnum('verification').notNull().default('unverified'),
    title: text('title').notNull(),
    description: text('description'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
    timeZone: text('time_zone').notNull(),
    localDate: date('local_date').notNull(),
    elapsedSeconds: integer('elapsed_seconds').notNull(),
    movingSeconds: integer('moving_seconds').notNull(),
    distanceM: doublePrecision('distance_m').notNull().default(0),
    elevationGainM: real('elevation_gain_m'),
    elevationLossM: real('elevation_loss_m'),
    avgSpeedMps: real('avg_speed_mps'),
    maxSpeedMps: real('max_speed_mps'),
    avgHr: smallint('avg_hr'),
    maxHr: smallint('max_hr'),
    kcalEstimate: integer('kcal_estimate'),
    kcalMethod: text('kcal_method'),
    perceivedEffort: smallint('perceived_effort'),
    visibility: visibilityEnum('visibility').notNull().default('followers'),
    hideMap: boolean('hide_map').notNull().default(false),
    /** Simplified, privacy-trimmed route for display. */
    polyline: text('polyline'),
    route: geographyLine('route'),
    splits: jsonb('splits').$type<unknown[]>(),
    bestEfforts: jsonb('best_efforts').$type<unknown[]>(),
    gearId: uuid('gear_id').references(() => gear.id, { onDelete: 'set null' }),
    sessionId: uuid('session_id'),
    externalId: text('external_id'),
    /** The device that measured it (imports and connected sensors). */
    deviceName: text('device_name'),
    deviceModel: text('device_model'),
    deviceKind: text('device_kind'),
    /** Proof of movement, set by the server: device | gps | in_app | self_reported. */
    trustLevel: text('trust_level').notNull().default('self_reported'),
    /** Checks that failed (e.g. speed_implausible); empty when clean. */
    proofFlags: jsonb('proof_flags').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    pointsRejected: integer('points_rejected'),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('activities_owner_idem_uq').on(t.ownerId, t.idempotencyKey),
    uniqueIndex('activities_owner_source_external_uq').on(t.ownerId, t.source, t.externalId).where(sql`${t.externalId} is not null`),
    index('activities_owner_started_idx').on(t.ownerId, t.startedAt),
    index('activities_owner_local_date_idx').on(t.ownerId, t.localDate),
  ],
);

/**
 * A saved route (Record › Follow a route): copied from one of your
 * activities (its privacy-trimmed line) or planned on the map. Private.
 */
export const routes = pgTable(
  'routes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** Google-encoded polyline, precision 5. */
    polyline: text('polyline').notNull(),
    distanceM: doublePrecision('distance_m').notNull(),
    climbM: real('climb_m'),
    sport: sportEnum('sport'),
    /** activity | planned */
    source: text('source').notNull(),
    activityId: uuid('activity_id').references(() => activities.id, { onDelete: 'set null' }),
    /** Elevation samples about every 50 m (metres), or null. */
    elevation: jsonb('elevation').$type<number[]>(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('routes_owner_created_idx').on(t.ownerId, t.createdAt)],
);

/** Snapped route plans from the routing service, shared by everyone and kept 7 days. Key: rounded points + profile + loop. */
export const routePlanCache = pgTable(
  'route_plan_cache',
  {
    key: text('key').primaryKey(),
    result: jsonb('result').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('route_plan_cache_created_idx').on(t.createdAt)],
);

/** Route plans that reached the routing service, per member per local day (limit 30). */
export const routePlanUsage = pgTable(
  'route_plan_usage',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    localDate: date('local_date').notNull(),
    requests: integer('requests').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.localDate] })],
);

/** Raw sensor streams, kept separately from the summary row (large). Private. */
export const activityStreams = pgTable('activity_streams', {
  activityId: uuid('activity_id')
    .primaryKey()
    .references(() => activities.id, { onDelete: 'cascade' }),
  /** Columnar arrays: { t: number[], lat: number[], lng: number[], alt: (number|null)[], hr: (number|null)[] } */
  data: jsonb('data').notNull().$type<Record<string, (number | null)[]>>(),
});

// ------------------------------------------------------------------ move library

export const sessions = pgTable(
  'sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').notNull(), // gym | yoga
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    goal: text('goal'),
    level: experienceEnum('level').notNull(),
    durationMinutes: smallint('duration_minutes').notNull(),
    equipment: text('equipment').array().notNull().default(sql`'{}'::text[]`),
    focus: text('focus').array().notNull().default(sql`'{}'::text[]`),
    prerequisites: text('prerequisites'),
    /** Ordered steps: { title, instructions, durationSeconds?, sets?, reps?, restSeconds?, mediaKey?, modification? } */
    steps: jsonb('steps').notNull().$type<unknown[]>(),
    coverKey: text('cover_key'),
    instructorId: uuid('instructor_id').references(() => users.id),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    state: contentStateEnum('state').notNull().default('draft'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('sessions_kind_state_idx').on(t.kind, t.state)],
);

export const exerciseSets = pgTable(
  'exercise_sets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    activityId: uuid('activity_id')
      .notNull()
      .references(() => activities.id, { onDelete: 'cascade' }),
    exercise: text('exercise').notNull(),
    setNo: smallint('set_no').notNull(),
    reps: smallint('reps'),
    weightKg: real('weight_kg'),
    durationSeconds: integer('duration_seconds'),
  },
  (t) => [index('exercise_sets_activity_idx').on(t.activityId)],
);

// ------------------------------------------------------------------ food

export const foods = pgTable(
  'foods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    localNames: text('local_names').array().notNull().default(sql`'{}'::text[]`),
    cuisine: text('cuisine'),
    /** ifct | usda | off | curated */
    dataSource: text('data_source').notNull(),
    sourceRef: text('source_ref'),
    barcode: text('barcode'),
    isVegetarian: boolean('is_vegetarian'),
    kcalPer100g: real('kcal_per_100g').notNull(),
    proteinPer100g: real('protein_per_100g'),
    carbsPer100g: real('carbs_per_100g'),
    fatPer100g: real('fat_per_100g'),
    fiberPer100g: real('fiber_per_100g'),
    sugarPer100g: real('sugar_per_100g'),
    sodiumMgPer100g: real('sodium_mg_per_100g'),
    /**
     * Food group for match sanity (grain, bread, legume, vegetable, fruit, dairy, egg, meat, fish,
     * nut, fat, sweet, drink, dish, snack, condiment, soup, other).
     */
    category: text('category'),
    /** Grams per millilitre as served (from USDA cup weights), for volumes seen in a photo. */
    densityGPerMl: real('density_g_per_ml'),
    /** One typical piece (a roti, an egg, a medium apple), for counted items. */
    typicalPieceG: real('typical_piece_g'),
    /** One typical serving, to keep photo estimates in a sane range. */
    servingG: real('serving_g'),
    reviewedBy: text('reviewed_by'),
    createdAt: createdAt(),
  },
  (t) => [
    index('foods_name_trgm_idx').using('gin', sql`${t.name} gin_trgm_ops`),
    uniqueIndex('foods_barcode_uq').on(t.barcode),
    index('foods_source_ref_idx').on(t.sourceRef),
  ],
);

/**
 * Other names for a food, for matching what the AI saw: Indian-language names
 * (Hindi, Tamil, Telugu, Bengali, Marathi, Gujarati, Kannada, Malayalam),
 * common English names and spelling variants. Stored lower-case.
 */
export const foodSynonyms = pgTable(
  'food_synonyms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** ISO 639-1 language of the name ('en', 'hi', 'ta', …); null for a spelling variant. */
    lang: text('lang'),
  },
  (t) => [
    uniqueIndex('food_synonyms_food_name_uq').on(t.foodId, t.name),
    index('food_synonyms_name_trgm_idx').using('gin', sql`${t.name} gin_trgm_ops`),
  ],
);

/**
 * A member's usual portion of a food, learned when they save a photo estimate
 * (exponential moving average of the grams they confirmed). Private.
 */
export const userFoodPortions = pgTable(
  'user_food_portions',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    grams: real('grams').notNull(),
    times: integer('times').notNull().default(1),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.foodId] })],
);

/** Household measures for a food, e.g. "1 roti" = 40 g, "1 katori" = 150 g. */
export const foodMeasures = pgTable(
  'food_measures',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    grams: real('grams').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
  },
  (t) => [index('food_measures_food_idx').on(t.foodId)],
);

export const foodEntries = pgTable(
  'food_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull(),
    localDate: date('local_date').notNull(),
    meal: mealEnum('meal').notNull(),
    eatenAt: timestamp('eaten_at', { withTimezone: true }),
    foodId: uuid('food_id').references(() => foods.id),
    name: text('name').notNull(),
    quantity: real('quantity').notNull(),
    unit: text('unit').notNull(),
    grams: real('grams').notNull(),
    kcal: real('kcal').notNull(),
    proteinG: real('protein_g'),
    carbsG: real('carbs_g'),
    fatG: real('fat_g'),
    fiberG: real('fiber_g'),
    source: foodSourceEnum('source').notNull(),
    isEstimate: boolean('is_estimate').notNull(),
    aiEstimateId: uuid('ai_estimate_id'),
    photoKey: text('photo_key'),
    note: text('note'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('food_entries_owner_idem_uq').on(t.ownerId, t.idempotencyKey),
    index('food_entries_owner_date_idx').on(t.ownerId, t.localDate),
  ],
);

export const waterLogs = pgTable(
  'water_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull(),
    localDate: date('local_date').notNull(),
    ml: integer('ml').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('water_logs_owner_idem_uq').on(t.ownerId, t.idempotencyKey),
    index('water_logs_owner_date_idx').on(t.ownerId, t.localDate),
  ],
);

export const weightLogs = pgTable(
  'weight_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    localDate: date('local_date').notNull(),
    weightKg: real('weight_kg').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('weight_logs_owner_date_uq').on(t.ownerId, t.localDate)],
);

export const targets = pgTable(
  'targets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    metric: text('metric').notNull(), // kcal | protein_g | water_ml | active_minutes | steps
    value: real('value').notNull(),
    provenance: provenanceEnum('provenance').notNull(),
    setBy: uuid('set_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('targets_owner_metric_uq').on(t.ownerId, t.metric)],
);

// ------------------------------------------------------------------ social

export const posts = pgTable(
  'posts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: postTypeEnum('type').notNull().default('text'),
    body: text('body').notNull().default(''),
    mediaKeys: text('media_keys').array().notNull().default(sql`'{}'::text[]`),
    visibility: visibilityEnum('visibility').notNull().default('followers'),
    linkedType: text('linked_type'),
    linkedId: uuid('linked_id'),
    clubId: uuid('club_id'),
    moderation: moderationEnum('moderation').notNull().default('visible'),
    isSponsored: boolean('is_sponsored').notNull().default(false),
    isDemo: boolean('is_demo').notNull().default(false),
    kudosCount: integer('kudos_count').notNull().default(0),
    cheerCount: integer('cheer_count').notNull().default(0),
    commentCount: integer('comment_count').notNull().default(0),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('posts_author_created_idx').on(t.authorId, t.createdAt),
    index('posts_created_idx').on(t.createdAt),
    index('posts_club_created_idx').on(t.clubId, t.createdAt),
  ],
);

export const kudos = pgTable(
  'kudos',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] })],
);

/** Cheers (the party popper): a "well done" kept apart from kudos, one per member per post. */
export const postCheers = pgTable(
  'post_cheers',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] })],
);

export const comments = pgTable(
  'comments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    moderation: moderationEnum('moderation').notNull().default('visible'),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('comments_post_created_idx').on(t.postId, t.createdAt)],
);

export const reports = pgTable(
  'reports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    reporterId: uuid('reporter_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetType: text('target_type').notNull(),
    targetId: uuid('target_id').notNull(),
    reason: text('reason').notNull(),
    details: text('details'),
    /** What the reported thing said when it was reported (chat messages can be edited or deleted later). */
    snapshot: text('snapshot'),
    state: reportStateEnum('state').notNull().default('open'),
    handledBy: uuid('handled_by').references(() => users.id),
    handledAt: timestamp('handled_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('reports_state_idx').on(t.state, t.createdAt),
    uniqueIndex('reports_reporter_target_uq').on(t.reporterId, t.targetType, t.targetId),
  ],
);

/** Who is working out right now; one row per member, refreshed while recording. */
export const liveStatus = pgTable('live_status', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  sport: sportEnum('sport').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull(),
  movingSeconds: integer('moving_seconds').notNull().default(0),
  distanceM: doublePrecision('distance_m').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** A small group's weekly commitment with one shared streak. */
export const pacts = pgTable('pacts', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  daysPerWeek: smallint('days_per_week').notNull(),
  minMinutes: smallint('min_minutes').notNull().default(20),
  inviteCode: text('invite_code').notNull().unique(),
  timeZone: text('time_zone').notNull(),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
});

export const pactMembers = pgTable(
  'pact_members',
  {
    pactId: uuid('pact_id')
      .notNull()
      .references(() => pacts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    joinedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.pactId, t.userId] }), index('pact_members_user_idx').on(t.userId)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // kudos | cheer | comment | follow | follow_request | follow_accepted | milestone | expert_request | pact_joined | pact_nudge | goal_reached | weekly_recap | challenge_invite | challenge_joined | challenge_won | circle_request | circle_approved | club_note
    actorId: uuid('actor_id').references(() => users.id, { onDelete: 'cascade' }),
    targetType: text('target_type'),
    targetId: uuid('target_id'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('notifications_user_created_idx').on(t.userId, t.createdAt)],
);

/**
 * Personal goals. `starts_on` is the local day the goal was set; week and month
 * goals repeat each period, `by_date` goals run from `starts_on` to `ends_on`.
 * `completed_at` is when the goal was last reached (at most once per period).
 */
export const goals = pgTable(
  'goals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    metric: text('metric').$type<GoalMetric>().notNull(),
    period: text('period').$type<GoalPeriod>().notNull(),
    target: doublePrecision('target').notNull(),
    sport: sportEnum('sport'),
    startsOn: date('starts_on').notNull(),
    endsOn: date('ends_on'),
    createdAt: createdAt(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [index('goals_user_archived_idx').on(t.userId, t.archivedAt)],
);

/** A short read of one finished Monday–Sunday week, written once and cached. */
export const weeklySummaries = pgTable(
  'weekly_summaries',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Monday of the week, in the member's time zone. */
    weekStart: date('week_start').notNull(),
    text: text('text').notNull(),
    source: text('source').$type<'ai' | 'rules'>().notNull(), // ai | rules
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('weekly_summaries_user_week_uq').on(t.userId, t.weekStart)],
);

export const devices = pgTable('devices', {
  token: text('token').primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  platform: text('platform').notNull(),
  createdAt: createdAt(),
});

// ------------------------------------------------------------------ clubs & programmes

/**
 * A club (FitCraft 2.0). `kind`: community (free discussion and check-ins),
 * expert (premium expert-led program) or transformation (free discussion plus a
 * premium 40-day cohort). `organiser_id` null means FitCraft runs it; otherwise
 * it is the verified expert who leads it. `member_count` counts active
 * `club_members`. Sample (demo) clubs have `is_demo`.
 */
export const clubs = pgTable(
  'clubs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    coverKey: text('cover_key'),
    accessTier: text('access_tier').notNull().default('free'), // free | paid (older app builds)
    programId: uuid('program_id'),
    ownerExpertId: uuid('owner_expert_id').references(() => users.id),
    state: contentStateEnum('state').notNull().default('draft'),
    /** Preview clubs are visible but not joinable. */
    isPreview: boolean('is_preview').notNull().default(false),
    memberCount: integer('member_count').notNull().default(0),
    kind: text('kind').$type<ClubKind>().notNull().default('community'),
    /** One short line: "Walk before work, together". */
    goal: text('goal').notNull().default(''),
    forWho: text('for_who').notNull().default(''),
    includes: jsonb('includes').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** 40-day clubs: what members track. */
    tracks: jsonb('tracks').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    city: text('city'),
    /** Null: FitCraft. Otherwise the expert who leads the club. */
    organiserId: uuid('organiser_id').references(() => users.id, { onDelete: 'set null' }),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('clubs_organiser_idx').on(t.organiserId), index('clubs_state_kind_idx').on(t.state, t.kind)],
);

/** "Days 1–10 · Build the habit": a stretch of a program, as shown on the program page. */
export interface ProgramPhase {
  from: number;
  to: number;
  title: string;
  body: string;
}

export const programs = pgTable('programs', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  durationDays: smallint('duration_days').notNull(),
  version: integer('version').notNull().default(1),
  rulesVersion: text('rules_version').notNull(),
  contentOwner: text('content_owner'),
  state: contentStateEnum('state').notNull().default('draft'),
  /** Phases for the program page; null uses the defaults for its length. */
  phases: jsonb('phases').$type<ProgramPhase[]>(),
  createdAt: createdAt(),
});

/**
 * Free membership of a club (its discussion). One row per member and club;
 * `left` keeps when they were in it. Enrolling in a club's program also makes
 * you a member.
 */
export const clubMembers = pgTable(
  'club_members',
  {
    clubId: uuid('club_id')
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').$type<'active' | 'left'>().notNull().default('active'),
    timeZone: text('time_zone').notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp('left_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.clubId, t.userId] }),
    index('club_members_user_status_idx').on(t.userId, t.status),
    index('club_members_club_status_idx').on(t.clubId, t.status, t.joinedAt),
  ],
);

/**
 * A fixed-start cohort of an expert-led or 40-day club. `starts_on` is day 1
 * in each member's own time zone; it takes enrolments until
 * COHORT_LATE_JOIN_DAYS after it starts. `capacity` null means no limit.
 */
export const clubCohorts = pgTable(
  'club_cohorts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clubId: uuid('club_id')
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    startsOn: date('starts_on').notNull(),
    capacity: smallint('capacity'),
    createdAt: createdAt(),
  },
  (t) => [index('club_cohorts_club_starts_idx').on(t.clubId, t.startsOn)],
);

export const programTasks = pgTable(
  'program_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id, { onDelete: 'cascade' }),
    programVersion: integer('program_version').notNull(),
    dayIndex: smallint('day_index').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    /** movement | food | habit | reflection | learn */
    taskType: text('task_type').notNull(),
    targetMinutes: smallint('target_minutes'),
    suggestedSessionId: uuid('suggested_session_id').references(() => sessions.id),
  },
  (t) => [uniqueIndex('program_tasks_day_uq').on(t.programId, t.programVersion, t.dayIndex, t.title)],
);

export const enrolments = pgTable(
  'enrolments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    clubId: uuid('club_id')
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    programId: uuid('program_id')
      .notNull()
      .references(() => programs.id),
    programVersion: integer('program_version').notNull(),
    startLocalDate: date('start_local_date').notNull(),
    timeZone: text('time_zone').notNull(),
    state: enrolmentStateEnum('state').notNull().default('active'),
    leftAt: timestamp('left_at', { withTimezone: true }),
    /** The fixed-start cohort, when there is one (otherwise self-paced). */
    cohortId: uuid('cohort_id').references(() => clubCohorts.id, { onDelete: 'set null' }),
    /** Premium enrolment (expert-led or a 40-day cohort): the expert reviews checkpoints. */
    premium: boolean('premium').notNull().default(false),
    /** The Day 20 choice: keep | lighter | harder (task minutes after day 20 follow PLAN_FACTOR). */
    plan: text('plan').$type<PlanAdjustment>().notNull().default('keep'),
    createdAt: createdAt(),
  },
  (t) => [
    index('enrolments_user_idx').on(t.userId),
    // At most one active enrolment per member per club.
    uniqueIndex('enrolments_active_uq').on(t.userId, t.clubId).where(sql`${t.state} = 'active'`),
    index('enrolments_club_state_idx').on(t.clubId, t.state),
    index('enrolments_cohort_idx').on(t.cohortId),
  ],
);

export const checkins = pgTable(
  'checkins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    enrolmentId: uuid('enrolment_id')
      .notNull()
      .references(() => enrolments.id, { onDelete: 'cascade' }),
    taskId: uuid('task_id')
      .notNull()
      .references(() => programTasks.id),
    dayIndex: smallint('day_index').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    note: text('note'),
    sourceRecordId: uuid('source_record_id'),
    /** True when checked in after the task's calendar day. */
    isLate: boolean('is_late').notNull().default(false),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('checkins_enrolment_task_uq').on(t.enrolmentId, t.taskId),
    uniqueIndex('checkins_idem_uq').on(t.enrolmentId, t.idempotencyKey),
  ],
);

/**
 * A program checkpoint (Day 0, 10, 20 or 40): the member's answers, saved again
 * while its window is open. Weight in `answers` is private: only the member,
 * and their expert when `shareWeight` is on. Premium enrolments can carry one
 * expert note; `note_sample` marks notes written for a sample club (demo).
 */
export const clubCheckpoints = pgTable(
  'club_checkpoints',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    enrolmentId: uuid('enrolment_id')
      .notNull()
      .references(() => enrolments.id, { onDelete: 'cascade' }),
    day: smallint('day').$type<CheckpointDay>().notNull(),
    answers: jsonb('answers').$type<CheckpointInput>().notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: updatedAt(),
    noteBody: text('note_body'),
    noteAuthorId: uuid('note_author_id').references(() => users.id, { onDelete: 'set null' }),
    noteAt: timestamp('note_at', { withTimezone: true }),
    noteSample: boolean('note_sample').notNull().default(false),
  },
  (t) => [uniqueIndex('club_checkpoints_enrolment_day_uq').on(t.enrolmentId, t.day)],
);

/**
 * A Circle: an invite-only group of 10–20 inside a club. The organiser
 * approves or declines each request. `conversation_id` is its private chat in
 * Share. `state`: active | closed.
 */
export const circles = pgTable(
  'circles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clubId: uuid('club_id')
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    purpose: text('purpose').notNull(),
    capacity: smallint('capacity').notNull(),
    organiserId: uuid('organiser_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    conversationId: uuid('conversation_id').references((): AnyPgColumn => conversations.id, { onDelete: 'set null' }),
    state: text('state').$type<'active' | 'closed'>().notNull().default('active'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [index('circles_club_state_idx').on(t.clubId, t.state), index('circles_organiser_state_idx').on(t.organiserId, t.state)],
);

/**
 * Who is in a Circle or asked to be. role: organiser | member. status: pending
 * | approved | declined | removed | left. Declined and removed members cannot
 * ask again. `sample` marks demo requests.
 */
export const circleMembers = pgTable(
  'circle_members',
  {
    circleId: uuid('circle_id')
      .notNull()
      .references(() => circles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<'organiser' | 'member'>().notNull().default('member'),
    status: text('status').$type<'pending' | 'approved' | 'declined' | 'removed' | 'left'>().notNull().default('pending'),
    note: text('note'),
    sample: boolean('sample').notNull().default(false),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.circleId, t.userId] }),
    index('circle_members_user_status_idx').on(t.userId, t.status),
    index('circle_members_circle_status_idx').on(t.circleId, t.status, t.requestedAt),
  ],
);

/** A private check-in inside a Circle; never on the public feed. */
export const circleCheckins = pgTable(
  'circle_checkins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    circleId: uuid('circle_id')
      .notNull()
      .references(() => circles.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    minutes: smallint('minutes'),
    createdAt: createdAt(),
  },
  (t) => [index('circle_checkins_circle_created_idx').on(t.circleId, t.createdAt)],
);

export const circleCheckinCheers = pgTable(
  'circle_checkin_cheers',
  {
    checkinId: uuid('checkin_id')
      .notNull()
      .references(() => circleCheckins.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.checkinId, t.userId] })],
);

/**
 * A live expert session on the expert's own meeting link (Meet, Zoom or
 * Jitsi). The link is only ever returned to eligible members while the
 * session is open or live. `access`: everyone | members | premium.
 */
export const clubSessions = pgTable(
  'club_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    clubId: uuid('club_id')
      .notNull()
      .references(() => clubs.id, { onDelete: 'cascade' }),
    expertId: uuid('expert_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    topic: text('topic').notNull(),
    description: text('description'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    durationMin: smallint('duration_min').notNull(),
    access: text('access').$type<SessionAccess>().notNull(),
    meetingUrl: text('meeting_url').notNull(),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('club_sessions_club_starts_idx').on(t.clubId, t.startsAt), index('club_sessions_starts_idx').on(t.startsAt)],
);

/** A member asked to be reminded; the app schedules the local notification. */
export const clubSessionReminders = pgTable(
  'club_session_reminders',
  {
    sessionId: uuid('session_id')
      .notNull()
      .references(() => clubSessions.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.userId] }), index('club_session_reminders_user_idx').on(t.userId)],
);

// ------------------------------------------------------------------ challenges

export const challenges = pgTable('challenges', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  description: text('description').notNull(),
  kind: text('kind').notNull(), // consistency | tgif | mandala
  organiser: text('organiser').notNull(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  timeZone: text('time_zone').notNull(),
  /** { qualifyingSports: string[], minMinutes: number, qualifyingSources: string[], dailyCap: number, targetDays: number } */
  rules: jsonb('rules').notNull().$type<{
    qualifyingSports: string[];
    qualifyingSources: string[];
    minMinutes: number;
    dailyCap: number;
    targetDays: number;
  }>(),
  rulesVersion: text('rules_version').notNull(),
  state: contentStateEnum('state').notNull().default('draft'),
  createdAt: createdAt(),
});

export const challengeEntries = pgTable(
  'challenge_entries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    challengeId: uuid('challenge_id')
      .notNull()
      .references(() => challenges.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    /** The post the member took the challenge from, if any; counts "joined from this post". */
    sourcePostId: uuid('source_post_id').references(() => posts.id, { onDelete: 'set null' }),
  },
  (t) => [
    uniqueIndex('challenge_entries_uq').on(t.challengeId, t.userId),
    index('challenge_entries_source_post_idx').on(t.sourcePostId),
  ],
);

// ------------------------------------------------------------------ personalised challenges and wins

/**
 * A personalised challenge: the goal and win rule everyone who joins shares.
 * It never holds anyone's body numbers: each participant's start and target
 * live on their own run. `target` is the value to reach, or the amount to
 * change when `target_is_change`. `win_condition` is the sentence the creator
 * agreed to (with their end date). `state`: open | closed (once the creator leaves).
 */
export const challengeDefs = pgTable(
  'challenge_defs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    creatorId: uuid('creator_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    goal: text('goal').$type<ChallengeGoal>().notNull(),
    title: text('title').notNull(),
    rule: text('rule').$type<ChallengeRule>().notNull(),
    unit: text('unit').$type<ChallengeUnit>().notNull(),
    target: doublePrecision('target').notNull(),
    targetIsChange: boolean('target_is_change').notNull().default(false),
    perWeek: smallint('per_week'),
    weeks: smallint('weeks').notNull(),
    /** ISO weekdays 1 (Mon) – 7 (Sun) that count by default. */
    days: integer('days').array().notNull(),
    variation: text('variation'),
    bodyData: boolean('body_data').notNull().default(false),
    winCondition: text('win_condition').notNull(),
    state: text('state').$type<'open' | 'closed'>().notNull().default('open'),
    createdAt: createdAt(),
  },
  (t) => [index('challenge_defs_creator_idx').on(t.creatorId, t.createdAt)],
);

/**
 * One member's run of a challenge: their own starting point, absolute goal,
 * dates (their local dates) and the days that count. Owner only; body values
 * never leave it. `source_post_id` is the post they took it from, if any.
 */
export const challengeRuns = pgTable(
  'challenge_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    defId: uuid('def_id')
      .notNull()
      .references(() => challengeDefs.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    startValue: doublePrecision('start_value'),
    goalValue: doublePrecision('goal_value').notNull(),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    days: integer('days').array().notNull(),
    state: text('state').$type<ChallengeState>().notNull().default('active'),
    startedFrom: text('started_from').$type<ChallengeStart>().notNull(),
    sourcePostId: uuid('source_post_id').references(() => posts.id, { onDelete: 'set null' }),
    withFriends: boolean('with_friends').notNull().default(false),
    wonOn: date('won_on'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('challenge_runs_def_user_uq').on(t.defId, t.userId),
    index('challenge_runs_user_state_idx').on(t.userId, t.state),
    index('challenge_runs_source_post_idx').on(t.sourcePostId),
  ],
);

/**
 * What a member logged on their run: a set, a check-in or a session. Recorded
 * activities and GymCraft sets are read from their own tables, never copied
 * here. `health` rows are the phone's step count for a day: one per run and
 * day, replaced on each post.
 */
export const challengeLogs = pgTable(
  'challenge_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => challengeRuns.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<ChallengeLogKind>().notNull(),
    value: doublePrecision('value').notNull(),
    localDate: date('local_date').notNull(),
    source: text('source').$type<'manual' | 'health'>().notNull().default('manual'),
    activityId: uuid('activity_id').references(() => activities.id, { onDelete: 'set null' }),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    index('challenge_logs_run_date_idx').on(t.runId, t.localDate),
    uniqueIndex('challenge_logs_health_day_uq').on(t.runId, t.localDate).where(sql`${t.source} = 'health'`),
  ],
);

/** People the creator invited (only people they follow). They still choose to join. */
export const challengeInvites = pgTable(
  'challenge_invites',
  {
    defId: uuid('def_id')
      .notNull()
      .references(() => challengeDefs.id, { onDelete: 'cascade' }),
    fromUser: uuid('from_user')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    toUser: uuid('to_user')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.defId, t.toUser] }), index('challenge_invites_to_idx').on(t.toUser)],
);

/**
 * My Wins: one badge per member and personal run or marathon edition
 * (`ref_id`). `result` may hold body numbers and is shown only to the owner
 * for body-data wins. `shared_numbers` records whether the shared post shows them.
 */
export const wins = pgTable(
  'wins',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<WinKind>().notNull(),
    title: text('title').notNull(),
    result: text('result').notNull(),
    completedOn: date('completed_on').notNull(),
    refId: uuid('ref_id').notNull(),
    marathon: jsonb('marathon').$type<{ format: MarathonFormat; tier: MarathonTier; rank: number | null; entrants: number }>(),
    bodyData: boolean('body_data').notNull().default(false),
    sharedPostId: uuid('shared_post_id').references(() => posts.id, { onDelete: 'set null' }),
    sharedNumbers: boolean('shared_numbers').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('wins_user_kind_ref_uq').on(t.userId, t.kind, t.refId),
    index('wins_user_completed_idx').on(t.userId, t.completedOn),
    index('wins_shared_post_idx').on(t.sharedPostId),
  ],
);

// ------------------------------------------------------------------ experts

export const experts = pgTable('experts', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  discipline: text('discipline').notNull(), // fitness_trainer | yoga_instructor | dietician | ...
  headline: text('headline').notNull(),
  biography: text('biography').notNull(),
  languages: text('languages').array().notNull().default(sql`'{}'::text[]`),
  areas: text('areas').array().notNull().default(sql`'{}'::text[]`),
  services: jsonb('services').notNull().$type<{ title: string; format: string; priceInr?: number }[]>(),
  credentials: jsonb('credentials').notNull().$type<{ title: string; issuer: string; year?: number }[]>(),
  availabilityNote: text('availability_note'),
  /** Verification is an admin decision with reviewer and date, never self-selected. */
  verifiedBy: uuid('verified_by').references(() => users.id),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  isListed: boolean('is_listed').notNull().default(false),
  createdAt: createdAt(),
});

export const expertRequests = pgTable(
  'expert_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requesterId: uuid('requester_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expertId: uuid('expert_id')
      .notNull()
      .references(() => experts.userId, { onDelete: 'cascade' }),
    question: text('question').notNull(),
    contactPref: text('contact_pref').notNull(),
    state: expertRequestStateEnum('state').notNull().default('submitted'),
    ownerAdminId: uuid('owner_admin_id').references(() => users.id),
    responseNote: text('response_note'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('expert_requests_requester_idx').on(t.requesterId), index('expert_requests_state_idx').on(t.state)],
);

// ------------------------------------------------------------------ AI

export const aiConversations = pgTable('ai_conversations', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  title: text('title'),
  retentionDays: smallint('retention_days').notNull().default(90),
  /** The Pulse insight the conversation was opened from, so chat uses the same facts. */
  insightId: uuid('insight_id').references((): AnyPgColumn => intelInsights.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const aiMessages = pgTable(
  'ai_messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => aiConversations.id, { onDelete: 'cascade' }),
    role: text('role').notNull(), // user | assistant
    /** Provider-native content blocks, appended as returned. */
    content: jsonb('content').notNull(),
    /** Records the answer was based on, for the "Based on" chips. */
    basedOn: jsonb('based_on').$type<string[]>(),
    model: text('model'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    createdAt: createdAt(),
  },
  (t) => [index('ai_messages_conversation_idx').on(t.conversationId, t.createdAt)],
);

/** Proposed record changes awaiting member confirmation. AI never writes directly. */
export const aiPendingActions = pgTable('ai_pending_actions', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  conversationId: uuid('conversation_id').references(() => aiConversations.id, { onDelete: 'cascade' }),
  kind: text('kind').notNull(), // meal_entry | plan_items | start_session | join_club
  payload: jsonb('payload').notNull(),
  state: text('state').notNull().default('proposed'), // proposed | confirmed | rejected | expired
  createdAt: createdAt(),
  resolvedAt: timestamp('resolved_at', { withTimezone: true }),
});

export const aiFoodEstimates = pgTable('ai_food_estimates', {
  id: uuid('id').primaryKey().defaultRandom(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  inputType: text('input_type').notNull(), // photo | text
  photoKey: text('photo_key'),
  model: text('model'),
  output: jsonb('output').notNull(),
  confirmed: boolean('confirmed').notNull().default(false),
  createdAt: createdAt(),
});

export const aiUsage = pgTable(
  'ai_usage',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    localDate: date('local_date').notNull(),
    feature: text('feature').notNull(), // chat | food_photo | food_text
    requests: integer('requests').notNull().default(0),
    inputTokens: integer('input_tokens').notNull().default(0),
    outputTokens: integer('output_tokens').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.localDate, t.feature] })],
);

// ------------------------------------------------------------------ operations

export const enquiries = pgTable('enquiries', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  phone: text('phone'),
  interest: text('interest').notNull(),
  message: text('message').notNull(),
  state: text('state').notNull().default('new'), // new | in_progress | closed
  ownerAdminId: uuid('owner_admin_id').references(() => users.id),
  createdAt: createdAt(),
});

export const adminAudit = pgTable(
  'admin_audit',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    actorId: uuid('actor_id')
      .notNull()
      .references(() => users.id),
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id').notNull(),
    detail: jsonb('detail'),
    createdAt: createdAt(),
  },
  (t) => [index('admin_audit_created_idx').on(t.createdAt)],
);


// ------------------------------------------------------------------ vault (Web3 demo)
// The FitCraft Demo Chain: a simulated ledger for the investor demo. Balances
// are the sum of ledger entries; every change also writes a simulated chain
// transaction so the app can show hashes and block numbers.

export const web3Wallets = pgTable('web3_wallets', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  address: text('address').notNull().unique(),
  starterClaimedAt: timestamp('starter_claimed_at', { withTimezone: true }),
  fitpointsAccruedAt: timestamp('fitpoints_accrued_at', { withTimezone: true }).notNull().defaultNow(),
  faucetAt: timestamp('faucet_at', { withTimezone: true }),
  /** Credited active kcal not yet minted into a whole BurnCredit (BurnCredit Standard v1). */
  kcalBank: doublePrecision('kcal_bank').notNull().default(0),
  createdAt: createdAt(),
});

export const web3Ledger = pgTable(
  'web3_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Null for the FitCraft treasury. */
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    asset: text('asset').notNull(), // FTC | PROFIT | BURN | FP
    amount: doublePrecision('amount').notNull(),
    reason: text('reason').notNull(),
    refType: text('ref_type'),
    refId: text('ref_id'),
    idempotencyKey: text('idempotency_key').unique(),
    txHash: text('tx_hash'),
    createdAt: createdAt(),
  },
  (t) => [index('web3_ledger_user_asset_idx').on(t.userId, t.asset), index('web3_ledger_user_created_idx').on(t.userId, t.createdAt)],
);

export const web3Txs = pgTable(
  'web3_txs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    hash: text('hash').notNull().unique(),
    block: integer('block').notNull(),
    kind: text('kind').notNull(),
    summary: text('summary').notNull(),
    fromAddr: text('from_addr').notNull(),
    toAddr: text('to_addr').notNull(),
    asset: text('asset'),
    amount: doublePrecision('amount'),
    tokenId: integer('token_id'),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    counterpartyId: uuid('counterparty_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('web3_txs_user_created_idx').on(t.userId, t.createdAt), index('web3_txs_token_idx').on(t.tokenId)],
);

/** A Marketplace collection card (the NFTs tab): "FitCraft Sneakers", its subtitle and hero photo. */
export const sneakerCollections = pgTable('sneaker_collections', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  subtitle: text('subtitle').notNull(),
  heroKey: text('hero_key'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * A sneaker model FitCraft sells in the Marketplace (the FitCraft Sneakers
 * collection). Buying one mints a sneaker with the model's class, rarity and
 * stats (`web3_sneakers.model_id`) until `minted` reaches `supply`. Listed by
 * `position`. Media columns hold a Storage key or an absolute https URL.
 */
export const sneakerModels = pgTable(
  'sneaker_models',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    collection: text('collection').notNull().default('FitCraft Sneakers'),
    sneakerClass: text('class').notNull(),
    rarity: text('rarity').notNull(),
    efficiency: real('efficiency').notNull(),
    luck: real('luck').notNull(),
    comfort: real('comfort').notNull(),
    resilience: real('resilience').notNull(),
    priceFtc: doublePrecision('price_ftc').notNull(),
    supply: integer('supply').notNull(),
    minted: integer('minted').notNull().default(0),
    imageKey: text('image_key'),
    galleryKeys: text('gallery_keys').array().notNull().default(sql`'{}'::text[]`),
    blurb: text('blurb').notNull(),
    position: smallint('position').notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('sneaker_models_position_idx').on(t.position), check('sneaker_models_minted_ck', sql`${t.minted} >= 0 and ${t.minted} <= ${t.supply}`)],
);

export const web3Sneakers = pgTable(
  'web3_sneakers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tokenId: integer('token_id').notNull().unique(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sneakerClass: text('class').notNull(),
    rarity: text('rarity').notNull(),
    level: smallint('level').notNull().default(1),
    efficiency: real('efficiency').notNull(),
    luck: real('luck').notNull(),
    comfort: real('comfort').notNull(),
    resilience: real('resilience').notNull(),
    durability: real('durability').notNull().default(100),
    projenations: smallint('projenations').notNull().default(0),
    soulbound: boolean('soulbound').notNull().default(false),
    equipped: boolean('equipped').notNull().default(false),
    parentA: integer('parent_a'),
    parentB: integer('parent_b'),
    hatchAt: timestamp('hatch_at', { withTimezone: true }),
    seed: integer('seed').notNull(),
    /** The Marketplace model it was minted from (its photo); null for starters, Projenation and Genesis sneakers. */
    modelId: uuid('model_id').references(() => sneakerModels.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('web3_sneakers_owner_idx').on(t.ownerId), index('web3_sneakers_model_idx').on(t.modelId)],
);

export const web3Items = pgTable(
  'web3_items',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    qty: integer('qty').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.userId, t.kind] })],
);

export const web3Boosts = pgTable(
  'web3_boosts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('web3_boosts_user_idx').on(t.userId, t.expiresAt)],
);

export const web3Listings = pgTable(
  'web3_listings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sneakerId: uuid('sneaker_id')
      .notNull()
      .references(() => web3Sneakers.id, { onDelete: 'cascade' }),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    priceFtc: doublePrecision('price_ftc').notNull(),
    status: text('status').notNull().default('active'), // active | sold | cancelled
    buyerId: uuid('buyer_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  (t) => [index('web3_listings_status_idx').on(t.status, t.createdAt), index('web3_listings_sneaker_idx').on(t.sneakerId)],
);

export const web3Marathons = pgTable('web3_marathons', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  tier: text('tier').notNull(), // mission | ambition
  format: text('format').notNull(), // tgif | mandala
  title: text('title').notNull(),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  entryFee: doublePrecision('entry_fee').notNull().default(0),
  sponsorPool: doublePrecision('sponsor_pool').notNull().default(0),
  settledAt: timestamp('settled_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const web3MarathonEntries = pgTable(
  'web3_marathon_entries',
  {
    marathonId: uuid('marathon_id')
      .notNull()
      .references(() => web3Marathons.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    rank: integer('rank'),
    score: doublePrecision('score'),
    payout: doublePrecision('payout'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    /** The target was met (set as soon as it is, kept at settlement). */
    completed: boolean('completed').notNull().default(false),
    /** "5.4 km accepted", "17 qualifying days": the edition's result for Marathon History, written at settlement. */
    result: text('result'),
    /** Ambition: when the member confirmed the fee, ranking and prize terms. */
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.marathonId, t.userId] }), index('web3_marathon_entries_user_idx').on(t.userId)],
);

export const web3Stakes = pgTable('web3_stakes', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  amount: doublePrecision('amount').notNull().default(0),
  updatedAt: updatedAt(),
});

export const web3Proposals = pgTable('web3_proposals', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  options: text('options').array().notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  createdBy: uuid('created_by')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  createdAt: createdAt(),
});

export const web3Votes = pgTable(
  'web3_votes',
  {
    proposalId: uuid('proposal_id')
      .notNull()
      .references(() => web3Proposals.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    choice: smallint('choice').notNull(),
    weight: doublePrecision('weight').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.proposalId, t.userId] })],
);

/** One row per activity the earning engine has looked at, eligible or not. */
export const web3Earnings = pgTable(
  'web3_earnings',
  {
    activityId: uuid('activity_id')
      .primaryKey()
      .references(() => activities.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    eligible: boolean('eligible').notNull(),
    reason: text('reason'),
    profit: doublePrecision('profit').notNull().default(0),
    burn: doublePrecision('burn').notNull().default(0),
    durabilityLoss: real('durability_loss').notNull().default(0),
    sneakerTokenId: integer('sneaker_token_id'),
    drop: text('drop'),
    /** BurnCredit Standard v1: evidence grade, the active energy, what was credited and the bank after. */
    burnGrade: text('burn_grade'),
    activeKcal: real('active_kcal'),
    creditedKcal: real('credited_kcal').notNull().default(0),
    kcalBankAfter: real('kcal_bank_after'),
    burnNote: text('burn_note'),
    attestationHash: text('attestation_hash'),
    txHash: text('tx_hash'),
    createdAt: createdAt(),
  },
  (t) => [index('web3_earnings_user_created_idx').on(t.userId, t.createdAt)],
);

// ------------------------------------------------------------------ marketplace (FitCraft Demo Chain)
//
// The Marketplace: sneaker models from FitCraft, other members' listings
// (`web3_listings`), $FTC packs and the Fitness Shop. Nothing is charged,
// minted on a real chain or shipped; FTC moves only on the ledger above.

/**
 * One row per FTC purchase made in the Marketplace (`kind`: model | listing |
 * pack), keyed by the member's idempotency key, so a replay returns the same
 * receipt. Packs are demo top-ups (nothing charged): `total` is the INR shown.
 */
export const marketPurchases = pgTable(
  'market_purchases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'model' | 'listing' | 'pack'>().notNull(),
    /** The model, listing or pack id. */
    refId: text('ref_id').notNull(),
    item: text('item').notNull(),
    currency: text('currency').$type<'FTC' | 'INR'>().notNull(),
    total: doublePrecision('total').notNull(),
    txHash: text('tx_hash'),
    sneakerId: uuid('sneaker_id').references(() => web3Sneakers.id, { onDelete: 'set null' }),
    idempotencyKey: text('idempotency_key').notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('market_purchases_user_key_uq').on(t.userId, t.idempotencyKey), index('market_purchases_user_kind_created_idx').on(t.userId, t.kind, t.createdAt)],
);

/**
 * A Fitness Shop product (demo: nothing is charged or shipped). `equipment`
 * is the `Equipment` tag a course needs it for ("Used in Yoga Foundations").
 * Media columns hold a Storage key or an absolute https URL.
 */
export const shopProducts = pgTable(
  'shop_products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    priceInr: integer('price_inr').notNull(),
    imageKey: text('image_key'),
    gallery: text('gallery').array().notNull().default(sql`'{}'::text[]`),
    blurb: text('blurb').notNull(),
    details: text('details').array().notNull().default(sql`'{}'::text[]`),
    equipment: text('equipment').$type<Equipment>(),
    position: smallint('position').notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('shop_products_category_position_idx').on(t.category, t.position)],
);

/** A demo order (`placed_demo`): recorded only, never charged or shipped. One per member and idempotency key. */
export const shopOrders = pgTable(
  'shop_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => shopProducts.id, { onDelete: 'cascade' }),
    qty: smallint('qty').notNull(),
    totalInr: integer('total_inr').notNull(),
    idempotencyKey: text('idempotency_key').notNull(),
    status: text('status').notNull().default('placed_demo'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('shop_orders_user_key_uq').on(t.userId, t.idempotencyKey), index('shop_orders_user_created_idx').on(t.userId, t.createdAt)],
);

// ------------------------------------------------------------------ stories

/** 24-hour stories: a photo, text on a gradient, or a shared activity. */
export const stories = pgTable(
  'stories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // photo | text | activity
    mediaKey: text('media_key'),
    body: text('body').notNull().default(''),
    background: text('background'),
    activityId: uuid('activity_id').references(() => activities.id, { onDelete: 'set null' }),
    visibility: visibilityEnum('visibility').notNull().default('followers'),
    /** A moderator's decision on a report: hidden or removed stories leave the row for everyone (0020). */
    moderation: moderationEnum('moderation').notNull().default('visible'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('stories_author_expires_idx').on(t.authorId, t.expiresAt), index('stories_expires_idx').on(t.expiresAt)],
);

export const storyViews = pgTable(
  'story_views',
  {
    storyId: uuid('story_id')
      .notNull()
      .references(() => stories.id, { onDelete: 'cascade' }),
    viewerId: uuid('viewer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    viewedAt: timestamp('viewed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storyId, t.viewerId] })],
);

// ------------------------------------------------------------------ messaging (Share)

/**
 * A chat. `direct` chats are unique per pair through `direct_key` (the two
 * user ids sorted and joined with ':'); groups have a title and an owner.
 * `last_message_at` is null until the first message.
 */
export const conversations = pgTable(
  'conversations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').$type<ConversationKind>().notNull(),
    title: text('title'),
    photoKey: text('photo_key'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    directKey: text('direct_key'),
    createdAt: createdAt(),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('conversations_direct_key_uq').on(t.directKey).where(sql`${t.directKey} is not null`),
    index('conversations_last_message_idx').on(t.lastMessageAt.desc(), t.id),
    index('conversations_created_by_idx').on(t.createdBy, t.createdAt),
  ],
);

/**
 * One row per person in a chat, with their own view of it.
 * role: owner | admin | member. status: active | request (someone outside
 * their audience started it) | pending (they started it, the other side has
 * not accepted) | declined | left. Only active, request and pending count as members.
 */
export const conversationMembers = pgTable(
  'conversation_members',
  {
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').$type<'owner' | 'admin' | 'member'>().notNull().default('member'),
    status: text('status').$type<'active' | 'request' | 'pending' | 'declined' | 'left'>().notNull().default('active'),
    /** Messages before this are not shown to them (and never count as unread). */
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
    lastReadMessageId: uuid('last_read_message_id').references((): AnyPgColumn => messages.id, { onDelete: 'set null' }),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }),
    pinnedAt: timestamp('pinned_at', { withTimezone: true }),
    muted: boolean('muted').notNull().default(false),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    /** When the one "wants to message you" push for a request was sent. */
    requestNotifiedAt: timestamp('request_notified_at', { withTimezone: true }),
  },
  (t) => [
    primaryKey({ columns: [t.conversationId, t.userId] }),
    // "My chats": the inbox reads a member's rows by status, then orders by the conversation's last message.
    index('conversation_members_user_status_idx').on(t.userId, t.status, t.conversationId),
  ],
);

/**
 * A chat message. `sender_id` is null for system lines. `client_id` is chosen
 * by the sender's phone so a retried send never doubles. `share` is the
 * `SharedCard` snapshot taken when it was sent. Deleting empties body, photos and share.
 */
export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    conversationId: uuid('conversation_id')
      .notNull()
      .references(() => conversations.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id').references(() => users.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id'),
    kind: text('kind').$type<'text' | 'photo' | 'share' | 'system'>().notNull(),
    body: text('body').notNull().default(''),
    photoKeys: text('photo_keys').array().notNull().default(sql`'{}'::text[]`),
    share: jsonb('share').$type<SharedCard>(),
    replyToId: uuid('reply_to_id').references((): AnyPgColumn => messages.id, { onDelete: 'set null' }),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index('messages_conversation_created_idx').on(t.conversationId, t.createdAt.desc()),
    uniqueIndex('messages_sender_client_uq').on(t.senderId, t.clientId).where(sql`${t.clientId} is not null`),
    index('messages_sender_created_idx').on(t.senderId, t.createdAt),
  ],
);

/** One reaction per person per message; a new one replaces the old. */
export const messageReactions = pgTable(
  'message_reactions',
  {
    messageId: uuid('message_id')
      .notNull()
      .references(() => messages.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reaction: text('reaction').$type<Reaction>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.messageId, t.userId] })],
);

// ------------------------------------------------------------------ sleep & intelligence

/**
 * A night of sleep, dated by the morning the member woke up (their time zone).
 * One row per night and source: a manual log and a Health Connect import of
 * the same night are kept apart, and posting again replaces that source's row.
 */
export const sleepLogs = pgTable(
  'sleep_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    localDate: date('local_date').notNull(),
    minutes: integer('minutes').notNull(),
    /** "23:10", local, when known. */
    bedtime: text('bedtime'),
    wakeTime: text('wake_time'),
    source: text('source').$type<SleepSource>().notNull().default('manual'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('sleep_logs_owner_date_source_uq').on(t.ownerId, t.localDate, t.source)],
);

/**
 * One observation produced by a fixed rule over the member's own records. The
 * fingerprint (rule + the facts it states) keeps an identical observation from
 * being created twice. `domains` lists the kinds of records it read, so turning
 * one off withdraws it. Owner only.
 */
export const intelInsights = pgTable(
  'intel_insights',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ruleKey: text('rule_key').notNull(),
    category: text('category').notNull(),
    title: text('title').notNull(),
    observation: text('observation').notNull(),
    meaning: text('meaning'),
    action: jsonb('action').$type<InsightAction>().notNull(),
    evidence: jsonb('evidence').$type<EvidenceRef[]>().notNull(),
    why: text('why').notNull(),
    limits: text('limits'),
    windowStart: date('window_start').notNull(),
    windowEnd: date('window_end').notNull(),
    confidence: text('confidence').notNull(),
    score: real('score').notNull(),
    fingerprint: text('fingerprint').notNull(),
    domains: text('domains').array().$type<IntelDomain[]>().notNull(),
    /** First time it was the Pulse. */
    shownAt: timestamp('shown_at', { withTimezone: true }),
    /** Until then it may stay the Pulse; after it, the same observation is no longer news. */
    reviewAfter: timestamp('review_after', { withTimezone: true }),
    withdrawnAt: timestamp('withdrawn_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('intel_insights_owner_fingerprint_uq').on(t.ownerId, t.fingerprint),
    index('intel_insights_owner_created_idx').on(t.ownerId, t.createdAt),
  ],
);

/** What the member said about an insight: useful | not_useful | dismissed | accepted. The latest counts. */
export const intelFeedback = pgTable(
  'intel_feedback',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    insightId: uuid('insight_id')
      .notNull()
      .references(() => intelInsights.id, { onDelete: 'cascade' }),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('intel_feedback_owner_created_idx').on(t.ownerId, t.createdAt), index('intel_feedback_insight_idx').on(t.insightId)],
);

/** A step of the Intelligent Plan. Created only when the member accepts it. */
export const intelPlanItems = pgTable(
  'intel_plan_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<PlanItemKind>().notNull(),
    title: text('title').notNull(),
    detail: text('detail'),
    localDate: date('local_date').notNull(),
    minutes: integer('minutes'),
    state: text('state').$type<PlanItemState>().notNull().default('accepted'),
    sourceInsightId: uuid('source_insight_id').references(() => intelInsights.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('intel_plan_items_owner_date_idx').on(t.ownerId, t.localDate)],
);

/** Privacy-safe usage events: what was seen and opened. Never health values. */
export const intelEvents = pgTable(
  'intel_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(), // pulse_view | pulse_open | action | feedback
    insightId: uuid('insight_id').references(() => intelInsights.id, { onDelete: 'set null' }),
    ruleKey: text('rule_key'),
    createdAt: createdAt(),
  },
  (t) => [index('intel_events_owner_created_idx').on(t.ownerId, t.createdAt)],
);

/**
 * The member's current Pulse, so Profile does not recompute it on every open.
 * `stamp` summarises the source records (counts and latest changes) and the
 * member's local day; a different stamp or an age over 24 hours means recompute.
 */
export const intelPulses = pgTable('intel_pulses', {
  ownerId: uuid('owner_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  state: text('state').notNull(),
  insightId: uuid('insight_id').references(() => intelInsights.id, { onDelete: 'set null' }),
  /** The Pulse as served, for the states without an insight row. */
  pulse: jsonb('pulse').notNull(),
  stamp: text('stamp').notNull(),
  computedAt: timestamp('computed_at', { withTimezone: true }).notNull(),
});

// ------------------------------------------------------------------ activity page: YogaCraft and GymCraft

/**
 * A YogaCraft or GymCraft course: lessons in order, taught by an expert (a
 * member with an `experts` row; FitCraft when `teacher_id` is null). `access`:
 * free | premium (Premium is a demo switch, no payment). Published courses are
 * listed by `position` within their craft. Media columns hold a Storage key or
 * an absolute https URL. Sample (demo) courses have `is_demo`.
 */
export const courses = pgTable(
  'courses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    craft: text('craft').$type<Craft>().notNull(),
    title: text('title').notNull(),
    /** One line on what you get: "Hold standing poses with steady breath". */
    outcome: text('outcome').notNull(),
    summary: text('summary').notNull(),
    /** GymCraft: the goal in one sentence ("Your first strict pull-up"). */
    goal: text('goal'),
    level: experienceEnum('level').notNull(),
    access: text('access').$type<CraftAccess>().notNull().default('free'),
    language: text('language').$type<ClassLanguage>().notNull().default('en'),
    teacherId: uuid('teacher_id').references(() => users.id, { onDelete: 'set null' }),
    coverUrl: text('cover_url'),
    equipment: text('equipment').array().$type<Equipment[]>().notNull().default(sql`'{}'::text[]`),
    /** GymCraft teaches the skill; Challenges tracks the target. */
    challengeHint: jsonb('challenge_hint').$type<{ title: string; goalLabel: string }>(),
    position: smallint('position').notNull().default(0),
    state: contentStateEnum('state').notNull().default('draft'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('courses_craft_state_position_idx').on(t.craft, t.state, t.position)],
);

/**
 * A lesson of a course, 1-based `position`. `video` lessons (YogaCraft) play a
 * teacher-led video with chapters; `guided` lessons (GymCraft) are a session
 * with steps, sets and reps (`session_id`).
 */
export const courseLessons = pgTable(
  'course_lessons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    position: smallint('position').notNull(),
    title: text('title').notNull(),
    summary: text('summary').notNull().default(''),
    kind: text('kind').$type<'video' | 'guided'>().notNull(),
    sessionId: uuid('session_id').references(() => sessions.id, { onDelete: 'set null' }),
    videoUrl: text('video_url'),
    posterUrl: text('poster_url'),
    chapters: jsonb('chapters').$type<LessonChapter[]>().notNull().default(sql`'[]'::jsonb`),
    durationSeconds: integer('duration_seconds').notNull(),
    equipment: text('equipment').array().$type<Equipment[]>().notNull().default(sql`'{}'::text[]`),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('course_lessons_course_position_uq').on(t.courseId, t.position), index('course_lessons_session_idx').on(t.sessionId)],
);

/**
 * A member's place in a course. `current_position` is the lesson to do next
 * (the last one once finished); `done_count` counts lessons finished, once
 * each (repeats and adjusted practices never count).
 */
export const courseProgress = pgTable(
  'course_progress',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    courseId: uuid('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    currentPosition: smallint('current_position').notNull().default(1),
    doneCount: smallint('done_count').notNull().default(0),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.courseId] })],
);

/** Each craft keeps its own current course (YogaCraft and GymCraft are separate). */
export const craftState = pgTable(
  'craft_state',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    craft: text('craft').$type<Craft>().notNull(),
    currentCourseId: uuid('current_course_id').references(() => courses.id, { onDelete: 'set null' }),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.craft] })],
);

/** Where a member's lesson video resumes, seconds. Private. */
export const lessonPositions = pgTable(
  'lesson_positions',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lessonId: uuid('lesson_id')
      .notNull()
      .references(() => courseLessons.id, { onDelete: 'cascade' }),
    seconds: integer('seconds').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.lessonId] })],
);

/**
 * A completed lesson: one per activity (the activity's idempotency key makes a
 * retry safe). `adjusted` practices (a shorter "Adjust today's practice") are
 * saved but never move progress or the saved position.
 */
export const lessonRuns = pgTable(
  'lesson_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lessonId: uuid('lesson_id')
      .notNull()
      .references(() => courseLessons.id, { onDelete: 'cascade' }),
    activityId: uuid('activity_id')
      .notNull()
      .references(() => activities.id, { onDelete: 'cascade' }),
    adjusted: boolean('adjusted').notNull().default(false),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('lesson_runs_activity_uq').on(t.activityId),
    index('lesson_runs_user_lesson_idx').on(t.userId, t.lessonId),
    index('lesson_runs_user_completed_idx').on(t.userId, t.completedAt),
  ],
);

/** Lesson activity that is not a completion: watching a form video (`watched`). Never creates an activity. */
export const lessonEvents = pgTable(
  'lesson_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    lessonId: uuid('lesson_id').references(() => courseLessons.id, { onDelete: 'cascade' }),
    exerciseId: uuid('exercise_id').references((): AnyPgColumn => exercises.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'watched'>().notNull().default('watched'),
    seconds: integer('seconds').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('lesson_events_user_created_idx').on(t.userId, t.createdAt)],
);

/** The GymCraft exercise library: form cues, a poster and a looping demonstration. */
export const exercises = pgTable('exercises', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  muscles: text('muscles').array().notNull().default(sql`'{}'::text[]`),
  equipment: text('equipment').array().$type<Equipment[]>().notNull().default(sql`'{}'::text[]`),
  cues: text('cues').array().notNull().default(sql`'{}'::text[]`),
  posterUrl: text('poster_url'),
  videoUrl: text('video_url'),
  /** weight_reps | reps | time */
  measure: text('measure').$type<'weight_reps' | 'reps' | 'time'>().notNull(),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: createdAt(),
});

/**
 * A weekly live class: on these ISO weekdays (1 = Monday) at `local_time` in
 * `time_zone`. Its classes are `live_classes` rows, made ahead from the series.
 */
export const liveClassSeries = pgTable(
  'live_class_series',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    craft: text('craft').$type<Craft>().notNull(),
    teacherId: uuid('teacher_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    weekdays: smallint('weekdays').array().$type<number[]>().notNull(),
    /** "06:30". */
    localTime: text('local_time').notNull(),
    timeZone: text('time_zone').notNull(),
    durationMin: smallint('duration_min').notNull(),
    language: text('language').$type<ClassLanguage>().notNull(),
    level: experienceEnum('level').notNull(),
    access: text('access').$type<CraftAccess>().notNull(),
    /** The teacher's own meeting link (Meet, Zoom or Jitsi). */
    meetingUrl: text('meeting_url').notNull(),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('live_class_series_craft_idx').on(t.craft)],
);

/**
 * One live class on the teacher's meeting link. The link is only ever
 * returned to eligible members while the class is open or live, and the replay
 * only once it has ended. `cancelled_at` marks a cancelled class.
 */
export const liveClasses = pgTable(
  'live_classes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    seriesId: uuid('series_id').references(() => liveClassSeries.id, { onDelete: 'cascade' }),
    craft: text('craft').$type<Craft>().notNull(),
    teacherId: uuid('teacher_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    durationMin: smallint('duration_min').notNull(),
    language: text('language').$type<ClassLanguage>().notNull(),
    level: experienceEnum('level').notNull(),
    access: text('access').$type<CraftAccess>().notNull(),
    meetingUrl: text('meeting_url').notNull(),
    replayUrl: text('replay_url'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index('live_classes_craft_starts_idx').on(t.craft, t.startsAt), uniqueIndex('live_classes_series_starts_uq').on(t.seriesId, t.startsAt)],
);

/** A member asked to be reminded of one class, or of every class in a series. The app schedules the notification. */
export const liveClassReminders = pgTable(
  'live_class_reminders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    classId: uuid('class_id').references(() => liveClasses.id, { onDelete: 'cascade' }),
    seriesId: uuid('series_id').references(() => liveClassSeries.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('live_class_reminders_user_class_uq').on(t.userId, t.classId),
    uniqueIndex('live_class_reminders_user_series_uq').on(t.userId, t.seriesId),
    check('live_class_reminders_one_target_ck', sql`("class_id" is null) <> ("series_id" is null)`),
  ],
);

/** GymCraft "Save this routine": a guided session kept for later. */
export const savedRoutines = pgTable(
  'saved_routines',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.sessionId] })],
);

// ------------------------------------------------------------------ awareness (Home → fourth dot)
//
// A curated health-knowledge hub: specialist talks, conferences, podcasts,
// research and recipes, grouped into browse sections and curated topics.
// Content only: nothing here belongs to a member, and searches are never
// stored or logged (see modules/awareness).

/** The part of a topic page an item fills (`aw_topic_items.role`). */
export type AwarenessTopicRole = 'medicine' | 'research' | 'ayurveda' | 'yoga' | 'food_science' | 'podcast' | 'recipe';

/**
 * A person in Awareness content: a specialist, practitioner, teacher,
 * scientist, dietitian or host. Not a member account. `avatar_key` holds a
 * Storage key or an absolute https URL. Sample (demo) people have `is_demo`.
 */
export const awSpeakers = pgTable('aw_speakers', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  /** "Dermatologist", "Ayurveda practitioner", "Yoga teacher". */
  role: text('role').notNull(),
  /** "MD, Dermatology"; optional. */
  credentials: text('credentials'),
  avatarKey: text('avatar_key'),
  isDemo: boolean('is_demo').notNull().default(false),
  createdAt: createdAt(),
});

/**
 * One piece of Awareness content. `kind`: video | conference | podcast |
 * research | recipe; `format` is how it is labelled (AWARENESS_FORMATS);
 * `section` is its browse section (null for conferences, podcasts and
 * research). `speaker_id` is the main speaker (a podcast's guest); `panel`
 * holds the other speakers' ids in order (a conference panel, a podcast's
 * host). Conferences carry `organiser` and `date`; research carries
 * `publication`, `year` and the original (`source_*`); a video may name the
 * study it discusses (`study_*`). Media columns hold a Storage key or an
 * absolute https URL. `position` orders items within their section.
 */
export const awItems = pgTable(
  'aw_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').$type<AwarenessKind>().notNull(),
    format: text('format').$type<AwarenessFormat>().notNull(),
    section: text('section').$type<AwarenessSection>(),
    title: text('title').notNull(),
    /** "Dermatology", "Ayurveda", "Food Science". */
    subject: text('subject'),
    summary: text('summary').notNull().default(''),
    /** ISO 639-1. */
    language: text('language').notNull().default('en'),
    durationSeconds: integer('duration_seconds'),
    speakerId: uuid('speaker_id').references(() => awSpeakers.id, { onDelete: 'set null' }),
    panel: uuid('panel').array().notNull().default(sql`'{}'::uuid[]`),
    organiser: text('organiser'),
    /** Conferences and podcasts: the local date it took place or came out. */
    date: date('date'),
    publication: text('publication'),
    year: smallint('year'),
    sourceName: text('source_name'),
    sourceUrl: text('source_url'),
    studyName: text('study_name'),
    studyUrl: text('study_url'),
    videoKey: text('video_key'),
    posterKey: text('poster_key'),
    chapters: jsonb('chapters').$type<AwarenessChapter[]>().notNull().default(sql`'[]'::jsonb`),
    recipe: jsonb('recipe').$type<RecipeDetail>(),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    position: smallint('position').notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('aw_items_section_position_idx').on(t.section, t.position), index('aw_items_kind_published_idx').on(t.kind, t.publishedAt)],
);

/**
 * A curated topic ("Hair fall"). `aliases` are stored already normalised
 * (`normaliseConcern`: "hair fall", "Hairfall" and "HAIRFALL" are all
 * "hairfall"). `red_flags` are the plain signs that mean seeing a doctor.
 * The plan is a club in Clubs (`plan_club_slug`) and, when the topic links
 * straight to its programme page, `plan_program_slug` (programmes are
 * addressed by their club's slug: `/clubs/:slug/program`).
 */
export const awTopics = pgTable(
  'aw_topics',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    /** One calm sentence on what the topic covers. */
    summary: text('summary').notNull(),
    aliases: text('aliases').array().notNull().default(sql`'{}'::text[]`),
    redFlags: text('red_flags').array().notNull().default(sql`'{}'::text[]`),
    popular: boolean('popular').notNull().default(false),
    position: smallint('position').notNull().default(0),
    planClubSlug: text('plan_club_slug'),
    planProgramSlug: text('plan_program_slug'),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('aw_topics_popular_position_idx').on(t.popular, t.position)],
);

/**
 * An item on a topic's page, in `position` order within its `role`. Podcast
 * links carry the `chapter` that answers the topic.
 */
export const awTopicItems = pgTable(
  'aw_topic_items',
  {
    topicId: uuid('topic_id')
      .notNull()
      .references(() => awTopics.id, { onDelete: 'cascade' }),
    itemId: uuid('item_id')
      .notNull()
      .references(() => awItems.id, { onDelete: 'cascade' }),
    role: text('role').$type<AwarenessTopicRole>().notNull(),
    position: smallint('position').notNull().default(0),
    chapter: jsonb('chapter').$type<AwarenessChapter>(),
  },
  (t) => [primaryKey({ columns: [t.topicId, t.itemId] }), index('aw_topic_items_item_idx').on(t.itemId)],
);

// ------------------------------------------------------------------ explore: reels and real stories

/**
 * A reel: a post (`type: 'reel'`) with a short vertical video, one row per
 * post. The caption, visibility, moderation, cheers, comments and soft delete
 * live on the post. `video_key` is in the public `reels` bucket (an absolute
 * https URL for sample reels); `poster_key` in `media` (kind `reel`).
 * `activity_id` is the author's own activity: the stats line is built from it
 * at view time, only when `show_stats` and only for viewers who may see the
 * activity. `next_step_*` is the one next-step button (validated like a
 * post's link).
 */
export const reels = pgTable(
  'reels',
  {
    postId: uuid('post_id')
      .primaryKey()
      .references(() => posts.id, { onDelete: 'cascade' }),
    videoKey: text('video_key').notNull(),
    posterKey: text('poster_key'),
    durationSeconds: real('duration_seconds').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    topics: text('topics').array().$type<ReelTopic[]>().notNull().default(sql`'{}'::text[]`),
    activityId: uuid('activity_id').references(() => activities.id, { onDelete: 'set null' }),
    showStats: boolean('show_stats').notNull().default(true),
    allowComments: boolean('allow_comments').notNull().default(true),
    nextStepType: text('next_step_type').$type<ReelNextStepType>(),
    nextStepId: uuid('next_step_id'),
    /** Soft trim: the part of the file the reel plays (seconds); null = the whole file. `duration_seconds` is the file's length. */
    trimStart: real('trim_start'),
    trimEnd: real('trim_end'),
    /** Whether the reel may appear in Explore (followers, profiles and the feed never depend on it). Existing reels were backfilled `approved`. */
    exploreState: text('explore_state').$type<ReelExploreState>().notNull().default('pending'),
    /** Why the automatic check flagged it: risky-claim codes and `ai:{label}`. For moderators. */
    exploreFlags: jsonb('explore_flags').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    /** Shown to the author when held: the moderator's note or the automatic reason. */
    exploreNote: text('explore_note'),
    exploreReviewedBy: uuid('explore_reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    exploreReviewedAt: timestamp('explore_reviewed_at', { withTimezone: true }),
    /** The author asked verified experts for a form check. */
    askFormCheck: boolean('ask_form_check').notNull().default(false),
    /** Set when this reel is a verified expert's form check on another reel (that reel's post id). */
    replyTo: uuid('reply_to').references((): AnyPgColumn => posts.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [
    index('reels_created_idx').on(t.createdAt, t.postId),
    index('reels_activity_idx').on(t.activityId),
    index('reels_explore_state_idx').on(t.exploreState, t.createdAt),
    index('reels_reply_to_idx').on(t.replyTo, t.createdAt),
  ],
);

/**
 * One row per viewer and reel (your own views are not counted). The first
 * view and the first finish keep their time, so a ranked page taken "as of" a
 * moment never shifts under the cursor.
 */
export const reelViews = pgTable(
  'reel_views',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    viewerId: uuid('viewer_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    watchedSeconds: real('watched_seconds').notNull().default(0),
    finished: boolean('finished').notNull().default(false),
    firstViewedAt: timestamp('first_viewed_at', { withTimezone: true }).notNull().defaultNow(),
    lastViewedAt: timestamp('last_viewed_at', { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.postId, t.viewerId] }), index('reel_views_viewer_idx').on(t.viewerId, t.firstViewedAt)],
);

/** Saved posts (Explore › Reels › Saved), one per member and post. Private to the member. */
export const postSaves = pgTable(
  'post_saves',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] }), index('post_saves_user_created_idx').on(t.userId, t.createdAt)],
);

/** A member's named group of saved reels ("Save to"). Private. "All saved" is `post_saves` itself. */
export const reelCollections = pgTable(
  'reel_collections',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('reel_collections_owner_idx').on(t.ownerId, t.updatedAt)],
);

/** A reel (post) in a collection. Always also in the owner's `post_saves`; unsaving removes it from every collection. */
export const reelCollectionItems = pgTable(
  'reel_collection_items',
  {
    collectionId: uuid('collection_id')
      .notNull()
      .references(() => reelCollections.id, { onDelete: 'cascade' }),
    postId: uuid('post_id')
      .notNull()
      .references(() => posts.id, { onDelete: 'cascade' }),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.collectionId, t.postId] }), index('reel_collection_items_post_idx').on(t.postId)],
);

/** "Not interested" (`reel`, the post id) and "Hide this person" (`author`, the member id) on Explore. Private. */
export const exploreHides = pgTable(
  'explore_hides',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    targetType: text('target_type').$type<'reel' | 'author'>().notNull(),
    targetId: uuid('target_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.targetType, t.targetId] })],
);

/** A real story's section as stored: the prompt, the member's words and photo keys in `media` (kind `life_story`). */
export interface StoredLifeStorySection {
  promptKey: LifeStoryPromptKey;
  body: string;
  photos: { key: string; caption: string; alt: string; beforeAfter: boolean }[];
}

/** A milestone snapshot, with the profile section whose privacy it follows (records or insights; null for FitCraft records). */
export type StoredLifeStoryMilestone = LifeStoryMilestone & { section: 'records' | 'insights' | null };

/** A "what helped" snapshot with its candidate key (`club:{id}`, `course:{id}`, …). */
export type StoredLifeStoryHelped = LifeStoryHelped & { key: string };

/**
 * A real story ("Real stories" in the app): one per member. `state`: draft →
 * in_review (Everyone, or flagged by the risky-claims check) or published
 * (Followers, Only me) → published / needs_changes; `removed` is a
 * moderator's decision. A story for Everyone appears in Explore only once a
 * moderator approved it (`approved_at`, and `state` published). Milestones
 * and helped items are snapshots, re-checked against the member's records
 * when saved. `flags` are the risky-claims matches, for moderators only.
 * Counts are stored and moved in the same transaction as their rows.
 */
export const lifeStories = pgTable(
  'life_stories',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    authorId: uuid('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default(''),
    summary: text('summary').notNull().default(''),
    coverKey: text('cover_key'),
    theme: text('theme').$type<LifeStoryTheme>().notNull().default('first_steps'),
    sections: jsonb('sections').$type<StoredLifeStorySection[]>().notNull().default(sql`'[]'::jsonb`),
    milestones: jsonb('milestones').$type<StoredLifeStoryMilestone[]>().notNull().default(sql`'[]'::jsonb`),
    helped: jsonb('helped').$type<StoredLifeStoryHelped[]>().notNull().default(sql`'[]'::jsonb`),
    visibility: visibilityEnum('visibility').notNull().default('everyone'),
    state: text('state').$type<LifeStoryState>().notNull().default('draft'),
    place: text('place'),
    showAgeRange: boolean('show_age_range').notNull().default(false),
    contentNote: text('content_note'),
    /** ISO 639-1. */
    language: text('language').notNull().default('en'),
    aiEdited: boolean('ai_edited').notNull().default(false),
    flags: jsonb('flags').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    reviewNote: text('review_note'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    submittedAt: timestamp('submitted_at', { withTimezone: true }),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    featuredAt: timestamp('featured_at', { withTimezone: true }),
    readCount: integer('read_count').notNull().default(0),
    helpedCount: integer('helped_count').notNull().default(0),
    kindWordCount: integer('kind_word_count').notNull().default(0),
    isDemo: boolean('is_demo').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('life_stories_author_uq').on(t.authorId),
    index('life_stories_state_published_idx').on(t.state, t.visibility, t.publishedAt),
    index('life_stories_featured_idx').on(t.featuredAt),
  ],
);

/** "This helped me" on a story (`kind` helped), one per reader. No public count. */
export const lifeStoryReactions = pgTable(
  'life_story_reactions',
  {
    storyId: uuid('story_id')
      .notNull()
      .references(() => lifeStories.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'helped'>().notNull().default('helped'),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.storyId, t.userId, t.kind] })],
);

/** A reader read a story (once per reader; the author's own reads are not counted). */
export const lifeStoryReads = pgTable(
  'life_story_reads',
  {
    storyId: uuid('story_id')
      .notNull()
      .references(() => lifeStories.id, { onDelete: 'cascade' }),
    readerId: uuid('reader_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: timestamp('read_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.storyId, t.readerId] }), index('life_story_reads_reader_idx').on(t.readerId)],
);

/**
 * A chapter added to a published story ("6 months later"). For Everyone it is
 * read by a moderator first (`in_review`); for Followers or Only me it is
 * published at once unless flagged. `flags`: risky-claim codes and `ai:{label}`.
 */
export const lifeStoryUpdates = pgTable(
  'life_story_updates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => lifeStories.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default(''),
    body: text('body').notNull(),
    state: text('state').$type<'in_review' | 'published' | 'needs_changes'>().notNull().default('in_review'),
    flags: jsonb('flags').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
    reviewNote: text('review_note'),
    reviewedBy: uuid('reviewed_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  (t) => [index('life_story_updates_story_idx').on(t.storyId, t.createdAt), index('life_story_updates_state_idx').on(t.state, t.createdAt)],
);

/**
 * A cached AI translation of a story (its title, summary, sections and
 * published updates) into one language. `content_hash` is of the words it was
 * made from: a changed story is translated again.
 */
export const lifeStoryTranslations = pgTable(
  'life_story_translations',
  {
    storyId: uuid('story_id')
      .notNull()
      .references(() => lifeStories.id, { onDelete: 'cascade' }),
    language: text('language').notNull(),
    contentHash: text('content_hash').notNull(),
    payload: jsonb('payload').$type<TranslatedLifeStory>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.storyId, t.language] })],
);

/** A private note to a story's author ("Send a kind word"). Only the author reads them; reportable. */
export const lifeStoryKindWords = pgTable(
  'life_story_kind_words',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    storyId: uuid('story_id')
      .notNull()
      .references(() => lifeStories.id, { onDelete: 'cascade' }),
    fromId: uuid('from_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    moderation: moderationEnum('moderation').notNull().default('visible'),
    createdAt: createdAt(),
  },
  (t) => [index('life_story_kind_words_story_created_idx').on(t.storyId, t.createdAt)],
);
