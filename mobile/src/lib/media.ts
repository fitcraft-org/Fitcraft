import { REEL_MAX_BYTES, REELS_BUCKET, type RemovedFiles } from '@fitcraft/shared';
import { randomUUID } from 'expo-crypto';
import { File, UploadType } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { createVideoPlayer, type VideoThumbnail } from 'expo-video';
import { Platform } from 'react-native';

import { env } from './env';
import { getAccessToken, supabase } from './supabase';

/**
 * Where a photo is used. Each kind has its own crop and size. `reel` is a
 * reel's poster (its video goes to the `reels` bucket); `life_story` is a real
 * story's cover and photos.
 */
export type MediaKind = 'avatar' | 'cover' | 'post' | 'story' | 'chat' | 'reel' | 'life_story';

const SPEC: Record<MediaKind, { aspect?: [number, number]; maxSide: number; quality: number }> = {
  avatar: { aspect: [1, 1], maxSide: 640, quality: 0.82 },
  cover: { aspect: [16, 9], maxSide: 1600, quality: 0.8 },
  post: { maxSide: 1600, quality: 0.8 },
  story: { aspect: [9, 16], maxSide: 1600, quality: 0.8 },
  chat: { maxSide: 1600, quality: 0.8 },
  reel: { aspect: [9, 16], maxSide: 1280, quality: 0.8 },
  life_story: { maxSide: 1600, quality: 0.8 },
};

export type PhotoSource = 'camera' | 'library';

/**
 * Let the member choose or take a photo. Returns null when they cancel and
 * throws a readable error when permission is off.
 */
export async function pickPhoto(kind: MediaKind, source: PhotoSource = 'library', multiple = false): Promise<ImagePicker.ImagePickerAsset[] | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera access is off for FitCraft. You can allow it in Settings, or choose a photo instead.');
  }
  const spec = SPEC[kind];
  const options: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'],
    quality: 1,
    exif: false,
    // The system cropper only works one photo at a time.
    allowsEditing: !!spec.aspect && !multiple,
    aspect: spec.aspect,
    allowsMultipleSelection: multiple,
    selectionLimit: multiple ? 10 : 1,
  };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (res.canceled || !res.assets.length) return null;
  return res.assets;
}

/**
 * Downscale, re-encode as JPEG (which also drops EXIF such as GPS) and upload
 * to the member's own folder in the `media` bucket. Returns the storage key the
 * API expects: `users/{userId}/{kind}/{uuid}.jpg`.
 */
export async function uploadPhoto(asset: ImagePicker.ImagePickerAsset, kind: MediaKind, userId: string): Promise<string> {
  const spec = SPEC[kind];
  const ctx = ImageManipulator.manipulate(asset.uri);
  const longest = Math.max(asset.width, asset.height);
  if (longest > spec.maxSide) ctx.resize(asset.width >= asset.height ? { width: spec.maxSide } : { height: spec.maxSide });
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: spec.quality });
  const body = await (await fetch(saved.uri)).arrayBuffer();
  const key = `users/${userId}/${kind}/${randomUUID()}.jpg`;
  const { error } = await supabase.storage.from('media').upload(key, body, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(error.message.includes('row-level security') ? 'Upload was refused. Please sign in again.' : `Upload failed: ${error.message}`);
  return key;
}

// ================================================================== reels (video)

/** A video ready to become a reel: recorded in FitCraft or chosen from the gallery. */
export interface ReelVideoFile {
  uri: string;
  durationSeconds: number;
  width: number;
  height: number;
  /** Bytes, when known. */
  fileSize: number | null;
  mimeType: 'video/mp4' | 'video/quicktime';
  source: 'camera' | 'library';
}

/** A video that can't be a reel, with the plain reason to show. */
export class VideoRejected extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VideoRejected';
  }
}

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

function videoMime(mime: string | null | undefined, uri: string): ReelVideoFile['mimeType'] | null {
  const m = (mime ?? '').toLowerCase();
  if (m === 'video/mp4' || m === 'video/quicktime') return m;
  if (m && m !== 'video/*' && !m.startsWith('video/x-m4v')) return null;
  const ext = uri.split('?')[0]?.split('.').pop()?.toLowerCase();
  if (ext === 'mov' || ext === 'qt') return 'video/quicktime';
  if (ext === 'mp4' || ext === 'm4v' || !ext || m) return 'video/mp4';
  return null;
}

/** Size on disk, when the picker didn't say (native only). */
function sizeOf(uri: string): number | null {
  if (Platform.OS === 'web') return null;
  try {
    const f = new File(uri);
    return f.exists ? f.size : null;
  } catch {
    return null;
  }
}

