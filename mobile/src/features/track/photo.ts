import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

const MAX_SIDE = 1280;

export interface PreparedPhoto {
  uri: string;
  base64: string;
  mediaType: 'image/jpeg';
}

/**
 * Downscale to ≤1280 px on the long side and re-encode as JPEG (quality 0.7).
 * Re-encoding writes a fresh file without the original EXIF block, so GPS and
 * device metadata are not uploaded.
 */
export async function preparePhoto(asset: ImagePicker.ImagePickerAsset): Promise<PreparedPhoto> {
  const ctx = ImageManipulator.manipulate(asset.uri);
  const longest = Math.max(asset.width, asset.height);
  if (longest > MAX_SIDE) {
    ctx.resize(asset.width >= asset.height ? { width: MAX_SIDE } : { height: MAX_SIDE });
  }
  const image = await ctx.renderAsync();
  const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
  if (!result.base64) throw new Error('Could not prepare the photo');
  return { uri: result.uri, base64: result.base64, mediaType: 'image/jpeg' };
}

export type PickSource = 'camera' | 'library';

/** Returns null when the member cancels; throws a readable error when permission is denied. */
export async function pickMealPhoto(source: PickSource): Promise<ImagePicker.ImagePickerAsset | null> {
  if (source === 'camera') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera access is off for FitCraft. You can allow it in Settings, or choose a photo instead.');
  }
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false, allowsEditing: false };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (res.canceled) return null;
  return res.assets[0] ?? null;
}

/** Meal photos for the precise estimate: about 1024 px on the long side is plenty for the model and keeps uploads small. */
const MEAL_SIDE = 1024;

/**
 * A camera shot or gallery photo → ~1024 px JPEG with base64. Re-encoding
 * drops the EXIF block (no location or device data leaves the phone).
 */
export async function compressMealPhoto(src: { uri: string; width?: number; height?: number }): Promise<PreparedPhoto> {
  const ctx = ImageManipulator.manipulate(src.uri);
  const w = src.width ?? 0;
  const h = src.height ?? 0;
  if (Math.max(w, h) > MEAL_SIDE) ctx.resize(w >= h ? { width: MEAL_SIDE } : { height: MEAL_SIDE });
  else if (!w || !h) ctx.resize({ width: MEAL_SIDE });
  const image = await ctx.renderAsync();
  const result = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.72, base64: true });
  if (!result.base64) throw new Error('Could not prepare the photo');
  return { uri: result.uri, base64: result.base64, mediaType: 'image/jpeg' };
}

/** Choose a meal photo from the gallery (no permission prompt needed on modern phones). Null when cancelled. */
export async function chooseMealPhoto(): Promise<PreparedPhoto | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, exif: false, allowsEditing: false });
  if (res.canceled || !res.assets[0]) return null;
  const a = res.assets[0];
  return compressMealPhoto({ uri: a.uri, width: a.width, height: a.height });
}
