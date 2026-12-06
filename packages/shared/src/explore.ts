/**
 * Explore: reels (short vertical videos by members) and real stories
 * (permanent, long-form stories of how FitCraft changed someone's life).
 *
 * Naming: the UI says "Real stories"; the code says `LifeStory` /
 * `life_stories`, because `Story` / `stories` are the 24-hour stories and
 * `Journey` is the progress journey. A reel is a post (`type: 'reel'`) with a
 * video, so cheers, comments, reports, privacy and links come from posts.
 */
import { z } from 'zod';

import type { FollowStatus, Page, UserSummary } from './dto';
import { VISIBILITY, type Sport, type TrustLevel, type Visibility } from './enums';

// ================================================================== reels

/** Public Storage bucket for reel videos (posters go to the `media` bucket, kind `reel`). */
export const REELS_BUCKET = 'reels';
export const REEL_MAX_SECONDS = 60;
/** Supabase's per-file cap on the Free plan; the bucket uses the same limit. */
export const REEL_MAX_BYTES = 50 * 1024 * 1024;
export const REEL_MIME_TYPES = ['video/mp4', 'video/quicktime'] as const;
export const REEL_CAPTION_MAX = 300;

/** The topic chips on Explore › Reels ("For you" is no topic; "Saved" is `saved`). */
export const REEL_TOPICS = ['running', 'strength', 'yoga', 'walking', 'cycling', 'form_tips', 'beginners'] as const;
export type ReelTopic = (typeof REEL_TOPICS)[number];
export const REEL_TOPIC_LABEL: Record<ReelTopic, string> = {
  running: 'Running',
  strength: 'Strength',
  yoga: 'Yoga',
  walking: 'Walking',
  cycling: 'Cycling',
  form_tips: 'Form tips',
  beginners: 'Beginners',
};
/** `GET /reels?topic=`: a topic, `saved` (your saved reels) or nothing (For you). */
export const REEL_FEEDS = [...REEL_TOPICS, 'saved'] as const;
export type ReelFeed = (typeof REEL_FEEDS)[number];

/** What a reel's one next-step button can open (validated like a post's link). */
export const REEL_NEXT_STEP_TYPES = ['challenge', 'personal_challenge', 'club', 'course', 'lesson', 'live_class', 'routine'] as const;
export type ReelNextStepType = (typeof REEL_NEXT_STEP_TYPES)[number];

/**
 * The stats line on a reel, built by the server at view time from the author's
 * own linked activity, and only for viewers allowed to see that activity.
 * Never a map, a clock time or a place. `checksPassed` is true only when the
 * activity is reward-eligible (not typed in, no proof flags).
 */
export interface ReelStats {
  activityId: string;
  sport: Sport;
  distanceM: number | null;
  movingSeconds: number;
  climbM: number | null;
  /** The activity's own local date (YYYY-MM-DD). */
  localDate: string;
  trust: TrustLevel;
  /** e.g. "Apple Watch"; null when recorded in the app or typed in. */
  device: string | null;
  checksPassed: boolean;
}

export interface ReelNextStep {
  type: ReelNextStepType;
  id: string;
  /** Button text, e.g. "Join TGIF marathon", "Try this session". */
  label: string;
  title: string;
  /** For targets whose app route opens by slug (challenge, club, course); null otherwise (use `id`). */
  slug?: string | null;
}

export interface ReelVideo {
  url: string;
  posterUrl: string | null;
  durationSeconds: number;
  width: number;
  height: number;
  /**
   * Soft trim: the part of the uploaded video the reel plays (seconds). The
   * player starts at `startSeconds` and loops back before `endSeconds`; null
   * means the whole file. `durationSeconds` is the trimmed length.
   */
  startSeconds: number | null;
  endSeconds: number | null;
}

/** Whether a reel may appear in Explore (followers always see it). Shown only to its author and moderators. */
export const REEL_EXPLORE_STATES = ['pending', 'approved', 'held'] as const;
export type ReelExploreState = (typeof REEL_EXPLORE_STATES)[number];

