import type { Sport } from '@fitcraft/shared';
import { colors } from '@fitcraft/ui-tokens';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Linking, Platform } from 'react-native';

import { errorText, recEvent, recentEvents, recLog, type RecEvent } from './diagnostics';
import { RECORDING_TASK, toStoredPoint } from './locationTask';
import { recordingDb, type RecordingRow } from './recordingDb';

/**
 * Starts and stops the location source for a recording.
 *
 * Preferred: background location updates (a foreground service on Android), so
 * the recording keeps going with the screen locked. Fallback when background
 * access is unavailable: a foreground watch, which only records while
 * FitCraft is open (the UI says so).
 *
 * A watchdog runs while recording: if background mode gives no fix within
 * 9 s of starting, or the fixes stop for more than 15 s, a foreground watch
 * starts as well (fixes closer than 0.7 s to a stored one are dropped, so the
 * two never double up). Once background fixes come back the extra watch
 * stops. It also restarts the background task if the system dropped it.
 */
const TASK_OPTIONS: Location.LocationTaskOptions = {
  accuracy: Location.Accuracy.BestForNavigation,
  timeInterval: 1000,
  distanceInterval: 0,
  activityType: Location.ActivityType.Fitness,
  pausesUpdatesAutomatically: false,
  showsBackgroundLocationIndicator: true,
  foregroundService: {
    notificationTitle: 'FitCraft is recording',
    notificationBody: 'Your activity is being recorded. Open FitCraft to pause or finish.',
    notificationColor: colors.light.primary,
    killServiceOnDestroy: false,
  },
};

const WATCH_OPTIONS: Location.LocationOptions = { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 };

/** No first fix this long after starting (ms): add a foreground watch. */
const FIRST_FIX_MS = 9_000;
/** Fixes stopped this long while recording (ms): add a foreground watch. */
const STALL_MS = 15_000;
const TICK_MS = 2_000;
const TASK_CHECK_MS = 10_000;

let foregroundSub: Location.LocationSubscription | null = null;
/** Why the foreground watch runs: the only source, or a backup the watchdog added. */
let foregroundWhy: 'fallback' | 'watchdog' | null = null;
let foregroundSince = 0;
/** Fixes the foreground watch stored since it started (the rest came from the background task). */
let foregroundStored = 0;
let backgroundSeen = 0;
let lastBackgroundAt = 0;
let backgroundOn = false;
let sourceStartedAt = 0;
let firstFixLogged = false;
let noFixWarned = false;
let watchdog: ReturnType<typeof setInterval> | null = null;
let lastTaskCheck = 0;
let ticking = false;

// ---------------------------------------------------------------- readiness

export interface LocationReadiness {
  /** Location (GPS) is on for the whole phone. */
  services: boolean;
  foreground: 'granted' | 'denied' | 'undetermined';
  canAskAgain: boolean;
  /** Precise location allowed; false when only approximate was given; null when the platform doesn't say. */
  precise: boolean | null;
  background: 'granted' | 'denied' | 'undetermined';
}

function preciseOf(p: Location.LocationPermissionResponse): boolean | null {
  if (p.status !== 'granted') return null;
  if (p.android) return p.android.accuracy === 'fine';
  if (p.ios) return p.ios.accuracy === 'full';
  return null;
}

/** Everything a recording needs from the phone, checked without asking for anything. */
export async function checkLocation(): Promise<LocationReadiness> {
  const [services, fg, bg] = await Promise.all([
    Location.hasServicesEnabledAsync().catch(() => true),
    Location.getForegroundPermissionsAsync().catch(() => null),
    Location.getBackgroundPermissionsAsync().catch(() => null),
  ]);
  return {
    services,
    foreground: fg?.status ?? 'undetermined',
    canAskAgain: fg?.canAskAgain ?? true,
    precise: fg ? preciseOf(fg) : null,
    background: bg?.status ?? 'undetermined',
  };
}

