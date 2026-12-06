/**
 * Domain enumerations shared by the app, API and web.
 * Values are persisted in the database — append, never rename.
 */

export const SPORTS = [
  'run',
  'walk',
  'hike',
  'ride',
  'swim',
  'gym',
  'yoga',
  'badminton',
  'cricket',
  'football',
  'other',
  // Added in the sports expansion (append only).
  'trail_run',
  'skating',
  'open_water_swim',
  'wheelchair',
  'treadmill',
  'indoor_ride',
  'elliptical',
  'rowing',
  'stair_climb',
  'skipping',
  'strength',
  'hiit',
  'circuit',
  'calisthenics',
  'pilates',
  'dance',
  'aerobics',
  'tennis',
  'table_tennis',
  'squash',
  'basketball',
  'volleyball',
  'hockey',
  'kabaddi',
  'kho_kho',
  'boxing',
  'martial_arts',
  'meditation',
  'breathwork',
  'stretching',
] as const;
export type Sport = (typeof SPORTS)[number];

/** Sports recorded with GPS by default. */
export const GPS_SPORTS: readonly Sport[] = ['run', 'walk', 'hike', 'ride', 'trail_run', 'skating', 'open_water_swim', 'wheelchair'];

/** Where an activity record came from. Never upgrade a source after creation. */
export const ACTIVITY_SOURCES = [
  'recorded',
  'manual',
  'session',
  'healthkit',
  'health_connect',
  'garmin',
  // Added with device connectivity (append only).
  'ble_device',
  'fitbit',
  'polar',
  'strava',
  // Live timed workouts recorded in FitCraft without GPS or a sensor (append only).
  'timer',
] as const;
export type ActivitySource = (typeof ACTIVITY_SOURCES)[number];

/** Sources that are a device or a health platform rather than this phone's GPS or a hand entry. */
export const DEVICE_SOURCES: readonly ActivitySource[] = ['healthkit', 'health_connect', 'garmin', 'ble_device', 'fitbit', 'polar', 'strava'];

/**
 * Proof of movement: how much an activity can be trusted, from strongest to
 * weakest. Set by the server from the source and its checks, never by the app.
 */
export const TRUST_LEVELS = ['device', 'gps', 'in_app', 'self_reported'] as const;
export type TrustLevel = (typeof TRUST_LEVELS)[number];

/** Kinds of fitness device an activity can come from. */
export const DEVICE_KINDS = ['watch', 'band', 'phone', 'chest_strap', 'bike_sensor', 'foot_pod', 'treadmill', 'bike_trainer', 'rower', 'other'] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

/** Verification moves only through a defined review process. */
export const VERIFICATION_STATES = ['unverified', 'accepted', 'rejected'] as const;
export type VerificationState = (typeof VERIFICATION_STATES)[number];

export const VISIBILITY = ['everyone', 'followers', 'only_me'] as const;
export type Visibility = (typeof VISIBILITY)[number];

export const GOALS = [
  'build_consistency',
  'lose_weight',
  'build_strength',
  'improve_fitness',
  'flexibility_mobility',
  'reduce_stress',
  'train_for_event',
] as const;
export type Goal = (typeof GOALS)[number];

export const EXPERIENCE = ['beginner', 'intermediate', 'advanced'] as const;
export type Experience = (typeof EXPERIENCE)[number];

export const MOVEMENT_PREFS = ['home', 'gym', 'yoga', 'walking', 'running', 'cycling', 'sports'] as const;
export type MovementPref = (typeof MOVEMENT_PREFS)[number];

export const DIET_PREFS = ['vegetarian', 'non_vegetarian', 'eggetarian', 'vegan', 'jain'] as const;
export type DietPref = (typeof DIET_PREFS)[number];

export const MEALS = ['breakfast', 'lunch', 'dinner', 'snack'] as const;
export type Meal = (typeof MEALS)[number];

export const FOOD_ENTRY_SOURCES = ['search', 'photo_ai', 'text_ai', 'barcode', 'manual'] as const;
export type FoodEntrySource = (typeof FOOD_ENTRY_SOURCES)[number];

