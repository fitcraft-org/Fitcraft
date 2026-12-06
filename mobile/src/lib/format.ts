import { SPORT_INFO, type Sport, type Units } from '@fitcraft/shared';

const METERS_PER_MILE = 1609.344;
const FEET_PER_METER = 3.28084;
const KG_PER_LB = 0.45359237;

/** Speed-based sports show km/h or mph; the rest show pace. */
export function usesSpeed(sport: Sport | string): boolean {
  return sport === 'ride';
}

export function formatDistance(meters: number | null | undefined, units: Units, opts: { decimals?: number } = {}): string {
  if (meters == null) return '—';
  const decimals = opts.decimals ?? 2;
  if (units === 'imperial') return `${(meters / METERS_PER_MILE).toFixed(decimals)} mi`;
  return `${(meters / 1000).toFixed(decimals)} km`;
}

/** Distance value without unit, for large stat displays. */
export function distanceValue(meters: number, units: Units, decimals = 2): string {
  return (units === 'imperial' ? meters / METERS_PER_MILE : meters / 1000).toFixed(decimals);
}

export function distanceUnit(units: Units): string {
  return units === 'imperial' ? 'mi' : 'km';
}

export function splitLengthM(units: Units): number {
  return units === 'imperial' ? METERS_PER_MILE : 1000;
}

/** h:mm:ss or m:ss */
export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null || !Number.isFinite(totalSeconds)) return '—';
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(sec).padStart(2, '0')}`;
}

/** "1 h 5 min", "42 min" — for summaries. */
export function formatMinutes(totalMinutes: number | null | undefined): string {
  if (totalMinutes == null) return '—';
  const m = Math.round(totalMinutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

/** Pace from seconds per kilometre, e.g. "5:32 /km" or "8:55 /mi". */
export function formatPace(secPerKm: number | null | undefined, units: Units): string {
  if (secPerKm == null || !Number.isFinite(secPerKm) || secPerKm <= 0 || secPerKm > 3600) return '—';
  const perUnit = units === 'imperial' ? secPerKm * (METERS_PER_MILE / 1000) : secPerKm;
  const m = Math.floor(perUnit / 60);
  const s = Math.round(perUnit % 60);
  const [mm, ss] = s === 60 ? [m + 1, 0] : [m, s];
  return `${mm}:${String(ss).padStart(2, '0')} /${distanceUnit(units)}`;
}

export function paceFromSpeed(mps: number | null | undefined): number | null {
  if (!mps || mps <= 0) return null;
  return 1000 / mps;
}

export function formatSpeed(mps: number | null | undefined, units: Units): string {
  if (mps == null || !Number.isFinite(mps)) return '—';
  if (units === 'imperial') return `${((mps * 3600) / METERS_PER_MILE).toFixed(1)} mph`;
  return `${(mps * 3.6).toFixed(1)} km/h`;
}

/** Pace or speed depending on the sport. */
export function formatPaceOrSpeed(sport: Sport | string, mps: number | null | undefined, units: Units): string {
  return usesSpeed(sport) ? formatSpeed(mps, units) : formatPace(paceFromSpeed(mps), units);
}

export function formatElevation(meters: number | null | undefined, units: Units): string {
  if (meters == null) return '—';
  return units === 'imperial' ? `${Math.round(meters * FEET_PER_METER)} ft` : `${Math.round(meters)} m`;
}

export function formatWeight(kg: number | null | undefined, units: Units): string {
  if (kg == null) return '—';
  return units === 'imperial' ? `${Math.round(kg / KG_PER_LB)} lb` : `${Math.round(kg * 10) / 10} kg`;
}

export function kgFromDisplay(value: number, units: Units): number {
  return units === 'imperial' ? value * KG_PER_LB : value;
}

export function displayFromKg(kg: number, units: Units): number {
  return units === 'imperial' ? Math.round((kg / KG_PER_LB) * 10) / 10 : kg;
}

export function formatGrams(g: number | null | undefined): string {
  if (g == null) return '—';
  return `${Math.round(g * 10) / 10} g`;
}

export function formatKcal(kcal: number | null | undefined): string {
  if (kcal == null) return '—';
  return `${Math.round(kcal).toLocaleString()} kcal`;
}

export function formatMl(ml: number): string {
  return ml >= 1000 ? `${(ml / 1000).toFixed(ml % 1000 === 0 ? 0 : 2)} L` : `${ml} ml`;
}

/** "Just now", "5 min ago", "3 h ago", "Yesterday", "12 Oct". */
export function formatRelative(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const diff = (now.getTime() - d.getTime()) / 1000;
  if (diff < 60) return 'Just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86_400) return `${Math.floor(diff / 3600)} h ago`;
  if (diff < 2 * 86_400) return 'Yesterday';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

/** Date and time in the activity's own time zone. */
export function formatDateTime(iso: string, timeZone?: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: 'numeric',
      minute: '2-digit',
      timeZone,
    });
  } catch {
    return new Date(iso).toLocaleString();
  }
}

/** "Sat 25 Oct" for a YYYY-MM-DD local date (no time-zone shifting). */
export function formatLocalDate(localDate: string): string {
  const [y, m, d] = localDate.split('-').map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  return date.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
}

export function formatNumber(n: number, decimals = 0): string {
  return n.toLocaleString(undefined, { maximumFractionDigits: decimals, minimumFractionDigits: 0 });
}

export function pluralize(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export const SPORT_LABELS: Record<Sport, string> = Object.fromEntries(Object.entries(SPORT_INFO).map(([k, v]) => [k, v.label])) as Record<Sport, string>;

export function sportLabel(s: string): string {
  return (SPORT_LABELS as Record<string, string>)[s] ?? s;
}

/** Turn snake_case enum values into readable labels. */
export function humanize(value: string): string {
  const s = value.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Default activity title from the time of day: "Morning Run". */
export function defaultActivityTitle(sport: Sport | string, hour: number): string {
  const part = hour < 5 ? 'Night' : hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : hour < 21 ? 'Evening' : 'Night';
  return `${part} ${sportLabel(sport)}`;
}
