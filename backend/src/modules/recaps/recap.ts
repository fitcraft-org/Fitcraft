import { addDays, type MonthlyRecap, type RecapMonthSummary } from '@fitcraft/shared';
import { monthBounds } from '../goals/goals';
import { recordsSetBetween, topSportOf, type RecapSession } from './summary';

/**
 * Pure maths behind GET /me/recaps and GET /me/recaps/:month. Months are
 * YYYY-MM in the member's time zone; nothing here reads the database or the clock.
 */

/** How many recent months the list looks back over (this month included). */
export const RECAP_MONTHS = 12;

export const monthOf = (localDate: string) => localDate.slice(0, 7);

/** First and last local date of a YYYY-MM month. */
export function monthRange(month: string): { start: string; end: string } {
  return monthBounds(`${month}-01`);
}

export function previousMonth(month: string): string {
  return monthOf(addDays(`${month}-01`, -1));
}

/** The `count` months ending with the one containing `today`, newest first. */
export function recentMonths(today: string, count = RECAP_MONTHS): string[] {
  const out: string[] = [];
  let m = monthOf(today);
  for (let i = 0; i < count; i++) {
    out.push(m);
    m = previousMonth(m);
  }
  return out;
}

const minutesOf = (seconds: number) => Math.round(seconds / 60);

/** The day with the most moving minutes (earliest on a tie); null when no day has any. */
export function bestDayOf(sessions: readonly Pick<RecapSession, 'localDate' | 'movingSeconds'>[]): MonthlyRecap['bestDay'] {
  const by = new Map<string, number>();
  for (const s of sessions) by.set(s.localDate, (by.get(s.localDate) ?? 0) + s.movingSeconds);
  let best: { localDate: string; seconds: number } | null = null;
  for (const [localDate, seconds] of [...by.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (!best || seconds > best.seconds) best = { localDate, seconds };
  }
  return best && minutesOf(best.seconds) > 0 ? { localDate: best.localDate, minutes: minutesOf(best.seconds) } : null;
}

/**
 * The recap for `month`, or null when the month has no sessions.
 * `sessions` must hold every session up to the month's end (earlier months
 * decide whether a mark was a record, the month before gives the change).
 */
export function buildMonthlyRecap(month: string, sessions: readonly RecapSession[], coverUrl: string | null): MonthlyRecap | null {
  const { start, end } = monthRange(month);
  const inMonth = sessions.filter((s) => s.localDate >= start && s.localDate <= end);
  if (!inMonth.length) return null;

  const prev = monthRange(previousMonth(month));
  const before = sessions.filter((s) => s.localDate >= prev.start && s.localDate <= prev.end);

  const minutes = minutesOf(inMonth.reduce((m, s) => m + s.movingSeconds, 0));
  const activeDays = new Set(inMonth.map((s) => s.localDate)).size;
  const prevMinutes = minutesOf(before.reduce((m, s) => m + s.movingSeconds, 0));
  const prevActiveDays = new Set(before.map((s) => s.localDate)).size;

  return {
    month,
    sessions: inMonth.length,
    minutes,
    distanceKm: Math.round(inMonth.reduce((m, s) => m + s.distanceM, 0) / 100) / 10,
    activeDays,
    topSport: topSportOf(inMonth),
    bestDay: bestDayOf(inMonth),
    records: recordsSetBetween(sessions, start, end),
    change: {
      minutesPct: prevMinutes > 0 ? Math.round(((minutes - prevMinutes) / prevMinutes) * 100) : null,
      activeDaysDiff: before.length ? activeDays - prevActiveDays : null,
    },
    coverUrl,
  };
}

/** List rows: months with at least one session, newest first. */
export function recapList(
  months: readonly string[],
  counts: ReadonlyMap<string, number>,
  covers: ReadonlyMap<string, string | null>,
): RecapMonthSummary[] {
  return [...months]
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .filter((m) => (counts.get(m) ?? 0) > 0)
    .map((m) => ({ month: m, sessions: counts.get(m)!, coverUrl: covers.get(m) ?? null }));
}

/** The newest photo per month from posts (newest first or not), keyed YYYY-MM by the post's local date. */
export function coversByMonth(posts: readonly { localDate: string; createdAt: Date; url: string | null }[]): Map<string, string> {
  const out = new Map<string, { at: number; url: string }>();
  for (const p of posts) {
    if (!p.url) continue;
    const m = monthOf(p.localDate);
    const cur = out.get(m);
    if (!cur || p.createdAt.getTime() > cur.at) out.set(m, { at: p.createdAt.getTime(), url: p.url });
  }
  return new Map([...out.entries()].map(([m, v]) => [m, v.url]));
}
