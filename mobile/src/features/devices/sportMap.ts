import type { Sport } from '@fitcraft/shared';

/** Apple HealthKit HKWorkoutActivityType raw values to FitCraft sports. */
export const HEALTHKIT_SPORT: Record<number, Sport> = {
  4: 'badminton',
  6: 'basketball',
  8: 'boxing',
  10: 'cricket',
  11: 'circuit',
  13: 'ride',
  14: 'dance',
  15: 'dance',
  16: 'elliptical',
  20: 'strength',
  24: 'hike',
  25: 'hockey',
  28: 'martial_arts',
  29: 'meditation',
  30: 'circuit',
  35: 'rowing',
  37: 'run',
  39: 'skating',
  41: 'football',
  43: 'squash',
  44: 'stair_climb',
  46: 'swim',
  47: 'table_tennis',
  48: 'tennis',
  50: 'strength',
  51: 'volleyball',
  52: 'walk',
  57: 'yoga',
  59: 'strength',
  62: 'stretching',
  63: 'hiit',
  64: 'skipping',
  65: 'boxing',
  66: 'pilates',
  68: 'stair_climb',
  69: 'aerobics',
  70: 'wheelchair',
  71: 'wheelchair',
  72: 'meditation',
  73: 'aerobics',
  77: 'dance',
  78: 'dance',
  80: 'stretching',
};

/** Health Connect ExerciseSessionRecord exercise types to FitCraft sports. */
export const HEALTH_CONNECT_SPORT: Record<number, Sport> = {
  2: 'badminton',
  5: 'basketball',
  8: 'ride',
  9: 'indoor_ride',
  10: 'circuit',
  11: 'boxing',
  13: 'calisthenics',
  14: 'cricket',
  16: 'dance',
  25: 'elliptical',
  26: 'aerobics',
  33: 'breathwork',
  36: 'hiit',
  37: 'hike',
  38: 'hockey',
  39: 'skating',
  44: 'martial_arts',
  48: 'pilates',
  52: 'hockey',
  53: 'rowing',
  54: 'rowing',
  56: 'run',
  57: 'treadmill',
  60: 'skating',
  64: 'football',
  66: 'squash',
  68: 'stair_climb',
  69: 'stair_climb',
  70: 'strength',
  71: 'stretching',
  73: 'open_water_swim',
  74: 'swim',
  75: 'table_tennis',
  76: 'tennis',
  78: 'volleyball',
  79: 'walk',
  81: 'strength',
  82: 'wheelchair',
  83: 'yoga',
};

/** Convert a platform distance to metres. */
export function metres(value: number, unit: string): number {
  switch (unit.toLowerCase()) {
    case 'km':
      return value * 1000;
    case 'mi':
      return value * 1609.344;
    case 'yd':
      return value * 0.9144;
    case 'ft':
      return value * 0.3048;
    default:
      return value;
  }
}

/** Convert a platform energy to kcal. HealthKit writes the large Calorie as "Cal" and the small one as "cal". */
export function kcal(value: number, unit: string): number {
  if (unit === 'kJ') return value / 4.184;
  if (unit === 'J') return value / 4184;
  if (unit === 'cal') return value / 1000;
  return value;
}
