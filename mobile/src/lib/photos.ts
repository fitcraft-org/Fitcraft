/**
 * Bundled stock photos (Pexels and Unsplash licences; see
 * assets/photos/credits.json), used blurred behind glass and as covers where a
 * club, session or screen has no photo of its own.
 */
export const PHOTOS = {
  hero: require('../../assets/photos/hero-sprint.jpg'),
  run: require('../../assets/photos/run-morning.jpg'),
  track: require('../../assets/photos/run-track.jpg'),
  trail: require('../../assets/photos/run-trail.jpg'),
  groupRun: require('../../assets/photos/group-run.jpg'),
  groupClass: require('../../assets/photos/group-class.jpg'),
  cycling: require('../../assets/photos/cycling.jpg'),
  strength: require('../../assets/photos/strength.jpg'),
  pushup: require('../../assets/photos/pushup.jpg'),
  squat: require('../../assets/photos/squat.jpg'),
  yoga: require('../../assets/photos/yoga.jpg'),
  stretch: require('../../assets/photos/stretch.jpg'),
  breath: require('../../assets/photos/breath.jpg'),
  walk: require('../../assets/photos/walk.jpg'),
  meal: require('../../assets/photos/meal.jpg'),
  coach: require('../../assets/photos/coach.jpg'),
} as const;

export type PhotoName = keyof typeof PHOTOS;

const CLUB_PHOTOS: PhotoName[] = ['groupRun', 'groupClass', 'track', 'trail', 'cycling', 'walk'];

/** A stable photo for a seed string, e.g. a club slug. */
export function photoFor(seed: string, pool: PhotoName[] = CLUB_PHOTOS) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PHOTOS[pool[h % pool.length]!];
}

/** A photo that suits a session's kind and focus. */
export function sessionPhoto(kind: string, focus: string[] = [], seed = '') {
  const f = focus.join(' ').toLowerCase();
  if (kind === 'yoga') return photoFor(seed, f.includes('breath') ? ['breath'] : ['yoga', 'stretch', 'breath']);
  if (f.includes('mobility') || f.includes('stretch')) return photoFor(seed, ['stretch', 'yoga']);
  if (f.includes('walk') || f.includes('cardio')) return photoFor(seed, ['walk', 'run']);
  return photoFor(seed, ['pushup', 'squat', 'strength']);
}