/** Consent purposes. Each is granted separately and versioned. */
export const CONSENT_PURPOSES = ['ai_context', 'social_share', 'health_import', 'marketing'] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

/** Who supplied a goal or numeric target. */
export const TARGET_PROVENANCE = ['member', 'expert', 'system_estimate'] as const;
export type TargetProvenance = (typeof TARGET_PROVENANCE)[number];

export const USER_ROLES = ['member', 'expert', 'moderator', 'admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const CONTENT_STATES = ['draft', 'published', 'archived'] as const;
export type ContentState = (typeof CONTENT_STATES)[number];

/** `reel`: a short vertical video (see explore.ts). Append-only: it is a Postgres enum. */
export const POST_TYPES = ['text', 'activity', 'progress', 'food', 'expert', 'club', 'reel'] as const;
export type PostType = (typeof POST_TYPES)[number];

export const MODERATION_STATES = ['visible', 'pending_review', 'hidden', 'removed'] as const;
export type ModerationState = (typeof MODERATION_STATES)[number];

export const EXPERT_REQUEST_STATES = ['submitted', 'reviewed', 'confirmed', 'declined'] as const;
export type ExpertRequestState = (typeof EXPERT_REQUEST_STATES)[number];

export const ENROLMENT_STATES = ['active', 'paused', 'left', 'completed'] as const;
export type EnrolmentState = (typeof ENROLMENT_STATES)[number];

export const UNITS = ['metric', 'imperial'] as const;
export type Units = (typeof UNITS)[number];

/** Milestones of the 40-day club. */
export const CLUB_MILESTONES = [10, 20, 30, 40] as const;

/** Who may see a section of your profile. `followers` means approved followers only. */
export const SECTION_AUDIENCE = ['everyone', 'followers', 'only_me'] as const;
export type SectionAudience = (typeof SECTION_AUDIENCE)[number];

/** How much the profile and Progress show at once. */
export const DETAIL_LEVELS = ['simple', 'detailed'] as const;
export type DetailLevel = (typeof DETAIL_LEVELS)[number];

/** What a personal goal counts. Times are seconds; distance km; the rest counts. */
export const GOAL_METRICS = ['distance_km', 'sessions', 'minutes', 'active_days', 'run_5k_time', 'run_10k_time'] as const;
export type GoalMetric = (typeof GOAL_METRICS)[number];
export const GOAL_PERIODS = ['week', 'month', 'by_date'] as const;
export type GoalPeriod = (typeof GOAL_PERIODS)[number];

// ---------------------------------------------------------------- messaging (Share)

/** `direct` is two people; `group` is a named group. Pact, club and challenge chats arrive in phase 3. */
export const CONVERSATION_KINDS = ['direct', 'group', 'pact', 'club', 'challenge', 'circle'] as const;
export type ConversationKind = (typeof CONVERSATION_KINDS)[number];

/** `system` lines are written by FitCraft ("Riya named the group Sunrise Runners"). */
export const MESSAGE_KINDS = ['text', 'photo', 'share', 'system'] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** What can be sent into a chat as a card. Food, water, weight and body numbers can never be shared. */
export const SHARE_TYPES = ['activity', 'post', 'record', 'goal', 'recap', 'profile', 'challenge', 'club', 'course', 'lesson', 'live_class', 'routine', 'life_story'] as const;
export type ShareType = (typeof SHARE_TYPES)[number];

/** Reactions are icons in the app, never emoji. */
export const REACTIONS = ['cheer', 'heart', 'fire', 'strong', 'clap'] as const;
export type Reaction = (typeof REACTIONS)[number];

/** Who can start a chat with you directly; everyone else lands in Requests. */
export const DM_AUDIENCE = ['following', 'followers', 'everyone'] as const;
export type DmAudience = (typeof DM_AUDIENCE)[number];

/** `archived` lists the chats you archived (they are left out of the others). */
export const INBOX_FILTERS = ['all', 'people', 'groups', 'requests', 'archived'] as const;
export type InboxFilter = (typeof INBOX_FILTERS)[number];
