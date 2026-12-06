/**
 * Photos for the sample community (demo.ts): photo posts, photo stories and
 * profile covers. The names are the bundled files the seed used to upload
 * (mobile/assets/photos); each now points at licence-checked stock media on
 * Pexels (Pexels License) as an absolute `https://` URL, so the demo has its
 * photos without a Storage service key. Credited per key in
 * docs/credits-demo.json; on 2026-11-22 each URL returned HTTP 200 as
 * `image/jpeg` (curl -sIL).
 *
 * Scenery, objects, backs, hands and distant figures only: nobody faces the
 * camera, so no stock face seems to be a sample member or to endorse
 * FitCraft. Anything that is not an https URL is treated as missing (the
 * post is then posted as text). Avatars stay initials. Re-run the demo seed
 * after changing this file.
 */
export const DEMO_PHOTOS: Record<string, string | null> = {
  // A lone runner, far away, on a foggy forest path.
  'run-morning.jpg': 'https://images.pexels.com/photos/35283359/pexels-photo-35283359.jpeg?auto=compress&cs=tinysrgb&w=1200',
  // A green bicycle parked by a seawall on a clear day.
  'cycling.jpg': 'https://images.pexels.com/photos/7968194/pexels-photo-7968194.jpeg?auto=compress&cs=tinysrgb&w=1200',
  // A rolled lavender yoga mat and a water bottle.
  'yoga.jpg': 'https://images.pexels.com/photos/4793328/pexels-photo-4793328.jpeg?auto=compress&cs=tinysrgb&w=1200',
  // A loaded barbell on the floor of a misty gym.
  'strength.jpg': 'https://images.pexels.com/photos/6389516/pexels-photo-6389516.jpeg?auto=compress&cs=tinysrgb&w=1200',
  // A misty forest track in early morning light.
  'run-trail.jpg': 'https://images.pexels.com/photos/29579812/pexels-photo-29579812.jpeg?auto=compress&cs=tinysrgb&w=1200',
  // Black and white: one walker, far away, on a foggy tree-lined park path.
  'walk.jpg': 'https://images.pexels.com/photos/14571962/pexels-photo-14571962.jpeg?auto=compress&cs=tinysrgb&w=1200',
  // A leg stretch on a mat, cropped at the shoulders.
  'stretch.jpg': 'https://images.pexels.com/photos/8018976/pexels-photo-8018976.jpeg?auto=compress&cs=tinysrgb&w=1200',
  // A Kerala rice meal with curries on a banana leaf (also Divya's story cover in demo-explore-media.ts).
  'meal.jpg': 'https://images.pexels.com/photos/13243817/pexels-photo-13243817.jpeg?auto=compress&cs=tinysrgb&w=1200',
  // An empty red running track with white lanes.
  'run-track.jpg': 'https://images.pexels.com/photos/18502968/pexels-photo-18502968.jpeg?auto=compress&cs=tinysrgb&w=1200',
  // Four runners on a city road, cropped at the chest.
  'group-run.jpg': 'https://images.pexels.com/photos/5319375/pexels-photo-5319375.jpeg?auto=compress&cs=tinysrgb&w=1200',
  // A potted spider plant on a windowsill against frosted glass.
  'breath.jpg': 'https://images.pexels.com/photos/4753285/pexels-photo-4753285.jpeg?auto=compress&cs=tinysrgb&w=1200',
};

/** The photo's https URL, or null when it is missing. */
export function demoPhoto(file: string): string | null {
  const url = DEMO_PHOTOS[file];
  return url && /^https:\/\/\S+$/.test(url) ? url : null;
}
