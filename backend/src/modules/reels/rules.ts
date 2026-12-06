import {
  isOwnMediaKey,
  PRACTICE_SHARE_CTA,
  REEL_MAX_BYTES,
  REEL_MAX_SECONDS,
  REEL_MIME_TYPES,
  type MovementPref,
  type ReelExploreState,
  type ReelNextStepType,
  type ReelStats,
  type ReelTopic,
  type Sport,
  type TrustLevel,
} from '@fitcraft/shared';
import { badRequest } from '../../common/errors';
import { env } from '../../config/env';
import { rewardEligible } from '../activities/proof';

/**
 * Pure rules behind reels: what the stats line may show, why a reel is
 * suggested, the stable ranked cursor, the next-step label and the video
 * checks. Nothing here reads the database.
 */

// ---------------------------------------------------------------- topics and "why shown"

/** The reel topic a sport belongs to (sports with no topic are left out). */
const SPORT_TOPIC: Partial<Record<Sport, ReelTopic>> = {
  run: 'running',
  trail_run: 'running',
  treadmill: 'running',
  walk: 'walking',
  hike: 'walking',
  ride: 'cycling',
  indoor_ride: 'cycling',
  yoga: 'yoga',
  pilates: 'yoga',
  stretching: 'yoga',
  gym: 'strength',
  strength: 'strength',
  calisthenics: 'strength',
  hiit: 'strength',
  circuit: 'strength',
};

const PREF_TOPIC: Partial<Record<MovementPref, ReelTopic>> = {
  running: 'running',
  walking: 'walking',
  cycling: 'cycling',
  yoga: 'yoga',
  gym: 'strength',
  home: 'strength',
};

/** Fewer sessions than this, ever: beginners' reels count as a match. */
export const BEGINNER_SESSIONS = 5;

/**
 * The topics that match a member: from the sports they did in the last 90
 * days, the movement they chose at onboarding, and `beginners` while they
 * are new. Stable order (REEL topic order), no repeats.
 */
export function viewerTopics(sports: readonly Sport[], prefs: readonly MovementPref[], sessions: number): ReelTopic[] {
  const set = new Set<ReelTopic>();
  for (const s of sports) {
    const t = SPORT_TOPIC[s];
    if (t) set.add(t);
  }
  for (const p of prefs) {
    const t = PREF_TOPIC[p];
    if (t) set.add(t);
  }
  if (sessions < BEGINNER_SESSIONS) set.add('beginners');
  const order: ReelTopic[] = ['running', 'walking', 'cycling', 'yoga', 'strength', 'beginners', 'form_tips'];
  return order.filter((t) => set.has(t));
}

const BECAUSE: Record<ReelTopic, string | null> = {
  running: 'Because you run',
  walking: 'Because you walk',
  cycling: 'Because you ride',
  yoga: 'Because you do yoga',
  strength: 'Because you train strength',
  beginners: 'For people starting out',
  form_tips: null,
};

/** A reel is "Popular this week" with at least this many views in the last 7 days. */
export const POPULAR_WEEK_VIEWS = 10;

/**
 * The honest reason a reel is shown, or null when there is nothing honest to
 * say. Your own reels have none.
 */
export function whyShown(r: { isMine: boolean; following: boolean; topics: readonly ReelTopic[]; weekViews: number }, mine: readonly ReelTopic[]): string | null {
  if (r.isMine) return null;
  if (r.following) return 'From someone you follow';
  for (const t of mine) {
    if (r.topics.includes(t) && BECAUSE[t]) return BECAUSE[t];
  }
  if (r.weekViews >= POPULAR_WEEK_VIEWS) return 'Popular this week';
  return null;
}

// ---------------------------------------------------------------- stats line

export interface StatsActivity {
  id: string;
  sport: Sport;
  distanceM: number;
  movingSeconds: number;
  elevationGainM: number | null;
  localDate: string;
  trustLevel: string;
  proofFlags: string[];
  verification: string;
  deviceName: string | null;
}

const TRUST: readonly TrustLevel[] = ['device', 'gps', 'in_app', 'self_reported'];
const asTrust = (t: string): TrustLevel => (TRUST.includes(t as TrustLevel) ? (t as TrustLevel) : 'self_reported');

/**
 * The stats line from the author's own activity (map 4 §1): no map, clock
 * time or place. Distance and climb only when measured by GPS or a device;
 * the device name only for device activities; "checks passed" only when the
 * activity is reward-eligible and not rejected.
 */
