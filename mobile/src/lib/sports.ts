import { SPORT_CATEGORIES, SPORT_INFO, SPORTS, type Sport, type SportCategory } from '@fitcraft/shared';

import type { IconName } from '@/components/Icon';
import Storage from '@/lib/kv';

/** An icon for every sport, used by the picker, activity cards and records. */
export const SPORT_ICON: Record<Sport, IconName> = {
  run: 'run',
  walk: 'walk',
  hike: 'hike',
  ride: 'bike',
  trail_run: 'mountains',
  skating: 'sneaker',
  open_water_swim: 'waves',
  wheelchair: 'wheelchair',
  swim: 'swim',
  treadmill: 'run',
  indoor_ride: 'bike',
  elliptical: 'sneaker',
  rowing: 'boat',
  stair_climb: 'stairs',
  skipping: 'timer',
  gym: 'dumbbell',
  strength: 'dumbbell',
  calisthenics: 'stretch',
  hiit: 'zap',
  circuit: 'refresh',
  pilates: 'taichi',
  dance: 'music',
  aerobics: 'heartbeat',
  badminton: 'racquet',
  tennis: 'tennis',
  table_tennis: 'pingpong',
  squash: 'racquet',
  cricket: 'bowl',
  football: 'football',
  basketball: 'basketball',
  volleyball: 'volleyball',
  hockey: 'hockey',
  kabaddi: 'users',
  kho_kho: 'users',
  boxing: 'boxing',
  martial_arts: 'fist',
  yoga: 'lotus',
  meditation: 'taichi',
  breathwork: 'wind',
  stretching: 'stretch',
  other: 'move',
};

/** Sports grouped by category, in picker order. */
export function sportsByCategory(): { category: SportCategory; sports: Sport[] }[] {
  return SPORT_CATEGORIES.map((category) => ({ category, sports: SPORTS.filter((s) => SPORT_INFO[s].category === category) })).filter((g) => g.sports.length > 0);
}

const RECENT_KEY = 'fitcraft.recentSports';

/** The member's most recently chosen sports, newest first (a convenience; never required). */
export function recentSports(): Sport[] {
  try {
    const raw = Storage.getItemSync(RECENT_KEY);
    const list = raw ? (JSON.parse(raw) as string[]) : [];
    return list.filter((s): s is Sport => (SPORTS as readonly string[]).includes(s)).slice(0, 6);
  } catch {
    return [];
  }
}

export function rememberSport(sport: Sport) {
  try {
    Storage.setItemSync(RECENT_KEY, JSON.stringify([sport, ...recentSports().filter((s) => s !== sport)].slice(0, 6)));
  } catch {
    // Recents are a convenience only.
  }
}

/**
 * Every sport in the order of the sport wheel: your recent sports first
 * (newest first), then the rest grouped by category in picker order. The
 * wheel is circular, so after the last sport it comes back to the first.
 */
export function wheelSports(recent: Sport[] = recentSports()): Sport[] {
  const out: Sport[] = [];
  for (const s of [...recent, ...sportsByCategory().flatMap((g) => g.sports)]) {
    if (!out.includes(s) && (SPORTS as readonly string[]).includes(s)) out.push(s);
  }
  return out;
}
