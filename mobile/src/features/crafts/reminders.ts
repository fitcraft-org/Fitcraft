import { SESSION_JOIN_EARLY_MINUTES, type LiveClass } from '@fitcraft/shared';
import { notifications } from '@/lib/notifications';

const idFor = (classId: string) => `craft-class-${classId}`;

/**
 * "Remind me" for a live class: a notification on this phone when the join
 * window opens (10 minutes before the start). Local, so it needs no server
 * job; the server keeps the choice so it shows on every device. Returns false
 * when it can't be set (web or Expo Go on Android, too late, or notifications are off).
 */
export async function scheduleClassReminder(c: LiveClass): Promise<boolean> {
  const Notifications = notifications();
  if (!Notifications) return false;
  const at = new Date(c.startsAt).getTime() - SESSION_JOIN_EARLY_MINUTES * 60_000;
  if (at <= Date.now()) return false;
  let { granted } = await Notifications.getPermissionsAsync();
  if (!granted) granted = (await Notifications.requestPermissionsAsync()).granted;
  if (!granted) return false;
  await Notifications.scheduleNotificationAsync({
    identifier: idFor(c.id),
    content: { title: c.title, body: `With ${c.teacher.user.displayName}. You can join now.`, data: { url: `/classes/${c.id}` } },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
  });
  return true;
}

export async function cancelClassReminder(classId: string) {
  const Notifications = notifications();
  if (!Notifications) return;
  await Notifications.cancelScheduledNotificationAsync(idFor(classId)).catch(() => undefined);
}
