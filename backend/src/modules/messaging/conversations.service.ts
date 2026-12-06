import { HttpStatus, Injectable } from '@nestjs/common';
import {
  GROUP_MAX_MEMBERS,
  PINNED_CONVERSATIONS_MAX,
  type ConversationDetail,
  type ConversationPatch,
  type ConversationSummary,
  type CreateConversationInput,
  type InboxQuery,
  type MovingNow,
  type Page,
  type UnreadCounts,
} from '@fitcraft/shared';
import { and, count, desc, eq, gte, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { decodeCursor, encodeCursor } from '../../common/cursor';
import { AppError, badRequest, forbidden, notFound } from '../../common/errors';
import { assertOwnMediaKey } from '../../common/media';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, blocks, conversationMembers, conversations, experts, follows, liveStatus, messages, users } from '../../db/schema';
import { normalizePrivacy, sectionVisible } from '../users/privacy';
import { ChatEvents } from './chat-events.service';
import { MessagingStore, type Membership } from './messaging.store';
import {
  canPin,
  CONVERSATIONS_PER_DAY,
  directKey,
  isAdmin,
  isCurrent,
  isManagedKind,
  LIVE_FRESH_MS,
  nextOwner,
  rankMovingNow,
  startStatuses,
  type MemberRole,
} from './rules';
import { systemLine } from './views';

const cm = conversationMembers;

export const blockedError = () => new AppError(HttpStatus.FORBIDDEN, 'blocked', "You can't message this person");
export const rateLimited = (message: string) => new AppError(HttpStatus.TOO_MANY_REQUESTS, 'rate_limited', message);
/** A Circle's (pact's, club's) chat: its people follow the Circle, not the chat. */
export const managedChat = (message: string) => new AppError(HttpStatus.FORBIDDEN, 'managed_chat', message);

/**
 * The Share tab's chats: the inbox, "Moving now", starting chats (direct and
 * group), each member's own view (pin, mute, archive), requests, and group
 * membership. Messages live in MessagesService.
 */