export function reelStats(a: StatsActivity): ReelStats {
  const trust = asTrust(a.trustLevel);
  const measured = trust === 'gps' || trust === 'device';
  const flags = Array.isArray(a.proofFlags) ? a.proofFlags : [];
  return {
    activityId: a.id,
    sport: a.sport,
    distanceM: measured && a.distanceM > 0 ? Math.round(a.distanceM) : null,
    movingSeconds: a.movingSeconds,
    climbM: measured && a.elevationGainM != null && a.elevationGainM > 0 ? Math.round(a.elevationGainM) : null,
    localDate: a.localDate,
    trust,
    device: trust === 'device' ? (a.deviceName ?? null) : null,
    checksPassed: rewardEligible(trust, flags) && a.verification !== 'rejected',
  };
}

// ---------------------------------------------------------------- next step

const LABEL_MAX = 32;

/** The button text: "Join TGIF Marathon", "Try this practice", "Take this challenge". */
export function nextStepLabel(type: ReelNextStepType, title: string): string {
  switch (type) {
    case 'challenge': {
      const l = `Join ${title}`;
      return l.length <= LABEL_MAX ? l : 'Join this challenge';
    }
    case 'club': {
      const l = `Join ${title}`;
      return l.length <= LABEL_MAX ? l : 'Join this club';
    }
    case 'personal_challenge':
      return 'Take this challenge';
    case 'course':
    case 'lesson':
    case 'live_class':
    case 'routine':
      return PRACTICE_SHARE_CTA[type];
  }
}

// ---------------------------------------------------------------- ranked cursor

/**
 * A ranked page is taken "as of" the first page's time: the score only uses
 * reels created and views first recorded (and finishes first reached) by
 * then, so it never moves under the cursor. `(score, id)` descending.
 */