/** The longest video the trimmer opens (a soft trim keeps up to 60 seconds of it). */
export const LONGEST_SOURCE_SECONDS = 3600;

/**
 * Checks a video against the reel limits (50 MB, MP4 or MOV, under an hour)
 * and throws `VideoRejected` with the words to show when it doesn't fit.
 * Length alone is no reason to refuse: a video over 60 seconds opens the
 * trimmer, which keeps up to a minute of it.
 */
export function checkReelVideo(v: Omit<ReelVideoFile, 'mimeType'> & { mimeType: string | null }): ReelVideoFile {
  if (v.durationSeconds > LONGEST_SOURCE_SECONDS) {
    throw new VideoRejected('This video is over an hour long. Choose a shorter one, or record in FitCraft.');
  }
  const size = v.fileSize ?? sizeOf(v.uri);
  if (size != null && size > REEL_MAX_BYTES) {
    throw new VideoRejected(`This video is ${mb(size)}. Reels can be up to ${mb(REEL_MAX_BYTES)} — trim it in your Gallery app, or record in FitCraft.`);
  }
  const mimeType = videoMime(v.mimeType, v.uri);
  if (!mimeType) throw new VideoRejected('This video format isn’t supported. Choose an MP4 or MOV video, or record in FitCraft.');
  return { ...v, fileSize: size, mimeType };
}

/**
 * Choose one video from the gallery. Any length is fine: FitCraft's own
 * trimmer opens next. iOS re-exports the clip as 720p H.264 (smaller, and the
 * same on every phone); Android hands the file over as it is, so the size is
 * checked here. Returns null when the member cancels.
 */
export async function pickVideo(): Promise<ReelVideoFile | null> {
  const ios = Platform.OS === 'ios';
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['videos'],
    allowsEditing: false,
    videoExportPreset: ios ? ImagePicker.VideoExportPreset.H264_1280x720 : undefined,
    quality: 1,
    exif: false,
  });
  if (res.canceled || !res.assets.length) return null;
  const a = res.assets[0]!;
  return checkReelVideo({
    uri: a.uri,
    durationSeconds: a.duration ? a.duration / 1000 : 0,
    width: a.width || 720,
    height: a.height || 1280,
    fileSize: a.fileSize ?? (a.file ? a.file.size : null),
    mimeType: a.mimeType ?? a.file?.type ?? null,
    source: 'library',
  });
}

export interface UploadProgressHandlers {
  /** 0–1 of the bytes sent. */
  onProgress?: (share: number) => void;
  signal?: AbortSignal;
}

function abortError() {
  const e = new Error('Upload cancelled');
  e.name = 'AbortError';
  return e;
}

function storageMessage(status: number, body: string): string {
  const text = body.toLowerCase();
  if (status === 413 || text.includes('payload too large') || text.includes('maximum allowed size')) return `This video is too big. Reels can be up to ${mb(REEL_MAX_BYTES)}.`;
  if (text.includes('mime type') || text.includes('invalid_mime_type')) return 'This video format isn’t supported. Choose an MP4 or MOV video, or record in FitCraft.';
  if (status === 401 || status === 403 || text.includes('row-level security') || text.includes('unauthorized')) return 'Upload was refused. Please sign in again.';
  if (status === 404 || text.includes('bucket not found')) return 'Reels can’t be uploaded right now. Please try again later.';
  if (status === 0) return "Can't reach FitCraft. Check your connection and try again.";
  return 'The upload didn’t finish. Please try again.';
}

/**
 * Upload a reel's video to the member's own folder in the `reels` bucket,
 * streaming it from disk with byte progress and Cancel (expo-file-system's
 * upload task). The web preview falls back to supabase-js without progress.
 * Returns the key: `users/{userId}/reel/{uuid}.mp4|.mov`.
 */
