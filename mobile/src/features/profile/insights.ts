import type { InsightTotals, PersonalRecord, PersonalRecordKey, ProfileInsights, Sport } from '@fitcraft/shared';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { sportLabel } from '@/lib/format';

export const insightsKey = (userId: string) => ['user', 'insights', userId] as const;

/** A member's progress, counted from the sessions you may see. Off while their activity is private to you. */
export function useProfileInsights(userId: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: insightsKey(userId ?? ''),
    queryFn: () => api.get<ProfileInsights>(`/users/${userId}/insights`),
    enabled: !!userId && enabled,
    staleTime: 60_000,
  });
}

/** Sessions needed before the insight cards appear. */
export const INSIGHTS_UNLOCK = 3;

/** Sport shades shared by the Orbit line and the mix donut: the accent, a deeper accent and grey (one colour family). */
/** Donut slices: the movement colour in three strengths (from the palette, never per-sport hues). */
export const SPORT_TINT = ['#FFB995', 'rgba(255,185,149,0.6)', 'rgba(255,185,149,0.3)'] as const;

/** 29:54, 1:02:10. */
export function clock(secs: number) {
  const s = Math.round(secs);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

export const RECORD_LABEL: Record<PersonalRecordKey, string> = {
  run_1k: '1 km',
  run_5k: '5 km',
  run_10k: '10 km',
  run_half: 'Half',
  longest_run: 'Longest run',
  longest_ride: 'Longest ride',
  biggest_climb: 'Biggest climb',
};

const TIMED = new Set<PersonalRecordKey>(['run_1k', 'run_5k', 'run_10k', 'run_half']);
export const isTimed = (k: PersonalRecordKey) => TIMED.has(k);

/** The record as shown: a time, or km / m with its unit. */
export function recordValue(r: Pick<PersonalRecord, 'key' | 'value'>): { value: string; unit: string } {
  if (isTimed(r.key)) return { value: clock(r.value), unit: '' };
  if (r.key === 'biggest_climb') return { value: String(Math.round(r.value)), unit: 'm' };
  return { value: (r.value / 1000).toFixed(1), unit: 'km' };
}

/** "−0:34" for a faster time, "+2.1 km" for a longer distance; null for a first. */
export function recordDelta(r: PersonalRecord): string | null {
  if (r.previous == null) return null;
  if (isTimed(r.key)) return `−${clock(Math.max(0, r.previous - r.value))}`;
  if (r.key === 'biggest_climb') return `+${Math.round(r.value - r.previous)} m`;
  return `+${((r.value - r.previous) / 1000).toFixed(1)} km`;
}

/** "28 min 12 sec", "1 hr 1 min" or "12.4 km": no colons, for the Simple view. */
export function spokenRecord(key: PersonalRecordKey, value: number) {
  if (isTimed(key)) {
    const s = Math.round(value);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h) return m ? `${h} hr ${m} min` : `${h} hr`;
    return sec ? `${m} min ${sec} sec` : `${m} min`;
  }
  if (key === 'biggest_climb') return `${Math.round(value)} metres`;
  return `${(value / 1000).toFixed(1)} km`;
}