export interface Reel {
  /** The post id: `/post/{id}` works too, and cheers and comments use the post routes. */
  id: string;
  author: UserSummary;
  caption: string;
  topics: ReelTopic[];
  video: ReelVideo;
  visibility: Visibility;
  allowComments: boolean;
  stats: ReelStats | null;
  nextStep: ReelNextStep | null;
  /** Cheers are counted for the creator only; null for everyone else. */
  cheerCount: number | null;
  hasCheered: boolean;
  /** Likes (the post's kudos: `POST`/`DELETE /posts/{id}/kudos`), counted for everyone, as on any post. */
  kudosCount: number;
  hasKudos: boolean;
  commentCount: number;
  isSaved: boolean;
  /** Only for your own reels: views and the share watched to the end (0-1). */
  insights: { views: number; finishedShare: number; triedNextStep: number } | null;
  /** "Because you run", "From someone you follow", "Popular this week"; null when there's nothing honest to say. */
  whyShown: string | null;
  /** Only for your own reels (and moderators); null otherwise. */
  exploreState: ReelExploreState | null;
  /** Why a reel is held from Explore (a moderator's note, or the automatic reason); only for your own reels and moderators. */
  exploreNote: string | null;
  /** The author asked verified experts for a form check. */
  askFormCheck: boolean;
  /** Set when this reel is a verified expert's form check on another reel. */
  replyTo: { id: string; authorName: string } | null;
  /** Expert form checks posted on this reel. */
  formCheckCount: number;
  /** Which of your collections hold this reel (only yours). */
  collectionIds: string[];
  isMine: boolean;
  isDemo: boolean;
  createdAt: string;
}

export const createReelSchema = z.object({
  /** `users/{me}/reel/{uuid}.mp4|.mov` in the `reels` bucket, already uploaded. */
  videoKey: z.string().max(300),
  /** `users/{me}/reel/{uuid}.jpg` in the `media` bucket. */
  posterKey: z.string().max(300).optional(),
  /**
   * The uploaded file's length in seconds. Without a trim it must be at most
   * 61 (400 `reel_too_long`); with `trimStart`/`trimEnd` the file may be longer
   * and the kept part must be 1-60 s (400 `invalid_trim`).
   */
  durationSeconds: z.number().min(1).max(3600),
  width: z.number().int().min(1).max(8192),
  height: z.number().int().min(1).max(8192),
  caption: z.string().trim().max(REEL_CAPTION_MAX).default(''),
  topics: z.array(z.enum(REEL_TOPICS)).max(3).default([]),
  visibility: z.enum(VISIBILITY).default('everyone'),
  /** Your own activity, shown as the stats line when `showStats`. */
  activityId: z.uuid().optional(),
  showStats: z.boolean().default(true),
  allowComments: z.boolean().default(true),
  nextStep: z.object({ type: z.enum(REEL_NEXT_STEP_TYPES), id: z.uuid() }).optional(),
  /** Soft trim in seconds of the uploaded file; the kept part must be 1-60 s. */
  trimStart: z.number().min(0).max(3600).optional(),
  trimEnd: z.number().min(0).max(3600).optional(),
  askFormCheck: z.boolean().default(false),
  /** A verified expert's form check on another reel (403 `experts_only` for anyone else). */
  replyTo: z.uuid().optional(),
});
export type CreateReelInput = z.infer<typeof createReelSchema>;

export const updateReelSchema = z.object({
  caption: z.string().trim().max(REEL_CAPTION_MAX).optional(),
  topics: z.array(z.enum(REEL_TOPICS)).max(3).optional(),
  visibility: z.enum(VISIBILITY).optional(),
  showStats: z.boolean().optional(),
  allowComments: z.boolean().optional(),
  askFormCheck: z.boolean().optional(),
});
export type UpdateReelInput = z.infer<typeof updateReelSchema>;

/** Sent once a reel has played about 3 s, and again when it ends or is left. */
export const reelViewSchema = z.object({
  watchedSeconds: z.number().min(0).max(3600),
  finished: z.boolean().default(false),
});
export type ReelViewInput = z.infer<typeof reelViewSchema>;

