import type { CheckpointState, ClubKind, DemoTools, PlanAdjustment, PremiumState } from './clubs';
import type { ReelExploreState } from './explore';
/**
 * API response shapes — the contract between apps/api and its clients.
 * All instants are ISO-8601 strings in UTC; local dates are YYYY-MM-DD.
 */
import type {
  ActivitySource,
  ContentState,
  ConversationKind,
  DetailLevel,
  DeviceKind,
  DietPref,
  DmAudience,
  EnrolmentState,
  Experience,
  ExpertRequestState,
  FoodEntrySource,
  Goal,
  GoalMetric,
  GoalPeriod,
  Meal,
  MessageKind,
  MovementPref,
  PostType,
  Reaction,
  SectionAudience,
  ShareType,
  Sport,
  TrustLevel,
  Units,
  UserRole,
  VerificationState,
  Visibility,
} from './enums';
import type { IntelDomain, Moment } from './intelligence';

export interface ApiError {
  error: { code: string; message: string; details?: unknown };
}

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

// ------------------------------------------------------------------ users

export interface UserSummary {
  id: string;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  /** Admin-verified professional (never self-assigned). */
  isVerifiedExpert: boolean;
}

export interface Me extends UserSummary {
  bio: string | null;
  coverUrl: string | null;
  role: UserRole;
  timeZone: string;
  units: Units;
  isPrivate: boolean;
  shareLive: boolean;
  isDemo: boolean;
  onboarded: boolean;
  health: {
    goal: Goal | null;
    experience: Experience | null;
    movementPrefs: MovementPref[];
    minutesPerDay: number | null;
    dietPref: DietPref | null;
    birthYear: number | null;
    sex: string | null;
    heightCm: number | null;
    maxHeartRate: number | null;
    /** Latest private weight log, if any. */
    weightKg: number | null;
  };
  /** Current state of each consent purpose. */
  consents: Record<string, { granted: boolean; version: string; at: string } | undefined>;
  /** Which kinds of your records Intelligence may read (all on until you turn one off). */
  intelligence: { domains: Record<IntelDomain, boolean> };
  /** Premium is a demo switch in this build: no payment is taken. */
  premium: PremiumState;
  /** Demo tools for sample clubs. */
  demo: DemoTools;
  /** Who sees each profile section. Private accounts still limit everything to approved followers. */
  profilePrivacy: ProfilePrivacy;
  /** Simple or Detailed profile and Progress; null until the member chooses. */
  detailLevel: DetailLevel | null;
  /** Chat settings for the Share tab. */
  messaging: MessagingSettings;
}

export interface MessagingSettings {
  /** Who can start a chat with you directly (default `following`: people you follow). Others go to Requests. */
  audience: DmAudience;
  /** Others see "Seen" on their messages (default true). Off also hides theirs from you. */
  readReceipts: boolean;
  /** Push notifications show the message text (default true); off shows "New message". */
  previews: boolean;
}

export interface ProfilePrivacy {
  orbit: SectionAudience;
  insights: SectionAudience;
  records: SectionAudience;
}

export interface PublicProfile extends UserSummary {
  bio: string | null;
  coverUrl: string | null;
  isPrivate: boolean;
  followerCount: number;
  followingCount: number;
  /** Posts by this member that the viewer may see. */
  postCount: number;
  /** null when viewing yourself. */
  followStatus: 'none' | 'pending' | 'following' | null;
  /** They follow you (accepted). Always false on your own profile. */
  followsYou: boolean;
  /** Up to 3 people you follow who also follow them. Empty on your own profile. */
  mutuals: UserSummary[];
  /** False when the profile is private and you are not an accepted follower. */
  canViewActivity: boolean;
  stats: { activitiesLast4Weeks: number; movingMinutesLast4Weeks: number; distanceKmLast4Weeks: number } | null;
  /** My Moments: the member's chosen photo posts (newest photos until they choose), only those the viewer may see. Up to 5; the first is the large one. */
  moments: Moment[];
}

/** Your relationship to another member; null when the row is you. */
export type FollowStatus = 'none' | 'pending' | 'following';

