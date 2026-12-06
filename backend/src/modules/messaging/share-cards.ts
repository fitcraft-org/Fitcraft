import {
  SPORT_INFO,
  type MonthlyRecap,
  type PersonalGoal,
  type PersonalRecord,
  type PersonalRecordKey,
  type PostType,
  type PracticeShareType,
  type SectionAudience,
  type SharedCard,
  type Sport,
  type Units,
  type Visibility,
} from '@fitcraft/shared';
import { decide } from '../../common/visibility';
import { clock, shortDate } from '../recaps/summary';
import { sectionVisible } from '../users/privacy';
import { clip } from './rules';

/**
 * Pure builders for `SharedCard` snapshots and the visibility decision behind
 * them. The service loads the facts from the sender's point of view; numbers
 * are formatted in the sender's units. Food, water, weight and body data have
 * no card and can never be shared.
 */

// ---------------------------------------------------------------- who may see it

/** One chat member's relationship to the owner of the thing shared (as `VisibilityService.relationship`). */
export interface MemberRel {
  self: boolean;
  blocked: boolean;
  following: boolean;
  ownerPrivate: boolean;
}

export type ShareRule =
  /** Activities and posts: their own visibility, private accounts and blocks (`decide`). */
  | { kind: 'content'; visibility: Visibility }
  /** A record: its activity's visibility and the owner's Records section. */
  | { kind: 'record'; visibility: Visibility; records: SectionAudience }
  /** The sender's own goal or recap: anyone in the chat who has no block with them. */
  | { kind: 'own' }
  /** A profile: anyone who has no block with that person. */
  | { kind: 'person' }
  /** Published challenges and clubs. */
  | { kind: 'public' };

export function visibleToMember(rule: ShareRule, rel: MemberRel): boolean {
  switch (rule.kind) {
    case 'content':
      return decide(rel, rule.visibility);
    case 'record':
      return decide(rel, rule.visibility) && sectionVisible(rule.records, rel);
    case 'own':
    case 'person':
      return rel.self || !rel.blocked;
    case 'public':
      return true;
  }
}

/** Every current member must be allowed to see it; otherwise the send is 403 `not_visible`. */
export function everyoneCanSee(rule: ShareRule, rels: readonly MemberRel[]): boolean {
  return rels.every((r) => visibleToMember(rule, r));
}

/** Post types that carry food, water, weight or body data and can never be shared into a chat. */
export const UNSHAREABLE_POST_TYPES: readonly PostType[] = ['food'];