/** "Not interested" hides one reel; "Hide this person" hides their reels on Explore. */
export const reelHideSchema = z.object({ scope: z.enum(['reel', 'author']) });
export type ReelHideInput = z.infer<typeof reelHideSchema>;

// ================================================================== real stories

export const LIFE_STORY_THEMES = ['first_steps', 'comebacks', 'running', 'strength', 'mind', 'weight_health', 'new_parents', 'over_50'] as const;
export type LifeStoryTheme = (typeof LIFE_STORY_THEMES)[number];
export const LIFE_STORY_THEME_LABEL: Record<LifeStoryTheme, string> = {
  first_steps: 'First steps',
  comebacks: 'Comebacks',
  running: 'Running',
  strength: 'Strength',
  mind: 'Mind',
  weight_health: 'Weight and health',
  new_parents: 'New parents',
  over_50: 'Over 50',
};

/**
 * draft → in_review (for Everyone, or when flagged) or published (Followers,
 * Only me) → published / needs_changes. `removed` is a moderator decision.
 * Featured is `featuredAt`, not a state.
 */
export const LIFE_STORY_STATES = ['draft', 'in_review', 'published', 'needs_changes', 'removed'] as const;
export type LifeStoryState = (typeof LIFE_STORY_STATES)[number];

/** The six guided prompts. Two must be answered; the rest can be skipped. */
export const LIFE_STORY_PROMPTS = [
  { key: 'start', heading: 'Where I started', prompt: 'Where were you when you started?' },
  { key: 'why', heading: 'The turning point', prompt: 'What made you begin?' },
  { key: 'change', heading: 'What I changed', prompt: 'What did you change?' },
  { key: 'hard', heading: 'The hard days', prompt: 'What was hardest?' },
  { key: 'now', heading: 'Where I am now', prompt: 'Where are you now?' },
  { key: 'advice', heading: "What I'd tell you", prompt: 'What would you tell someone starting today?' },
] as const;
export type LifeStoryPromptKey = (typeof LIFE_STORY_PROMPTS)[number]['key'];
export const LIFE_STORY_PROMPT_KEYS = LIFE_STORY_PROMPTS.map((p) => p.key) as unknown as readonly [LifeStoryPromptKey, ...LifeStoryPromptKey[]];
export const LIFE_STORY_MIN_SECTIONS = 2;
export const LIFE_STORY_MAX_PHOTOS = 6;
/** Members with at least this many active days are invited to share their story. */
export const LIFE_STORY_INVITE_ACTIVE_DAYS = 30;

/**
 * How a milestone is known:
 * - `checked`: movement confirmed by GPS or a device (reward-eligible activities only);
 * - `recorded`: a FitCraft record (joined, finished a club or course, a placing), not proof of movement;
 * - `self_reported`: typed in by the member.
 */
export const MILESTONE_TRUST = ['checked', 'recorded', 'self_reported'] as const;
export type MilestoneTrust = (typeof MILESTONE_TRUST)[number];
export const MILESTONE_TRUST_LABEL: Record<MilestoneTrust, string> = {
  checked: 'Checked movement',
  recorded: 'Recorded in FitCraft',
  self_reported: 'Self-reported',
};

export interface LifeStoryMilestone {
  /** Stable key, e.g. `first_activity`, `first_5k`, `club_finished:{enrolmentId}`, `active_days`. */
  key: string;
  /** YYYY-MM-DD. */
  date: string;
  title: string;
  detail: string | null;
  trust: MilestoneTrust;
}

export interface LifeStoryPhoto {
  url: string;
  caption: string;
  alt: string;
  /** Labelled "Before and after", hidden for readers who turn those off. */
  beforeAfter: boolean;
}

export interface LifeStorySection {
  promptKey: LifeStoryPromptKey;
  heading: string;
  body: string;
  photos: LifeStoryPhoto[];
}

/** Something FitCraft-made the author used: a club, challenge, course or pact, with a way in. */
export interface LifeStoryHelped {
  type: 'club' | 'challenge' | 'personal_challenge' | 'course' | 'pact' | 'marathon';
  id: string;
  /** For clubs and courses, the slug used in links. */
  slug: string | null;
  title: string;
  subtitle: string | null;
  /** The author finished it (from FitCraft records). */
  finished: boolean;
}

