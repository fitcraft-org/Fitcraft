import type { Activity, Sport, Units } from '@fitcraft/shared';

import { distanceUnit, distanceValue, formatDuration, formatElevation, formatPaceOrSpeed, sportLabel, usesSpeed } from '@/lib/format';

import { hasShape, routePoints, type Pt } from './geometry';

/** The exported photo: 4:5, the size feeds and stories crop best. */
export const PHOTO_W = 1080;
export const PHOTO_H = 1350;

export type TemplateKey = 'classic' | 'stats' | 'route' | 'strip';
export type OverlayPlace = 'top' | 'middle' | 'bottom';

export interface Template {
  key: TemplateKey;
  label: string;
  /** Read by screen readers after the label. */
  hint: string;
  needsRoute: boolean;
}

export const TEMPLATES: readonly Template[] = [
  { key: 'classic', label: 'Route and stats', hint: 'Your route with distance, time and pace', needsRoute: true },
  { key: 'stats', label: 'Big stats', hint: 'Your numbers, large', needsRoute: false },
  { key: 'route', label: 'Route only', hint: 'Just the line you made', needsRoute: true },
  { key: 'strip', label: 'Strip', hint: 'A slim band with your numbers', needsRoute: false },
];

export const PLACES: readonly { key: OverlayPlace; label: string }[] = [
  { key: 'top', label: 'Top' },
  { key: 'middle', label: 'Middle' },
  { key: 'bottom', label: 'Bottom' },
];

/** One number on the photo: "Distance 5.03 km". */
export interface PhotoStat {
  label: string;
  value: string;
  unit: string;
}

/** Why the photo has no route, in plain words; null when it has one. */
export type NoRouteReason = 'hidden' | 'indoor' | 'short' | null;

export interface PhotoContent {
  title: string;
  /** "Fri 20 Nov · Run". */
  subtitle: string;
  /** Up to three numbers, most telling first. */
  stats: PhotoStat[];
  /** The route as flat points (empty when there is none to show). */
  route: Pt[];
  noRoute: NoRouteReason;
}

/** "6:46 /km" → ["6:46", "/km"]. */
function split(s: string): [string, string] {
  const i = s.indexOf(' ');
  return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 1)];
}

function shortDate(iso: string, timeZone: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone });
  } catch {
    return new Date(iso).toLocaleDateString();
  }
}

/**
 * What a photo is drawn from, whichever way it arrives: an activity from the
 * API, or the recording being reviewed on the save screen (before it has an
 * id). Both map into this, so there is one way to draw.
 */
export interface PhotoInput {
  title: string;
  sport: Sport;
  /** ISO start time, shown in `timeZone`. */
  startedAt: string;
  timeZone: string;
  distanceM: number;
  movingSeconds: number;
  elapsedSeconds: number;
  avgSpeedMps: number | null;
  elevationGainM: number | null;
  avgHr: number | null;
  kcal: number | null;
  /** True when a device measured the energy; otherwise it is labelled an estimate. */
  kcalMeasured: boolean;
  /** Already trimmed where it enters the member's privacy zones. */
  polyline: string | null;
  hideMap: boolean;
  /** Recorded with GPS, so a missing shape means "too short", not "indoors". */
  gps: boolean;
}

/** An uploaded activity as photo input. */
export function activityPhotoInput(a: Activity): PhotoInput {
  return {
    title: a.title,
    sport: a.sport,
    startedAt: a.startedAt,
    timeZone: a.timeZone,
    distanceM: a.distanceM,
    movingSeconds: a.movingSeconds,
    elapsedSeconds: a.elapsedSeconds,
    avgSpeedMps: a.avgSpeedMps,
    elevationGainM: a.elevationGainM,
    avgHr: a.avgHr,
    kcal: a.kcalEstimate,
    kcalMeasured: a.kcalMethod === 'device',
    polyline: a.polyline,
    hideMap: a.hideMap,
    gps: a.source === 'recorded',
  };
}

/** The numbers worth putting on a photo, in the member's units. */
export function photoStats(a: PhotoInput, units: Units): PhotoStat[] {
  const out: PhotoStat[] = [];
  if (a.distanceM > 0) {
    const km = units === 'imperial' ? a.distanceM / 1609.344 : a.distanceM / 1000;
    out.push({ label: 'Distance', value: distanceValue(a.distanceM, units, km >= 100 ? 1 : 2), unit: distanceUnit(units) });
  }
  const seconds = a.movingSeconds || a.elapsedSeconds;
  if (seconds > 0) out.push({ label: 'Time', value: formatDuration(seconds), unit: '' });
  if (a.distanceM > 0 && a.avgSpeedMps) {
    const [value, unit] = split(formatPaceOrSpeed(a.sport, a.avgSpeedMps, units));
    if (value !== '—') out.push({ label: usesSpeed(a.sport) ? 'Speed' : 'Pace', value, unit });
  }
  if (a.elevationGainM != null && a.elevationGainM >= 10) {
    const [value, unit] = split(formatElevation(a.elevationGainM, units));
    out.push({ label: 'Climb', value, unit });
  }
  if (a.avgHr) out.push({ label: 'Heart rate', value: String(Math.round(a.avgHr)), unit: 'bpm' });
  if (a.kcal != null && a.kcal > 0) {
    // An estimate is never shown as a measurement; the label says so (the number fonts have no "≈").
    out.push({ label: a.kcalMeasured ? 'Energy' : 'Estimated energy', value: Math.round(a.kcal).toLocaleString(), unit: 'kcal' });
  }
  return out.slice(0, 3);
}

/**
 * Everything the photo shows. The route is the privacy-trimmed polyline
 * (from the API, or worked out on the phone the same way before saving); a
 * hidden map stays hidden here too, even though the owner can see it.
 */
export function photoContent(a: PhotoInput, units: Units): PhotoContent {
  let route: Pt[] = [];
  let noRoute: NoRouteReason = null;
  if (a.hideMap) noRoute = 'hidden';
  else {
    route = routePoints(a.polyline);
    if (!hasShape(route)) {
      noRoute = a.gps && a.polyline ? 'short' : 'indoor';
      route = [];
    }
  }
  return {
    title: a.title,
    subtitle: `${shortDate(a.startedAt, a.timeZone)} · ${sportLabel(a.sport)}`,
    stats: photoStats(a, units),
    route,
    noRoute,
  };
}

/** True when the polyline has a shape worth drawing (more than a GPS blip). */
export function hasDrawableRoute(polyline: string | null | undefined): boolean {
  return hasShape(routePoints(polyline));
}

/** What the screen says when there is no route to draw. */
export const NO_ROUTE_TEXT: Record<Exclude<NoRouteReason, null> | 'draftHidden', string> = {
  hidden: 'You hid the map for this activity, so the photo shows your numbers only. Turn the map back on in Edit activity to add the route.',
  draftHidden: 'Hide map is on for this activity, so the photo shows your numbers only. Turn Hide map off on the save screen to add the route.',
  indoor: 'This activity has no GPS route, so the photo shows your numbers only.',
  short: 'The route is too short to draw, so the photo shows your numbers only.',
};

export function templatesFor(content: PhotoContent): Template[] {
  return TEMPLATES.filter((t) => !t.needsRoute || content.route.length > 1);
}
