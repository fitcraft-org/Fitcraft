import { HttpStatus, Injectable } from '@nestjs/common';
import {
  MESSAGE_EDIT_MINUTES,
  REQUEST_MESSAGES_MAX,
  type ChatMessage,
  type MessagesQuery,
  type Page,
  type Reaction,
  type ReportMessageInput,
  type SendMessageInput,
  type SharedCard,
} from '@fitcraft/shared';
import { and, count, eq, gte, inArray, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { assertOwnMediaKey } from '../../common/media';
import { type Database, InjectDb } from '../../db/db.module';
import { conversationMembers, conversations, messageReactions, messages, reports, users } from '../../db/schema';
import { ChatEvents } from './chat-events.service';
import { ChatPush } from './chat-push.service';
import { blockedError, rateLimited } from './conversations.service';
import { MessagingStore, type Membership } from './messaging.store';
import { canDeleteMessage, editCheck, isCurrent, MESSAGES_PER_MINUTE, sendDecision, Throttle, TYPING_THROTTLE_MS } from './rules';
import { SharesService } from './shares.service';
import { reportSnapshot, viewMessage } from './views';

const cm = conversationMembers;

export const requestPending = () =>
  new AppError(HttpStatus.FORBIDDEN, 'request_pending', `They haven't accepted your request yet. You can send up to ${REQUEST_MESSAGES_MAX} messages until they do.`);

/** Newest first with `before` (or neither), oldest first with `after`. */
const PAGE = { before: { default: 40, max: 100 }, after: { default: 200, max: 200 } };

/**
 * Messages in a chat. Every route checks that you are in the chat (404
 * otherwise); you only ever see messages from when you joined.
 */
@Injectable()
export class MessagesService {
  private readonly typingThrottle = new Throttle(TYPING_THROTTLE_MS);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly store: MessagingStore,
    private readonly shares: SharesService,
    private readonly events: ChatEvents,
    private readonly push: ChatPush,
  ) {}

  async list(userId: string, conversationId: string, q: MessagesQuery): Promise<Page<ChatMessage>> {
    await this.store.requireMember(conversationId, userId);
    const after = q.after != null;
    const size = after ? PAGE.after : PAGE.before;
    const limit = Math.min(q.limit ?? size.default, size.max);
    const anchorId = q.after ?? q.before;
    if (anchorId) {
      const [anchor] = await this.db.select({ id: messages.id }).from(messages).where(and(eq(messages.id, anchorId), eq(messages.conversationId, conversationId)));
      if (!anchor) throw badRequest('invalid_cursor', 'That message is not in this chat');
    }
    // Compared in SQL against the anchor row, so timestamps keep their full precision.
    const anchorCmp = anchorId
      ? sql`(${messages.createdAt}, ${messages.id}) ${sql.raw(after ? '>' : '<')} (select a.created_at, a.id from ${messages} a where a.id = ${anchorId})`
      : undefined;
    const rows = await this.store.loadMessages(and(eq(messages.conversationId, conversationId), this.sinceJoined(conversationId, userId), anchorCmp)!, after ? 'asc' : 'desc', limit + 1);
    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const blocked = (await this.store.blockedBy([userId])).get(userId);
    return { items: page.map((r) => viewMessage(r, userId, blocked)), nextCursor: hasMore ? (page.at(-1)?.id ?? null) : null };
  }

  /**
   * Idempotent on (you, clientId): a retry returns the saved message (200).
   * Then: 30 a minute, blocks (direct chats), request limits, own-folder
   * photos, the reply target and the share card (everyone in the chat must
   * be allowed to see it).
   */
  async send(userId: string, conversationId: string, input: SendMessageInput): Promise<{ message: ChatMessage; created: boolean }> {
    const m = await this.store.requireMember(conversationId, userId);
    const replay = await this.byClientId(userId, input.clientId);
    if (replay) {
      if (replay !== conversationId) throw conflict('client_id_reused', 'That clientId was already used for another chat');
      return this.replay(userId, input.clientId);
    }
    await this.assertSendRate(userId);

    const direct = m.conv.kind === 'direct';
    const members = await this.store.members([conversationId]);
    const other = direct ? (members.find((x) => x.userId !== userId) ?? null) : null;
    if (other && (await this.store.blockedEitherWay(userId, other.userId))) throw blockedError();

    let sentSoFar = 0;
    let nowAllowed = false;
    if (m.me.status === 'pending' && other) {
      const [sent] = await this.db
        .select({ n: count() })
        .from(messages)
        .where(and(eq(messages.conversationId, conversationId), eq(messages.senderId, userId), ne(messages.kind, 'system')));
      sentSoFar = sent?.n ?? 0;
      nowAllowed = await this.store.reach(userId, other.userId);
    }
    const decision = sendDecision({ myStatus: m.me.status, otherStatus: other?.status ?? null, sentSoFar, nowAllowed });
    if (!decision.ok) throw decision.code === 'request_pending' ? requestPending() : notFound('Conversation');

    const photoKeys = input.kind === 'photo' ? input.photoKeys : [];
    for (const key of photoKeys) assertOwnMediaKey(userId, key, 'chat');
    if (input.replyToId) await this.assertReplyTarget(m, input.replyToId);

    let share: SharedCard | null = null;
    let noun: string | null = null;
    if (input.kind === 'share' && input.share) {
      const [me] = await this.db.select({ units: users.units, timeZone: users.timeZone }).from(users).where(eq(users.id, userId));
      const memberIds = members.filter((x) => isCurrent(x.status)).map((x) => x.userId);
      ({ card: share, noun } = await this.shares.build({ id: userId, units: me?.units ?? 'metric', timeZone: me?.timeZone ?? 'Asia/Kolkata' }, memberIds, input.share));
    }

    const now = new Date();
    const id = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(messages)
        .values({
          conversationId,
          senderId: userId,
          clientId: input.clientId,
          kind: input.kind,
          body: input.body.trim(),
          photoKeys,
          share,
          replyToId: input.replyToId,
          createdAt: now,
        })
        .onConflictDoNothing({ target: [messages.senderId, messages.clientId], where: sql`${messages.clientId} is not null` })
        .returning({ id: messages.id });
      if (!row) return null; // a concurrent retry won
      const at = sql`${now.toISOString()}::timestamptz`;
      await tx
        .update(conversations)
        .set({ lastMessageAt: sql`greatest(coalesce(${conversations.lastMessageAt}, ${at}), ${at})` })
        .where(eq(conversations.id, conversationId));
      // Your own message counts as read by you (the pointer never moves back).
      await tx
        .update(cm)
        .set({ lastReadMessageId: row.id, lastReadAt: now })
        .where(and(eq(cm.conversationId, conversationId), eq(cm.userId, userId), this.pointerBefore(row.id)));
      if (decision.activate) {
        // Replying accepts a request; in a direct chat both sides become active.
        await tx
          .update(cm)
          .set({ status: 'active' })
          .where(and(eq(cm.conversationId, conversationId), inArray(cm.status, ['request', 'pending']), direct ? undefined : eq(cm.userId, userId)));
      }
      // A new message brings an archived chat back for the others, unless they muted it.
      await tx
        .update(cm)
        .set({ archivedAt: null })
        .where(and(eq(cm.conversationId, conversationId), ne(cm.userId, userId), eq(cm.muted, false), isNotNull(cm.archivedAt)));
      return row.id;
    });
    if (!id) return this.replay(userId, input.clientId);

    void this.events.message(conversationId, id, { created: true, actorId: userId, inbox: true, unread: true });
    void this.push.newMessage(conversationId, id, noun);
    return { message: await this.store.messageFor(id, userId), created: true };
  }

  /** Your own text messages, within 15 minutes. */
  async edit(userId: string, conversationId: string, messageId: string, body: string): Promise<ChatMessage> {
    await this.store.requireMember(conversationId, userId);
    const row = await this.messageIn(conversationId, messageId, userId);
    const check = editCheck(row, userId, new Date());
    if (check === 'not_yours') throw forbidden('You can only edit your own messages');
    if (check === 'not_editable') throw badRequest('not_editable', 'Only text messages can be edited');
    if (check === 'edit_window_closed') throw new AppError(HttpStatus.FORBIDDEN, 'edit_window_closed', `Messages can be edited for ${MESSAGE_EDIT_MINUTES} minutes`);
    await this.db.update(messages).set({ body, editedAt: new Date() }).where(and(eq(messages.id, messageId), isNull(messages.deletedAt)));
    void this.events.message(conversationId, messageId, { created: false, actorId: userId, inbox: true, unread: false });
    return this.store.messageFor(messageId, userId);
  }

  /** Deleted for everyone: body, photos and share are emptied. Yours, or anyone's for group owners and admins. */
  async remove(userId: string, conversationId: string, messageId: string): Promise<void> {
    const m = await this.store.requireMember(conversationId, userId);
    const row = await this.messageIn(conversationId, messageId, userId);
    if (row.deletedAt) return;
    const actor = { userId, role: m.me.status === 'active' ? m.me.role : 'member' } as const;
    if (!canDeleteMessage(row, actor, m.conv.kind !== 'direct')) throw forbidden('You can only delete your own messages');
    await this.db
      .update(messages)
      .set({ deletedAt: new Date(), body: '', photoKeys: [], share: null })
      .where(and(eq(messages.id, messageId), isNull(messages.deletedAt)));
    void this.events.message(conversationId, messageId, { created: false, actorId: userId, inbox: true, unread: true });
  }

  /** One reaction per person per message; a new one replaces the old. `null` removes yours. */
  async react(userId: string, conversationId: string, messageId: string, reaction: Reaction | null): Promise<ChatMessage> {
    const m = await this.store.requireMember(conversationId, userId);
    const row = await this.messageIn(conversationId, messageId, userId);
    if (row.deletedAt || row.kind === 'system') throw badRequest('cannot_react', "You can't react to this message");
    if (m.conv.kind === 'direct') {
      const other = (await this.store.members([conversationId])).find((x) => x.userId !== userId);
      if (other && (await this.store.blockedEitherWay(userId, other.userId))) throw blockedError();
    }
    if (reaction) {
      await this.db
        .insert(messageReactions)
        .values({ messageId, userId, reaction })
        .onConflictDoUpdate({ target: [messageReactions.messageId, messageReactions.userId], set: { reaction, createdAt: new Date() } });
    } else {
      await this.db.delete(messageReactions).where(and(eq(messageReactions.messageId, messageId), eq(messageReactions.userId, userId)));
    }
    void this.events.message(conversationId, messageId, { created: false, actorId: userId, inbox: false, unread: false });
    return this.store.messageFor(messageId, userId);
  }

  /** Moves your read pointer forward to `messageId` (never back). */
  async markRead(userId: string, conversationId: string, messageId: string): Promise<void> {
    await this.store.requireMember(conversationId, userId);
    await this.messageIn(conversationId, messageId, userId);
    const now = new Date();
    const moved = await this.db
      .update(cm)
      .set({ lastReadMessageId: messageId, lastReadAt: now })
      .where(and(eq(cm.conversationId, conversationId), eq(cm.userId, userId), this.pointerBefore(messageId)))
      .returning({ userId: cm.userId });
    if (moved.length) void this.events.read(conversationId, userId, messageId, now);
  }

  /** At most one `typing` event per member per chat every 3 seconds; extra calls are accepted and dropped. */
  async typing(userId: string, conversationId: string): Promise<void> {
    const m = await this.store.requireMember(conversationId, userId);
    if (m.me.status !== 'active') return;
    if (!this.typingThrottle.hit(`${conversationId}:${userId}`)) return;
    void this.events.typing(conversationId, userId);
  }

  /** Reports go to the moderators' queue (`reports`, target type `message`) with a text snapshot of what it said. */
  async report(userId: string, conversationId: string, messageId: string, input: ReportMessageInput): Promise<void> {
    await this.store.requireMember(conversationId, userId);
    await this.messageIn(conversationId, messageId, userId);
    const msg = await this.store.loadMessage(messageId);
    if (!msg) throw notFound('Message');
    if (msg.senderId === userId) throw badRequest('own_message', "You can't report your own message");
    if (msg.kind === 'system') throw badRequest('cannot_report', "You can't report this message");
    await this.db
      .insert(reports)
      .values({ reporterId: userId, targetType: 'message', targetId: messageId, reason: input.reason, details: input.details, snapshot: reportSnapshot(msg) })
      .onConflictDoNothing();
  }

  // ---------------------------------------------------------------- internals

  /** Messages from when this member joined. */
  private sinceJoined(conversationId: string, userId: string): SQL {
    return sql`${messages.createdAt} >= (select j.joined_at from ${cm} j where j.conversation_id = ${conversationId} and j.user_id = ${userId})`;
  }

  /** The member's read pointer is unset or before `messageId` (row comparison in SQL). */
  private pointerBefore(messageId: string): SQL {
    return sql`(${cm.lastReadMessageId} is null or exists (
      select 1 from ${messages} r, ${messages} t
      where r.id = ${cm.lastReadMessageId} and t.id = ${messageId} and (r.created_at, r.id) < (t.created_at, t.id)))`;
  }

  /** A message in this chat that the member may see; 404 otherwise. */
  private async messageIn(conversationId: string, messageId: string, userId: string) {
    const [row] = await this.db
      .select({ id: messages.id, senderId: messages.senderId, kind: messages.kind, deletedAt: messages.deletedAt, createdAt: messages.createdAt })
      .from(messages)
      .where(and(eq(messages.id, messageId), eq(messages.conversationId, conversationId), this.sinceJoined(conversationId, userId)));
    if (!row) throw notFound('Message');
    return row;
  }

  private async assertReplyTarget(m: Membership, replyToId: string) {
    const [row] = await this.db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.id, replyToId), eq(messages.conversationId, m.conv.id), this.sinceJoined(m.conv.id, m.me.userId)));
    if (!row) throw badRequest('invalid_reply', "That message isn't in this chat");
  }

  private async byClientId(userId: string, clientId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ conversationId: messages.conversationId })
      .from(messages)
      .where(and(eq(messages.senderId, userId), eq(messages.clientId, clientId)));
    return row?.conversationId ?? null;
  }

  private async replay(userId: string, clientId: string): Promise<{ message: ChatMessage; created: boolean }> {
    const [row] = await this.db.select({ id: messages.id }).from(messages).where(and(eq(messages.senderId, userId), eq(messages.clientId, clientId)));
    if (!row) throw new Error('Message insert conflicted but no row found');
    return { message: await this.store.messageFor(row.id, userId), created: false };
  }

  private async assertSendRate(userId: string) {
    const [row] = await this.db
      .select({ n: count() })
      .from(messages)
      .where(and(eq(messages.senderId, userId), gte(messages.createdAt, new Date(Date.now() - 60_000))));
    if ((row?.n ?? 0) >= MESSAGES_PER_MINUTE) throw rateLimited("You're sending messages very fast. Wait a moment and try again.");
  }
}