export interface LifeStoryAuthor extends UserSummary {
  /** Only when the author chose to show it. */
  place: string | null;
  /** e.g. "50s", from the birth year, only when the author chose to show it. */
  ageRange: string | null;
  memberSince: string;
}

/** A story in a list or the hero. */
export interface LifeStoryCard {
  id: string;
  author: LifeStoryAuthor;
  title: string;
  summary: string;
  coverUrl: string | null;
  theme: LifeStoryTheme;
  readMinutes: number;
  /** One short line from the story, shown on the hero. */
  quote: string | null;
  /** The headline checked fact, e.g. "214 active days"; null when there is none. */
  highlight: { label: string; trust: MilestoneTrust } | null;
  publishedAt: string | null;
  featured: boolean;
  isDemo: boolean;
}

export interface LifeStory extends LifeStoryCard {
  sections: LifeStorySection[];
  milestones: LifeStoryMilestone[];
  helped: LifeStoryHelped[];
  /** Shown at the top, e.g. "This story talks about an eating disorder". */
  contentNote: string | null;
  language: string;
  visibility: Visibility;
  state: LifeStoryState;
  /** Edited with the AI writing help (shown to readers). */
  aiEdited: boolean;
  hasHelped: boolean;
  isMine: boolean;
  /** Only for your own story. */
  mine: {
    reviewNote: string | null;
    reads: number;
    helpedCount: number;
    /** Readers who later started one of the "helped" items. */
    inspiredCount: number;
    kindWords: number;
    submittedAt: string | null;
  } | null;
  /** "6 months later" chapters added after publishing, oldest first. Only approved ones for readers. */
  updates: LifeStoryUpdate[];
  /** Languages the story can be read in with the AI translation (when AI is on). */
  canTranslate: boolean;
  updatedAt: string;
}

export interface LifeStoryUpdate {
  id: string;
  title: string;
  body: string;
  /** `in_review` / `needs_changes` are visible to the author only. */
  state: 'in_review' | 'published' | 'needs_changes';
  reviewNote: string | null;
  createdAt: string;
}

/** Your own story's status for the Explore row and your profile. */
export interface MyLifeStoryStatus {
  storyId: string | null;
  state: LifeStoryState | 'none';
  activeDays: number;
  /** First activity date (YYYY-MM-DD), for "You've moved on 214 days since March". */
  since: string | null;
  eligible: boolean;
  reads: number;
  helpedCount: number;
  updatedAt: string | null;
}

/** `GET /life-stories/home`. */
export interface LifeStoriesHome {
  featured: LifeStoryCard | null;
  forYou: { reason: string; items: LifeStoryCard[] };
  mine: MyLifeStoryStatus;
}

export interface LifeStoryKindWord {
  id: string;
  from: UserSummary;
  body: string;
  createdAt: string;
}

const photoInput = z.object({
  /** `users/{me}/life_story/{uuid}.jpg` in the `media` bucket. */
  key: z.string().max(300),
  caption: z.string().trim().max(200).default(''),
  alt: z.string().trim().max(200).default(''),
  beforeAfter: z.boolean().default(false),
});

/** Create (`POST /life-stories`) or save (`PATCH /life-stories/:id`) a draft; every field is optional on save. */
/** The story's fields without defaults, so a save (`PATCH`) changes only what it sends. */
const lifeStoryFields = {
  title: z.string().trim().max(120),
  summary: z.string().trim().max(240),
  coverKey: z.string().max(300).nullable(),
  theme: z.enum(LIFE_STORY_THEMES),
  sections: z
    .array(
      z.object({
        promptKey: z.enum(LIFE_STORY_PROMPT_KEYS),
        body: z.string().trim().max(4000),
        photos: z.array(photoInput).max(LIFE_STORY_MAX_PHOTOS).default([]),
      }),
    )
    .max(LIFE_STORY_PROMPTS.length),
  /** Keys from `GET /life-stories/milestones`; the server re-checks and snapshots them. */
  milestoneKeys: z.array(z.string().max(120)).max(12),
  /** Ids from the "helped" candidates in `GET /life-stories/milestones`. */
  helpedKeys: z.array(z.string().max(160)).max(6),
  visibility: z.enum(VISIBILITY),
  place: z.string().trim().max(60).nullable(),
  showAgeRange: z.boolean(),
  contentNote: z.string().trim().max(120).nullable(),
  aiEdited: z.boolean(),
};