export function preciseFrom(p: Location.LocationPermissionResponse): boolean | null {
  return preciseOf(p);
}

/**
 * Turn location on for the phone. Android shows its own "Turn on location"
 * dialog; if that isn't possible (or on iOS) the location settings open.
 * Resolves true when location is on afterwards.
 */
export async function turnOnLocation(): Promise<boolean> {
  if (Platform.OS === 'android') {
    try {
      await Location.enableNetworkProviderAsync();
      recEvent('Location turned on from the dialog');
      return await Location.hasServicesEnabledAsync();
    } catch (e) {
      recEvent(`Turn-on dialog not available: ${errorText(e)}`, true);
    }
    try {
      await Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS');
      return false;
    } catch {
      // Fall through to the app's settings.
    }
  }
  await Linking.openSettings().catch(() => undefined);
  return false;
}

/** The app's own settings page (precise location, "Allow all the time"). */
export function openAppSettings() {
  void Linking.openSettings().catch(() => undefined);
}

// ---------------------------------------------------------------- sources

async function startBackground(): Promise<boolean> {
  try {
    const bg = await Location.getBackgroundPermissionsAsync();
    if (bg.status !== 'granted') {
      recLog('background permission', bg.status);
      return false;
    }
    if (!(await TaskManager.isAvailableAsync())) {
      recEvent('Background location is not available in this app build', true);
      return false;
    }
    if (await Location.hasStartedLocationUpdatesAsync(RECORDING_TASK)) {
      recLog('background task already running');
      return true;
    }
    await Location.startLocationUpdatesAsync(RECORDING_TASK, TASK_OPTIONS);
    recEvent('Background location started');
    return true;
  } catch (e) {
    recEvent(`Background location could not start: ${errorText(e)}`, true);
    return false;
  }
}

async function stopBackground() {
  backgroundOn = false;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(RECORDING_TASK)) {
      await Location.stopLocationUpdatesAsync(RECORDING_TASK);
      recLog('background task stopped');
    }
  } catch {
    // Task was not running.
  }
}

async function startForeground(why: 'fallback' | 'watchdog'): Promise<boolean> {
  if (foregroundSub) {
    if (why === 'fallback') foregroundWhy = 'fallback';
    return true;
  }
  try {
    foregroundSince = Date.now();
    foregroundStored = 0;
    backgroundSeen = 0;
    foregroundWhy = why;
    foregroundSub = await Location.watchPositionAsync(
      WATCH_OPTIONS,
      (loc) => {
        try {
          const n = recordingDb.appendPoints([toStoredPoint(loc)]);
          foregroundStored += n;
          if (n) noteFix(loc.coords.accuracy ?? null, why === 'fallback' ? 'app GPS' : 'backup GPS');
        } catch (e) {
          recLog('store failed', errorText(e));
        }
      },
      (reason) => recEvent(`GPS error: ${reason}`, true),
    );
    recEvent(why === 'fallback' ? 'Recording with the app open (foreground GPS)' : 'Backup GPS started (foreground watch)', why === 'watchdog');
    return true;
  } catch (e) {
    foregroundWhy = null;
    recEvent(`Foreground GPS could not start: ${errorText(e)}`, true);
    return false;
  }
}

function stopForeground(reason?: string) {
  if (!foregroundSub) return;
  foregroundSub.remove();
  foregroundSub = null;
  if (reason) recEvent(reason);
  foregroundWhy = null;
}

function noteFix(acc: number | null, from: string) {
  if (firstFixLogged) return;
  firstFixLogged = true;
  recEvent(`First fix from ${from} after ${Math.round((Date.now() - sourceStartedAt) / 100) / 10} s${acc != null ? `, ±${Math.round(acc)} m` : ''}`);
}