@Injectable()
export class ConversationsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly store: MessagingStore,
    private readonly events: ChatEvents,
  ) {}

  // ---------------------------------------------------------------- reading

  /**
   * Pinned chats first (all of them, on the first page), then by last
   * activity. Direct chats show once they have a message. Archived chats only
   * under `archived`; requests only under `requests`.
   */
  async inbox(userId: string, q: InboxQuery): Promise<Page<ConversationSummary>> {
    const cursor = decodeCursor(q.cursor);
    const scope: (SQL | undefined)[] = [eq(cm.userId, userId), or(ne(conversations.kind, 'direct'), isNotNull(conversations.lastMessageAt))];
    if (q.filter === 'requests') scope.push(eq(cm.status, 'request'));
    else {
      scope.push(inArray(cm.status, ['active', 'pending']));
      scope.push(q.filter === 'archived' ? isNotNull(cm.archivedAt) : isNull(cm.archivedAt));
      if (q.filter === 'people') scope.push(eq(conversations.kind, 'direct'));
      if (q.filter === 'groups') scope.push(ne(conversations.kind, 'direct'));
    }
    const pinFirst = q.filter === 'all' || q.filter === 'people' || q.filter === 'groups';
    const sortAt = sql`coalesce(${conversations.lastMessageAt}, ${conversations.createdAt})`;

    const pinned = pinFirst && !cursor
      ? await this.db.select({ conv: conversations, me: cm }).from(cm).innerJoin(conversations, eq(conversations.id, cm.conversationId)).where(and(...scope, isNotNull(cm.pinnedAt))).orderBy(desc(cm.pinnedAt))
      : [];
    const rest = await this.db
      .select({ conv: conversations, me: cm })
      .from(cm)
      .innerJoin(conversations, eq(conversations.id, cm.conversationId))
      .where(
        and(
          ...scope,
          pinFirst ? isNull(cm.pinnedAt) : undefined,
          cursor ? sql`(${sortAt}, ${conversations.id}) < (${cursor.at.toISOString()}::timestamptz, ${cursor.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(sortAt), desc(conversations.id))
      .limit(q.limit + 1);

    const hasMore = rest.length > q.limit;
    const page = rest.slice(0, q.limit);
    const last = page.at(-1);
    return {
      items: await this.store.summaries(userId, [...pinned, ...page]),
      nextCursor: hasMore && last ? encodeCursor({ at: last.conv.lastMessageAt ?? last.conv.createdAt, id: last.conv.id }) : null,
    };
  }

  unread(userId: string): Promise<UnreadCounts> {
    return this.store.unreadCounts(userId);
  }

  detail(userId: string, id: string): Promise<ConversationDetail> {
    return this.store.detail(userId, id);
  }

  /**
   * People you follow who are moving: live first (they share live sessions
   * and updated in the last 10 minutes), then those with a session today in
   * their own time zone. Only people whose Orbit you may see; no blocks; 20 at most.
   */
  async moving(userId: string): Promise<MovingNow[]> {
    const fresh = new Date(Date.now() - LIVE_FRESH_MS);
    const today = sql`(now() at time zone ${users.timeZone})::date`;
    const visibleToday = sql`${activities.ownerId} = ${users.id} and ${activities.deletedAt} is null and ${activities.localDate} = ${today} and ${activities.visibility} in ('everyone', 'followers')`;
    const isLive = sql<boolean>`(${users.shareLive} and ${liveStatus.updatedAt} > ${fresh.toISOString()}::timestamptz)`;
    const rows = await this.db
      .select({
        user: userSummaryColumns,
        shareLive: users.shareLive,
        profilePrivacy: users.profilePrivacy,
        live: liveStatus,
        lastMovedMs: sql<number | null>`(select (extract(epoch from max(${activities.startedAt})) * 1000)::float8 from ${activities} where ${visibleToday})`,
      })
      .from(follows)
      .innerJoin(users, eq(users.id, follows.followeeId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .leftJoin(liveStatus, eq(liveStatus.userId, users.id))
      .where(
        and(
          eq(follows.followerId, userId),
          eq(follows.status, 'accepted'),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          sql`not exists (select 1 from ${blocks} b where (b.blocker_id = ${userId} and b.blocked_id = ${users.id}) or (b.blocker_id = ${users.id} and b.blocked_id = ${userId}))`,
          // An accepted follower sees an Orbit unless it is `only_me` (sectionVisible); checked again below.
          sql`coalesce(${users.profilePrivacy}->>'orbit', 'everyone') <> 'only_me'`,
          sql`(${isLive} or exists (select 1 from ${activities} where ${visibleToday}))`,
        ),
      )
      .orderBy(desc(isLive))
      .limit(200);

    const ranked = rankMovingNow(
      rows
        // Following is accepted here, so a private account has approved you.
        .filter((r) => sectionVisible(normalizePrivacy(r.profilePrivacy).orbit, { self: false, following: true }))
        .map((r) => ({
          user: toUserSummary(r.user),
          shareLive: r.shareLive,
          live: r.live,
          lastMovedAt: r.lastMovedMs != null ? new Date(Number(r.lastMovedMs)) : null,
        })),
      new Date(),
    );
    const chats = await this.directChats(userId, ranked.map((r) => r.user.id));
    return ranked.map((r) => ({ user: r.user, conversationId: chats.get(r.user.id) ?? null, presence: r.presence }));
  }

  // ---------------------------------------------------------------- starting chats

  async create(userId: string, input: CreateConversationInput): Promise<{ detail: ConversationDetail; created: boolean }> {
    return input.kind === 'direct' ? this.createDirect(userId, input.userId) : this.createGroup(userId, input.title, input.memberIds);
  }

  /**
   * Find-or-create. Blocks either way are 403 `blocked`. Outside the other
   * person's audience the chat is a request for them (`request`) and
   * `pending` for you. Opening a chat that is a request for you accepts it.
   */
  private async createDirect(userId: string, otherId: string) {
    if (otherId === userId) throw badRequest('self_chat', "You can't start a chat with yourself");
    if (!(await this.store.activePeople([otherId])).size) throw notFound('Member');
    if (await this.store.blockedEitherWay(userId, otherId)) throw blockedError();

    const key = directKey(userId, otherId);
    const existing = await this.findDirect(key);
    if (existing) {
      await this.reopenDirect(existing, userId, otherId);
      return { detail: await this.store.detail(userId, existing), created: false };
    }

    await this.assertConversationQuota(userId);
    const st = startStatuses(await this.store.reach(userId, otherId));
    const now = new Date();
    const id = await this.db.transaction(async (tx) => {
      const [c] = await tx
        .insert(conversations)
        .values({ kind: 'direct', createdBy: userId, directKey: key, createdAt: now })
        .onConflictDoNothing({ target: conversations.directKey, where: sql`${conversations.directKey} is not null` })
        .returning({ id: conversations.id });
      if (!c) return null; // the other person started it at the same moment
      await tx.insert(cm).values([
        { conversationId: c.id, userId, status: st.starter, joinedAt: now },
        { conversationId: c.id, userId: otherId, status: st.recipient, joinedAt: now },
      ]);
      return c.id;
    });
    if (!id) {
      const raced = await this.findDirect(key);
      if (!raced) throw new Error('Direct chat insert conflicted but no row found');
      await this.reopenDirect(raced, userId, otherId);
      return { detail: await this.store.detail(userId, raced), created: false };
    }
    // The other person sees the chat once there is a message in it.
    void this.events.conversation(id, [userId]);
    return { detail: await this.store.detail(userId, id), created: true };
  }

  /**
   * Opening an existing direct chat: if it waits in your Requests (or you
   * declined it earlier), opening it yourself accepts it; if you started it and
   * the other person's audience now lets you in, it becomes a normal chat.
   */
  private async reopenDirect(conversationId: string, userId: string, otherId: string) {
    const rows = await this.db.select({ userId: cm.userId, status: cm.status }).from(cm).where(eq(cm.conversationId, conversationId));
    const mine = rows.find((r) => r.userId === userId)?.status;
    const theirs = rows.find((r) => r.userId === otherId)?.status;
    const accept = mine === 'request' || mine === 'declined';
    const upgrade = mine === 'pending' && theirs === 'request' && (await this.store.reach(userId, otherId));
    if (!accept && !upgrade) return;
    await this.db.update(cm).set({ status: 'active' }).where(and(eq(cm.conversationId, conversationId), inArray(cm.status, ['request', 'pending', 'declined'])));
    void this.events.conversation(conversationId);
  }

  /** You are the owner; each person is added under the same audience rule against you (`request` when outside it). */
  private async createGroup(userId: string, title: string, memberIds: readonly string[]) {
    const ids = [...new Set(memberIds)].filter((id) => id !== userId);
    if (!ids.length) throw badRequest('no_members', 'Add at least one person');
    if (ids.length + 1 > GROUP_MAX_MEMBERS) throw groupFull();
    const people = await this.store.activePeople(ids);
    if (people.size !== ids.length) throw notFound('Member');
    if (await this.store.anyBlockWith(userId, ids)) throw blockedError();
    await this.assertConversationQuota(userId);
    const reach = await this.store.reachMany(userId, ids);
    const actor = await this.actorName(userId);

    const now = new Date();
    const id = await this.db.transaction(async (tx) => {
      const [c] = await tx
        .insert(conversations)
        .values({ kind: 'group', title, createdBy: userId, createdAt: now, lastMessageAt: now })
        .returning({ id: conversations.id });
      await tx.insert(cm).values([
        { conversationId: c!.id, userId, role: 'owner', status: 'active', joinedAt: now },
        ...ids.map((uid) => ({ conversationId: c!.id, userId: uid, status: startStatuses(reach.get(uid) ?? false).recipient, joinedAt: now })),
      ]);
      await tx.insert(messages).values({ conversationId: c!.id, kind: 'system', body: systemLine.created(actor, title), createdAt: now });
      return c!.id;
    });
    void this.events.conversation(id);
    return { detail: await this.store.detail(userId, id), created: true };
  }

  // ---------------------------------------------------------------- your view of a chat

  /**
   * Pin (at most 3), mute and archive are yours alone. Title and photo are for
   * group owners and admins and add a system line.
   */
  async patch(userId: string, id: string, p: ConversationPatch): Promise<ConversationDetail> {
    const m = await this.store.requireMember(id, userId);
    const groupChange = p.title !== undefined || p.photoKey !== undefined;
    if (groupChange) {
      if (m.conv.kind === 'direct') throw badRequest('not_a_group', 'Only groups have a name and photo');
      if (isManagedKind(m.conv.kind)) throw managedChat('This chat keeps the name of its Circle');
      if (!isAdmin(m.me.role) || m.me.status !== 'active') throw forbidden('Only group owners and admins can change this');
      if (p.photoKey != null) assertOwnMediaKey(userId, p.photoKey, 'chat');
    }
    const archiving = p.archived === true;
    const pinning = p.pinned === true && !archiving && !m.me.pinnedAt;
    if (pinning && m.me.status === 'request') throw badRequest('not_accepted', 'Accept this chat first');

    const set: Partial<typeof cm.$inferInsert> = {};
    if (p.muted !== undefined) set.muted = p.muted;
    if (p.archived !== undefined) set.archivedAt = p.archived ? (m.me.archivedAt ?? new Date()) : null;
    // An archived chat is not pinned.
    if (archiving || p.pinned === false) set.pinnedAt = null;
    if (pinning) set.pinnedAt = new Date();

    const now = new Date();
    const actor = groupChange ? await this.actorName(userId) : '';
    const lines: string[] = [];
    if (p.title !== undefined && p.title !== m.conv.title) lines.push(systemLine.renamed(actor, p.title));
    if (p.photoKey !== undefined && p.photoKey !== m.conv.photoKey) lines.push(p.photoKey ? systemLine.photoChanged(actor) : systemLine.photoRemoved(actor));

    const systemIds = await this.db.transaction(async (tx) => {
      if (pinning) {
        // Serialise this member's pins so two quick taps cannot pass the limit together.
        await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
        const [pinned] = await tx
          .select({ n: count() })
          .from(cm)
          .where(and(eq(cm.userId, userId), isNotNull(cm.pinnedAt), isNull(cm.archivedAt), inArray(cm.status, ['active', 'pending']), ne(cm.conversationId, id)));
        if (!canPin(pinned?.n ?? 0, false)) throw badRequest('too_many_pinned', `You can pin up to ${PINNED_CONVERSATIONS_MAX} chats`);
      }
      if (Object.keys(set).length) await tx.update(cm).set(set).where(and(eq(cm.conversationId, id), eq(cm.userId, userId)));
      if (!lines.length) return [];
      await tx
        .update(conversations)
        .set({
          ...(p.title !== undefined ? { title: p.title } : {}),
          ...(p.photoKey !== undefined ? { photoKey: p.photoKey } : {}),
          lastMessageAt: now,
        })
        .where(eq(conversations.id, id));
      return this.insertSystem(tx, id, lines, now);
    });

    if (systemIds.length) {
      for (const mid of systemIds) void this.events.message(id, mid, { created: true, actorId: null, inbox: true, unread: false });
    } else {
      void this.events.conversation(id, [userId]);
    }
    return this.store.detail(userId, id);
  }

  /** Accept a request: you become active, and in a direct chat so does the person who started it. */
  async accept(userId: string, id: string): Promise<ConversationDetail> {
    const m = await this.store.requireMember(id, userId);
    if (m.me.status === 'active') return this.store.detail(userId, id);
    if (m.me.status !== 'request') throw badRequest('not_a_request', 'This chat is not waiting for you to accept it');
    await this.db.transaction(async (tx) => {
      await tx.update(cm).set({ status: 'active' }).where(and(eq(cm.conversationId, id), eq(cm.userId, userId), eq(cm.status, 'request')));
      if (m.conv.kind === 'direct') {
        await tx.update(cm).set({ status: 'active' }).where(and(eq(cm.conversationId, id), ne(cm.userId, userId), eq(cm.status, 'pending')));
      }
    });
    void this.events.conversation(id);
    return this.store.detail(userId, id);
  }

  /**
   * Decline a request (DELETE /conversations/:id). You stop seeing it; the
   * person who started it is not told and stays pending, with no more sends.
   */
  async decline(userId: string, id: string): Promise<void> {
    const m = await this.store.requireMember(id, userId);
    if (m.me.status !== 'request') throw badRequest('not_a_request', 'Only requests can be declined. Archive the chat instead.');
    await this.db.update(cm).set({ status: 'declined', pinnedAt: null }).where(and(eq(cm.conversationId, id), eq(cm.userId, userId)));
    void this.events.removed(userId, id);
  }

  // ---------------------------------------------------------------- group members

  /** Owners and admins add people; each lands as `request` when the adder is outside their audience. */
  async addMembers(userId: string, id: string, userIds: readonly string[]): Promise<ConversationDetail> {
    const m = await this.requireGroupAdmin(userId, id, 'Only group owners and admins can add people');
    if (isManagedKind(m.conv.kind)) throw managedChat('People join this chat through its Circle');
    const existing = await this.store.members([id]);
    const ids = [...new Set(userIds)].filter((uid) => uid !== userId && !existing.some((e) => e.userId === uid && isCurrent(e.status)));
    if (!ids.length) return this.store.detail(userId, id);
    if (existing.filter((e) => isCurrent(e.status)).length + ids.length > GROUP_MAX_MEMBERS) throw groupFull();
    const people = await this.store.activePeople(ids);
    if (people.size !== ids.length) throw notFound('Member');
    if (await this.store.anyBlockWith(userId, ids)) throw blockedError();
    const reach = await this.store.reachMany(userId, ids);
    const actor = await this.actorName(userId);

    const now = new Date();
    const [systemId] = await this.db.transaction(async (tx) => {
      // Lock the chat so two admins adding at once cannot pass the size limit together.
      await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, m.conv.id)).for('update');
      const [current] = await tx.select({ n: count() }).from(cm).where(and(eq(cm.conversationId, id), inArray(cm.status, ['active', 'request', 'pending'])));
      if ((current?.n ?? 0) + ids.length > GROUP_MAX_MEMBERS) throw groupFull();
      await tx
        .insert(cm)
        .values(ids.map((uid) => ({ conversationId: id, userId: uid, status: startStatuses(reach.get(uid) ?? false).recipient, joinedAt: now })))
        // Someone who left or declined comes back fresh.
        .onConflictDoUpdate({
          target: [cm.conversationId, cm.userId],
          set: {
            role: 'member',
            status: sql`excluded.status`,
            joinedAt: now,
            lastReadMessageId: null,
            lastReadAt: null,
            pinnedAt: null,
            muted: false,
            archivedAt: null,
            requestNotifiedAt: null,
          },
        });
      await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, id));
      return this.insertSystem(tx, id, [systemLine.added(actor, ids.map((uid) => people.get(uid)!.displayName))], now);
    });
    void this.events.message(id, systemId!, { created: true, actorId: null, inbox: true, unread: false });
    return this.store.detail(userId, id);
  }

  /** The owner makes someone an admin, or takes it back. */
  async setRole(userId: string, id: string, targetId: string, role: Exclude<MemberRole, 'owner'>): Promise<ConversationDetail> {
    const m = await this.requireGroupAdmin(userId, id, 'Only the group owner can change admins');
    if (isManagedKind(m.conv.kind)) throw managedChat("This chat's roles follow its Circle");
    if (m.me.role !== 'owner') throw forbidden('Only the group owner can change admins');
    if (targetId === userId) throw badRequest('own_role', "You can't change your own role");
    const target = (await this.store.members([id])).find((x) => x.userId === targetId && isCurrent(x.status));
    if (!target) throw notFound('Member');
    if (target.role === role) return this.store.detail(userId, id);
    const actor = await this.actorName(userId);
    const now = new Date();
    const [systemId] = await this.db.transaction(async (tx) => {
      await tx.update(cm).set({ role }).where(and(eq(cm.conversationId, id), eq(cm.userId, targetId)));
      await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, id));
      const line = role === 'admin' ? systemLine.madeAdmin(actor, target.user.displayName) : systemLine.removedAdmin(actor, target.user.displayName);
      return this.insertSystem(tx, id, [line], now);
    });
    void this.events.message(id, systemId!, { created: true, actorId: null, inbox: true, unread: false });
    return this.store.detail(userId, id);
  }

  /**
   * Leave (`me`) or remove someone (owners and admins; only the owner removes
   * an admin; nobody removes the owner). An owner who leaves hands the group
   * to the longest-standing admin, else the longest-standing member.
   */
  async removeMember(userId: string, id: string, target: string): Promise<void> {
    const m = await this.store.requireMember(id, userId);
    if (m.conv.kind === 'direct') throw badRequest('not_a_group', "Direct chats can't be left. Archive it instead.");
    if (isManagedKind(m.conv.kind)) {
      throw managedChat(target === 'me' ? 'Leave the Circle to leave its chat. You can mute or archive it.' : 'People leave this chat through its Circle');
    }
    const targetId = target === 'me' ? userId : target;
    const members = await this.store.members([id]);
    const t = members.find((x) => x.userId === targetId && isCurrent(x.status));
    if (!t) throw notFound('Member');
    const leaving = targetId === userId;
    if (leaving && t.status === 'request') {
      // Leaving a group you never accepted is a quiet decline: no "left" line.
      await this.db.update(cm).set({ status: 'declined', pinnedAt: null }).where(and(eq(cm.conversationId, id), eq(cm.userId, userId)));
      void this.events.removed(userId, id);
      return;
    }
    if (!leaving) {
      if (!isAdmin(m.me.role) || m.me.status !== 'active') throw forbidden('Only group owners and admins can remove people');
      if (t.role === 'owner') throw forbidden("The group owner can't be removed");
      if (t.role === 'admin' && m.me.role !== 'owner') throw forbidden('Only the group owner can remove an admin');
    }
    const heir = leaving && t.role === 'owner' ? nextOwner(members, userId) : null;
    const heirName = heir ? members.find((x) => x.userId === heir)!.user.displayName : null;
    const actor = leaving ? t.user.displayName : await this.actorName(userId);
    const lines = [leaving ? systemLine.left(t.user.displayName) : systemLine.removed(actor, t.user.displayName)];
    if (heirName) lines.push(systemLine.newOwner(heirName));

    const now = new Date();
    const systemIds = await this.db.transaction(async (tx) => {
      await tx.update(cm).set({ status: 'left', role: 'member', pinnedAt: null }).where(and(eq(cm.conversationId, id), eq(cm.userId, targetId)));
      if (heir) await tx.update(cm).set({ role: 'owner' }).where(and(eq(cm.conversationId, id), eq(cm.userId, heir)));
      await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, id));
      return this.insertSystem(tx, id, lines, now);
    });
    void this.events.removed(targetId, id);
    for (const mid of systemIds) void this.events.message(id, mid, { created: true, actorId: null, inbox: true, unread: false });
  }

  // ---------------------------------------------------------------- internals

  private async requireGroupAdmin(userId: string, id: string, message: string): Promise<Membership> {
    const m = await this.store.requireMember(id, userId);
    if (m.conv.kind === 'direct') throw badRequest('not_a_group', 'This is not a group');
    if (!isAdmin(m.me.role) || m.me.status !== 'active') throw forbidden(message);
    return m;
  }

  private async findDirect(key: string): Promise<string | null> {
    const [row] = await this.db.select({ id: conversations.id }).from(conversations).where(eq(conversations.directKey, key));
    return row?.id ?? null;
  }

  /** Your direct chats with these people, by their id. */
  private async directChats(userId: string, otherIds: readonly string[]): Promise<Map<string, string>> {
    if (!otherIds.length) return new Map();
    const keys = new Map(otherIds.map((o) => [directKey(userId, o), o]));
    const rows = await this.db
      .select({ id: conversations.id, key: conversations.directKey })
      .from(conversations)
      .innerJoin(cm, and(eq(cm.conversationId, conversations.id), eq(cm.userId, userId)))
      .where(and(inArray(conversations.directKey, [...keys.keys()]), inArray(cm.status, ['active', 'request', 'pending'])));
    return new Map(rows.map((r) => [keys.get(r.key!)!, r.id]));
  }

  private async assertConversationQuota(userId: string) {
    const [row] = await this.db
      .select({ n: count() })
      .from(conversations)
      .where(and(eq(conversations.createdBy, userId), gte(conversations.createdAt, new Date(Date.now() - 86_400_000))));
    if ((row?.n ?? 0) >= CONVERSATIONS_PER_DAY) throw rateLimited('You have started a lot of chats today. Try again tomorrow.');
  }

  private async actorName(userId: string): Promise<string> {
    const [u] = await this.db.select({ name: users.displayName }).from(users).where(eq(users.id, userId));
    return u?.name ?? 'Someone';
  }

  /** System lines, one millisecond apart so they keep their order. */
  private async insertSystem(tx: Parameters<Parameters<Database['transaction']>[0]>[0], conversationId: string, lines: readonly string[], at: Date): Promise<string[]> {
    if (!lines.length) return [];
    const rows = await tx
      .insert(messages)
      .values(lines.map((body, i) => ({ conversationId, kind: 'system' as const, body, createdAt: new Date(at.getTime() + i) })))
      .returning({ id: messages.id });
    return rows.map((r) => r.id);
  }
}

const groupFull = () => badRequest('group_full', `Groups can have up to ${GROUP_MAX_MEMBERS} people`);