/** Create (`POST /life-stories`): every field is optional and defaults as shown. */
export const saveLifeStorySchema = z.object({
  title: lifeStoryFields.title.default(''),
  summary: lifeStoryFields.summary.default(''),
  coverKey: lifeStoryFields.coverKey.optional(),
  theme: lifeStoryFields.theme.default('first_steps'),
  sections: lifeStoryFields.sections.default([]),
  milestoneKeys: lifeStoryFields.milestoneKeys.default([]),
  helpedKeys: lifeStoryFields.helpedKeys.default([]),
  visibility: lifeStoryFields.visibility.default('everyone'),
  place: lifeStoryFields.place.default(null),
  showAgeRange: lifeStoryFields.showAgeRange.default(false),
  contentNote: lifeStoryFields.contentNote.default(null),
  aiEdited: lifeStoryFields.aiEdited.default(false),
});
export type SaveLifeStoryInput = z.infer<typeof saveLifeStorySchema>;
/** Save (`PATCH /life-stories/:id`): only the fields sent change (no defaults are filled in). */
export const updateLifeStorySchema = z.object(lifeStoryFields).partial();
export type UpdateLifeStoryInput = z.infer<typeof updateLifeStorySchema>;

/** `GET /life-stories/milestones`: what the composer offers to include. */
export interface LifeStoryCandidates {
  milestones: LifeStoryMilestone[];
  helped: (LifeStoryHelped & { key: string })[];
  activeDays: number;
  since: string | null;
}

/** "Help me shape this": tidy the words, suggest a title and summary, never add facts. */
export const shapeLifeStorySchema = z.object({
  title: z.string().trim().max(120).default(''),
  sections: z.array(z.object({ promptKey: z.enum(LIFE_STORY_PROMPT_KEYS), body: z.string().trim().max(4000) })).min(1).max(LIFE_STORY_PROMPTS.length),
});
export type ShapeLifeStoryInput = z.infer<typeof shapeLifeStorySchema>;
export interface ShapedLifeStory {
  title: string;
  summary: string;
  sections: { promptKey: LifeStoryPromptKey; body: string }[];
}

export const kindWordSchema = z.object({ body: z.string().trim().min(1).max(500) });
export type KindWordInput = z.infer<typeof kindWordSchema>;

export const LIFE_STORY_DECISIONS = ['approve', 'needs_changes', 'feature', 'unfeature', 'remove'] as const;
export const lifeStoryDecisionSchema = z.object({
  decision: z.enum(LIFE_STORY_DECISIONS),
  /** Required for `needs_changes`: shown to the author. */
  note: z.string().trim().max(500).optional(),
});
export type LifeStoryDecisionInput = z.infer<typeof lifeStoryDecisionSchema>;

// ================================================================== search

/** `GET /search?q=`: one search for people, real stories and reels. Never stored or logged. */
export interface ExploreSearchResult {
  /** `followStatus` is your follow state towards them; null on your own entry. */
  people: (UserSummary & { followStatus?: FollowStatus | null })[];
  stories: LifeStoryCard[];
  reels: Reel[];
}

export type ReelsPage = Page<Reel>;
export type LifeStoriesPage = Page<LifeStoryCard>;

/** Explore's two sections, also the `/explore?section=` values. */
export const EXPLORE_SECTIONS = ['reels', 'stories'] as const;
export type ExploreSection = (typeof EXPLORE_SECTIONS)[number];

// ================================================================== phase 2 and 3

/** `DELETE /reels/:id` and `DELETE /life-stories/:id`: the stored files the app should delete with the member's own token. */
export interface RemovedFiles {
  removed: true;
  files: { bucket: 'media' | 'reels'; key: string }[];
}