/** A row in a followers or following list. */
export interface FollowEntry extends UserSummary {
  bio: string | null;
  /** Viewer → them. null when the row is the viewer. */
  followStatus: FollowStatus | null;
  /** They follow the viewer (accepted). */
  followsYou: boolean;
}

/** Someone waiting for a private account to accept them. */
export interface FollowRequest extends UserSummary {
  requestedAt: string;
}

export interface SuggestedPerson extends UserSummary {
  /** The strongest reason, in this order: club, followed_by, expert, active. */
  reason: 'club' | 'followed_by' | 'expert' | 'active';
  /** Ready to show, e.g. "In 40-Day Consistency Club", "Followed by Priya", "Verified expert", "New to FitCraft". */
  reasonText: string;
  /** Always 'none' when served (followed and pending people are excluded); lets the app flip it after a tap. */
  followStatus: 'none' | 'pending';
}

// ------------------------------------------------------------------ activities

export interface ActivitySplit {
  index: number;
  distanceM: number;
  movingSeconds: number;
  paceSecPerKm: number;
  elevationDeltaM: number;
  avgHr: number | null;
}

export interface Activity {
  id: string;
  owner: UserSummary;
  sport: Sport;
  source: ActivitySource;
  verification: VerificationState;
  /** Proof of movement: trust from the source, any failed checks, and the device. */
  proof: {
    trust: TrustLevel;
    flags: string[];
    /** True when trusted and nothing failed; the basis for any future reward. */
    rewardEligible: boolean;
    device: { name: string; model: string | null; kind: DeviceKind | null } | null;
  };
  title: string;
  description: string | null;
  startedAt: string;
  timeZone: string;
  localDate: string;
  elapsedSeconds: number;
  movingSeconds: number;
  distanceM: number;
  elevationGainM: number | null;
  avgSpeedMps: number | null;
  maxSpeedMps: number | null;
  avgHr: number | null;
  maxHr: number | null;
  kcalEstimate: number | null;
  kcalMethod: string | null;
  perceivedEffort: number | null;
  visibility: Visibility;
  /** The owner's "hide map" setting. */
  hideMap: boolean;
  /** null when the map is hidden or the viewer may not see it. */
  polyline: string | null;
  splits: ActivitySplit[];
  bestEfforts: { distanceM: number; seconds: number }[];
  sessionId: string | null;
  isMine: boolean;
  createdAt: string;
}

// ------------------------------------------------------------------ sessions

export interface SessionStep {
  title: string;
  instructions: string;
  durationSeconds?: number;
  sets?: number;
  reps?: number;
  restSeconds?: number;
  mediaUrl?: string;
  modification?: string;
  /** The exercise library slug (GymCraft): Watch form and the last logged set use it. */
  exerciseSlug?: string;
}

export interface SessionSummary {
  id: string;
  kind: 'gym' | 'yoga';
  title: string;
  summary: string;
  level: Experience;
  durationMinutes: number;
  equipment: string[];
  focus: string[];
  coverUrl: string | null;
  instructor: UserSummary | null;
  isDemo: boolean;
}

export interface SessionDetail extends SessionSummary {
  goal: string | null;
  prerequisites: string | null;
  steps: SessionStep[];
  state: ContentState;
}

// ------------------------------------------------------------------ social

export interface PostChallenge {
  /** `fitcraft`: a FitCraft challenge (opens by slug). `personal`: the author's own challenge (opens its preview by id). */
  kind?: 'fitcraft' | 'personal';
  id: string;
  slug: string;
  title: string;
  /** Personal challenges: who created it, and the goal in a few words ("25 push-ups in one set"). */
  creator?: UserSummary | null;
  goalLabel?: string | null;
  /** People who took the challenge from this post. */
  takenCount: number;
  /** The viewer is in the challenge (from this post or elsewhere). */
  hasTaken: boolean;
  /** False once the challenge has ended or is no longer published; the button then opens it read-only. */
  open: boolean;
}