/** "42 sec" or "1 min 5 sec": a pace difference in words. */
export function spokenSeconds(secs: number) {
  const s = Math.round(Math.abs(secs));
  if (s < 60) return `${s} sec`;
  return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} sec` : `${s / 60} min`;
}

/** Short day and month, e.g. 12 NOV. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function shortDate(localDate: string) {
  const [, m, d] = localDate.slice(0, 10).split('-').map(Number);
  return `${d ?? 1} ${MONTHS[((m ?? 1) - 1 + 12) % 12]}`;
}

// ---------------------------------------------------------------- insight cards

export type CardViz =
  | { kind: 'bars'; values: number[]; highlightFrom: number; single?: number; axis: [string, string] }
  | { kind: 'step'; from: string; to: string }
  | { kind: 'donut'; parts: { label: string; share: number; color: string }[] }
  | { kind: 'ring'; share: number; center: string }
  | { kind: 'arc'; from: string; to: string; mid: string }
  | { kind: 'versus'; them: string; rows: { label: string; you: string; them: string; youShare: number; themShare: number }[] };

export type InsightTone = 'move' | 'distance' | 'pace' | 'heart' | 'streak' | 'record' | 'body' | 'water' | 'food';

export interface InsightCardModel {
  key: string;
  tone: InsightTone;
  label: string;
  range: string;
  value: string;
  unit: string;
  text: string;
  viz: CardViz;
}

/**
 * Approximate road distances, rounded down so "farther than" stays true.
 * Check them against a map before release.
 */
const JOURNEYS: { km: number; from: string; to: string; line: string }[] = [
  { km: 1400, from: 'DEL', to: 'BOM', line: 'Delhi to Mumbai' },
  { km: 580, from: 'BOM', to: 'GOI', line: 'Mumbai to Goa' },
  { km: 340, from: 'BLR', to: 'MAA', line: 'Bengaluru to Chennai' },
  { km: 270, from: 'DEL', to: 'JAI', line: 'Delhi to Jaipur' },
  { km: 140, from: 'BLR', to: 'MYQ', line: 'Bengaluru to Mysuru' },
];
const LIFETIME_FROM_KM = 50;

const WEEKDAY = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function hourLabel(h: number) {
  const ampm = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return { big: String(h12).padStart(2, '0'), unit: ampm, line: `${h12} to ${((h + 1) % 12) || 12} ${(h + 1) % 24 < 12 ? 'am' : 'pm'}` };
}

const totalsRow = (label: string, a: number, b: number, fmt: (n: number) => string) => {
  const max = Math.max(a, b, 1);
  return { label, you: fmt(a), them: fmt(b), youShare: a / max, themShare: b / max };
};

/**
 * The cards a profile shows, in order. A card appears only when there's enough
 * data behind it, so a new member sees none rather than a row of zeros.
 */
export function buildInsightCards(ins: ProfileInsights, opts: { self: boolean; firstName: string; foodLoggedDays?: number | null; proteinLine?: string | null }): InsightCardModel[] {
  const cards: InsightCardModel[] = [];
  if (ins.sessions < INSIGHTS_UNLOCK) return cards;

  if (!opts.self && ins.versus) {
    const v: { you: InsightTotals; them: InsightTotals } = ins.versus;
    cards.push({
      key: 'versus', tone: 'move',
      label: `You vs ${opts.firstName}`,
      range: '28 days',
      value: '',
      unit: '',
      text: '',
      viz: {
        kind: 'versus',
        them: opts.firstName,
        rows: [
          totalsRow('Sessions', v.you.sessions, v.them.sessions, String),
          totalsRow('Minutes', v.you.minutes, v.them.minutes, String),
          totalsRow('Distance, km', v.you.distanceKm, v.them.distanceKm, (n) => n.toFixed(1)),
        ],
      },
    });
  }

  const { last28, prev28, weekly } = ins.momentum;
  if (prev28 > 0 && weekly.filter((w) => w > 0).length >= 2) {
    const pct = Math.round(((last28 - prev28) / prev28) * 100);
    cards.push({
      key: 'momentum', tone: 'move',
      label: 'Momentum',
      range: '4 weeks',
      value: `${pct >= 0 ? '+' : ''}${pct}`,
      unit: '%',
      text: pct >= 0 ? 'More moving minutes than the 4 weeks before.' : 'Fewer moving minutes than the 4 weeks before. Rest counts too.',
      viz: { kind: 'bars', values: weekly, highlightFrom: weekly.length - 4, axis: ['12 wk', 'Now'] },
    });
  }

  const timed = ins.records.filter((r) => isTimed(r.key));
  const latest = [...(timed.length ? timed : ins.records)].sort((a, b) => b.localDate.localeCompare(a.localDate))[0];
  if (latest) {
    const v = recordValue(latest);
    const delta = recordDelta(latest);
    const name = RECORD_LABEL[latest.key].toLowerCase();
    cards.push({
      key: 'record', tone: 'record',
      label: 'New record',
      range: RECORD_LABEL[latest.key],
      value: v.value,
      unit: v.unit,
      text: delta ? `${delta.replace('−', '')} ${isTimed(latest.key) ? 'faster' : 'more'} than the best before it.` : `Your first ${name}. The next one is a new best.`,
      viz: latest.previous != null ? { kind: 'step', from: recordValue({ key: latest.key, value: latest.previous }).value, to: v.value } : { kind: 'ring', share: 1, center: 'First' },
    });
  }

  if (ins.rhythm) {
    const h = hourLabel(ins.rhythm.hour);
    cards.push({
      key: 'rhythm', tone: 'pace',
      label: 'Rhythm',
      range: '90 days',
      value: h.big,
      unit: h.unit,
      text: `${h.line} is ${opts.self ? 'your' : 'their'} most active hour. ${WEEKDAY[ins.rhythm.weekday] ?? 'Saturday'} is the biggest day.`,
      viz: { kind: 'bars', values: ins.rhythm.hours, highlightFrom: 99, single: ins.rhythm.hour, axis: ['12 AM', '11 PM'] },
    });
  }

  const mix = ins.sportMix.filter((m) => m.minutes > 0);
  if (mix.length >= 2) {
    const total = mix.reduce((s, m) => s + m.minutes, 0);
    const top = mix.slice(0, 3);
    const share = (m: { minutes: number }) => Math.round((m.minutes / total) * 100);
    cards.push({
      key: 'mix', tone: 'distance',
      label: 'Sport mix',
      range: '30 days',
      value: String(share(top[0]!)),
      unit: `% ${sportLabel(top[0]!.sport).toLowerCase()}`,
      text: `of ${opts.self ? 'your' : `${opts.firstName}’s`} moving time. ${sportLabel(top[1]!.sport)} is next at ${share(top[1]!)}%.`,
      viz: { kind: 'donut', parts: top.map((m, i) => ({ label: sportLabel(m.sport), share: m.minutes / total, color: SPORT_TINT[i]! })) },
    });
  }

  if (opts.self && ins.goal) {
    const share = ins.goal.daysMet / 84;
    cards.push({
      key: 'goal', tone: 'streak',
      label: 'Daily goal',
      range: '12 weeks',
      value: String(ins.goal.daysMet),
      unit: '/84 days',
      text: `Days you reached your ${ins.goal.minutesPerDay} minutes.`,
      viz: { kind: 'ring', share, center: `${Math.round(share * 100)}%` },
    });
  }

  const km = ins.lifetime.distanceKm;
  if (km >= LIFETIME_FROM_KM) {
    const trip = JOURNEYS.find((j) => km >= j.km);
    const hours = `${Math.round(ins.lifetime.minutes / 60)} hours, ${ins.lifetime.sessions} sessions.`;
    cards.push({
      key: 'lifetime', tone: 'distance',
      label: 'Lifetime',
      range: ins.lifetime.firstOn ? `Since ${shortDate(ins.lifetime.firstOn).split(' ')[1]}` : 'All time',
      value: String(Math.round(km)),
      unit: 'km',
      text: trip ? `${hours} Farther than ${trip.line}.` : hours,
      viz: trip ? { kind: 'arc', from: trip.from, to: trip.to, mid: `${trip.km} km` } : { kind: 'arc', from: '0', to: `${Math.round(km)}`, mid: 'km' },
    });
  }

  if (opts.self && opts.foodLoggedDays != null && opts.foodLoggedDays > 0) {
    cards.push({
      key: 'fuel', tone: 'food',
      label: 'Fuel',
      range: 'Only you',
      value: String(opts.foodLoggedDays),
      unit: '/7 days',
      text: opts.proteinLine ?? 'Days you logged food this week.',
      viz: { kind: 'ring', share: opts.foodLoggedDays / 7, center: `${opts.foodLoggedDays}/7` },
    });
  }

  return cards;
}

/** Up to three sports to show beside the handle. */
export function profileSports(ins: ProfileInsights | undefined): Sport[] {
  return (ins?.topSports ?? []).slice(0, 3);
}
