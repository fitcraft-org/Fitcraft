import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { errorText, recEvent } from './diagnostics';
import { recordingDb, type StoredPoint } from './recordingDb';

/**
 * Background location task. Must be defined at module scope and imported
 * before any navigation (Expo SDK 58 TaskManager guidance). It may run without
 * any UI mounted (e.g. after the OS relaunches the app), so it only writes to
 * SQLite; the live screen reads new rows from there, so it never depends on
 * this running in the same JavaScript context as the screen.
 */
export const RECORDING_TASK = 'fitcraft-recording-location';

export function toStoredPoint(l: Location.LocationObject): StoredPoint {
  return {
    t: l.timestamp,
    lat: l.coords.latitude,
    lng: l.coords.longitude,
    alt: l.coords.altitude ?? null,
    acc: l.coords.accuracy ?? null,
  };
}

let lastError = '';

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(RECORDING_TASK, async ({ data, error }) => {
  if (error) {
    // Said once per kind of error, not once a second.
    const text = errorText(error);
    if (text !== lastError) recEvent(`Background location error: ${text}`, true);
    lastError = text;
    return;
  }
  if (!data?.locations?.length) return;
  lastError = '';
  try {
    recordingDb.appendPoints(data.locations.map(toStoredPoint));
  } catch (e) {
    // Never throw from a background task; the next batch will retry.
    recEvent(`Couldn't store a background fix: ${errorText(e)}`, true);
  }
});
