/**
 * Time-zone aware date helpers. "Today" is always the member's day,
 * never the server's.
 */

/** Calendar date (YYYY-MM-DD) of an instant in the given IANA time zone. */
export function localDateOf(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Whole days from `from` to `to` (both YYYY-MM-DD). */
export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** Add days to a YYYY-MM-DD date. */
export function addDays(date: string, days: number): string {
  const d = new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * 1-based programme day for an enrolment. Calendar day and completed tasks
 * are separate concepts: missing a task never freezes the calendar.
 * Returns 0 before the start date.
 */
export function programDay(startLocalDate: string, todayLocalDate: string): number {
  const diff = daysBetween(startLocalDate, todayLocalDate);
  return diff < 0 ? 0 : diff + 1;
}
