import { haversine } from './distance';
import type { LatLng, PrivacyZone } from './types';

/**
 * Hides the start and end of a route that fall inside any privacy zone
 * (for example home or work). Only the leading and trailing portions are trimmed;
 * passing through a zone mid-route is kept, as on Strava. Use for the public map only —
 * statistics are computed on the full track.
 */
export function trimPrivacyZones<T extends LatLng>(points: readonly T[], zones: readonly PrivacyZone[]): T[] {
  if (zones.length === 0 || points.length === 0) return [...points];

  const inside = (p: LatLng) => zones.some((z) => haversine(p, z) <= z.radiusM);

  let start = 0;
  while (start < points.length && inside(points[start]!)) start++;
  let end = points.length - 1;
  while (end >= start && inside(points[end]!)) end--;

  return start > end ? [] : points.slice(start, end + 1);
}
