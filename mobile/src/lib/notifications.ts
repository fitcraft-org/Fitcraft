import Constants, { ExecutionEnvironment } from 'expo-constants';
import { Platform } from 'react-native';

type NotificationsModule = typeof import('expo-notifications');

/**
 * expo-notifications, loaded only where it exists. Expo Go on Android no
 * longer ships its native push module, and merely importing the package
 * there throws ("Cannot find native module 'ExpoTopicSubscriptionModule'"),
 * which would take the whole app down. So nothing imports it directly:
 * callers ask for it here and quietly skip notifications when it's null
 * (web, Expo Go on Android). FitCraft's own builds get the real module.
 */
const unavailable = Platform.OS === 'web' || (Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient);

let loaded: NotificationsModule | null | undefined;

export function notifications(): NotificationsModule | null {
  if (unavailable) return null;
  if (loaded === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      loaded = require('expo-notifications') as NotificationsModule;
    } catch {
      loaded = null;
    }
  }
  return loaded;
}
