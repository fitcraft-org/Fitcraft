import type { CreatePostInput, Page, Post, Visibility } from '@fitcraft/shared';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { api, ApiError } from '@/lib/api';
import { removeStoredFiles, uploadPhoto } from '@/lib/media';

import { PHOTO_H, PHOTO_W } from './model';

/**
 * A route photo kept on the phone and posted with its activity. Shared by the
 * post sheet, the save screen and the upload outbox. The outbox loads this at
 * start-up, so it imports nothing it doesn't need (no media library, no share
 * sheet): reach it through `./actions` everywhere else.
 */

const web = Platform.OS === 'web';

// ================================================================== a photo kept for later

/** Where photos made before saving wait for their activity (the cache can be cleared; this can't). */
const KEPT_DIR = 'route-photos';

function keptDir(): Directory {
  return new Directory(Paths.document, KEPT_DIR);
}

/**
 * Copies an exported photo somewhere durable, named after the recording, so
 * it survives the app closing until it is posted. Each copy gets a new name
 * (so an image cache never shows an older one). The web preview keeps the
 * in-memory picture as it is.
 */
export async function keepRoutePhoto(uri: string, recordingId: string): Promise<string> {
  if (web) return uri;
  const dir = keptDir();
  dir.create({ intermediates: true, idempotent: true });
  const dest = new File(dir, `${recordingId}-${Date.now()}.jpg`);
  await new File(uri).copy(dest, { overwrite: true });
  return dest.uri;
}

/** True when a kept photo is still on the phone. */
export function routePhotoExists(uri: string): boolean {
  if (web) return true;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

/** Deletes a kept photo. Never throws: a file left behind is harmless. */
export function deleteRoutePhoto(uri: string | null | undefined) {
  if (!uri || web) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // Already gone, or not ours to delete.
  }
}

/**
 * Deletes kept photos nothing points at any more (a recording discarded
 * elsewhere, the app closed at the wrong moment). `keep` lists the ones
 * still waiting to be posted or attached.
 */
export function sweepRoutePhotos(keep: readonly string[]) {
  if (web) return;
  try {
    const dir = keptDir();
    if (!dir.exists) return;
    const wanted = new Set(keep.map((u) => u.replace(/^file:\/\//, '')));
    for (const item of dir.list()) {
      if (item instanceof File && !wanted.has(item.uri.replace(/^file:\/\//, ''))) item.delete();
    }
  } catch {
    // Tidying is best effort.
  }
}

// ================================================================== posting with the activity

/** Puts the exported photo in the member's own storage folder (as any post photo) and returns its key. */
export function uploadRoutePhoto(uri: string, userId: string): Promise<string> {
  return uploadPhoto({ uri, width: PHOTO_W, height: PHOTO_H }, 'post', userId);
}

/** The post: the photo, linked to its activity so people can open the map and splits. */
export function routePhotoPostInput(o: { mediaKey: string; caption: string; visibility: Visibility; activityId: string }): CreatePostInput {
  return { type: 'activity', body: o.caption.trim().slice(0, 5000), visibility: o.visibility, linkedType: 'activity', linkedId: o.activityId, mediaKeys: [o.mediaKey] };
}

/**
 * The post made from this photo, if one exists: after a try that got no
 * answer, the post may have been created anyway (posts have no idempotency
 * key), so this looks before posting again.
 */
export async function findRoutePhotoPost(userId: string, activityId: string, mediaKey: string): Promise<{ id: string } | null> {
  const page = await api.get<Page<Post>>(`/users/${userId}/posts`, { limit: 20 });
  const hit = page.items.find((p) => p.linked?.type === 'activity' && p.linked.id === activityId && p.mediaUrls.some((u) => u.includes(mediaKey)));
  return hit ? { id: hit.id } : null;
}

export interface PostRoutePhotoOptions {
  uri: string;
  caption: string;
  visibility: Visibility;
  activityId: string;
  userId: string;
  /** A photo already uploaded by an earlier try: it isn't uploaded again. */
  mediaKey?: string | null;
  /** Called once the photo is in storage, so a later try can reuse it. */
  onUploaded?: (mediaKey: string) => void;
  /** The last try got no answer: look for its post before posting again. */
  checkFirst?: boolean;
  /** Keep the uploaded photo when posting may still work on a retry (no answer, or the server was busy). */
  keepUploadOnRetryableError?: boolean;
  /** Makes the post. Defaults to POST /posts; the post sheet passes its mutation, which also refreshes the feed. */
  create?: (input: CreatePostInput) => Promise<{ id: string }>;
  onStage?: (stage: 'uploading' | 'posting') => void;
}

/**
 * Posts a route photo to the feed, linked to its activity: the photo goes up
 * through the same member-photo upload as any post, then the post is created
 * with its key. If the post is refused, the uploaded photo is removed rather
 * than left in storage. Used by the post sheet, after Save (from the phone's
 * outbox), and by the web preview.
 */
export async function postRoutePhoto(o: PostRoutePhotoOptions): Promise<{ id: string }> {
  let key = o.mediaKey ?? null;
  if (!key) {
    o.onStage?.('uploading');
    key = await uploadRoutePhoto(o.uri, o.userId);
    o.onUploaded?.(key);
  } else if (o.checkFirst) {
    const existing = await findRoutePhotoPost(o.userId, o.activityId, key);
    if (existing) return existing;
  }
  o.onStage?.('posting');
  try {
    const create = o.create ?? ((input: CreatePostInput) => api.post<Post>('/posts', input));
    return await create(routePhotoPostInput({ mediaKey: key, caption: o.caption, visibility: o.visibility, activityId: o.activityId }));
  } catch (e) {
    const retryable = e instanceof ApiError && (e.isRetryable || e.status === 401);
    // The photo has no post now: remove it rather than leave it in storage (unless a retry will use it).
    if (!(o.keepUploadOnRetryableError && retryable)) void removeStoredFiles([{ bucket: 'media', key }], o.userId);
    throw e;
  }
}
