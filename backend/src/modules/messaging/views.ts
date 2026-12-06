import { REACTIONS, type ChatMessage, type MessageKind, type MessageReply, type Reaction, type SharedCard, type UserSummary } from '@fitcraft/shared';
import { messagePreview } from './rules';

/**
 * Pure mapping from stored messages to what one member sees. The loaders
 * resolve photo URLs, senders, reactions and reply quotes first.
 */

export interface MessageRecord {
  id: string;
  conversationId: string;
  senderId: string | null;
  clientId: string | null;
  kind: MessageKind;
  body: string;
  photoUrls: string[];
  share: SharedCard | null;
  replyTo: MessageReply | null;
  /** One row per person who reacted. */
  reactions: { reaction: Reaction; userId: string }[];
  editedAt: Date | null;
  deletedAt: Date | null;
  createdAt: Date;
  sender: UserSummary | null;
}

/** Counts per reaction in a fixed order, with `mine` for the viewer; reactions nobody chose are left out. */
export function tallyReactions(rows: readonly { reaction: Reaction; userId: string }[], viewerId: string): ChatMessage['reactions'] {
  return REACTIONS.map((reaction) => {
    const of = rows.filter((r) => r.reaction === reaction);
    return { reaction, count: of.length, mine: of.some((r) => r.userId === viewerId) };
  }).filter((r) => r.count > 0);
}

/**
 * A message as `viewerId` sees it. Deleted messages keep their place but lose
 * body, photos, share, quote and reactions. `clientId` is only returned to the
 * sender; `fromBlocked` marks senders the viewer has blocked.
 */
export function viewMessage(m: MessageRecord, viewerId: string, blockedByViewer: ReadonlySet<string> = new Set()): ChatMessage {
  const deleted = m.deletedAt != null;
  const mine = m.senderId != null && m.senderId === viewerId;
  return {
    id: m.id,
    conversationId: m.conversationId,
    clientId: mine ? m.clientId : null,
    sender: m.sender,
    kind: m.kind,
    body: deleted ? '' : m.body,
    photoUrls: deleted ? [] : m.photoUrls,
    share: deleted ? null : m.share,
    replyTo: deleted ? null : m.replyTo,
    reactions: deleted ? [] : tallyReactions(m.reactions, viewerId),
    editedAt: m.editedAt?.toISOString() ?? null,
    deletedAt: m.deletedAt?.toISOString() ?? null,
    fromBlocked: m.senderId != null && blockedByViewer.has(m.senderId),
    mine,
    createdAt: m.createdAt.toISOString(),
  };
}

/** The quote shown above a reply. */
export function replyOf(target: {
  id: string;
  kind: MessageKind;
  body: string;
  photoCount: number;
  shareTitle: string | null;
  deletedAt: Date | null;
  senderName: string | null;
}): MessageReply {
  return {
    id: target.id,
    senderName: target.senderName ?? 'FitCraft',
    preview: messagePreview({
      kind: target.kind,
      body: target.body,
      photoCount: target.photoCount,
      shareTitle: target.shareTitle,
      deleted: target.deletedAt != null,
    }),
  };
}

/** What a reported message said, for the moderators (it can be edited or deleted later). */
export function reportSnapshot(m: Pick<MessageRecord, 'kind' | 'body' | 'photoUrls' | 'share' | 'deletedAt' | 'sender'>): string {
  const who = m.sender ? `@${m.sender.handle}` : 'FitCraft';
  if (m.deletedAt) return `${who}: (deleted)`;
  const parts: string[] = [];
  if (m.body.trim()) parts.push(m.body.trim());
  if (m.photoUrls.length) parts.push(`[${m.photoUrls.length === 1 ? '1 photo' : `${m.photoUrls.length} photos`}: ${m.photoUrls.join(' ')}]`);
  if (m.share) parts.push(`[shared ${m.share.type}: ${m.share.title} (${m.share.url})]`);
  return `${who}: ${parts.join(' ')}`.slice(0, 2000);
}

// ---------------------------------------------------------------- system lines

/** "Arjun", "Arjun and Meera", "Arjun, Meera and Kabir", "Arjun, Meera and 3 others". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} others`;
}

export const systemLine = {
  created: (actor: string, title: string) => `${actor} created ${title}`,
  renamed: (actor: string, title: string) => `${actor} named the group ${title}`,
  photoChanged: (actor: string) => `${actor} changed the group photo`,
  photoRemoved: (actor: string) => `${actor} removed the group photo`,
  added: (actor: string, names: readonly string[]) => `${actor} added ${listNames(names)}`,
  removed: (actor: string, name: string) => `${actor} removed ${name}`,
  left: (name: string) => `${name} left`,
  newOwner: (name: string) => `${name} is now the group owner`,
  madeAdmin: (actor: string, name: string) => `${actor} made ${name} an admin`,
  removedAdmin: (actor: string, name: string) => `${actor} removed ${name} as an admin`,
};