// ---------------------------------------------------------------- watchdog

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const row = recordingDb.getActive();
    if (!row || row.state !== 'recording' || row.kind !== 'gps') {
      stopWatchdog();
      return;
    }
    const now = Date.now();
    const last = recordingDb.lastPoint(row.id);
    const fresh = !!last && last.t >= sourceStartedAt - 1000;
    if (fresh && !firstFixLogged) noteFix(last.acc, backgroundOn ? 'background location' : 'GPS');
    if (!fresh && !noFixWarned && now - sourceStartedAt > 20_000) {
      noFixWarned = true;
      recEvent('Still no fix after 20 s. Open sky helps; check that location is on and set to precise.', true);
    }

    if (!backgroundOn) return;

    if (!foregroundSub) {
      if (!fresh && now - sourceStartedAt > FIRST_FIX_MS) {
        recEvent(`No fix ${Math.round((now - sourceStartedAt) / 1000)} s after starting background location`, true);
        await startForeground('watchdog');
      } else if (fresh && now - last.t > STALL_MS && now - sourceStartedAt > STALL_MS) {
        recEvent(`Fixes stopped ${Math.round((now - last.t) / 1000)} s ago`, true);
        await startForeground('watchdog');
      }
    } else if (foregroundWhy === 'watchdog') {
      // Rows the backup didn't store came from the background task: once those flow again, the backup can stop.
      const fromBackground = recordingDb.countSince(row.id, foregroundSince) - foregroundStored;
      if (fromBackground > backgroundSeen) {
        backgroundSeen = fromBackground;
        lastBackgroundAt = now;
      }
      if (backgroundSeen >= 3 && now - lastBackgroundAt < 4_000) stopForeground('Background fixes are back; backup GPS stopped');
    }

    // The system can drop the task (an update arrived before it was defined): start it again.
    if (now - lastTaskCheck > TASK_CHECK_MS) {
      lastTaskCheck = now;
      try {
        if (!(await Location.hasStartedLocationUpdatesAsync(RECORDING_TASK))) {
          recEvent('Background location had stopped; starting it again', true);
          await Location.startLocationUpdatesAsync(RECORDING_TASK, TASK_OPTIONS);
        }
      } catch (e) {
        recEvent(`Background location restart failed: ${errorText(e)}`, true);
      }
    }
  } finally {
    ticking = false;
  }
}

function startWatchdog() {
  if (watchdog) return;
  lastTaskCheck = Date.now();
  watchdog = setInterval(() => void tick(), TICK_MS);
}

function stopWatchdog() {
  if (watchdog) clearInterval(watchdog);
  watchdog = null;
}

// ---------------------------------------------------------------- public API

/** Start (or restart after pause/relaunch) the location source. Returns the mode in use, or null if none could start. */
export async function startLocationSource(): Promise<RecordingRow['mode'] | null> {
  sourceStartedAt = Date.now();
  firstFixLogged = false;
  noFixWarned = false;
  const services = await Location.hasServicesEnabledAsync().catch(() => true);
  if (!services) recEvent('Location is off for the phone', true);
  let mode: RecordingRow['mode'] | null = null;
  if (await startBackground()) {
    backgroundOn = true;
    mode = 'background';
  } else if (await startForeground('fallback')) {
    mode = 'foreground';
  }
  if (mode) startWatchdog();
  else recEvent('No location source could start', true);
  recLog('mode', mode);
  return mode;
}

export async function stopLocationSource(): Promise<void> {
  stopWatchdog();
  stopForeground();
  await stopBackground();
}

export type StartResult = { ok: true; row: RecordingRow } | { ok: false; reason: 'services' | 'permission' | 'source' };

/** Start a GPS recording. It starts even while GPS is still searching; fixes arrive as they come. */
export async function beginRecording(sport: Sport, timeZone: string): Promise<StartResult> {
  const existing = recordingDb.getActive();
  if (existing) return { ok: true, row: existing };
  const ready = await checkLocation();
  recLog('readiness', ready);
  if (!ready.services) return { ok: false, reason: 'services' };
  if (ready.foreground !== 'granted') return { ok: false, reason: 'permission' };
  const row = recordingDb.create(sport, timeZone, 'background');
  recEvent(`Recording started (${sport})${ready.precise === false ? ', approximate location only' : ''}`, ready.precise === false);
  const mode = await startLocationSource();
  if (!mode) {
    recordingDb.discard(row.id);
    return { ok: false, reason: 'source' };
  }
  recordingDb.setMode(row.id, mode);
  return { ok: true, row: { ...row, mode } };
}

