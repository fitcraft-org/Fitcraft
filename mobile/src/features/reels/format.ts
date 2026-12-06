import { REEL_TOPIC_LABEL, type Reel, type ReelNextStep, type ReelStats, type ReelTopic, type Sport, type Units } from '@fitcraft/shared';
import type { Href } from 'expo-router';

import { formatDistance, formatDuration, sportLabel } from '@/lib/format';

/** "0:42", "1:00": a reel's length. */
export function reelLength(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "Run · 5.2 km · 28:14": the sport, distance (when there is one) and moving time from the linked activity. */
export function statsLine(stats: ReelStats, units: Units): string {
  const parts = [sportLabel(stats.sport)];
  if (stats.distanceM && stats.distanceM > 0) parts.push(formatDistance(stats.distanceM, units, { decimals: 1 }));
  if (stats.movingSeconds > 0) parts.push(formatDuration(stats.movingSeconds));
  return parts.join(' · ');
}

/** The same facts for a screen reader, with the checks spelled out. */
export function statsLabel(stats: ReelStats, units: Units): string {
  return `${statsLine(stats, units).replace(/ · /g, ', ')}${stats.checksPassed ? ', checks passed' : ''}. Opens the activity`;
}

/** Where a next step leads. Clubs and challenges open by slug when the server sends one, else by id. */
export function nextStepHref(step: ReelNextStep, reelId: string): Href {
  const slug = (step as ReelNextStep & { slug?: string | null }).slug ?? step.id;
  switch (step.type) {
    case 'challenge':
      return `/challenges/${slug}`;
    case 'personal_challenge':
      return { pathname: '/challenges/join/[id]', params: { id: step.id, post: reelId } };
    case 'club':
      return `/clubs/${slug}`;
    case 'course':
      return `/courses/${slug}`;
    case 'lesson':
      return `/lessons/${step.id}`;
    case 'live_class':
      return `/classes/${step.id}`;
    case 'routine':
      return `/routines/${step.id}`;
  }
}

const RECORD_VERB: Partial<Record<Sport, string>> = {
  run: 'Record a run',
  trail_run: 'Record a run',
  treadmill: 'Record a run',
  walk: 'Record a walk',
  hike: 'Record a hike',
  ride: 'Record a ride',
};

/** With no next step but with stats, the reel ends in "Record a run" (or walk, ride…). */
export function recordLabel(sport: Sport): string {
  return RECORD_VERB[sport] ?? 'Record a session';
}

/** "Morning run · 5.2 km · today". */
export function activityLine(a: { title: string; distanceM: number; movingSeconds: number; localDate: string }, units: Units, today: string): string {
  const amount = a.distanceM > 100 ? formatDistance(a.distanceM, units, { decimals: 1 }) : `${Math.max(1, Math.round(a.movingSeconds / 60))} min`;
  return [a.title, amount, a.localDate ? dayWord(a.localDate, today) : ''].filter(Boolean).join(' · ');
}

/** "today", "yesterday" or "12 Nov" for a YYYY-MM-DD date. */
export function dayWord(localDate: string, today: string): string {
  if (!localDate) return '';
  if (localDate === today) return 'today';
  const [y, m, d] = today.split('-').map(Number);
  const yesterday = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) - 1)).toISOString().slice(0, 10);
  if (localDate === yesterday) return 'yesterday';
  const [ly, lm, ld] = localDate.split('-').map(Number);
  return new Date(Date.UTC(ly ?? 1970, (lm ?? 1) - 1, ld ?? 1)).toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function topicLabel(t: ReelTopic): string {
  return REEL_TOPIC_LABEL[t];
}

/** "No yoga reels yet": the empty line for a topic chip. */
export function emptyTitle(feed: ReelTopic | 'saved' | 'for_you'): string {
  if (feed === 'for_you') return 'No reels yet';
  if (feed === 'saved') return 'Nothing saved yet';
  if (feed === 'form_tips') return 'No form tips yet';
  if (feed === 'beginners') return 'No reels for beginners yet';
  return `No ${REEL_TOPIC_LABEL[feed].toLowerCase()} reels yet`;
}

/** A first name for tiles and buttons. */
export const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

/** The screen-reader summary of a reel tile or hero. */
export function reelLabel(r: Reel, units: Units): string {
  return [
    `Reel by ${r.author.displayName}`,
    r.isDemo ? 'Sample' : null,
    r.caption || null,
    `${reelLength(r.video.durationSeconds)} long`,
    r.stats ? `${statsLine(r.stats, units).replace(/ · /g, ', ')}${r.stats.checksPassed ? ', checks passed' : ''}` : null,
  ]
    .filter(Boolean)
    .join('. ');
}

/** "Keep 0:04 – 0:38 · 34 s": the part of the video a soft trim keeps. */
export function trimLine(start: number, end: number): string {
  return `Keep ${reelLength(start)} – ${reelLength(end)} · ${Math.max(1, Math.round(end - start))} s`;
}

/** The same for a screen reader. */
export function trimLabel(start: number, end: number): string {
  return `Keeping ${reelLength(start)} to ${reelLength(end)}, ${Math.max(1, Math.round(end - start))} seconds`;
}

const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAME = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "M", "T"…: the axis letter for a YYYY-MM-DD date. */
export const weekdayLetter = (localDate: string) => WEEKDAY_LETTER[new Date(`${localDate}T12:00:00Z`).getUTCDay()] ?? '';

/** "Monday 17 Nov": a day on the insights chart, for screen readers and the value tag. */
export function dayName(localDate: string): string {
  const d = new Date(`${localDate}T12:00:00Z`);
  return `${WEEKDAY_NAME[d.getUTCDay()] ?? ''} ${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
}

/** What your own reel's Explore state means, in plain words (null: nothing to say). */
export function exploreStateText(r: Pick<Reel, 'exploreState' | 'exploreNote' | 'visibility' | 'isMine'>): { title: string; body: string | null; held: boolean } | null {
  if (!r.isMine || r.visibility !== 'everyone') return null;
  if (r.exploreState === 'pending') return { title: 'Followers can see it now. It joins Explore after a quick check.', body: null, held: false };
  if (r.exploreState === 'held') return { title: 'Not shown in Explore', body: r.exploreNote?.trim() || 'Your followers and profile visitors can still watch it.', held: true };
  return null;
}