export interface Post {
  id: string;
  author: UserSummary;
  type: PostType;
  body: string;
  mediaUrls: string[];
  /** Set on reels (`type: 'reel'`): the feed and profiles show the poster and open `/reels/{id}`. */
  video?: {
    url: string;
    posterUrl: string | null;
    /** The kept (trimmed) length. */
    durationSeconds: number;
    width: number;
    height: number;
    /** Soft trim (seconds of the file), as on `ReelVideo`; absent or null means the whole file. */
    startSeconds?: number | null;
    endSeconds?: number | null;
    /** Your own reels only ("In review" / "Not in Explore" on profile tiles); null for everyone else's. */
    exploreState?: ReelExploreState | null;
  } | null;
  visibility: Visibility;
  /**
   * `type: 'win'` is a shared win's badge (`id` the win, `title`, `subtitle` the result: body numbers only when the
   * member included them), with `meta` { kind, completedOn, format, tier, rank, entrants, marathonId, open }:
   * a marathon win shared while its edition was open carries `marathonId`, and friends can join while `open`.
   */
  linked: { type: string; id: string; title: string; subtitle?: string; polyline?: string | null; /** Extra display facts, e.g. a sneaker's class, rarity and art seed. */ meta?: Record<string, string | number | boolean | null> } | null;
  club: { id: string; slug: string; name: string } | null;
  isSponsored: boolean;
  isDemo: boolean;
  kudosCount: number;
  commentCount: number;
  hasKudos: boolean;
  /** Cheers (the party popper): a "well done" for effort, separate from a like. */
  cheerCount: number;
  hasCheered: boolean;
  /**
   * Set when the post carries a challenge. Anyone who can see the post can take
   * it from there; `takenCount` counts the people who joined from this post.
   */
  challenge: PostChallenge | null;
  isMine: boolean;
  /**
   * Home feed (`/feed?tab=for_you`) only: true when the post comes from outside your
   * circle (not yours, not someone you follow, not from your clubs and not a verified
   * expert's education post). The app labels it "Suggested for you". Absent or false elsewhere.
   */
  suggested?: boolean;
  editedAt: string | null;
  createdAt: string;
  /** The newest visible comment, for the preview under a post in the feed. */
  latestComment?: { authorName: string; authorHandle: string; body: string } | null;
}

export type StoryKind = 'photo' | 'text' | 'activity';

/** A 24-hour story: a photo, a line of text on a gradient, or a shared activity. */
export interface Story {
  id: string;
  kind: StoryKind;
  mediaUrl: string | null;
  body: string;
  /** Gradient preset for text stories. */
  background: string | null;
  activity: { id: string; title: string; sport: string; distanceM: number; movingSeconds: number; polyline: string | null } | null;
  createdAt: string;
  expiresAt: string;
  viewed: boolean;
  isMine: boolean;
  isDemo: boolean;
  /** Only for your own stories. */
  viewCount: number | null;
}

/** One person's active stories, newest last, as the viewer plays them. */
export interface StoryGroup {
  author: UserSummary;
  stories: Story[];
  hasUnseen: boolean;
  latestAt: string;
  isMine: boolean;
}

export interface Comment {
  id: string;
  postId: string;
  author: UserSummary;
  body: string;
  isMine: boolean;
  editedAt: string | null;
  createdAt: string;
}

export interface Notification {
  id: string;
  /**
   * kudos | cheer | comment | follow | follow_request | follow_accepted | milestone | expert_request
   * | goal_reached (target `goal`, no actor) | weekly_recap (target type `weekly_summary`, no actor or id)
   * | challenge_invite (the actor invited you; target `personal_challenge`, the definition id)
   * | challenge_joined (the actor joined your challenge; target `personal_challenge`, the definition id)
   * | challenge_won (no actor; target `challenge_run` with your run id, or `marathon` with the edition id)
   * | life_story_published, life_story_needs_changes, life_story_featured (no actor; target `life_story`, your story id)
   * | life_story_kind_word (actor: the sender), life_story_helped (actor: the reader; at most one per story a day)
   *   (target `life_story`, your story id)
   * | life_story_update (actor: the story's author; target `life_story`; sent to readers who marked it "helped"
   *   when an update is published, at most one per story a day)
   * | reel_explore_approved, reel_explore_held (no actor; target `reel`, your reel id; the note is the reel's `exploreNote`)
   * | reel_form_check (actor: the verified expert; target `reel`, the expert's form-check reel id)
   */
  kind: string;
  actor: UserSummary | null;
  targetType: string | null;
  targetId: string | null;
  read: boolean;
  createdAt: string;
}

