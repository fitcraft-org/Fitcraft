import type * as Location from 'expo-location';

import type { StoredPoint } from './recordingDb';

/** Background GPS recording only runs on phones; the web preview defines no task. */
export const RECORDING_TASK = 'fitcraft-recording-location';

export function toStoredPoint(l: Location.LocationObject): StoredPoint {
  return { t: l.timestamp, lat: l.coords.latitude, lng: l.coords.longitude, alt: l.coords.altitude ?? null, acc: l.coords.accuracy ?? null };
}
