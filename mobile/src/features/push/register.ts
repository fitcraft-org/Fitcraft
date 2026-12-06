import Constants from 'expo-constants';
import type { NotificationResponse } from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { getOpenChat } from '@/features/share/live';
import { api } from '@/lib/api';
import { notifications } from '@/lib/notifications';

/**
 * Push notifications: the Monday "Your week in short" recap and goal news.
 * Permission is only asked when the member turns notifications on; after
 * that the token is refreshed quietly at each launch. Tapping a
 * notification opens the screen it names (`data.url`). Where the native
 * module is missing (web, Expo Go on Android) all of this is skipped.
 */

notifications()?.setNotificationHandler({
  handleNotification: async (n) => {
    // A message for the chat already on screen needs no banner.
    const open = getOpenChat();
    const quiet = !!open && n.request.content.data?.conversationId === open;
    return { shouldShowBanner: !quiet, shouldShowList: !quiet, shouldPlaySound: false, shouldSetBadge: false };
  },
});

const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;

async function sendToken() {
  const N = notifications();
  if (!N) return;
  const { data } = await N.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
  await api.post('/devices', { token: data, platform: Platform.OS === 'ios' ? 'ios' : 'android' });
}

/** Asks for permission (once, from a clear choice) and registers this phone. Returns whether it worked. */
export async function enablePush(): Promise<boolean> {
  const N = notifications();
  if (!N) return false;
  try {
    const current = await N.getPermissionsAsync();
    const status = current.granted ? current : await N.requestPermissionsAsync();
    if (!status.granted) return false;
    if (Platform.OS === 'android') {
      await N.setNotificationChannelAsync('default', { name: 'FitCraft', importance: N.AndroidImportance.DEFAULT });
    }
    await sendToken();
    return true;
  } catch {
    return false;
  }
}

/** Whether notifications are allowed for FitCraft on this phone. */
export async function pushAllowed(): Promise<boolean> {
  const N = notifications();
  if (!N) return false;
  try {
    return (await N.getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

function open(response: NotificationResponse | null) {
  const url = response?.notification.request.content.data?.url;
  if (typeof url === 'string' && url.startsWith('/')) router.push(url as never);
}

/**
 * Mount once inside the signed-in app: refreshes the token when permission
 * already exists (never prompts) and routes notification taps.
 */
export function usePushNotifications(signedIn: boolean) {
  useEffect(() => {
    const N = notifications();
    if (!signedIn || !N) return;
    void (async () => {
      try {
        if ((await N.getPermissionsAsync()).granted) await sendToken();
      } catch {
        // Offline or no push service on this build; the in-app list still has everything.
      }
    })();
    open(N.getLastNotificationResponse());
    const sub = N.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, [signedIn]);
}