// ------------------------------------------------------------------ food & day

export interface Food {
  id: string;
  name: string;
  localNames: string[];
  cuisine: string | null;
  dataSource: string;
  isVegetarian: boolean | null;
  per100g: {
    kcal: number;
    proteinG: number | null;
    carbsG: number | null;
    fatG: number | null;
    fiberG: number | null;
    /** Total sugars (USDA) or free sugars (INDB), when the source reports them. */
    sugarG?: number | null;
    sodiumMg?: number | null;
  };
  measures: { id: string; label: string; grams: number; isDefault: boolean }[];
  /** Where the nutrients come from, in words: "USDA FoodData Central", "Indian Nutrient Databank (INDB)", … */
  source?: string | null;
  /** The record's id in that source: an FDC id ("fdc:171287"), an INDB code ("ASC096"), a barcode… */
  sourceId?: string | null;
}

/**
 * An activity's samples for charts, evenly thinned to at most ~400 points.
 * Never includes coordinates: positions on the map come from the (privacy-
 * trimmed) route line by distance.
 */
export interface ActivityStreams {
  /** Seconds since the start. */
  t: number[];
  /** Metres covered so far. */
  d: number[];
  alt: (number | null)[];
  hr: (number | null)[];
  /** m/s, smoothed over ~10 s. */
  speed: (number | null)[];
}

/** Someone you follow, or a club-mate, who is working out right now. */
export interface LiveFriend {
  user: UserSummary;
  sport: Sport;
  startedAt: string;
  movingSeconds: number;
  distanceM: number;
  /** When the last update arrived; the app shows progress as of then. */
  updatedAt: string;
  /** Why you can see them. */
  via: 'following' | 'club';
}

export interface PactMember {
  user: UserSummary;
  isMe: boolean;
  /** This week, Monday first: whether each day counted (null = still to come). */
  week: (boolean | null)[];
  activeDays: number;
  metGoal: boolean;
}

export interface PactSummary {
  id: string;
  name: string;
  daysPerWeek: number;
  minMinutes: number;
  memberCount: number;
  /** Consecutive finished weeks in which every member met the goal. */
  streakWeeks: number;
  /** Members who have already met this week's goal. */
  metThisWeek: number;
  myActiveDays: number;
}

export interface PactDetail extends PactSummary {
  inviteCode: string;
  isOwner: boolean;
  weekStart: string;
  members: PactMember[];
  /** The last 8 finished weeks, oldest first: did everyone make it? */
  history: { weekStart: string; everyone: boolean; met: number }[];
}

export interface FoodEntry {
  id: string;
  localDate: string;
  meal: Meal;
  eatenAt: string | null;
  foodId: string | null;
  name: string;
  quantity: number;
  unit: string;
  grams: number;
  kcal: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  source: FoodEntrySource;
  isEstimate: boolean;
  note: string | null;
  createdAt: string;
}

export interface NutrientTotals {
  kcal: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
  /** Some entries lack a macro value. */
  partial: boolean;
}

export interface DaySummary {
  localDate: string;
  food: {
    entries: FoodEntry[];
    byMeal: Record<Meal, NutrientTotals>;
    totals: NutrientTotals;
    /** True when nothing was logged — missing data, not a zero-calorie day. */
    isEmpty: boolean;
  };
  water: { totalMl: number; logs: { id: string; ml: number; createdAt: string }[] };
  activity: {
    items: Pick<Activity, 'id' | 'sport' | 'title' | 'movingSeconds' | 'distanceM' | 'kcalEstimate' | 'source'>[];
    movingMinutes: number;
    /** Activity energy, shown separately from food intake. */
    kcalEstimate: number | null;
    /** Where that energy came from: every activity measured by a device, all estimated, or a mix. */
    kcalSource: 'device' | 'estimate' | 'mixed' | null;
  };
  targets: { metric: string; value: number; provenance: string }[];
}

// ------------------------------------------------------------------ clubs

export interface ClubSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  coverUrl: string | null;
  accessTier: 'free' | 'paid';
  isPreview: boolean;
  memberCount: number;
  durationDays: number | null;
  myEnrolmentId: string | null;
}

