/**
 * Expo push notifications (https://docs.expo.dev/push-notifications/sending-notifications/).
 * Best effort: a failed batch is counted, never thrown.
 */

export const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
/** Expo accepts at most 100 messages per request. */
export const EXPO_BATCH_SIZE = 100;

export interface PushMessage {
  to: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
  sound?: 'default';
}

/** One ticket per message, in the same order. */
export interface PushTicket {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
}

export interface PushResult {
  sent: number;
  failed: number;
  /** Tokens Expo says are no longer registered; safe to delete. */
  unregistered: string[];
}

/** Expo push tokens look like `ExponentPushToken[…]` (or `ExpoPushToken[…]`); anything else is not sent. */
export function isExpoPushToken(token: string): boolean {
  return /^Expo(nent)?PushToken\[[^\]]+\]$/.test(token);
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Counts a batch's tickets and picks out tokens reported as `DeviceNotRegistered`. */
export function readTickets(messages: readonly PushMessage[], tickets: readonly PushTicket[]): PushResult {
  const result: PushResult = { sent: 0, failed: 0, unregistered: [] };
  messages.forEach((m, i) => {
    const t = tickets[i];
    if (t?.status === 'ok') {
      result.sent += 1;
      return;
    }
    result.failed += 1;
    if (t?.details?.error === 'DeviceNotRegistered') result.unregistered.push(m.to);
  });
  return result;
}

/** Sends in batches of 100 with a short timeout per batch. Never throws. */
export async function sendExpoPush(
  messages: readonly PushMessage[],
  opts: { fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<PushResult> {
  const doFetch = opts.fetch ?? fetch;
  const total: PushResult = { sent: 0, failed: 0, unregistered: [] };
  for (const batch of chunk(messages, EXPO_BATCH_SIZE)) {
    try {
      const res = await doFetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(opts.timeoutMs ?? 8_000),
      });
      const json = (await res.json().catch(() => null)) as { data?: PushTicket[] } | null;
      if (!res.ok || !Array.isArray(json?.data)) {
        total.failed += batch.length;
        continue;
      }
      const r = readTickets(batch, json.data);
      total.sent += r.sent;
      total.failed += r.failed;
      total.unregistered.push(...r.unregistered);
    } catch {
      total.failed += batch.length;
    }
  }
  return total;
}
