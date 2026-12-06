import type { Sport } from './enums';

/** How sports are grouped in the picker. */
export const SPORT_CATEGORIES = ['outdoor', 'indoor_cardio', 'strength', 'classes', 'racket', 'team', 'combat', 'mind_body', 'other'] as const;
export type SportCategory = (typeof SPORT_CATEGORIES)[number];

export const SPORT_CATEGORY_LABEL: Record<SportCategory, string> = {
  outdoor: 'Outdoor',
  indoor_cardio: 'Indoor cardio',
  strength: 'Strength',
  classes: 'Classes',
  racket: 'Racket sports',
  team: 'Team sports',
  combat: 'Combat',
  mind_body: 'Mind & body',
  other: 'Other',
};

export interface SportInfo {
  label: string;
  category: SportCategory;
  /** Recorded live with GPS. */
  gps: boolean;
  /** Distance is meaningful when logging by hand (or from a treadmill or device). */
  distance: boolean;
}

/**
 * One description of every sport, shared by the app, API and web. Energy
 * estimates use MET values in `@fitcraft/nutrition` (MET_BY_SPORT).
 */
export const SPORT_INFO: Record<Sport, SportInfo> = {
  run: { label: 'Run', category: 'outdoor', gps: true, distance: true },
  walk: { label: 'Walk', category: 'outdoor', gps: true, distance: true },
  hike: { label: 'Hike', category: 'outdoor', gps: true, distance: true },
  ride: { label: 'Ride', category: 'outdoor', gps: true, distance: true },
  trail_run: { label: 'Trail run', category: 'outdoor', gps: true, distance: true },
  skating: { label: 'Skating', category: 'outdoor', gps: true, distance: true },
  open_water_swim: { label: 'Open-water swim', category: 'outdoor', gps: true, distance: true },
  wheelchair: { label: 'Wheelchair', category: 'outdoor', gps: true, distance: true },
  swim: { label: 'Swim', category: 'indoor_cardio', gps: false, distance: true },
  treadmill: { label: 'Treadmill', category: 'indoor_cardio', gps: false, distance: true },
  indoor_ride: { label: 'Indoor cycling', category: 'indoor_cardio', gps: false, distance: true },
  elliptical: { label: 'Elliptical', category: 'indoor_cardio', gps: false, distance: true },
  rowing: { label: 'Rowing', category: 'indoor_cardio', gps: false, distance: true },
  stair_climb: { label: 'Stair climber', category: 'indoor_cardio', gps: false, distance: false },
  skipping: { label: 'Skipping', category: 'indoor_cardio', gps: false, distance: false },
  gym: { label: 'Gym workout', category: 'strength', gps: false, distance: false },
  strength: { label: 'Strength training', category: 'strength', gps: false, distance: false },
  calisthenics: { label: 'Calisthenics', category: 'strength', gps: false, distance: false },
  hiit: { label: 'HIIT', category: 'classes', gps: false, distance: false },
  circuit: { label: 'Circuit training', category: 'classes', gps: false, distance: false },
  pilates: { label: 'Pilates', category: 'classes', gps: false, distance: false },
  dance: { label: 'Dance / Zumba', category: 'classes', gps: false, distance: false },
  aerobics: { label: 'Aerobics', category: 'classes', gps: false, distance: false },
  badminton: { label: 'Badminton', category: 'racket', gps: false, distance: false },
  tennis: { label: 'Tennis', category: 'racket', gps: false, distance: false },
  table_tennis: { label: 'Table tennis', category: 'racket', gps: false, distance: false },
  squash: { label: 'Squash', category: 'racket', gps: false, distance: false },
  cricket: { label: 'Cricket', category: 'team', gps: false, distance: false },
  football: { label: 'Football', category: 'team', gps: false, distance: false },
  basketball: { label: 'Basketball', category: 'team', gps: false, distance: false },
  volleyball: { label: 'Volleyball', category: 'team', gps: false, distance: false },
  hockey: { label: 'Hockey', category: 'team', gps: false, distance: false },
  kabaddi: { label: 'Kabaddi', category: 'team', gps: false, distance: false },
  kho_kho: { label: 'Kho-kho', category: 'team', gps: false, distance: false },
  boxing: { label: 'Boxing', category: 'combat', gps: false, distance: false },
  martial_arts: { label: 'Martial arts', category: 'combat', gps: false, distance: false },
  yoga: { label: 'Yoga', category: 'mind_body', gps: false, distance: false },
  meditation: { label: 'Meditation', category: 'mind_body', gps: false, distance: false },
  breathwork: { label: 'Breathwork', category: 'mind_body', gps: false, distance: false },
  stretching: { label: 'Stretching', category: 'mind_body', gps: false, distance: false },
  other: { label: 'Other', category: 'other', gps: false, distance: false },
};

/** Sports that may carry a distance when logged by hand. */
export const DISTANCE_SPORTS = (Object.keys(SPORT_INFO) as Sport[]).filter((s) => SPORT_INFO[s].distance);

// ---------------------------------------------------------------- metrics per sport

/** Every number an activity can show. */
export const ACTIVITY_METRICS = ['distance', 'moving_time', 'pace', 'speed', 'pace_100m', 'elevation', 'avg_hr', 'max_hr', 'energy', 'effort', 'sets', 'volume'] as const;
export type ActivityMetric = (typeof ACTIVITY_METRICS)[number];

export const ACTIVITY_METRIC_LABEL: Record<ActivityMetric, string> = {
  distance: 'Distance',
  moving_time: 'Time',
  pace: 'Pace',
  speed: 'Speed',
  pace_100m: 'Pace / 100 m',
  elevation: 'Climb',
  avg_hr: 'Avg heart',
  max_hr: 'Max heart',
  energy: 'Energy',
  effort: 'Effort',
  sets: 'Sets',
  volume: 'Volume',
};

const SPEED_SPORTS: readonly Sport[] = ['ride', 'indoor_ride', 'skating', 'wheelchair'];
const SWIM_SPORTS: readonly Sport[] = ['swim', 'open_water_swim'];

/**
 * The numbers each sport leads with. `lead` is in order of preference: lists
 * and cards show the first two that have a value. `detail` is everything the
 * activity page shows for that sport, when measured.
 */
export function sportMetrics(sport: Sport): { lead: ActivityMetric[]; detail: ActivityMetric[] } {
  const info = SPORT_INFO[sport];
  const body: ActivityMetric[] = ['avg_hr', 'max_hr', 'energy', 'effort'];
  if (info.distance) {
    const rate: ActivityMetric = SWIM_SPORTS.includes(sport) ? 'pace_100m' : SPEED_SPORTS.includes(sport) ? 'speed' : 'pace';
    const climb: ActivityMetric[] = info.gps || sport === 'treadmill' ? ['elevation'] : [];
    return { lead: ['distance', rate, 'moving_time'], detail: ['distance', 'moving_time', rate, ...climb, ...body] };
  }
  if (info.category === 'strength') return { lead: ['sets', 'volume', 'moving_time'], detail: ['moving_time', 'sets', 'volume', ...body] };
  if (info.category === 'mind_body') return { lead: ['moving_time', 'energy', 'avg_hr'], detail: ['moving_time', ...body] };
  return { lead: ['moving_time', 'avg_hr', 'energy'], detail: ['moving_time', ...body] };
}
