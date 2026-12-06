import { Injectable } from '@nestjs/common';
import {
  addDays,
  localDateOf,
  type ChatPresence,
  type ConversationDetail,
  type ConversationMember,
  type ConversationSummary,
  type MessageKind,
  type UnreadCounts,
  type UserSummary,
} from '@fitcraft/shared';
import { and, asc, count, desc, eq, gte, inArray, isNull, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { notFound } from '../../common/errors';
import { mediaUrl, toUserSummary, toUserSummaryOrNull, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, blocks, conversationMembers, conversations, experts, follows, liveStatus, messageReactions, messages, users } from '../../db/schema';
import { normalizePrivacy } from '../users/privacy';
import {
  canReachDirectly,
  CURRENT_STATUSES,
  isCurrent,
  messagePreview,
  normalizeMessaging,
  presenceFor,
  readReceiptVisible,
  unreadTotals,
  type FanoutMember,
  type LiveRow,
  type MemberRole,
  type MemberStatus,
} from './rules';
import { replyOf, viewMessage, type MessageRecord } from './views';

export type ConversationRow = typeof conversations.$inferSelect;
export type MemberRow = typeof conversationMembers.$inferSelect;

/** A member row with the person behind it. */
export interface MemberInfo {
  conversationId: string;
  userId: string;
  role: MemberRole;
  status: MemberStatus;
  joinedAt: Date;
  lastReadMessageId: string | null;
  lastReadAt: Date | null;
  muted: boolean;
  requestNotifiedAt: Date | null;
  user: UserSummary;
  readReceipts: boolean;
  previews: boolean;
}

export interface Membership {
  conv: ConversationRow;
  me: MemberRow;
}

interface LastMessageRow {
  conversationId: string;
  id: string;
  kind: MessageKind;
  body: string;
  photoCount: number;
  shareTitle: string | null;
  senderId: string | null;
  senderName: string | null;
  deletedAt: Date | null;
  createdAt: Date;
}

const CURRENT = [...CURRENT_STATUSES];

/**
 * Database reads shared by the chat services and the realtime fan-out. Every
 * list goes through here so all of them apply the same rules: a member only
 * sees messages from when they joined, blocked senders never count as unread,
 * presence follows the other person's privacy.
 */
@Injectable()
export class MessagingStore {
  constructor(@InjectDb() private readonly db: Database) {}

  // ---------------------------------------------------------------- membership

  async membership(conversationId: string, userId: string): Promise<Membership | null> {
    const [row] = await this.db
      .select({ conv: conversations, me: conversationMembers })
      .from(conversations)
      .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, conversations.id), eq(conversationMembers.userId, userId)))
      .where(eq(conversations.id, conversationId));
    return row ?? null;
  }

  /** The chat and your row in it; 404 unless you are a current member (so others cannot tell it exists). */
  async requireMember(conversationId: string, userId: string): Promise<Membership> {
    const m = await this.membership(conversationId, userId);
    if (!m || !isCurrent(m.me.status)) throw notFound('Conversation');
    return m;
  }

  /** Every member row (any status) of these chats, oldest join first, with the person and their chat settings. */
  async members(conversationIds: readonly string[]): Promise<MemberInfo[]> {
    if (!conversationIds.length) return [];
    const rows = await this.db
      .select({
        m: conversationMembers,
        user: userSummaryColumns,
        readReceipts: users.readReceipts,
        previews: users.messagePreviews,
      })
      .from(conversationMembers)
      .innerJoin(users, eq(users.id, conversationMembers.userId))
      .leftJoin(experts, eq(experts.userId, conversationMembers.userId))
      .where(inArray(conversationMembers.conversationId, [...conversationIds]))
      .orderBy(asc(conversationMembers.joinedAt), asc(conversationMembers.userId));
    return rows.map((r) => ({
      conversationId: r.m.conversationId,
      userId: r.m.userId,
      role: r.m.role,
      status: r.m.status,
      joinedAt: r.m.joinedAt,
      lastReadMessageId: r.m.lastReadMessageId,
      lastReadAt: r.m.lastReadAt,
      muted: r.m.muted,
      requestNotifiedAt: r.m.requestNotifiedAt,
      user: toUserSummary(r.user),
      readReceipts: r.readReceipts,
      previews: r.previews,
    }));
  }

  /** For each of these people, the ids they have blocked. */
  async blockedBy(userIds: readonly string[]): Promise<Map<string, Set<string>>> {
    const out = new Map<string, Set<string>>(userIds.map((id) => [id, new Set<string>()]));
    if (!userIds.length) return out;
    const rows = await this.db
      .select({ blocker: blocks.blockerId, blocked: blocks.blockedId })
      .from(blocks)
      .where(inArray(blocks.blockerId, [...userIds]));
    for (const r of rows) out.get(r.blocker)?.add(r.blocked);
    return out;
  }

  async blockedEitherWay(a: string, b: string): Promise<boolean> {
    const [row] = await this.db
      .select({ x: sql`1` })
      .from(blocks)
      .where(or(and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)), and(eq(blocks.blockerId, b), eq(blocks.blockedId, a))))
      .limit(1);
    return !!row;
  }

  /** Members of one chat in the shape the fan-out rules read. */
  async fanoutMembers(members: readonly MemberInfo[]): Promise<FanoutMember[]> {
    const blocked = await this.blockedBy(members.filter((m) => isCurrent(m.status)).map((m) => m.userId));
    return members.map((m) => ({ userId: m.userId, status: m.status, readReceipts: m.readReceipts, blocked: blocked.get(m.userId) ?? new Set() }));
  }

  /** Any block between `userId` and any of `others`, either way. */
  async anyBlockWith(userId: string, others: readonly string[]): Promise<boolean> {
    if (!others.length) return false;
    const [row] = await this.db
      .select({ x: sql`1` })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, userId), inArray(blocks.blockedId, [...others])),
          and(eq(blocks.blockedId, userId), inArray(blocks.blockerId, [...others])),
        ),
      )
      .limit(1);
    return !!row;
  }

  /** People who can be messaged (not deleted or suspended), by id. */
  async activePeople(userIds: readonly string[]): Promise<Map<string, UserSummary>> {
    if (!userIds.length) return new Map();
    const rows = await this.db
      .select(userSummaryColumns)
      .from(users)
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(and(inArray(users.id, [...userIds]), isNull(users.deletedAt), isNull(users.suspendedAt)));
    return new Map(rows.map((r) => [r.id, toUserSummary(r)]));
  }

  /**
   * For each recipient, whether `starterId` lands straight in their chats
   * under their `messaging.audience` (otherwise the chat is a request).
   */
  async reachMany(starterId: string, recipientIds: readonly string[]): Promise<Map<string, boolean>> {
    if (!recipientIds.length) return new Map();
    const rows = await this.db
      .select({
        id: users.id,
        audience: users.dmAudience,
        recipientFollowsStarter: sql<boolean>`exists (select 1 from ${follows} f where f.follower_id = ${users.id} and f.followee_id = ${starterId} and f.status = 'accepted')`,
        starterFollowsRecipient: sql<boolean>`exists (select 1 from ${follows} f where f.follower_id = ${starterId} and f.followee_id = ${users.id} and f.status = 'accepted')`,
      })
      .from(users)
      .where(inArray(users.id, [...recipientIds]));
    return new Map(
      rows.map((r) => [
        r.id,
        canReachDirectly({
          audience: normalizeMessaging({ dmAudience: r.audience, readReceipts: null, messagePreviews: null }).audience,
          recipientFollowsStarter: r.recipientFollowsStarter,
          starterFollowsRecipient: r.starterFollowsRecipient,
        }),
      ]),
    );
  }

  async reach(starterId: string, recipientId: string): Promise<boolean> {
    return (await this.reachMany(starterId, [recipientId])).get(recipientId) ?? false;
  }

  async userSummary(userId: string): Promise<UserSummary | null> {
    const [row] = await this.db.select(userSummaryColumns).from(users).leftJoin(experts, eq(experts.userId, users.id)).where(eq(users.id, userId));
    return row ? toUserSummary(row) : null;
  }

  // ---------------------------------------------------------------- messages

  /** Messages matching `where`, with senders, reactions and reply quotes, in the order asked. */
  async loadMessages(where: SQL, order: 'asc' | 'desc', limit: number): Promise<MessageRecord[]> {
    const rows = await this.db
      .select({ m: messages, sender: userSummaryColumns })
      .from(messages)
      .leftJoin(users, eq(users.id, messages.senderId))
      .leftJoin(experts, eq(experts.userId, messages.senderId))
      .where(where)
      .orderBy(...(order === 'asc' ? [asc(messages.createdAt), asc(messages.id)] : [desc(messages.createdAt), desc(messages.id)]))
      .limit(limit);
    if (!rows.length) return [];

    const ids = rows.map((r) => r.m.id);
    const replyIds = [...new Set(rows.map((r) => r.m.replyToId).filter((x): x is string => !!x))];
    const [reactions, replies] = await Promise.all([
      this.db
        .select({ messageId: messageReactions.messageId, userId: messageReactions.userId, reaction: messageReactions.reaction })
        .from(messageReactions)
        .where(inArray(messageReactions.messageId, ids))
        .orderBy(asc(messageReactions.createdAt)),
      replyIds.length
        ? this.db
            .select({
              id: messages.id,
              kind: messages.kind,
              body: messages.body,
              photoCount: sql<number>`cardinality(${messages.photoKeys})::int`,
              shareTitle: sql<string | null>`${messages.share}->>'title'`,
              deletedAt: messages.deletedAt,
              senderName: users.displayName,
            })
            .from(messages)
            .leftJoin(users, eq(users.id, messages.senderId))
            .where(inArray(messages.id, replyIds))
        : [],
    ]);
    const replyById = new Map(replies.map((r) => [r.id, replyOf(r)]));

    return rows.map((r) => ({
      id: r.m.id,
      conversationId: r.m.conversationId,
      senderId: r.m.senderId,
      clientId: r.m.clientId,
      kind: r.m.kind,
      body: r.m.body,
      photoUrls: r.m.photoKeys.map((k) => mediaUrl(k)).filter((u): u is string => !!u),
      share: r.m.share ?? null,
      replyTo: r.m.replyToId ? (replyById.get(r.m.replyToId) ?? null) : null,
      reactions: reactions.filter((x) => x.messageId === r.m.id).map((x) => ({ reaction: x.reaction, userId: x.userId })),
      editedAt: r.m.editedAt,
      deletedAt: r.m.deletedAt,
      createdAt: r.m.createdAt,
      sender: toUserSummaryOrNull(r.sender),
    }));
  }

  async loadMessage(id: string): Promise<MessageRecord | null> {
    const [m] = await this.loadMessages(eq(messages.id, id), 'desc', 1);
    return m ?? null;
  }

  /** One message as one member sees it. */
  async messageFor(id: string, viewerId: string) {
    const m = await this.loadMessage(id);
    if (!m) throw notFound('Message');
    const blocked = await this.blockedBy([viewerId]);
    return viewMessage(m, viewerId, blocked.get(viewerId));
  }

  // ---------------------------------------------------------------- unread

  /**
   * Unread messages per chat for one member (see `isUnread` in rules.ts):
   * from someone else, not a system line, not deleted, after they joined and
   * after their read pointer, and not from someone they blocked.
   */
  async unreadByConversation(viewerId: string, conversationIds?: readonly string[]): Promise<Map<string, number>> {
    if (conversationIds && !conversationIds.length) return new Map();
    const lastRead = alias(messages, 'last_read');
    const rows = await this.db
      .select({ conversationId: messages.conversationId, n: count() })
      .from(messages)
      .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, messages.conversationId), eq(conversationMembers.userId, viewerId)))
      .leftJoin(lastRead, eq(lastRead.id, conversationMembers.lastReadMessageId))
      .where(
        and(
          conversationIds ? inArray(messages.conversationId, [...conversationIds]) : inArray(conversationMembers.status, CURRENT),
          ne(messages.kind, 'system'),
          ne(messages.senderId, viewerId),
          isNull(messages.deletedAt),
          gte(messages.createdAt, conversationMembers.joinedAt),
          sql`(${lastRead.id} is null or (${messages.createdAt}, ${messages.id}) > (${lastRead.createdAt}, ${lastRead.id}))`,
          sql`not exists (select 1 from ${blocks} b where b.blocker_id = ${viewerId} and b.blocked_id = ${messages.senderId})`,
        ),
      )
      .groupBy(messages.conversationId);
    return new Map(rows.map((r) => [r.conversationId, r.n]));
  }

  async unreadCounts(viewerId: string): Promise<UnreadCounts> {
    const [chats, unread] = await Promise.all([
      this.db
        .select({
          id: conversations.id,
          kind: conversations.kind,
          lastMessageAt: conversations.lastMessageAt,
          status: conversationMembers.status,
          muted: conversationMembers.muted,
          archivedAt: conversationMembers.archivedAt,
        })
        .from(conversationMembers)
        .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
        .where(and(eq(conversationMembers.userId, viewerId), inArray(conversationMembers.status, CURRENT))),
      this.unreadByConversation(viewerId),
    ]);
    return unreadTotals(
      chats.map((c) => ({
        status: c.status,
        muted: c.muted,
        archived: c.archivedAt != null,
        hasMessages: c.kind !== 'direct' || c.lastMessageAt != null,
        unread: unread.get(c.id) ?? 0,
      })),
    );
  }

  // ---------------------------------------------------------------- presence

  /**
   * What the viewer may see of each person right now: live only when they
   * share live sessions and their Orbit is visible to the viewer; "moved
   * today" counts only sessions the viewer may see, on the person's own date.
   */
  async presences(viewerId: string, userIds: readonly string[], now = new Date()): Promise<Map<string, ChatPresence | null>> {
    const out = new Map<string, ChatPresence | null>();
    const ids = [...new Set(userIds)].filter((id) => id !== viewerId);
    if (!ids.length) return out;
    const utcToday = now.toISOString().slice(0, 10);
    const [people, lives, recent] = await Promise.all([
      this.db
        .select({
          id: users.id,
          shareLive: users.shareLive,
          isPrivate: users.isPrivate,
          profilePrivacy: users.profilePrivacy,
          timeZone: users.timeZone,
          following: sql<boolean>`exists (select 1 from ${follows} f where f.follower_id = ${viewerId} and f.followee_id = ${users.id} and f.status = 'accepted')`,
          blocked: sql<boolean>`exists (select 1 from ${blocks} b where (b.blocker_id = ${viewerId} and b.blocked_id = ${users.id}) or (b.blocker_id = ${users.id} and b.blocked_id = ${viewerId}))`,
        })
        .from(users)
        .where(and(inArray(users.id, ids), isNull(users.deletedAt), isNull(users.suspendedAt))),
      this.db.select().from(liveStatus).where(inArray(liveStatus.userId, ids)),
      // Local "today" is within a day of the UTC date everywhere; the exact date is checked below.
      this.db
        .select({ ownerId: activities.ownerId, localDate: activities.localDate, visibility: activities.visibility })
        .from(activities)
        .where(
          and(
            inArray(activities.ownerId, ids),
            isNull(activities.deletedAt),
            gte(activities.localDate, addDays(utcToday, -1)),
            lte(activities.localDate, addDays(utcToday, 1)),
          ),
        ),
    ]);
    const liveBy = new Map(lives.map((l) => [l.userId, l as LiveRow]));
    for (const p of people) {
      const today = localDateOf(now, p.timeZone);
      const allowed = p.following ? ['everyone', 'followers'] : ['everyone'];
      const movedToday = recent.some((a) => a.ownerId === p.id && a.localDate === today && allowed.includes(a.visibility));
      out.set(
        p.id,
        presenceFor(
          { shareLive: p.shareLive, isPrivate: p.isPrivate, orbit: normalizePrivacy(p.profilePrivacy).orbit, following: p.following, blocked: p.blocked },
          liveBy.get(p.id) ?? null,
          movedToday,
          now,
        ),
      );
    }
    return out;
  }

  // ---------------------------------------------------------------- summaries

  /** Inbox rows for one member, in the order given. */
  async summaries(viewerId: string, chats: readonly Membership[]): Promise<ConversationSummary[]> {
    if (!chats.length) return [];
    const ids = chats.map((c) => c.conv.id);
    const [members, last, unread] = await Promise.all([this.members(ids), this.lastMessages(viewerId, ids), this.unreadByConversation(viewerId, ids)]);
    const directOthers = chats
      .filter((c) => c.conv.kind === 'direct')
      .map((c) => members.find((m) => m.conversationId === c.conv.id && m.userId !== viewerId)?.userId)
      .filter((x): x is string => !!x);
    const presence = await this.presences(viewerId, directOthers);
    return chats.map((c) => this.toSummary(viewerId, c, members.filter((m) => m.conversationId === c.conv.id), last.get(c.conv.id) ?? null, unread.get(c.conv.id) ?? 0, presence));
  }

  async summaryFor(viewerId: string, conversationId: string): Promise<ConversationSummary | null> {
    const m = await this.membership(conversationId, viewerId);
    if (!m || !isCurrent(m.me.status)) return null;
    const [s] = await this.summaries(viewerId, [m]);
    return s ?? null;
  }

  async detail(viewerId: string, conversationId: string): Promise<ConversationDetail> {
    const m = await this.requireMember(conversationId, viewerId);
    const [summary] = await this.summaries(viewerId, [m]);
    const members = (await this.members([conversationId])).filter((x) => isCurrent(x.status) || m.conv.kind === 'direct');
    const me = members.find((x) => x.userId === viewerId)!;
    const allMembers: ConversationMember[] = members.map((x) => ({ ...x.user, role: x.role, joinedAt: x.joinedAt.toISOString() }));
    const readUpTo = members
      .filter((x) => x.lastReadMessageId && x.lastReadAt && readReceiptVisible(x, me))
      .map((x) => ({ userId: x.userId, messageId: x.lastReadMessageId!, at: x.lastReadAt!.toISOString() }));
    return { ...summary!, allMembers, myRole: m.me.role, readUpTo, createdAt: m.conv.createdAt.toISOString() };
  }

  /** The newest message each member may see per chat (from when they joined, not from people they blocked). */
  private async lastMessages(viewerId: string, ids: readonly string[]): Promise<Map<string, LastMessageRow>> {
    const rows = await this.db
      .selectDistinctOn([messages.conversationId], {
        conversationId: messages.conversationId,
        id: messages.id,
        kind: messages.kind,
        body: messages.body,
        photoCount: sql<number>`cardinality(${messages.photoKeys})::int`,
        shareTitle: sql<string | null>`${messages.share}->>'title'`,
        senderId: messages.senderId,
        senderName: users.displayName,
        deletedAt: messages.deletedAt,
        createdAt: messages.createdAt,
      })
      .from(messages)
      .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, messages.conversationId), eq(conversationMembers.userId, viewerId)))
      .leftJoin(users, eq(users.id, messages.senderId))
      .where(
        and(
          inArray(messages.conversationId, [...ids]),
          gte(messages.createdAt, conversationMembers.joinedAt),
          sql`not exists (select 1 from ${blocks} b where b.blocker_id = ${viewerId} and b.blocked_id = ${messages.senderId})`,
        ),
      )
      .orderBy(messages.conversationId, desc(messages.createdAt), desc(messages.id));
    return new Map(rows.map((r) => [r.conversationId, r]));
  }

  private toSummary(
    viewerId: string,
    c: Membership,
    members: readonly MemberInfo[],
    last: LastMessageRow | null,
    unread: number,
    presence: Map<string, ChatPresence | null>,
  ): ConversationSummary {
    const direct = c.conv.kind === 'direct';
    const current = members.filter((m) => isCurrent(m.status));
    // In a direct chat the other person stays "the other person" even after declining.
    const otherRow = direct ? members.find((m) => m.userId !== viewerId) : undefined;
    const others = current.filter((m) => m.userId !== viewerId);
    const status = c.me.status === 'request' || c.me.status === 'pending' ? c.me.status : 'active';
    return {
      id: c.conv.id,
      kind: c.conv.kind,
      title: direct ? (otherRow?.user.displayName ?? 'FitCraft member') : (c.conv.title ?? 'Group'),
      avatarUrl: direct ? (otherRow?.user.avatarUrl ?? null) : mediaUrl(c.conv.photoKey),
      other: otherRow?.user ?? null,
      members: others.slice(0, 4).map((m) => m.user),
      memberCount: direct ? 2 : current.length,
      lastMessage: last
        ? {
            id: last.id,
            kind: last.kind,
            preview: messagePreview({ kind: last.kind, body: last.body, photoCount: last.photoCount, shareTitle: last.shareTitle, deleted: last.deletedAt != null }),
            senderName: last.senderName ?? null,
            mine: last.senderId === viewerId,
            createdAt: last.createdAt.toISOString(),
          }
        : null,
      unread,
      pinned: c.me.pinnedAt != null,
      muted: c.me.muted,
      status,
      presence: direct && otherRow ? (presence.get(otherRow.userId) ?? null) : null,
      lastActivityAt: (c.conv.lastMessageAt ?? c.conv.createdAt).toISOString(),
    };
  }
}