const RECORD_KEYS: readonly PersonalRecordKey[] = ['run_1k', 'run_5k', 'run_10k', 'run_half', 'longest_run', 'longest_ride', 'biggest_climb'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (s: string) => UUID.test(s);

/** `activityId:recordKey`, or null when it is not one. */
export function parseRecordRef(id: string): { activityId: string; key: PersonalRecordKey } | null {
  const [activityId, key, ...rest] = id.split(':');
  if (rest.length || !activityId || !isUuid(activityId) || !RECORD_KEYS.includes(key as PersonalRecordKey)) return null;
  return { activityId, key: key as PersonalRecordKey };
}

// ---------------------------------------------------------------- formatting

const KM_PER_MILE = 1.609344;
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const oneDecimal = (x: number) => (x < 1 ? x.toFixed(2) : x.toFixed(1));

/** { value: "10.2", unit: "km" } or miles. */
export function distanceMetric(meters: number, units: Units): { value: string; unit: string } {
  const km = meters / 1000;
  return units === 'imperial' ? { value: oneDecimal(km / KM_PER_MILE), unit: 'mi' } : { value: oneDecimal(km), unit: 'km' };
}

/** "58 min", "1 h 12 min", "45 s". */
export function durationText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s} s`;
  const minutes = Math.round(s / 60);
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** { value: "58", unit: "min" } under an hour, else { value: "1:12", unit: "h" }. */
export function durationMetric(seconds: number): { value: string; unit: string } {
  const minutes = Math.round(Math.max(0, seconds) / 60);
  if (minutes < 60) return { value: String(minutes), unit: 'min' };
  return { value: `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`, unit: 'h' };
}

/** A race time: { value: "27:30", unit: "min" } or { value: "1:52:10", unit: "h" }. */
export function timeMetric(seconds: number): { value: string; unit: string } {
  return { value: clock(seconds), unit: seconds >= 3600 ? 'h' : 'min' };
}

function climbMetric(meters: number, units: Units): { value: string; unit: string } {
  return units === 'imperial' ? { value: String(Math.round(meters * 3.28084)), unit: 'ft' } : { value: String(Math.round(meters)), unit: 'm' };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- cards

export interface ActivityFacts {
  id: string;
  title: string;
  sport: Sport;
  movingSeconds: number;
  distanceM: number;
  /** The stored route, already trimmed around privacy zones when it was saved (the one the feed shows). */
  polyline: string | null;
  hideMap: boolean;
}

export function activityCard(a: ActivityFacts, units: Units): SharedCard {
  const info = SPORT_INFO[a.sport];
  const hasDistance = info.distance && a.distanceM > 0;
  return {
    type: 'activity',
    id: a.id,
    title: a.title,
    subtitle: `${info.label} · ${durationText(a.movingSeconds)}`,
    metric: hasDistance ? distanceMetric(a.distanceM, units) : durationMetric(a.movingSeconds),
    tone: hasDistance ? 'distance' : 'move',
    imageUrl: null,
    // The owner's "hide map" always applies: the card is for other people.
    polyline: a.hideMap ? null : a.polyline,
    url: `/activity/${a.id}`,
  };
}

/** A post; a reel (`reel: true`) shows its poster and opens the reel player. */
export function postCard(p: { id: string; body: string; authorName: string; authorHandle: string; imageUrl: string | null; reel?: boolean }): SharedCard {
  return {
    type: 'post',
    id: p.id,
    title: clip(p.body, 80) || (p.reel ? `Reel by ${p.authorName}` : p.imageUrl ? `Photo by ${p.authorName}` : `Post by ${p.authorName}`),
    subtitle: `${p.authorName} · @${p.authorHandle}`,
    metric: null,
    tone: null,
    imageUrl: p.imageUrl,
    polyline: null,
    url: p.reel ? `/reels/${p.id}` : `/post/${p.id}`,
  };
}

/** A real story: its cover, the author and the reading time; opens the story reader. */
export function lifeStoryCard(s: { id: string; title: string; authorName: string; readMinutes: number; coverUrl: string | null }): SharedCard {
  return {
    type: 'life_story',
    id: s.id,
    title: clip(s.title, 80) || `${s.authorName}'s story`,
    subtitle: `Real story · ${s.authorName} · ${s.readMinutes} min read`,
    metric: null,
    tone: null,
    imageUrl: s.coverUrl,
    polyline: null,
    url: `/real-stories/${s.id}`,
  };
}

const RECORD_LABEL: Record<PersonalRecordKey, string> = {
  run_1k: '1 km',
  run_5k: '5 km',
  run_10k: '10 km',
  run_half: 'Half marathon',
  longest_run: 'Longest run',
  longest_ride: 'Longest ride',
  biggest_climb: 'Biggest climb',
};

const isEffort = (key: PersonalRecordKey) => key === 'run_1k' || key === 'run_5k' || key === 'run_10k' || key === 'run_half';

export function recordMetric(key: PersonalRecordKey, value: number, units: Units): { value: string; unit: string } {
  if (isEffort(key)) return timeMetric(value);
  if (key === 'biggest_climb') return climbMetric(value, units);
  return distanceMetric(value, units);
}

/** "New best · 5 km", with the activity it was set on and when. */
export function recordCard(r: PersonalRecord, activityTitle: string, units: Units): SharedCard {
  return {
    type: 'record',
    id: `${r.activityId}:${r.key}`,
    title: `New best · ${RECORD_LABEL[r.key]}`,
    subtitle: `${activityTitle} · ${shortDate(r.localDate)}`,
    metric: recordMetric(r.key, r.value, units),
    tone: 'record',
    imageUrl: null,
    polyline: null,
    url: `/activity/${r.activityId}`,
  };
}

const GOAL_TONE: Record<PersonalGoal['metric'], string> = {
  distance_km: 'distance',
  sessions: 'move',
  minutes: 'move',
  active_days: 'streak',
  run_5k_time: 'pace',
  run_10k_time: 'pace',
};

/** "30 km this week", "12 sessions this month", "5 km in 27:00 by 31 Dec". */
export function goalTitle(g: Pick<PersonalGoal, 'metric' | 'period' | 'target' | 'endsOn'>, units: Units): string {
  const when = g.period === 'week' ? 'this week' : g.period === 'month' ? 'this month' : `by ${shortDate(g.endsOn)}`;
  switch (g.metric) {
    case 'distance_km': {
      const d = distanceMetric(g.target * 1000, units);
      return `${d.value.replace(/\.0+$/, '')} ${d.unit} ${when}`;
    }
    case 'sessions':
      return `${plural(g.target, 'session')} ${when}`;
    case 'minutes':
      return `${plural(g.target, 'minute')} ${when}`;
    case 'active_days':
      return `${plural(g.target, 'active day')} ${when}`;
    case 'run_5k_time':
      return `5 km in ${clock(g.target)} ${when}`;
    case 'run_10k_time':
      return `10 km in ${clock(g.target)} ${when}`;
  }
}

