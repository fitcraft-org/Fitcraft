import { ACTIVITY_METRIC_LABEL, sportMetrics, type Activity, type ActivityMetric, type Sport, type Units } from '@fitcraft/shared';

import { distanceUnit, distanceValue, formatDuration, paceFromSpeed } from '@/lib/format';

/** A metric split into its number and unit, ready for a big number with a small unit beside it. */
export interface MetricValue {
  key: ActivityMetric;
  label: string;
  value: string;
  unit: string;
}

type Measured = Pick<Activity, 'sport' | 'distanceM' | 'movingSeconds' | 'avgSpeedMps' | 'elevationGainM' | 'avgHr' | 'maxHr' | 'kcalEstimate' | 'kcalMethod' | 'perceivedEffort'>;

const MILE = 1609.344;

/** "5:32", from seconds per unit. */
function mmss(sec: number) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s === 60 ? `${m + 1}:00` : `${m}:${String(s).padStart(2, '0')}`;
}

/** One number of an activity; null when it wasn't measured. */
export function metricOf(a: Measured, key: ActivityMetric, units: Units): MetricValue | null {
  const label = ACTIVITY_METRIC_LABEL[key];
  const speed = a.avgSpeedMps ?? (a.distanceM > 0 && a.movingSeconds > 0 ? a.distanceM / a.movingSeconds : null);
  switch (key) {
    case 'distance':
      return a.distanceM > 0 ? { key, label, value: distanceValue(a.distanceM, units, a.distanceM >= 100_000 ? 1 : 2), unit: distanceUnit(units) } : null;
    case 'moving_time':
      return a.movingSeconds > 0 ? { key, label, value: formatDuration(a.movingSeconds), unit: '' } : null;
    case 'pace': {
      const p = paceFromSpeed(speed);
      if (!p || p > 3600) return null;
      return { key, label, value: mmss(units === 'imperial' ? p * (MILE / 1000) : p), unit: `/${distanceUnit(units)}` };
    }
    case 'speed':
      if (!speed) return null;
      return { key, label, value: (units === 'imperial' ? (speed * 3600) / MILE : speed * 3.6).toFixed(1), unit: units === 'imperial' ? 'mph' : 'km/h' };
    case 'pace_100m': {
      if (!speed) return null;
      const per100 = 100 / speed;
      return per100 < 1800 ? { key, label, value: mmss(per100), unit: '/100 m' } : null;
    }
    case 'elevation':
      if (a.elevationGainM == null || a.elevationGainM < 1) return null;
      return units === 'imperial' ? { key, label, value: String(Math.round(a.elevationGainM * 3.28084)), unit: 'ft' } : { key, label, value: String(Math.round(a.elevationGainM)), unit: 'm' };
    case 'avg_hr':
      return a.avgHr ? { key, label, value: String(a.avgHr), unit: 'bpm' } : null;
    case 'max_hr':
      return a.maxHr ? { key, label, value: String(a.maxHr), unit: 'bpm' } : null;
    case 'energy':
      // Estimates carry "≈": an estimate is never shown as a measurement.
      return a.kcalEstimate ? { key, label, value: `${a.kcalMethod === 'device' ? '' : '≈'}${a.kcalEstimate}`, unit: 'kcal' } : null;
    case 'effort':
      return a.perceivedEffort ? { key, label, value: String(a.perceivedEffort), unit: '/10' } : null;
    case 'sets':
    case 'volume':
      // Sets and volume live on the activity page (they are private logs), not in the summary.
      return null;
  }
}

/** The two numbers a sport leads with in lists, falling back through its other metrics when one wasn't measured. */
export function leadMetrics(a: Measured, units: Units, count = 2): MetricValue[] {
  const { lead, detail } = sportMetrics(a.sport as Sport);
  const out: MetricValue[] = [];
  for (const key of [...lead, ...detail]) {
    if (out.length >= count || out.some((m) => m.key === key)) continue;
    const m = metricOf(a, key, units);
    if (m) out.push(m);
  }
  return out;
}

/** "Today", "Yesterday", "Mon 17 Nov". */
export function dayLabel(iso: string, now = new Date()) {
  const d = new Date(iso);
  const same = (x: Date, y: Date) => x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
  if (same(d, now)) return 'Today';
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  if (same(d, y)) return 'Yesterday';
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** "06:30", in the member's own clock. */
export function clockTime(iso: string) {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/** "In 20 min", "Starts 18:30", "Tomorrow 07:00", "Mon 07:00". */
export function startsLine(iso: string, now: number) {
  const at = new Date(iso).getTime();
  const mins = Math.round((at - now) / 60_000);
  if (mins <= 0) return 'Now';
  if (mins < 60) return `In ${mins} min`;
  const d = new Date(at);
  const n = new Date(now);
  const sameDay = d.toDateString() === n.toDateString();
  if (sameDay) return `Today ${clockTime(iso)}`;
  const tomorrow = new Date(now);
  tomorrow.setDate(n.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString()) return `Tomorrow ${clockTime(iso)}`;
  return `${d.toLocaleDateString('en-GB', { weekday: 'short' })} ${clockTime(iso)}`;
}

/** A time zone as a place: "Asia/Calcutta" → "Kolkata", "America/New_York" → "New York". */
export function zoneLabel(timeZone: string) {
  const city = (timeZone.split('/').pop() ?? timeZone).replace(/_/g, ' ');
  return city === 'Calcutta' ? 'Kolkata' : city;
}

/** "25 min", "1 h 10 min". */
export function minutesLine(min: number) {
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60);
  const r = Math.round(min % 60);
  return r ? `${h} h ${r} min` : `${h} h`;
}
