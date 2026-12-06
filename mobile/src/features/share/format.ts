import type {
  ChatMessage,
  ChatPresence,
  ConversationSummary,
  Reaction,
  Units,
} from '@fitcraft/shared';

import type { IconName } from '@/components/Icon';
import { formatDistance, sportLabel } from '@/lib/format';

/** Reactions are icons, never emoji, all drawn in the same neutral ink. */
export const REACTION_META: Record<Reaction, { icon: IconName; label: string }> = {
  cheer: { icon: 'sparkle', label: 'Cheer' },
  heart: { icon: 'heart', label: 'Love' },
  fire: { icon: 'flame', label: 'Fire' },
  strong: { icon: 'fist', label: 'Strong' },
  clap: { icon: 'confetti', label: 'Bravo' },
};

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

/** Inbox time: "08:12" today, "Mon" this week, "12 Nov" before that. Uses the phone's own clock and language. */
export function chatTime(iso: string, now: Date) {
  const d = new Date(iso);
  if (sameDay(d, now)) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const days = (now.getTime() - d.getTime()) / 86_400_000;
  if (days < 6) return d.toLocaleDateString([], { weekday: 'short' });
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export function clockTime(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** Day separator inside a chat: "Today", "Yesterday", "Mon 16 Nov". */
export function dayLabel(iso: string, now: Date) {
  const d = new Date(iso);
  if (sameDay(d, now)) return 'Today';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (sameDay(d, y)) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

export function dayKey(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** "Live · Run · 4.2 km" or "Moved today"; null when there is nothing to say. */
export function presenceLine(
  p: ChatPresence | null | undefined,
  units: Units,
  simple = false,
): string | null {
  if (!p) return null;
  if (p.live) {
    const dist =
      p.live.distanceM > 100
        ? formatDistance(p.live.distanceM, units, { decimals: 1 })
        : `${Math.max(1, Math.round(p.live.movingSeconds / 60))} min`;
    return simple
      ? `Out on a ${sportLabel(p.live.sport).toLowerCase()} now · ${dist}`
      : `Live · ${sportLabel(p.live.sport)} · ${dist}`;
  }
  return p.movedToday ? 'Moved today' : null;
}

export function messagePreview(m: Pick<ChatMessage, 'kind' | 'body' | 'share' | 'deletedAt'>) {
  if (m.deletedAt) return 'Message deleted';
  if (m.kind === 'photo') return m.body ? `Photo · ${m.body}` : 'Photo';
  if (m.kind === 'share' && m.share) return `Shared ${m.share.title}`;
  return m.body;
}

export function lastLine(c: ConversationSummary) {
  const l = c.lastMessage;
  if (!l) return c.status === 'pending' ? 'Waiting for them to accept' : 'Say hello';
  if (l.mine) return `You: ${l.preview}`;
  if (c.kind !== 'direct' && l.senderName) return `${l.senderName.split(' ')[0]}: ${l.preview}`;
  return l.preview;
}