export interface ProgramTask {
  id: string;
  dayIndex: number;
  title: string;
  body: string;
  taskType: string;
  targetMinutes: number | null;
  suggestedSessionId: string | null;
  done: boolean;
  doneLate: boolean;
}

export interface EnrolmentToday {
  enrolmentId: string;
  club: { id: string; slug: string; name: string };
  state: EnrolmentState;
  startLocalDate: string;
  todayLocalDate: string;
  /** Calendar day of the programme (1-based). Advances even when tasks are missed. */
  dayIndex: number;
  durationDays: number;
  tasks: ProgramTask[];
  /** Tasks from earlier days that can still be checked in late. */
  missedTasks: ProgramTask[];
  completedTaskCount: number;
  totalTaskCountToDate: number;
  /** The next checkpoint day (0, 10, 20 or 40) that is not done yet; null when none is left. */
  nextMilestone: number | null;
  /** Club type: community programs are free and self-paced; expert and 40-day cohorts are premium. */
  kind: ClubKind;
  /** Premium enrolment (expert-led or a 40-day cohort): the expert reviews checkpoints. */
  premium: boolean;
  /** Days until the cohort starts (dayIndex is 0 until then); null once started or when self-paced. */
  startsInDays: number | null;
  cohort: { id: string; label: string; startsOn: string } | null;
  checkpoints: CheckpointState[];
  /** The Day 20 choice; task minutes after day 20 follow PLAN_FACTOR. */
  plan: PlanAdjustment;
  /** Demo: a sample club lets the member move to the next checkpoint. */
  canJumpAhead: boolean;
  sample: boolean;
}

export interface MilestoneSummary {
  enrolmentId: string;
  milestones: {
    day: 10 | 20 | 30 | 40;
    stage: 'Foundation' | 'Consistency' | 'Progress' | 'Continuation';
    reached: boolean;
    tasksCompleted: number;
    tasksAvailable: number;
  }[];
}

export interface ClubMember {
  user: UserSummary;
  /** The member's own programme day (1-based, capped at the programme length), as in `EnrolmentToday`. */
  dayIndex: number;
  /** Distinct local dates (member's time zone) with at least one check-in. */
  checkinDays: number;
  joinedAt: string;
  /** Viewer → them. null when the row is the viewer. */
  followStatus: FollowStatus | null;
}

export interface BoardEntry {
  /** 1-based position. Ties go to whoever joined first. */
  rank: number;
  user: UserSummary;
  /** Club: days with a check-in. Challenge: qualifying days. */
  days: number;
  isMe: boolean;
}

/** Consistency board for a club or challenge. */
export interface Board {
  /** Top 20. */
  entries: BoardEntry[];
  /** The viewer's own row (also inside `entries` when in the top 20); null if not taking part. */
  me: BoardEntry | null;
  /** One honest line about how the board is ranked, ready to show. */
  note: string;
}

export interface ChallengeSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  kind: string;
  organiser: string;
  startsAt: string;
  endsAt: string;
  rules: { qualifyingSports: string[]; qualifyingSources: string[]; minMinutes: number; dailyCap: number; targetDays: number };
  joined: boolean;
  progress: { qualifyingDays: number; targetDays: number; qualifyingActivityIds: string[] } | null;
}

// ------------------------------------------------------------------ experts

export interface ExpertSummary {
  user: UserSummary;
  discipline: string;
  headline: string;
  languages: string[];
  areas: string[];
  isVerified: boolean;
}

export interface ExpertDetail extends ExpertSummary {
  biography: string;
  services: { title: string; format: string; priceInr?: number }[];
  credentials: { title: string; issuer: string; year?: number }[];
  availabilityNote: string | null;
  verifiedAt: string | null;
}

export interface ExpertRequest {
  id: string;
  expert: UserSummary;
  question: string;
  contactPref: string;
  state: ExpertRequestState;
  responseNote: string | null;
  createdAt: string;
  updatedAt: string;
}

// ------------------------------------------------------------------ journey

