import { decodePolyline, encodePolyline, pathLength, simplify, type LatLng } from '@fitcraft/geo';
import type { PlanRouteInput, RouteProfile } from '@fitcraft/shared';
import { createHash } from 'node:crypto';

/**
 * Route snapping through Valhalla on the FOSSGIS public server (free, fair
 * use, no key). Everything here is pure or takes the fetch function as an
 * argument, so tests never touch the network.
 */

export const VALHALLA_URL = 'https://valhalla1.openstreetmap.de/route';
export const ROUTING_TIMEOUT_MS = 8000;
/** Identifies the app to the free services we call (their usage policies ask for it). */
export const MAPS_USER_AGENT = 'FitCraft/1.0 (https://fitcraft.app)';

export type FetchFn = typeof fetch;

/** The fetch used for routing and terrain; null turns outbound calls off (tests, or no network). */
export const MAPS_FETCH = Symbol('MAPS_FETCH');

/** Waypoints as LatLng, with the start appended when the route should come back to it. */
export function waypoints(input: Pick<PlanRouteInput, 'points' | 'loop'>): LatLng[] {
  const pts = input.points.map(([lng, lat]) => ({ lat, lng }));
  if (input.loop && pts.length >= 2) pts.push({ ...pts[0]! });
  return pts;
}

/** Cache key: points rounded to 4 decimals (about 11 m), the profile and the loop flag. */
export function planKey(input: Pick<PlanRouteInput, 'points' | 'profile' | 'loop'>): string {
  const pts = input.points.map(([lng, lat]) => `${lng.toFixed(4)},${lat.toFixed(4)}`).join(';');
  return createHash('sha256').update(`v1|${input.profile}|${input.loop ? 1 : 0}|${pts}`).digest('hex');
}

/** A finite coordinate on Earth. */
const valid = (p: LatLng) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

/**
 * Decodes a precision-5 polyline from a client, or null when it is not a
 * usable line (bad characters, impossible coordinates, fewer than 2 points).
 */
export function parsePolyline(encoded: string, maxPoints = 20_000): LatLng[] | null {
  if (!encoded || !/^[\x3f-\x7e]+$/.test(encoded)) return null;
  const pts = decodePolyline(encoded, 5);
  if (pts.length < 2 || pts.length > maxPoints || !pts.every(valid)) return null;
  return pts;
}

/**
 * Snaps waypoints to paths with Valhalla (`pedestrian` or `bicycle`
 * costing). Valhalla answers with one polyline6 shape per leg; the legs are
 * joined without repeating the shared points. Null when the service is off,
 * slow (8 s), refuses the route or answers with something unusable.
 */
export async function snapWithValhalla(fetchFn: FetchFn | null, pts: LatLng[], profile: RouteProfile): Promise<LatLng[] | null> {
  if (!fetchFn || pts.length < 2) return null;
  const body = {
    locations: pts.map((p) => ({ lat: p.lat, lon: p.lng, type: 'break' })),
    costing: profile === 'bike' ? 'bicycle' : 'pedestrian',
    directions_type: 'none',
    units: 'kilometers',
  };
  try {
    const res = await fetchFn(VALHALLA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': MAPS_USER_AGENT },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ROUTING_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { trip?: { legs?: { shape?: unknown }[] } };
    const out: LatLng[] = [];
    for (const leg of json.trip?.legs ?? []) {
      if (typeof leg?.shape !== 'string' || !leg.shape) continue;
      const part = decodePolyline(leg.shape, 6);
      if (out.length && part.length) part.shift();
      out.push(...part);
    }
    return out.length >= 2 && out.every(valid) ? out : null;
  } catch {
    return null;
  }
}

/** Encodes a line for the app (precision 5) after dropping points within ~2 m of the simplified line. */
export function toPolyline(points: LatLng[]): { polyline: string; distanceM: number; points: LatLng[] } {
  const slim = points.length > 2 ? simplify(points, 2) : points;
  return { polyline: encodePolyline(slim, 5), distanceM: Math.round(pathLength(points)), points: slim };
}
