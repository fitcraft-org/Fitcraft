import type { CheckpointDay, ClubAccess, ClubKind, CohortSummary, ExpertSession, PlanAdjustment } from '@fitcraft/shared';

import type { MarkTone } from '@/components/challenges/Parts';
import type { IconName } from '@/components/Icon';

/**
 * Clubs look: each club type keeps one glyph. Clubs and Circles are about
 * people (sky); the 40-day program is about effort (apricot). Surfaces and
 * text stay neutral. Times are shown in the member's own time zone.
 */
export const KIND_LOOK: Record<ClubKind, { label: string; icon: IconName; tone: MarkTone }> = {
  community: { label: 'Community', icon: 'users', tone: 'social' },
  expert: { label: 'Expert-led', icon: 'award', tone: 'social' },
  transformation: { label: '40-day', icon: 'target', tone: 'move' },
};

export const ACCESS_TEXT: Record<ClubAccess, string> = {
  free: 'Free',
  premium: 'Premium',
  free_premium: 'Free · Premium cohort',
};

export const CHECKPOINT_LOOK: Record<CheckpointDay, { icon: IconName; short: string; body: string }> = {
  0: { icon: 'flag', short: 'Baseline', body: 'A few simple measures to start from.' },
  10: { icon: 'trend', short: 'Review', body: 'How the first ten days went, from your check-ins.' },
  20: { icon: 'swap', short: 'Adjust', body: 'Keep the plan, go lighter or go harder.' },
  40: { icon: 'award', short: 'Compare', body: 'Day 0 next to Day 40.' },
};

export const PLAN_TEXT: Record<PlanAdjustment, { label: string; line: string }> = {
  keep: { label: 'Keep the plan', line: 'Same minutes as now' },
  lighter: { label: 'Go lighter', line: 'About a quarter fewer minutes on each task' },
  harder: { label: 'Go harder', line: 'About a quarter more minutes on each task' },
};

export const ENERGY_TEXT = ['', 'Low', 'Fair', 'Okay', 'Good', 'Great'] as const;

/** "1 Dec". */
export function dayMonth(localDate: string) {
  return new Date(`${localDate}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

const localDay = (d: Date, timeZone: string) => d.toLocaleDateString('en-CA', { timeZone });

/** "Today · 07:00", "Tomorrow · 18:30", "Thu 21 Nov · 07:00" in the member's zone. */
export function whenText(iso: string, timeZone: string, now: number) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone });
  const day = localDay(d, timeZone);
  const today = localDay(new Date(now), timeZone);
  const tomorrow = localDay(new Date(now + 86_400_000), timeZone);
  if (day === today) return `Today · ${time}`;
  if (day === tomorrow) return `Tomorrow · ${time}`;
  return `${d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone })} · ${time}`;
}

/** "Live now", "Join opens in 4 min", "In 2 h", "In 3 days". */
export function sessionCountdown(s: ExpertSession, now: number) {
  if (s.state === 'cancelled') return 'Cancelled';
  if (s.state === 'ended') return 'Ended';
  if (s.state === 'live') return 'Live now';
  if (s.state === 'open') return 'Starting soon';
  const min = Math.round((new Date(s.startsAt).getTime() - now) / 60_000);
  if (min < 60) return `In ${Math.max(1, min)} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `In ${h} h`;
  const d = Math.round(h / 24);
  return `In ${d} ${d === 1 ? 'day' : 'days'}`;
}

/** "Starts 1 Dec · 5 days away", "Started 12 days ago". */
export function cohortLine(c: CohortSummary) {
  if (c.startsInDays > 1) return `Starts ${dayMonth(c.startsOn)} · in ${c.startsInDays} days`;
  if (c.startsInDays === 1) return `Starts tomorrow · ${dayMonth(c.startsOn)}`;
  if (c.startsInDays === 0) return 'Starts today';
  return `Started ${dayMonth(c.startsOn)}`;
}

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}