export interface Journey {
  streak: { current: number; best: number; graceDaysLeft: number };
  week: { activeDays: number; movingMinutes: number; distanceKm: number; foodLoggedDays: number };
  month: { activeDays: number; movingMinutes: number; distanceKm: number; activities: number };
  enrolments: { enrolmentId: string; clubName: string; dayIndex: number; nextMilestone: number | null }[];
  recentActivities: Activity[];
  /** The last 84 days (12 weeks), oldest first: moving minutes per day and whether the day counted as active. */
  days: { localDate: string; minutes: number; active: boolean }[];
}

// ------------------------------------------------------------------ profile insights

/** A best mark on a member's profile. Efforts are in seconds; distances and climbs in metres. */
export type PersonalRecordKey = 'run_1k' | 'run_5k' | 'run_10k' | 'run_half' | 'longest_run' | 'longest_ride' | 'biggest_climb';

export interface PersonalRecord {
  key: PersonalRecordKey;
  /** Seconds for run_1k/5k/10k/half; metres for longest_run, longest_ride and biggest_climb. */
  value: number;
  /** The best before this one, for "34 s faster"; null when it was the first. */
  previous: number | null;
  activityId: string;
  localDate: string;
}

export type AchievementKey = 'first_5k' | 'early_riser' | 'streak_4w' | 'km_500' | 'club_finisher' | 'half_marathon';

export interface Achievement {
  key: AchievementKey;
  earned: boolean;
  /** Local date it was earned; null when not yet. */
  earnedOn: string | null;
  /** Progress toward it, in the achievement's own unit (km, sessions, days). */
  current: number;
  target: number;
}

export interface InsightTotals {
  sessions: number;
  minutes: number;
  distanceKm: number;
}

/**
 * GET /users/:id/insights. Counts only the activities the viewer may see,
 * under the same rules as the profile's activity list. Never includes food,
 * weight or other private health data.
 */
export interface ProfileInsights {
  /** Local date the member joined. */
  joinedOn: string;
  /** All visible sessions ever; 0 means a brand-new profile. */
  sessions: number;
  /** The last 84 days, oldest first: true when the member was active. Today is last. */
  orbit: boolean[];
  streak: { current: number; best: number };
  /** Up to 3 sports by moving time in the last 90 days. */
  topSports: Sport[];
  momentum: {
    /** Moving minutes per week for the last 12 weeks, oldest first; the last week ends today. */
    weekly: number[];
    last28: number;
    prev28: number;
  };
  /** Most active hour (0–23) and weekday (1 = Monday) over the last 90 days; null under 10 sessions. */
  rhythm: { hour: number; weekday: number; hours: number[] } | null;
  /** Moving minutes by sport over the last 30 days, largest first. */
  sportMix: { sport: Sport; minutes: number }[];
  lifetime: InsightTotals & { firstOn: string | null };
  records: PersonalRecord[];
  achievements: Achievement[];
  /** Your own profile only: days in the last 84 that met your daily minutes goal. */
  goal: { minutesPerDay: number; daysMet: number } | null;
  /** Someone else's profile only: you and them over the same last 28 days. */
  versus: { you: InsightTotals; them: InsightTotals } | null;
  /**
   * Sections the owner keeps from this viewer. A hidden section comes back
   * empty (orbit all false, no records, no cards' data), never partly filled.
   */
  hidden: { orbit: boolean; insights: boolean; records: boolean };
}

// ------------------------------------------------------------------ my progress

export interface ProgressWindow {
  sessions: number;
  minutes: number;
  distanceKm: number;
  activeDays: number;
  /** Average run pace in seconds per km, from runs with distance; null without runs. */
  runPaceSecPerKm: number | null;
}

export interface ProgressWeek {
  /** Local date the 7-day block starts. */
  start: string;
  minutes: number;
  distanceKm: number;
  activeDays: number;
  runPaceSecPerKm: number | null;
  /** Average heart rate on runs near `hrPaceSecPerKm`; null when there were none with heart rate. */
  hrAtPace: number | null;
}

export type ProgressRange = '4w' | '3m' | '1y';

/**
 * GET /me/progress?range=&sport=. Your own numbers only; never shown to anyone
 * else. Weeks are 7-day blocks ending today, oldest first.
 */