export interface RankCursor {
  asOf: Date;
  score: number;
  id: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeRankCursor(c: RankCursor): string {
  return Buffer.from(`r|${c.asOf.toISOString()}|${c.score}|${c.id}`).toString('base64url');
}

export function decodeRankCursor(raw: string | undefined): RankCursor | null {
  if (!raw) return null;
  const [tag, at, score, id] = Buffer.from(raw, 'base64url').toString().split('|');
  const asOf = at ? new Date(at) : null;
  const n = Number(score);
  if (tag !== 'r' || !asOf || Number.isNaN(asOf.getTime()) || !Number.isInteger(n) || !id || !UUID.test(id)) {
    throw badRequest('invalid_cursor', 'Invalid cursor');
  }
  return { asOf, score: n, id };
}

/** Score weights (points). Freshness fades to 0 over 14 days; finishes count once a reel has 3 views. */
export const SCORE = { fresh: 1000, freshHours: 14 * 24, topic: 400, finish: 300, following: 150, minViews: 3 } as const;

// ---------------------------------------------------------------- video

const VIDEO_EXT = /\.(mp4|mov)$/i;

/** A reel video key is an own `reel` key ending in .mp4 or .mov (checked for the folder separately). */
export function assertVideoExtension(key: string) {
  if (!VIDEO_EXT.test(key)) throw badRequest('invalid_video', 'Reels must be an MP4 or MOV video');
}

/**
 * Public URL of a reel video. Absolute https URLs (sample reels) pass through.
 * Otherwise the `reels` bucket next to `media` (MEDIA_BASE_URL ending in
 * `/media`), else Supabase's public object path.
 */
export function videoUrl(key: string | null | undefined): string | null {
  if (!key) return null;
  if (/^https?:\/\//.test(key)) return key;
  const media = env().MEDIA_BASE_URL.replace(/\/$/, '');
  if (/\/media$/.test(media)) return `${media.slice(0, -'/media'.length)}/reels/${key}`;
  return `${env().SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/public/reels/${key}`;
}

/** What a HEAD request on the uploaded video answered. */
export interface VideoHead {
  status: number;
  contentType: string | null;
  contentLength: number | null;
}

/** The uploaded video must exist, be a video and fit the bucket's limit. */
export function checkVideoHead(h: VideoHead) {
  if (h.status === 404 || h.status === 400) throw badRequest('video_not_found', "We couldn't find the uploaded video. Try posting again.");
  if (h.status < 200 || h.status >= 300) throw badRequest('video_unchecked', "We couldn't check the uploaded video. Try again in a moment.");
  const type = (h.contentType ?? '').split(';')[0]!.trim().toLowerCase();
  if (!type.startsWith('video/') || !(REEL_MIME_TYPES as readonly string[]).includes(type)) {
    throw badRequest('invalid_video', 'Reels must be an MP4 or MOV video');
  }
  if (h.contentLength != null && h.contentLength > REEL_MAX_BYTES) throw badRequest('video_too_large', 'Reels can be up to 50 MB');
}

// ---------------------------------------------------------------- soft trim

/** A trimmer handle may land a hair past the limit. */
const TRIM_TOLERANCE = 0.5;

export interface TrimmedVideo {
  /** The file's length as far as we know (the larger of what was sent and the trim end). */
  fileSeconds: number;
  trimStart: number | null;
  trimEnd: number | null;
}

/**
 * Checks a reel's length. Without a trim the file must be at most 61 s (400
 * `reel_too_long`). With one, the end must come after the start and the kept
 * part must be 1-60 s (400 `invalid_trim`); the file itself may be longer.
 */
export function checkTrim(input: { durationSeconds: number; trimStart?: number; trimEnd?: number }): TrimmedVideo {
  if (input.trimStart == null && input.trimEnd == null) {
    if (input.durationSeconds > REEL_MAX_SECONDS + 1) {
      throw badRequest('reel_too_long', `Reels can be up to ${REEL_MAX_SECONDS} seconds. Trim the video first.`);
    }
    return { fileSeconds: input.durationSeconds, trimStart: null, trimEnd: null };
  }
  const start = input.trimStart ?? 0;
  const end = input.trimEnd ?? input.durationSeconds;
  if (!(end > start)) throw badRequest('invalid_trim', 'The end of the trim must come after its start');
  const kept = end - start;
  if (kept < 1) throw badRequest('invalid_trim', 'Keep at least 1 second');
  if (kept > REEL_MAX_SECONDS + TRIM_TOLERANCE) throw badRequest('invalid_trim', `Keep at most ${REEL_MAX_SECONDS} seconds`);
  const round = (n: number) => Math.round(n * 100) / 100;
  return { fileSeconds: Math.max(input.durationSeconds, end), trimStart: round(start), trimEnd: round(end) };
}

/** What a reel plays: the kept part (`durationSeconds` is its length) and the trim, null when the whole file plays. */
export function playedPart(r: { durationSeconds: number; trimStart: number | null; trimEnd: number | null }): {
  durationSeconds: number;
  startSeconds: number | null;
  endSeconds: number | null;
} {
  if (r.trimStart == null && r.trimEnd == null) return { durationSeconds: r.durationSeconds, startSeconds: null, endSeconds: null };
  const start = r.trimStart ?? 0;
  const end = r.trimEnd ?? r.durationSeconds;
  return { durationSeconds: Math.round((end - start) * 100) / 100, startSeconds: start, endSeconds: end };
}

// ---------------------------------------------------------------- Explore review

/** A creator with at least this many reels in Explore gets new ones approved automatically when the check passes. */
export const EXPLORE_TRUSTED_REELS = 3;
/** This many open reports on a reel hold it from Explore until a moderator looks. */
export const REEL_HOLD_REPORTS = 3;

export const HELD_FLAGGED_NOTE = 'This reel mentions something our team reads first, so it is not shown in Explore yet. Followers can still see it.';
export const HELD_REPORTS_NOTE = 'A few members reported this reel, so it is not shown in Explore while our team takes a look. Followers can still see it.';

/** Flagged → held; a trusted creator → approved; anyone else → pending (a moderator approves it for Explore). */
export function exploreStateOnCreate(p: { approvedReels: number; flagged: boolean }): ReelExploreState {
  if (p.flagged) return 'held';
  return p.approvedReels >= EXPLORE_TRUSTED_REELS ? 'approved' : 'pending';
}

// ---------------------------------------------------------------- insights

const plural = (n: number, one: string, many: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** One plain sentence for a creator's reel insights. */
export function reelInsightsSummary(p: { views: number; finishedShare: number; avgWatchSeconds: number; triedNextStep: number; durationSeconds: number }): string {
  if (p.views === 0) return 'No views yet. New reels usually find people within a day or two.';
  const tried = p.triedNextStep > 0 ? ` ${plural(p.triedNextStep, 'person', 'people')} tried your next step after watching.` : '';
  if (p.finishedShare >= 0.6) return `Most people watched to the end.${tried}`;
  if (p.finishedShare >= 0.3) return `About ${Math.round(p.finishedShare * 10) * 10}% of people watched to the end.${tried}`;
  const avg = Math.max(1, Math.round(p.avgWatchSeconds));
  return `Most people watched about ${plural(avg, 'second', 'seconds')} of ${Math.round(p.durationSeconds)}.${tried}`;
}

// ---------------------------------------------------------------- files

export interface StoredFile {
  bucket: 'media' | 'reels';
  key: string;
}

/**
 * The stored files a member may delete with their own token: keys inside
 * their own `users/{id}/` folder only (never sample https URLs or anyone
 * else's), each once.
 */
export function ownFiles(userId: string, files: readonly { bucket: 'media' | 'reels'; key: string | null | undefined }[]): StoredFile[] {
  const out: StoredFile[] = [];
  for (const f of files) {
    if (!f.key || !isOwnMediaKey(userId, f.key)) continue;
    if (!out.some((x) => x.bucket === f.bucket && x.key === f.key)) out.push({ bucket: f.bucket, key: f.key });
  }
  return out;
}