export async function pauseRecording(id: string) {
  recordingDb.pause(id);
  recEvent('Paused');
  await stopLocationSource();
}

export async function resumeRecording(id: string): Promise<RecordingRow['mode'] | null> {
  recordingDb.resume(id);
  recEvent('Resumed');
  const mode = await startLocationSource();
  if (mode) recordingDb.setMode(id, mode);
  return mode;
}

export async function discardRecording(id: string) {
  await stopLocationSource();
  recordingDb.discard(id);
  recEvent('Recording discarded');
}

/** Starts a live workout without GPS (machines, strength, rounds, timed sports). No location is used. */
export function beginIndoorRecording(sport: Sport, timeZone: string): RecordingRow {
  return recordingDb.getActive() ?? recordingDb.create(sport, timeZone, 'foreground', 'indoor');
}

/** Pause and resume for indoor recordings, which have no location source to stop or restart. */
export function pauseIndoor(id: string) {
  recordingDb.pause(id);
}

export function resumeIndoor(id: string) {
  recordingDb.resume(id);
}

// ---------------------------------------------------------------- diagnostics

export type LocationMode = 'background' | 'foreground' | 'both' | 'none';

/** Which sources are delivering right now (in this app session). */
export function currentLocationMode(): LocationMode {
  const fg = !!foregroundSub;
  if (backgroundOn && fg) return 'both';
  if (backgroundOn) return 'background';
  if (fg) return 'foreground';
  return 'none';
}

export interface RecordingDiagnostics {
  mode: LocationMode;
  /** The backup watch is on because background fixes didn't arrive. */
  backup: boolean;
  services: boolean | null;
  foreground: string;
  background: string;
  precise: boolean | null;
  gpsProvider: boolean | null;
  networkProvider: boolean | null;
  /** null where the platform can't say (web, Expo Go on Android). */
  taskRunning: boolean | null;
  taskDefined: boolean;
  points: number;
  lastFixAgoS: number | null;
  lastAccuracyM: number | null;
  events: RecEvent[];
}

/** Everything the "GPS details" sheet shows, gathered without asking for anything. */
export async function getRecordingDiagnostics(): Promise<RecordingDiagnostics> {
  const row = recordingDb.getActive();
  const last = row ? recordingDb.lastPoint(row.id) : null;
  const [fg, bg, services, provider, taskRunning] = await Promise.all([
    Location.getForegroundPermissionsAsync().catch(() => null),
    Location.getBackgroundPermissionsAsync().catch(() => null),
    Location.hasServicesEnabledAsync().catch(() => null),
    Location.getProviderStatusAsync().catch(() => null),
    Location.hasStartedLocationUpdatesAsync(RECORDING_TASK).catch(() => null),
  ]);
  let taskDefined = false;
  try {
    taskDefined = TaskManager.isTaskDefined(RECORDING_TASK);
  } catch {
    taskDefined = false;
  }
  return {
    mode: currentLocationMode(),
    backup: foregroundWhy === 'watchdog',
    services,
    foreground: fg?.status ?? 'unknown',
    background: bg?.status ?? 'unknown',
    precise: fg ? preciseOf(fg) : null,
    gpsProvider: provider?.gpsAvailable ?? null,
    networkProvider: provider?.networkAvailable ?? null,
    taskRunning,
    taskDefined,
    points: row ? recordingDb.pointCount(row.id) : 0,
    lastFixAgoS: last ? Math.max(0, Math.round((Date.now() - last.t) / 1000)) : null,
    lastAccuracyM: last?.acc != null ? Math.round(last.acc) : null,
    events: recentEvents(),
  };
}