export interface MyProgress {
  range: ProgressRange;
  /** The sport filter applied to sessions and weeks, or null for all. */
  sport: Sport | null;
  /** Your first 28 days (from your first session) against the last 28; null until 56 days after your first session. */
  sinceStart: { firstOn: string; then: ProgressWindow; now: ProgressWindow } | null;
  weeks: ProgressWeek[];
  /** The run pace the heart comparison uses (your typical pace); null without heart-rate data. */
  hrPaceSecPerKm: number | null;
  /** Moving minutes in the last 7 days against your weekly average over the 28 before; ratio null without history. */
  load: { last7: number; weeklyAvg: number; ratio: number | null };
  body: {
    /** Weight logs in the last 12 weeks, oldest first. */
    weight: { localDate: string; kg: number }[];
    /** 7-day averages over days with food logged; null when nothing was logged. */
    proteinAvgG: number | null;
    proteinTargetG: number | null;
    /** The last 7 days, oldest first: whether any food was logged. */
    foodLogged: boolean[];
    waterAvgMl: number | null;
    waterPrevAvgMl: number | null;
  };
}

// ------------------------------------------------------------------ goals, summaries, recaps

export interface PersonalGoal {
  id: string;
  metric: GoalMetric;
  period: GoalPeriod;
  target: number;
  sport: Sport | null;
  /** Start of the current period (week starts Monday) or the day it was set, for by_date. */
  startsOn: string;
  /** End of the current period, or the chosen date. */
  endsOn: string;
  /** Progress so far in the current period; for run times, your best time since the goal was set (null if none). */
  current: number | null;
  /** 0–1 toward the target (for times: target ÷ best, capped at 1). */
  share: number;
  done: boolean;
  /** At the pace so far, the local date it will be reached; null when it can't be projected. */
  projectedOn: string | null;
  /** True when the projection lands on or before the end. */
  onTrack: boolean;
  createdAt: string;
}

/** A short read of last week, written from your numbers by the assistant (or plain rules when AI is off). */
export interface WeeklySummary {
  /** Monday of the week it covers. */
  weekStart: string;
  text: string;
  /** `ai` when the assistant wrote it with your consent; `rules` otherwise. */
  source: 'ai' | 'rules';
  createdAt: string;
}

/** A month in review: five story slides worth of facts. Computed, never stored. */
export interface MonthlyRecap {
  month: string; // YYYY-MM
  sessions: number;
  minutes: number;
  distanceKm: number;
  activeDays: number;
  topSport: Sport | null;
  /** The day with the most moving minutes. */
  bestDay: { localDate: string; minutes: number } | null;
  /** Records set during the month. */
  records: PersonalRecord[];
  /** Against the month before. */
  change: { minutesPct: number | null; activeDaysDiff: number | null };
  /** A photo from your posts that month, for the cover. */
  coverUrl: string | null;
}

export interface RecapMonthSummary {
  month: string;
  sessions: number;
  coverUrl: string | null;
}

// ------------------------------------------------------------------ AI

export interface AiStatus {
  enabled: boolean;
  /** Present when disabled, safe to show to members. */
  reason?: string;
  limits: { chatPerDay: number; foodScansPerDay: number };
  usedToday: { chat: number; foodScans: number };
}

export interface FoodEstimateItem {
  name: string;
  localName: string | null;
  preparation: string | null;
  estQuantity: number;
  estUnit: string;
  estGrams: number;
  confidence: 'low' | 'medium' | 'high';
  match: Food | null;
  alternatives: Food[];
  nutrients: { kcal: number; proteinG: number | null; carbsG: number | null; fatG: number | null } | null;
}

export interface FoodEstimate {
  estimateId: string;
  notFood: boolean;
  items: FoodEstimateItem[];
  clarifyingQuestions: string[];
}

// ------------------------------------------------------------------ messaging (Share)

/**
 * A card for something sent into a chat. The server builds it when the
 * message is sent (a snapshot), after checking that every member of the chat
 * may see the thing. Opening it goes through the normal screen, which checks
 * access again; `url` is the in-app route.
 */
