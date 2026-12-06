import { addDays, localDateOf } from '@fitcraft/shared';

/** The device's IANA time zone, e.g. "Asia/Kolkata". Falls back to UTC. */
export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Today's calendar date (YYYY-MM-DD) in the member's time zone. */
export function todayIn(timeZone: string): string {
  try {
    return localDateOf(new Date(), timeZone);
  } catch {
    return localDateOf(new Date(), 'UTC');
  }
}

export function shiftDate(date: string, days: number): string {
  return addDays(date, days);
}

/** ISO-8601 with the device's UTC offset, e.g. 2026-10-25T07:30:00+05:30 (accepted by `z.iso.datetime({ offset: true })`). */
export function isoWithOffset(d: Date): string {
  const pad = (n: number) => String(Math.floor(Math.abs(n))).padStart(2, '0');
  const offsetMin = -d.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(offsetMin / 60)}:${pad(offsetMin % 60)}`
  );
}

/** Hour of day (0–23) of an instant in a time zone. */
export function hourIn(date: Date, timeZone: string): number {
  try {
    const h = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(date);
    return Number(h) % 24;
  } catch {
    return date.getHours();
  }
}

/**
 * True when two IANA zones keep the same clock all year, so aliases such as
 * Asia/Calcutta and Asia/Kolkata count as the same zone.
 */
export function sameTimeZone(a: string, b: string): boolean {
  if (a === b) return true;
  const fmt = (tz: string, d: Date) => {
    try {
      return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);
    } catch {
      return tz;
    }
  };
  return [Date.UTC(2026, 0, 15, 12), Date.UTC(2026, 6, 15, 12)].every((ms) => fmt(a, new Date(ms)) === fmt(b, new Date(ms)));
}

/** Minutes since local midnight (0–1439) of an instant in a time zone. */
export function minuteOfDayIn(date: Date, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
    return (get('hour') % 24) * 60 + get('minute');
  } catch {
    return date.getHours() * 60 + date.getMinutes();
  }
}

/** "7:40 AM" for a minute of the day. */
export function clockLabel(minute: number): string {
  const m = ((Math.round(minute) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}
