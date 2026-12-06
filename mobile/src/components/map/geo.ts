/**
 * Small route geometry for the maps: lengths, points along a line, where you
 * are on a planned route and how far off it, kilometre markers and climb.
 * Coordinates are [lng, lat] pairs, as MapLibre uses them.
 */
import { elevationGainLoss, encodePolyline, haversine } from '@fitcraft/geo';

export type LngLat = [number, number];

const ll = (p: LngLat) => ({ lat: p[1], lng: p[0] });

/** Metres between two points. */
export function dist(a: LngLat, b: LngLat): number {
  return haversine(ll(a), ll(b));
}

/** Cumulative distance in metres at each point (first is 0). */
export function cumulative(c: readonly LngLat[]): number[] {
  const out = [0];
  for (let i = 1; i < c.length; i++) out.push(out[i - 1]! + dist(c[i - 1]!, c[i]!));
  return out;
}

export function lineLength(c: readonly LngLat[]): number {
  const cum = cumulative(c);
  return cum[cum.length - 1] ?? 0;
}

/** The point `m` metres along the line. */
export function pointAt(c: readonly LngLat[], cum: readonly number[], m: number): LngLat | null {
  if (c.length === 0) return null;
  if (c.length === 1 || m <= 0) return c[0]!;
  const total = cum[cum.length - 1]!;
  if (m >= total) return c[c.length - 1]!;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! <= m) lo = mid;
    else hi = mid;
  }
  const seg = cum[hi]! - cum[lo]! || 1;
  const k = (m - cum[lo]!) / seg;
  const a = c[lo]!;
  const b = c[hi]!;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

/** Points every `stepM` metres along the line (start and finish included), at most `max`. */
export function sampleAlong(c: readonly LngLat[], stepM: number, max = 4000): { points: LngLat[]; stepM: number } {
  if (c.length < 2) return { points: [...c], stepM };
  const cum = cumulative(c);
  const total = cum[cum.length - 1]!;
  let step = Math.max(1, stepM);
  if (total / step + 1 > max) step = total / (max - 1);
  const points: LngLat[] = [];
  for (let m = 0; m < total; m += step) points.push(pointAt(c, cum, m)!);
  points.push(c[c.length - 1]!);
  return { points, stepM: step };
}

/** Compass bearing from a to b, degrees clockwise from north. */
export function bearing(a: LngLat, b: LngLat): number {
  const lat1 = (a[1] * Math.PI) / 180;
  const lat2 = (b[1] * Math.PI) / 180;
  const dLng = ((b[0] - a[0]) * Math.PI) / 180;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Kilometre (or mile) markers: the point at each whole unit, labelled 1, 2, 3… */
export function distanceMarks(c: readonly LngLat[], unitM: number): { p: LngLat; label: string }[] {
  if (c.length < 2 || unitM <= 0) return [];
  const cum = cumulative(c);
  const total = cum[cum.length - 1]!;
  const out: { p: LngLat; label: string }[] = [];
  for (let n = 1; n * unitM <= total && n <= 300; n++) out.push({ p: pointAt(c, cum, n * unitM)!, label: String(n) });
  return out;
}

/** Climb in metres from evenly spaced elevation samples (DEM noise filtered by a 3 m threshold). */
export function climbOf(elevation: readonly (number | null)[] | null | undefined): number | null {
  if (!elevation) return null;
  const vals = elevation.filter((v): v is number => v != null && Number.isFinite(v));
  if (vals.length < 2) return null;
  return Math.round(elevationGainLoss(vals, 3).gain);
}

/** Straight lines between the points (the planner's fallback when routing is unavailable). */
export function straightLine(points: readonly LngLat[], loop: boolean): { polyline: string; distanceM: number; coords: LngLat[] } {
  const coords: LngLat[] = loop && points.length > 1 ? [...points, points[0]!] : [...points];
  return { polyline: encodePolyline(coords.map(ll)), distanceM: Math.round(lineLength(coords)), coords };
}

/** Where a point is relative to a line: metres along it and metres off it. */
export interface Projection {
  alongM: number;
  offM: number;
}

/** Local flat projection around a latitude: metres per degree of longitude and latitude. */
function scale(lat: number) {
  const ky = 111_320;
  return { kx: ky * Math.cos((lat * Math.PI) / 180), ky };
}

/**
 * Projects `p` onto the line. With `near`, segments within a window around that
 * distance win (so an out-and-back or a loop doesn't jump to the other side);
 * the whole line is searched when nothing there is close.
 */
export function project(c: readonly LngLat[], cum: readonly number[], p: LngLat, near?: number | null): Projection | null {
  if (c.length < 2) return null;
  const { kx, ky } = scale(p[1]);
  const best = (from: number, to: number) => {
    let r: Projection | null = null;
    for (let i = Math.max(1, from); i <= Math.min(c.length - 1, to); i++) {
      const a = c[i - 1]!;
      const b = c[i]!;
      const ax = (a[0] - p[0]) * kx;
      const ay = (a[1] - p[1]) * ky;
      const bx = (b[0] - p[0]) * kx;
      const by = (b[1] - p[1]) * ky;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const k = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      const off = Math.hypot(ax + dx * k, ay + dy * k);
      if (!r || off < r.offM) r = { offM: off, alongM: cum[i - 1]! + (cum[i]! - cum[i - 1]!) * k };
    }
    return r;
  };
  if (near != null) {
    let from = 1;
    while (from < cum.length - 1 && cum[from]! < near - 300) from++;
    let to = from;
    while (to < cum.length - 1 && cum[to]! < near + 1500) to++;
    const local = best(from, to);
    if (local && local.offM < 60) return local;
  }
  return best(1, c.length - 1);
}

/** Bounds-worthy points for a set of lines: the lines near where most of them start (one far trip doesn't zoom the map out to a continent). */
export function focusPoints(lines: readonly LngLat[][]): LngLat[] {
  const starts = lines.filter((l) => l.length > 0).map((l) => l[0]!);
  if (starts.length === 0) return [];
  const lngs = starts.map((p) => p[0]).sort((a, b) => a - b);
  const lats = starts.map((p) => p[1]).sort((a, b) => a - b);
  const mid: LngLat = [lngs[lngs.length >> 1]!, lats[lats.length >> 1]!];
  const near = lines.filter((l) => l.length > 0 && dist(l[0]!, mid) < 60_000);
  return (near.length ? near : lines).flat();
}