export interface SharedCard {
  type: ShareType;
  /** Activity, post, goal or user id; `YYYY-MM` for a recap; `activityId:recordKey` for a record; challenge slug; club slug. */
  id: string;
  /** "Morning run", "New best · 5 km", "Riya Kapoor". */
  title: string;
  /** One plain line under the title, e.g. "Run · 58 min" or "@riya · 318 followers". */
  subtitle: string | null;
  /** The headline number, already formatted in the sender's units: { value: "10.2", unit: "km" }. */
  metric: { value: string; unit: string } | null;
  /** Metric colour key (move, distance, pace, heart, streak, record) or null for neutral. */
  tone: string | null;
  /** A photo (post, recap cover, avatar, club) or null. */
  imageUrl: string | null;
  /** Encoded route for activities with GPS, else null. */
  polyline: string | null;
  /** In-app route that opens it, e.g. "/activity/abc". */
  url: string;
}

export interface MessageReply {
  id: string;
  senderName: string;
  /** Up to 120 characters: the text, "Photo", or the shared card's title. */
  preview: string;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  /** The id the sender's phone chose, so an optimistic message can be matched when it arrives. */
  clientId: string | null;
  /** Null for `system` lines. */
  sender: UserSummary | null;
  kind: MessageKind;
  /** Text; a caption for photos; may be empty for a share. Empty when deleted. */
  body: string;
  photoUrls: string[];
  share: SharedCard | null;
  replyTo: MessageReply | null;
  reactions: { reaction: Reaction; count: number; mine: boolean }[];
  editedAt: string | null;
  /** Deleted for everyone: body, photos and share are emptied. */
  deletedAt: string | null;
  /** The sender is someone you blocked (group chats); the app collapses it. */
  fromBlocked: boolean;
  /** You sent it. (`clientId` is only filled in for your own messages.) */
  mine: boolean;
  createdAt: string;
}

/** What someone you chat with is doing now, as far as their privacy lets you see. */
export interface ChatPresence {
  live: { sport: Sport; startedAt: string; movingSeconds: number; distanceM: number } | null;
  /** They have a session today, in their own time zone. */
  movedToday: boolean;
}

export interface ConversationSummary {
  id: string;
  kind: ConversationKind;
  /** Group name, or the other person's name in a direct chat. */
  title: string;
  /** Group photo, or the other person's photo. */
  avatarUrl: string | null;
  /** Direct chats: the other person. */
  other: UserSummary | null;
  /** Up to four other members, for stacked avatars. */
  members: UserSummary[];
  memberCount: number;
  lastMessage: { id: string; kind: MessageKind; preview: string; senderName: string | null; mine: boolean; createdAt: string } | null;
  unread: number;
  pinned: boolean;
  muted: boolean;
  /** `request`: someone outside your chosen audience started it and you have not accepted. `pending`: you started it and they have not accepted. */
  status: 'active' | 'request' | 'pending';
  /** Direct chats only, when the other person shares live sessions and their Orbit is visible to you; else null. */
  presence: ChatPresence | null;
  lastActivityAt: string;
}

export interface ConversationMember extends UserSummary {
  role: 'owner' | 'admin' | 'member';
  joinedAt: string;
}

export interface ConversationDetail extends ConversationSummary {
  allMembers: ConversationMember[];
  myRole: 'owner' | 'admin' | 'member';
  /** Where other members have read up to (only those with read receipts on, and only when yours are on). */
  readUpTo: { userId: string; messageId: string; at: string }[];
  createdAt: string;
}

/** Someone for the "Moving now" row: live first, then moved today. */
export interface MovingNow {
  user: UserSummary;
  /** Your direct chat with them, if there is one. */
  conversationId: string | null;
  presence: ChatPresence;
}

export interface UnreadCounts {
  /** Unread messages across active, unmuted chats: the Share tab badge. */
  total: number;
  /** Chats waiting in Requests. */
  requests: number;
}

/**
 * Events on `GET /me/stream` (text/event-stream). Each SSE `event:` is the
 * `type`; `data:` is this JSON. A `: ping` comment arrives every 25 seconds.
 */
export type ChatStreamEvent =
  | { type: 'message'; message: ChatMessage }
  | { type: 'message_updated'; message: ChatMessage }
  | { type: 'read'; conversationId: string; userId: string; messageId: string; at: string }
  | { type: 'typing'; conversationId: string; user: UserSummary }
  | { type: 'conversation'; conversation: ConversationSummary }
  | { type: 'conversation_removed'; conversationId: string }
  | { type: 'unread'; counts: UnreadCounts };
