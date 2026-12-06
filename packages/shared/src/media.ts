/**
 * Member photos. The app uploads straight to Supabase Storage with the
 * member's own access token; the API only stores and checks object keys.
 */

/** Public Storage bucket for member photos. */
export const MEDIA_BUCKET = 'media';
export const MEDIA_MAX_BYTES = 8 * 1024 * 1024;
export const MEDIA_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'] as const;
/**
 * `chat`: photos sent in a chat, and group photos. `reel`: a reel's poster here,
 * and its video under the same folder in the `reels` bucket. `life_story`: a
 * real story's cover and photos (never `story`, which is the 24-hour stories).
 */
export const MEDIA_KINDS = ['avatar', 'cover', 'post', 'story', 'chat', 'reel', 'life_story'] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
export const MEDIA_KEY_MAX_LENGTH = 300;

/** Object key inside the bucket: `users/{userId}/{kind}/{fileId}.{ext}`. */
export function mediaKey(userId: string, kind: MediaKind, fileId: string, ext: string): string {
  return `users/${userId}/${kind}/${fileId}.${ext.replace(/^\./, '').toLowerCase()}`;
}

/**
 * True when `key` lies inside the member's own folder (and the kind's
 * subfolder, if given). Only plain path segments are accepted, so a key can
 * never climb into another member's folder.
 */
export function isOwnMediaKey(userId: string, key: string, kind?: MediaKind): boolean {
  const prefix = kind ? `users/${userId}/${kind}/` : `users/${userId}/`;
  if (key.length > MEDIA_KEY_MAX_LENGTH || !key.startsWith(prefix) || key.length === prefix.length) return false;
  if (!/^[A-Za-z0-9._\/-]+$/.test(key)) return false;
  return key.split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}
