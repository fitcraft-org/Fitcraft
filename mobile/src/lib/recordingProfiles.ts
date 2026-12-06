import type { Sport } from '@fitcraft/shared';

/**
 * How each sport is recorded live:
 * - gps: outdoor distance and field sports (route, pace, splits) via the GPS engine;
 * - machine: smart gym machines and foot pods over Bluetooth (distance, speed, cadence, power);
 * - strength: a timer plus logged sets, reps and weight, with a rest timer;
 * - rounds: an interval timer (work and rest rounds);
 * - timer: a timer with heart rate and phone steps (court sports, mind and body, dance);
 * - watch: not recordable from a phone (pool swimming); the watch records and FitCraft imports it.
 * Any live workout with a heart-rate strap or watch connected counts as device-measured.
 */
export type RecordingMode = 'gps' | 'machine' | 'strength' | 'rounds' | 'timer' | 'watch';

export interface RecordingProfile {
  mode: RecordingMode;
  /** What the live screen shows. */
  hint: string;
  /** Devices that make it verified. */
  sensors: string;
}

const GPS: Sport[] = ['run', 'walk', 'hike', 'ride', 'trail_run', 'skating', 'open_water_swim', 'wheelchair', 'football', 'cricket', 'hockey', 'kabaddi', 'kho_kho'];
const MACHINE: Sport[] = ['treadmill', 'indoor_ride', 'elliptical', 'rowing', 'stair_climb'];
const STRENGTH: Sport[] = ['gym', 'strength', 'calisthenics', 'circuit'];
const ROUNDS: Sport[] = ['hiit', 'boxing', 'martial_arts'];
const WATCH: Sport[] = ['swim'];

const FIELD: Sport[] = ['football', 'cricket', 'hockey', 'kabaddi', 'kho_kho'];

export function recordingProfile(sport: Sport): RecordingProfile {
  if (GPS.includes(sport)) {
    return FIELD.includes(sport)
      ? { mode: 'gps', hint: 'Distance · sprints · top speed · heart rate', sensors: 'Phone GPS in a pocket or armband, plus a heart-rate strap or watch' }
      : { mode: 'gps', hint: 'Route · pace · splits · heart rate', sensors: 'Phone GPS, plus an optional heart-rate strap, foot pod or power meter' };
  }
  if (MACHINE.includes(sport)) {
    return { mode: 'machine', hint: 'Distance · speed · cadence · power · heart rate', sensors: 'A Bluetooth smart machine, foot pod or heart-rate strap' };
  }
  if (STRENGTH.includes(sport)) return { mode: 'strength', hint: 'Sets · reps · weight · rest · heart rate', sensors: 'A heart-rate strap or watch for verified effort' };
  if (ROUNDS.includes(sport)) return { mode: 'rounds', hint: 'Rounds · rest · heart rate', sensors: 'A heart-rate strap or watch for verified effort' };
  if (WATCH.includes(sport)) return { mode: 'watch', hint: 'Laps · strokes · distance', sensors: 'Record on your watch; it imports from Apple Health or Health Connect' };
  return { mode: 'timer', hint: 'Time · heart rate · steps', sensors: 'A heart-rate strap or watch for verified effort' };
}