export async function uploadVideo(video: ReelVideoFile, userId: string, { onProgress, signal }: UploadProgressHandlers = {}): Promise<string> {
  const key = `users/${userId}/reel/${randomUUID()}.${video.mimeType === 'video/quicktime' ? 'mov' : 'mp4'}`;
  if (signal?.aborted) throw abortError();

  if (Platform.OS === 'web') {
    onProgress?.(0.05);
    const blob = await (await fetch(video.uri)).blob();
    if (signal?.aborted) throw abortError();
    const { error } = await supabase.storage.from(REELS_BUCKET).upload(key, blob, { contentType: video.mimeType, upsert: false });
    if (signal?.aborted) {
      void supabase.storage.from(REELS_BUCKET).remove([key]);
      throw abortError();
    }
    if (error) throw new Error(storageMessage(0, error.message));
    onProgress?.(1);
    return key;
  }

  const token = await getAccessToken();
  if (!token) throw new Error('Upload was refused. Please sign in again.');
  const url = `${env.supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/${REELS_BUCKET}/${key}`;
  const task = new File(video.uri).createUploadTask(url, {
    httpMethod: 'POST',
    uploadType: UploadType.BINARY_CONTENT,
    mimeType: video.mimeType,
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: env.supabaseAnonKey,
      'Content-Type': video.mimeType,
      'x-upsert': 'false',
      'cache-control': 'max-age=3600',
    },
    onProgress: ({ bytesSent, totalBytes }) => {
      if (totalBytes > 0) onProgress?.(Math.min(1, bytesSent / totalBytes));
    },
    signal,
  });
  let res: { status: number; body: string };
  try {
    res = await task.uploadAsync();
  } catch (e) {
    if (signal?.aborted || (e instanceof Error && e.name === 'AbortError')) throw abortError();
    throw new Error(storageMessage(0, e instanceof Error ? e.message : ''));
  }
  if (res.status < 200 || res.status >= 300) throw new Error(storageMessage(res.status, res.body ?? ''));
  onProgress?.(1);
  return key;
}

/** A frame from the video, saved as a JPEG on the phone. */
export interface PosterFrame {
  uri: string;
  width: number;
  height: number;
}

/** Posters and the cover picker need native frame grabbing; the web preview skips them. */
export const canMakePosters = Platform.OS !== 'web';

/**
 * Small frames across the video for the cover picker (native only; [] on the
 * web). Each is an image ref that expo-image can show directly.
 */
export async function videoFrames(uri: string, times: number[], maxWidth = 240): Promise<VideoThumbnail[]> {
  if (!canMakePosters || !times.length) return [];
  const player = createVideoPlayer(uri);
  try {
    return await player.generateThumbnailsAsync(times, { maxWidth });
  } catch {
    return [];
  } finally {
    player.release();
  }
}

/** The chosen cover frame as a JPEG, up to 720 wide (native only; null on the web or when it fails). */
export async function makePoster(uri: string, atSeconds: number): Promise<PosterFrame | null> {
  if (!canMakePosters) return null;
  const player = createVideoPlayer(uri);
  try {
    const [frame] = await player.generateThumbnailsAsync(Math.max(0, atSeconds), { maxWidth: 720 });
    if (!frame) return null;
    const image = await ImageManipulator.manipulate(frame).renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: SPEC.reel.quality });
    return { uri: saved.uri, width: saved.width, height: saved.height };
  } catch {
    return null;
  } finally {
    player.release();
  }
}

/** Upload a poster to the `media` bucket (kind `reel`). Returns its key: `users/{userId}/reel/{uuid}.jpg`. */
export async function uploadPoster(poster: PosterFrame, userId: string): Promise<string> {
  const body = await (await fetch(poster.uri)).arrayBuffer();
  const key = `users/${userId}/reel/${randomUUID()}.jpg`;
  const { error } = await supabase.storage.from('media').upload(key, body, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(error.message.includes('row-level security') ? 'Upload was refused. Please sign in again.' : `Upload failed: ${error.message}`);
  return key;
}

// ================================================================== cleaning up stored files

export type StoredFile = RemovedFiles['files'][number];

/**
 * Delete files from Storage with the member's own session. The policies only
 * allow their own `users/{id}/` folder, and anything else is skipped here too
 * (demo https URLs never reach this). Used after deleting a reel or a story
 * (the server lists its files) and when posting fails after an upload. Never
 * throws: a file left behind is harmless. Returns how many were removed.
 */
export async function removeStoredFiles(files: readonly StoredFile[] | null | undefined, userId: string): Promise<number> {
  const own = (files ?? []).filter((f) => typeof f.key === 'string' && f.key.startsWith(`users/${userId}/`) && !f.key.includes('..'));
  let removed = 0;
  for (const bucket of ['media', 'reels'] as const) {
    const keys = own.filter((f) => f.bucket === bucket).map((f) => f.key);
    if (!keys.length) continue;
    try {
      const { data, error } = await supabase.storage.from(bucket).remove(keys);
      if (!error) removed += data?.length ?? 0;
    } catch {
      // Left behind; nothing else to do.
    }
  }
  return removed;
}
