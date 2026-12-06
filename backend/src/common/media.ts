import { isOwnMediaKey, type MediaKind } from '@fitcraft/shared';
import { badRequest } from './errors';

/**
 * Members upload photos to Storage themselves, so a key is only trusted when
 * it points inside their own folder. Anything else is rejected outright.
 */
export function assertOwnMediaKey(userId: string, key: string, kind?: MediaKind) {
  if (!isOwnMediaKey(userId, key, kind)) {
    const folder = kind ? `users/${userId}/${kind}/` : `users/${userId}/`;
    throw badRequest('invalid_media_key', `Photos must be uploaded to your own folder (${folder})`);
  }
}
