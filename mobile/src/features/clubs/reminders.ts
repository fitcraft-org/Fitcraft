import { SESSION_JOIN_EARLY_MINUTES, type ExpertSession } from '@fitcraft/shared';
import { notifications } from '@/lib/notifications';

const idFor = (sessionId: string) => `club-session-${sessionId}`;

/**
 * "Remind me": a notification on this phone when the join window opens
 * (10 minutes before the start). Local, so it needs no server job. Returns
 * false when it can't be set (web or Expo Go on Android, too late, or notifications are off).
 */
export async function scheduleSessionReminder(s: ExpertSession): Promise<boolean> {
  const Notifications = notifications();
  if (!Notifications) return false;
  const at = new Date(s.startsAt).getTime() - SESSION_JOIN_EARLY_MINUTES * 60_000;
  if (at <= Date.now()) return false;
  let { granted } = await Notifications.getPermissionsAsync();
  if (!granted) granted = (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) return false;
  await Notifications.scheduleNotificationAsync({
    identifier: idFor(s.id),
    content: { title: s.topic, body: `With ${s.expert.displayName}. You can join now.`, data: { url: `/clubs/session/${s.id}` } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
  });
  return true;
}

export async function cancelSessionReminder(sessionId: string) {
  const Notifications = notifications();
  if (!Notifications) return;
  await Notifications.cancelScheduledNotificationAsync(idFor(sessionId)).catch(() => undefined);
}
