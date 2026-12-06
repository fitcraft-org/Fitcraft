import type { ChallengeGoal, ChallengeProgress, ChallengeUnit, MarathonFormat, MarathonTier } from '@fitcraft/shared';

import type { IconName } from '@/components/Icon';

import type { MarkTone } from './Parts';

/** Each kind of goal keeps one icon everywhere. The tone names what it measures: effort in apricot, body goals and yoga in lavender. */
export const GOAL_LOOK: Record<ChallengeGoal, { tone: MarkTone; icon: IconName }> = {
  weight_loss: { tone: 'body', icon: 'target' },
  fat_loss: { tone: 'body', icon: 'target' },
  six_pack: { tone: 'move', icon: 'stretch' },
  pushups: { tone: 'move', icon: 'fist' },
  pullups: { tone: 'move', icon: 'dumbbell' },
  daily_walk: { tone: 'move', icon: 'walk' },
  yoga_weekly: { tone: 'calm', icon: 'lotus' },
  gym_weekly: { tone: 'move', icon: 'dumbbell' },
  custom: { tone: 'move', icon: 'edit' },
};

export const MARATHON_LOOK: Record<MarathonFormat, { tone: MarkTone; icon: IconName; label: string; cadence: string }> = {
  tgif: { tone: 'move', icon: 'flag', label: 'TGIF Marathon', cadence: 'Every Friday' },
  mandala: { tone: 'move', icon: 'target', label: 'Mandala Marathon', cadence: 'Recurring 24-day cycle' },
};

export const TIER_TEXT: Record<MarathonTier, { name: string; line: string }> = {
  mission: { name: 'Mission', line: 'Free entry' },
  ambition: { name: 'Ambition', line: 'Paid competition' },
};

/** "25", "7.5 km", "30 min", "8,000 steps", "18.5 %", "71 kg". */
export function amount(v: number, unit: ChallengeUnit) {
  const n = Number.isInteger(v) ? v.toLocaleString() : (Math.round(v * 10) / 10).toLocaleString();
  switch (unit) {
    case 'reps':
      return n;
    case 'seconds':
      return `${n} s`;
    case 'kg':
      return `${n} kg`;
    case 'percent':
      return `${n} %`;
    case 'sessions':
      return `${n} ${v === 1 ? 'session' : 'sessions'}`;
    case 'steps':
      return `${n} steps`;
    case 'minutes':
      return `${n} min`;
    case 'km':
      return `${n} km`;
  }
}

/** The one-line progress for cards: "Started at 8 · Best set 15 · Goal 25". */
export function progressLine(p: ChallengeProgress, unit: ChallengeUnit): string {
  switch (p.rule) {
    case 'best_set':
      return [p.start != null ? `Started at ${amount(p.start, unit)}` : null, `Best set ${p.best != null ? amount(p.best, unit) : '—'}`, `Goal ${amount(p.target, unit)}`].filter(Boolean).join(' · ');
    case 'reach_down':
      return `${amount(p.start, unit)} → ${p.latest != null ? amount(p.latest, unit) : '—'} · ${amount(Math.max(0, p.changed), unit)} of ${amount(p.goalChange, unit)} ${unit === 'kg' ? 'lost' : 'down'}`;
    case 'weekly_sessions':
      return `Week ${p.week} of ${p.weeks} · ${p.thisWeek} of ${p.perWeek} sessions this week`;
    case 'total_sessions':
      return `${p.done} of ${p.target} sessions`;
    case 'daily_target':
      return `${p.daysMet} of ${p.daysRequiredSoFar} days met · ${p.daysRequired} required in all`;
  }
}

/** The ring on a focus card: the number inside, what it's out of ("of 25"), and two short lines. */
export function ringValue(p: ChallengeProgress, unit: ChallengeUnit): { value: string; of: string; title: string; line: string } {
  const n = (v: number) => (Number.isInteger(v) ? String(v) : (Math.round(v * 10) / 10).toFixed(1));
  switch (p.rule) {
    case 'best_set':
      return { value: p.best != null ? n(p.best) : '—', of: `of ${n(p.target)}`, title: `Best set ${p.best != null ? n(p.best) : '—'} of ${amount(p.target, unit)}`, line: p.start != null ? `Started at ${amount(p.start, unit)}` : 'Log your first set' };
    case 'reach_down':
      return { value: n(Math.max(0, p.changed)), of: `of ${n(p.goalChange)} ${unit === 'kg' ? 'kg' : '%'}`, title: `${amount(Math.max(0, p.changed), unit)} of ${amount(p.goalChange, unit)} ${unit === 'kg' ? 'lost' : 'down'}`, line: `Target ${amount(p.target, unit)}, private to you` };
    case 'weekly_sessions':
      return { value: String(p.thisWeek), of: `of ${p.perWeek} this week`, title: `Week ${p.week} of ${p.weeks}`, line: `${p.weeksMet} ${p.weeksMet === 1 ? 'week' : 'weeks'} met so far` };
    case 'total_sessions':
      return { value: String(p.done), of: `of ${p.target}`, title: `${p.done} of ${p.target} sessions`, line: 'Complete the agreed sessions' };
    case 'daily_target':
      return { value: String(p.daysMet), of: `of ${p.daysRequiredSoFar} days`, title: todayLine(p, unit) ?? 'Today', line: `${p.daysRequired} required days in all` };
  }
}

/** Short status for today, where the rule has one. */
export function todayLine(p: ChallengeProgress, unit: ChallengeUnit): string | null {
  if (p.rule !== 'daily_target') return null;
  if (p.today === 'not_required') return 'Today isn’t a required day';
  if (p.today === 'met') return `Today: done${p.todayValue != null ? ` · ${amount(p.todayValue, unit)}` : ''}`;
  return `Today: ${p.todayValue != null ? `${amount(p.todayValue, unit)} of ` : ''}${amount(p.target, unit)}`;
}

export const WEEKDAYS = [
  { n: 1, short: 'M', name: 'Monday' },
  { n: 2, short: 'T', name: 'Tuesday' },
  { n: 3, short: 'W', name: 'Wednesday' },
  { n: 4, short: 'T', name: 'Thursday' },
  { n: 5, short: 'F', name: 'Friday' },
  { n: 6, short: 'S', name: 'Saturday' },
  { n: 7, short: 'S', name: 'Sunday' },
];

export function shortDate(localDate: string) {
  return new Date(`${localDate}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function addDays(localDate: string, days: number) {
  const d = new Date(`${localDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
