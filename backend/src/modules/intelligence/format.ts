import { addDays, localDateOf, SPORT_INFO, type ActivitySource, type Sport } from '@fitcraft/shared';
import { localClock } from '../recaps/due';

/**
 * Small, pure formatting helpers for Intelligence copy. Every number a rule
 * prints goes through one of these, so the same value always reads the same.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** The member's local date and hour at `now`. */
export function clockFor(now: Date, timeZone: string): { today: string; hour: number } {
  let today: string;
  try {
    today = localDateOf(now, timeZone);
  } catch {
    today = localDateOf(now, 'UTC');
  }
  return { today, hour: localClock(now, timeZone).hour };
}

/** "3 walks", "1 walk". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** At most one decimal, without a trailing ".0": 14, 2.4. */
export function num(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** "13 Nov". */
export function day(localDate: string): string {
  return `${Number(localDate.slice(8, 10))} ${MONTHS[Number(localDate.slice(5, 7)) - 1] ?? ''}`.trim();
}

/** "13 Nov to 19 Nov". */
export const span = (start: string, end: string) => (start === end ? day(start) : `${day(start)} to ${day(end)}`);

/** "7 h 10 min", "45 min", "8 h". */
export function duration(minutes: number): string {
  const m = Math.round(minutes);
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (!h) return `${rest} min`;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** "27:41" or "1:02:05". */
export function clock(seconds: number): string {
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Millilitres as litres with one decimal: "1.9 L". */
export const litres = (ml: number) => `${num(ml / 1000)} L`;

/** ISO weekday (1 = Monday … 7 = Sunday) of a local date. */
export function weekdayOf(localDate: string): number {
  const dow = new Date(Date.UTC(+localDate.slice(0, 4), +localDate.slice(5, 7) - 1, +localDate.slice(8, 10))).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/** "Mon, Wed and Sat". */
export function listWords(words: readonly string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

export const sportLabel = (sport: Sport) => SPORT_INFO[sport]?.label ?? 'Session';

/** "Walk · 32 min · 2.4 km". */
export function activityLabel(a: { sport: Sport; movingSeconds: number; distanceM: number }): string {
  const parts = [sportLabel(a.sport), `${Math.round(a.movingSeconds / 60)} min`];
  if (a.distanceM >= 100) parts.push(`${num(a.distanceM / 1000)} km`);
  return parts.join(' · ');
}

/** Where an activity came from, in plain words. */
export function sourceLabel(source: ActivitySource, trustLevel?: string | null): string {
  switch (source) {
    case 'recorded':
      return trustLevel === 'gps' ? 'Recorded with GPS' : 'Recorded in FitCraft';
    case 'timer':
      return 'Timed in FitCraft';
    case 'session':
      return 'FitCraft session';
    case 'manual':
      return 'Logged by you';
    case 'health_connect':
      return 'Health Connect';
    case 'healthkit':
      return 'Apple Health';
    case 'garmin':
      return 'Garmin';
    case 'ble_device':
      return 'Connected sensor';
    case 'fitbit':
      return 'Fitbit';
    case 'polar':
      return 'Polar';
    case 'strava':
      return 'Strava';
    default:
      return 'Recorded';
  }
}

/** The `n` local dates ending on `end`, oldest first. */
export function datesEnding(end: string, n: number): string[] {
  return Array.from({ length: n }, (_, i) => addDays(end, i - (n - 1)));
}

/** Median of a non-empty list (the lower middle for an even count, so it is always a real value). */
export function median(values: readonly number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)]!;
}
