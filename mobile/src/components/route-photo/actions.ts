import { File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Asset, getPermissionsAsync, requestPermissionsAsync } from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { PHOTO_H, PHOTO_W } from './model';

// Keeping a photo for later and posting it with its activity (also used by the outbox at start-up, so it lives
// in its own module without the media library).
export * from './posting';

/** A photo ready to sit behind the route: a local file, upright, no larger than the export needs. */
export interface BackgroundPhoto {
  uri: string;
  width: number;
  height: number;
}

const web = Platform.OS === 'web';

/**
 * Shrinks a camera or gallery photo to just cover 1080 x 1350 and re-encodes
 * it, which also turns it upright and drops its EXIF (GPS included). Small
 * photos are kept as they are.
 */
export async function preparePhoto(src: BackgroundPhoto): Promise<BackgroundPhoto> {
  if (web) return src;
  let { width, height } = src;
  if (!width || !height) {
    const probe = await ImageManipulator.manipulate(src.uri).renderAsync();
    width = probe.width;
    height = probe.height;
  }
  const scale = Math.min(1, Math.max(PHOTO_W / width, PHOTO_H / height));
  const ctx = ImageManipulator.manipulate(src.uri);
  if (scale < 1) ctx.resize({ width: Math.ceil(width * scale), height: Math.ceil(height * scale) });
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.92 });
  return { uri: saved.uri, width: saved.width, height: saved.height };
}

export type PickResult = { kind: 'photo'; photo: BackgroundPhoto } | { kind: 'cancelled' } | { kind: 'blocked' };

/**
 * Choose one photo from the gallery. The system photo picker needs no access
 * to the whole library; older Android versions may still ask.
 */
export async function pickFromGallery(): Promise<PickResult> {
  try {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false, allowsEditing: false, selectionLimit: 1 });
    if (res.canceled || !res.assets.length) return { kind: 'cancelled' };
    const a = res.assets[0]!;
    return { kind: 'photo', photo: { uri: a.uri, width: a.width, height: a.height } };
  } catch (e) {
    const msg = e instanceof Error ? e.message.toLowerCase() : '';
    if (msg.includes('permission') || msg.includes('denied')) return { kind: 'blocked' };
    throw e;
  }
}

/** Writes the exported JPEG where sharing and saving can reach it. */
export async function writePhoto(bytes: Uint8Array): Promise<string> {
  if (web) {
    const copy = new Uint8Array(bytes);
    return URL.createObjectURL(new Blob([copy.buffer], { type: 'image/jpeg' }));
  }
  const file = new File(Paths.cache, `fitcraft-route-${Date.now()}.jpg`);
  file.create({ overwrite: true });
  await file.write(bytes);
  return file.uri;
}

export type SaveResult = 'saved' | 'downloaded' | 'denied' | 'blocked';

/** Saves to the phone's photos, asking only for permission to add (never to read the library). */
export async function saveToPhotos(uri: string): Promise<SaveResult> {
  if (web) {
    download(uri);
    return 'downloaded';
  }
  let perm = await getPermissionsAsync(true);
  if (!perm.granted && perm.canAskAgain) perm = await requestPermissionsAsync(true);
  if (!perm.granted) return perm.canAskAgain ? 'denied' : 'blocked';
  await Asset.create(uri);
  return 'saved';
}

export type ShareResult = 'shared' | 'downloaded' | 'unavailable';

/** Opens the system share sheet with the photo (Instagram, WhatsApp, Messages, Save image…). */
export async function sharePhoto(uri: string): Promise<ShareResult> {
  if (web) {
    try {
      const blob = await (await fetch(uri)).blob();
      const file = new globalThis.File([blob], 'fitcraft-route.jpg', { type: 'image/jpeg' });
      const nav = navigator as Navigator & { canShare?: (d: { files: unknown[] }) => boolean };
      if (nav.canShare?.({ files: [file] })) {
        await nav.share({ files: [file], title: 'My route' });
        return 'shared';
      }
    } catch {
      // Fall through to a download.
    }
    download(uri);
    return 'downloaded';
  }
  if (!(await Sharing.isAvailableAsync())) return 'unavailable';
  await Sharing.shareAsync(uri, { mimeType: 'image/jpeg', UTI: 'public.jpeg', dialogTitle: 'Share your route photo' });
  return 'shared';
}

function download(uri: string) {
  const a = document.createElement('a');
  a.href = uri;
  a.download = 'fitcraft-route.jpg';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
