import { HttpStatus, Injectable } from '@nestjs/common';
import type { FollowEntry, FollowRequest, Page, SuggestedPerson } from '@fitcraft/shared';
import { and, desc, eq, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { beforeCursor, decodeCursor, toPage } from '../../common/cursor';
import { AppError, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { VisibilityService, followStatusOf, followsViewer, notBlocked } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, clubs, enrolments, experts, follows, notifications, posts, users } from '../../db/schema';

type SuggestReason = SuggestedPerson['reason'];

/** A member who can appear in people lists at all. */
const listable = (viewerId: string): SQL => and(isNull(users.deletedAt), isNull(users.suspendedAt), notBlocked(viewerId, users.id))!;

/**
 * The follow graph as members see it: follower lists, requests to private
 * accounts, and people to follow. Lists only ever show accepted follows.
 */
@Injectable()
export class PeopleService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly visibility: VisibilityService,
  ) {}

  followers(viewerId: string, userId: string, cursorRaw: string | undefined, limit: number): Promise<Page<FollowEntry>> {
    return this.followList(viewerId, userId, 'followers', cursorRaw, limit);
  }

  following(viewerId: string, userId: string, cursorRaw: string | undefined, limit: number): Promise<Page<FollowEntry>> {
    return this.followList(viewerId, userId, 'following', cursorRaw, limit);
  }

  /** People waiting for me to accept them, newest first. */
  async followRequests(viewerId: string, cursorRaw: string | undefined, limit: number): Promise<Page<FollowRequest>> {
    const cursor = decodeCursor(cursorRaw);
    const rows = await this.db
      .select({ ...userSummaryColumns, createdAt: follows.createdAt })
      .from(follows)
      .innerJoin(users, eq(users.id, follows.followerId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(
        and(
          eq(follows.followeeId, viewerId),
          eq(follows.status, 'pending'),
          listable(viewerId),
          beforeCursor(follows.createdAt, users.id, cursor),
        ),
      )
      .orderBy(desc(follows.createdAt), desc(users.id))
      .limit(limit + 1);
    return toPage(rows, limit, (r) => ({ ...toUserSummary(r), requestedAt: r.createdAt.toISOString() }));
  }

  async acceptRequest(viewerId: string, requesterId: string) {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(follows)
        .set({ status: 'accepted' })
        .where(and(eq(follows.followerId, requesterId), eq(follows.followeeId, viewerId), eq(follows.status, 'pending')))
        .returning({ followerId: follows.followerId });
      if (!row) throw notFound('Follow request');
      // The request is handled: it stays in my notifications as read, and the requester hears back.
      await tx
        .update(notifications)
        .set({ readAt: sql`coalesce(${notifications.readAt}, now())` })
        .where(and(eq(notifications.userId, viewerId), eq(notifications.actorId, requesterId), eq(notifications.kind, 'follow_request')));
      await tx.insert(notifications).values({ userId: requesterId, actorId: viewerId, kind: 'follow_accepted' });
    });
  }

  /** Declining is silent: the requester is not notified and may ask again later. */
  async declineRequest(viewerId: string, requesterId: string) {
    await this.db.transaction(async (tx) => {
      await tx
        .delete(follows)
        .where(and(eq(follows.followerId, requesterId), eq(follows.followeeId, viewerId), eq(follows.status, 'pending')));
      await tx
        .delete(notifications)
        .where(and(eq(notifications.userId, viewerId), eq(notifications.actorId, requesterId), eq(notifications.kind, 'follow_request')));
    });
  }

  /** Removing a follower is silent too; they can follow (or request) again. */
  async removeFollower(viewerId: string, followerId: string) {
    await this.db
      .delete(follows)
      .where(and(eq(follows.followerId, followerId), eq(follows.followeeId, viewerId), eq(follows.status, 'accepted')));
  }

  /**
   * People to follow, strongest reason first: shared active clubs, followed by
   * people I follow, verified experts, then recently active public members.
   * Never includes me, anyone I already follow or asked to follow, blocks either
   * way, suspended, deleted or not-yet-onboarded accounts.
   */
  async suggested(viewerId: string, limit: number): Promise<SuggestedPerson[]> {
    const eligible = and(
      ne(users.id, viewerId),
      isNotNull(users.onboardedAt),
      listable(viewerId),
      sql`not exists (select 1 from ${follows} f where f.follower_id = ${viewerId} and f.followee_id = ${users.id})`,
    )!;
    const picked = new Map<string, SuggestedPerson>();
    const add = (rows: (Parameters<typeof toUserSummary>[0] & { text: string })[], reason: SuggestReason) => {
      for (const r of rows) {
        if (picked.size >= limit) return;
        if (!picked.has(r.id)) picked.set(r.id, { ...toUserSummary(r), reason, reasonText: r.text, followStatus: 'none' });
      }
    };

    // 1. Members of my active clubs: most clubs in common, then newest joiners.
    const mine = alias(enrolments, 'my_enrolment');
    const clubRows = await this.db
      .select({
        ...userSummaryColumns,
        text: sql<string>`'In ' || min(${clubs.name})`,
      })
      .from(enrolments)
      .innerJoin(mine, and(eq(mine.clubId, enrolments.clubId), eq(mine.userId, viewerId), eq(mine.state, 'active')))
      .innerJoin(clubs, eq(clubs.id, enrolments.clubId))
      .innerJoin(users, eq(users.id, enrolments.userId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(and(eq(enrolments.state, 'active'), eligible))
      .groupBy(users.id, experts.userId)
      .orderBy(desc(sql`count(*)`), desc(sql`max(${enrolments.createdAt})`))
      .limit(limit);
    add(clubRows, 'club');

    // 2. Followed by people I follow: most of them first.
    if (picked.size < limit) {
      const mineF = alias(follows, 'my_follow');
      const via = alias(users, 'via_user');
      const rows = await this.db
        .select({
          ...userSummaryColumns,
          n: sql<number>`count(*)::int`,
          via: sql<string>`(array_agg(${via.displayName} order by ${follows.createdAt} desc))[1]`,
        })
        .from(follows)
        .innerJoin(mineF, and(eq(mineF.followeeId, follows.followerId), eq(mineF.followerId, viewerId), eq(mineF.status, 'accepted')))
        .innerJoin(via, and(eq(via.id, follows.followerId), isNull(via.deletedAt), isNull(via.suspendedAt)))
        .innerJoin(users, eq(users.id, follows.followeeId))
        .leftJoin(experts, eq(experts.userId, users.id))
        .where(and(eq(follows.status, 'accepted'), notBlocked(viewerId, via.id), eligible))
        .groupBy(users.id, experts.userId)
        .orderBy(desc(sql`count(*)`), desc(sql`max(${follows.createdAt})`))
        .limit(limit);
      add(
        rows.map((r) => ({
          ...r,
          text: r.n > 1 ? `Followed by ${r.via} and ${r.n - 1} other${r.n > 2 ? 's' : ''}` : `Followed by ${r.via}`,
        })),
        'followed_by',
      );
    }

    // 3. Verified experts.
    if (picked.size < limit) {
      const rows = await this.db
        .select({ ...userSummaryColumns, text: sql<string>`'Verified expert'` })
        .from(experts)
        .innerJoin(users, eq(users.id, experts.userId))
        .where(and(isNotNull(experts.verifiedAt), eligible))
        .orderBy(desc(experts.verifiedAt))
        .limit(limit);
      add(rows, 'expert');
    }

    // 4. Public members who joined or moved recently.
    if (picked.size < limit) {
      const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
      const lastSeen = sql`greatest(
        ${users.onboardedAt},
        (select max(a.created_at) from ${activities} a where a.owner_id = ${users.id} and a.deleted_at is null),
        (select max(p.created_at) from ${posts} p where p.author_id = ${users.id} and p.deleted_at is null)
      )`;
      const rows = await this.db
        .select({
          ...userSummaryColumns,
          text: sql<string>`case when ${users.onboardedAt} >= ${since}::timestamptz then 'New to FitCraft' else 'Active recently' end`,
        })
        .from(users)
        .leftJoin(experts, eq(experts.userId, users.id))
        .where(and(eq(users.isPrivate, false), eligible, sql`${lastSeen} >= ${since}::timestamptz`))
        .orderBy(desc(lastSeen))
        .limit(limit);
      add(rows, 'active');
    }

    return [...picked.values()];
  }

  // ---------------------------------------------------------------- internals

  private async followList(
    viewerId: string,
    userId: string,
    direction: 'followers' | 'following',
    cursorRaw: string | undefined,
    limit: number,
  ): Promise<Page<FollowEntry>> {
    const [target] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)));
    if (!target) throw notFound('Member');
    const rel = await this.visibility.relationship(viewerId, userId);
    if (rel.blocked) throw notFound('Member');
    if (!rel.self && rel.ownerPrivate && !rel.following) {
      throw new AppError(HttpStatus.FORBIDDEN, 'private_profile', 'This account is private. Follow them to see who they follow.');
    }

    const cursor = decodeCursor(cursorRaw);
    // followers: rows where they are the followee, listing the follower; following: the reverse.
    const [anchor, listed] =
      direction === 'followers' ? [follows.followeeId, follows.followerId] : [follows.followerId, follows.followeeId];
    const rows = await this.db
      .select({
        ...userSummaryColumns,
        bio: users.bio,
        createdAt: follows.createdAt,
        followStatus: followStatusOf(viewerId, users.id),
        followsYou: followsViewer(viewerId, users.id),
      })
      .from(follows)
      .innerJoin(users, eq(users.id, listed))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(and(eq(anchor, userId), eq(follows.status, 'accepted'), listable(viewerId), beforeCursor(follows.createdAt, users.id, cursor)))
      .orderBy(desc(follows.createdAt), desc(users.id))
      .limit(limit + 1);
    return toPage(rows, limit, (r) => ({
      ...toUserSummary(r),
      bio: r.bio,
      followStatus: r.id === viewerId ? null : r.followStatus,
      followsYou: r.followsYou,
    }));
  }
}
