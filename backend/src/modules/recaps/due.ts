/**
 * When a member's Monday recap is due. The job runs every hour; each member
 * gets theirs from 07:00 on their own Monday. Tuesday is a catch-up window
 * for a missed run (the once-a-week check stops repeats).
 */
export const RECAP_HOUR = 7;

/** ISO weekday (Monday 1 … Sunday 7) and hour (0–23) at `now` in `timeZone`; UTC when the zone is unknown. */
export function localClock(now: Date, timeZone: string): { isoDay: number; hour: number } {
  let parts: Intl.DateTimeFormatPart[];
  try {
    parts = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  } catch {
    parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', hour: '2-digit', hourCycle: 'h23' }).formatToParts(now);
  }
  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? 0) % 24;
  const isoDay = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(weekday) + 1 || 1;
  return { isoDay, hour };
}

export function recapDue(now: Date, timeZone: string): boolean {
  const { isoDay, hour } = localClock(now, timeZone);
  return (isoDay === 1 && hour >= RECAP_HOUR) || isoDay === 2;
}