// ---- collections (saved reels in named groups)
export interface ReelCollection {
  id: string;
  name: string;
  count: number;
  coverUrl: string | null;
  updatedAt: string;
}
export const collectionSchema = z.object({ name: z.string().trim().min(1).max(40) });
export type CollectionInput = z.infer<typeof collectionSchema>;
/** `POST /reels/:id/save`: no body saves to "All saved" only; `collectionIds` replaces which collections hold it. */
export const saveReelSchema = z.object({ collectionIds: z.array(z.uuid()).max(20).optional() });
export type SaveReelInput = z.infer<typeof saveReelSchema>;
/** `POST /reels/:id/save` and `DELETE /reels/:id/save`. */
export interface SaveReelResult {
  isSaved: boolean;
  /** Your collections that now hold the reel. */
  collectionIds: string[];
}

// ---- insights for creators
export interface DayCount {
  /** YYYY-MM-DD in the creator's time zone. */
  date: string;
  n: number;
}
export interface ReelInsights {
  views: number;
  finishedShare: number;
  avgWatchSeconds: number;
  cheers: number;
  comments: number;
  saves: number;
  triedNextStep: number;
  /** Last 14 days, oldest first. */
  viewsByDay: DayCount[];
  /** One plain sentence, e.g. "Most people watched to the end." */
  summary: string;
}
export interface LifeStoryInsights {
  reads: number;
  helped: number;
  inspired: number;
  kindWords: number;
  readsByDay: DayCount[];
  summary: string;
}

// ---- story updates
export const lifeStoryUpdateSchema = z.object({
  title: z.string().trim().max(80).default(''),
  body: z.string().trim().min(20).max(2000),
});
export type LifeStoryUpdateInput = z.infer<typeof lifeStoryUpdateSchema>;

// ---- translation (AI, on request; cached)
export const translateSchema = z.object({ language: z.string().min(2).max(10) });
export type TranslateInput = z.infer<typeof translateSchema>;
export interface TranslatedLifeStory {
  language: string;
  /** e.g. "Translated from Spanish with AI". */
  note: string;
  title: string;
  summary: string;
  sections: { promptKey: LifeStoryPromptKey; heading: string; body: string }[];
  updates: { id: string; title: string; body: string }[];
}

// ---- moderation queue (admins and moderators)
export const REEL_DECISIONS = ['approve', 'hold', 'remove'] as const;
export const reelDecisionSchema = z.object({ decision: z.enum(REEL_DECISIONS), note: z.string().trim().max(500).optional() });
export type ReelDecisionInput = z.infer<typeof reelDecisionSchema>;
export const updateDecisionSchema = z.object({ decision: z.enum(['approve', 'needs_changes']), note: z.string().trim().max(500).optional() });
export type UpdateDecisionInput = z.infer<typeof updateDecisionSchema>;

/** Why the automatic check sent something to the queue. */
export interface ReviewFlag {
  source: 'ai' | 'rules' | 'reports' | 'new_member';
  label: string;
}
export interface ReviewQueueCounts {
  stories: number;
  updates: number;
  reels: number;
  reports: number;
}
/**
 * `GET /admin/review` → counts; lists come from `GET /admin/life-stories?state=in_review`,
 * `GET /admin/reels?state=pending` (every reel no person has reviewed yet: pending, and held by the
 * automatic check; its length is `reels`), `GET /admin/reels?state=held` (reels a person held),
 * `GET /admin/life-story-updates`, `GET /admin/reports`.
 */
export interface AdminReelItem {
  reel: Reel;
  exploreState: ReelExploreState;
  flags: ReviewFlag[];
  /** When a person last decided on the reel; null when nobody has (or the automatic check held it since). */
  reviewedAt: string | null;
}
export interface AdminLifeStoryItem {
  story: LifeStory;
  flags: ReviewFlag[];
  submittedAt: string | null;
}
export interface AdminStoryUpdateItem {
  storyId: string;
  storyTitle: string;
  author: UserSummary;
  update: LifeStoryUpdate;
  flags: ReviewFlag[];
}