/** "18.2 of 30 km · On track", "Best so far 28:10". */
export function goalProgressText(g: PersonalGoal, units: Units): string {
  const status = g.done ? 'Done' : g.onTrack ? 'On track' : null;
  let progress: string;
  if (g.metric === 'run_5k_time' || g.metric === 'run_10k_time') {
    progress = g.current != null ? `Best so far ${clock(g.current)}` : 'No time yet';
  } else if (g.metric === 'distance_km') {
    const cur = distanceMetric((g.current ?? 0) * 1000, units);
    const target = distanceMetric(g.target * 1000, units);
    progress = `${cur.value} of ${target.value.replace(/\.0+$/, '')} ${target.unit}`;
  } else {
    progress = `${Math.round(g.current ?? 0)} of ${g.target}`;
  }
  return status ? `${progress} · ${status}` : progress;
}

export function goalCard(g: PersonalGoal, units: Units): SharedCard {
  return {
    type: 'goal',
    id: g.id,
    title: goalTitle(g, units),
    subtitle: goalProgressText(g, units),
    metric: { value: String(Math.round(g.share * 100)), unit: '%' },
    tone: GOAL_TONE[g.metric],
    imageUrl: null,
    polyline: null,
    // Goals are private; the card opens the viewer's own Progress.
    url: '/progress',
  };
}

export function recapCard(r: MonthlyRecap, imageUrl: string | null, units: Units): SharedCard {
  const [year, month] = r.month.split('-');
  return {
    type: 'recap',
    id: r.month,
    title: `${MONTH_NAMES[Number(month) - 1]} ${year}`,
    subtitle: `${plural(r.sessions, 'session')} · ${plural(r.activeDays, 'active day')}`,
    metric: r.distanceKm > 0 ? distanceMetric(r.distanceKm * 1000, units) : durationMetric(r.minutes * 60),
    tone: r.distanceKm > 0 ? 'distance' : 'move',
    imageUrl,
    polyline: null,
    url: `/recap/${r.month}`,
  };
}

export function profileCard(u: { id: string; handle: string; displayName: string; avatarUrl: string | null; followerCount: number }): SharedCard {
  return {
    type: 'profile',
    id: u.id,
    title: u.displayName,
    subtitle: `@${u.handle} · ${plural(u.followerCount, 'follower')}`,
    metric: null,
    tone: null,
    imageUrl: u.avatarUrl,
    polyline: null,
    url: `/users/${u.handle}`,
  };
}

export function challengeCard(c: { slug: string; title: string; organiser: string; targetDays: number; endsOn: string; ended: boolean }): SharedCard {
  return {
    type: 'challenge',
    id: c.slug,
    title: c.title,
    subtitle: `${c.organiser} · ${c.ended ? 'Ended' : `Ends ${shortDate(c.endsOn)}`}`,
    metric: { value: String(c.targetDays), unit: 'days' },
    tone: 'streak',
    imageUrl: null,
    polyline: null,
    url: `/challenges/${c.slug}`,
  };
}

/**
 * A YogaCraft or GymCraft course, lesson, live class or routine: the title,
 * "YogaCraft · Beginner · Free", its picture and route. Never a member's own
 * numbers (no weights, sets or logs).
 */
export function practiceCard(p: { type: PracticeShareType; id: string; title: string; subtitle: string; imageUrl: string | null; url: string }): SharedCard {
  return {
    type: p.type,
    id: p.id,
    title: p.title,
    subtitle: p.subtitle,
    metric: null,
    tone: null,
    imageUrl: p.imageUrl,
    polyline: null,
    url: p.url,
  };
}

export function clubCard(c: { slug: string; name: string; coverUrl: string | null; memberCount: number; durationDays: number | null }): SharedCard {
  return {
    type: 'club',
    id: c.slug,
    title: c.name,
    subtitle: plural(c.memberCount, 'member') + (c.durationDays ? ` · ${c.durationDays}-day programme` : ''),
    metric: c.durationDays ? { value: String(c.durationDays), unit: 'days' } : null,
    tone: c.durationDays ? 'streak' : null,
    imageUrl: c.coverUrl,
    polyline: null,
    url: `/clubs/${c.slug}`,
  };
}
