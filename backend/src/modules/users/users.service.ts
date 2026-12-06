import { Injectable } from '@nestjs/common';
import type { PublicProfile, UserSummary, Visibility } from '@fitcraft/shared';
import { and, count, desc, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { badRequest, notFound } from '../../common/errors';
import { mediaUrl, toUserSummary, userSummaryColumns } from '../../common/views';
import { VisibilityService, decide, notBlocked } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, blocks, experts, follows, notifications, users } from '../../db/schema';
import { PostsService } from '../social/posts.service';
import { MomentsService } from './moments.service';

@Injectable()
export class UsersService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly visibility: VisibilityService,
    private readonly posts: PostsService,
    private readonly moments: MomentsService,
  ) {}

  async profile(viewerId: string, handle: string): Promise<PublicProfile> {
    const [row] = await this.db
      .select({ ...userSummaryColumns, bio: users.bio, coverKey: users.coverKey, isPrivate: users.isPrivate, momentPostIds: users.momentPostIds })
      .from(users)
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(and(sql`lower(${users.handle}) = lower(${handle})`, isNull(users.deletedAt)));
    if (!row) throw notFound('Profile');

    const rel = await this.visibility.relationship(viewerId, row.id);
    if (rel.blocked) throw notFound('Profile');

    const [[followers], [following], [pending], [followsYou], mutuals, postCount, moments] = await Promise.all([
      this.db.select({ n: count() }).from(follows).where(and(eq(follows.followeeId, row.id), eq(follows.status, 'accepted'))),
      this.db.select({ n: count() }).from(follows).where(and(eq(follows.followerId, row.id), eq(follows.status, 'accepted'))),
      this.db
        .select({ n: count() })
        .from(follows)
        .where(and(eq(follows.followerId, viewerId), eq(follows.followeeId, row.id), eq(follows.status, 'pending'))),
      rel.self
        ? [undefined]
        : this.db
            .select({ n: count() })
            .from(follows)
            .where(and(eq(follows.followerId, row.id), eq(follows.followeeId, viewerId), eq(follows.status, 'accepted'))),
      rel.self ? [] : this.mutuals(viewerId, row.id),
      this.posts.countByAuthor(viewerId, row.id),
      // Only posts this viewer may see, under the same rules as the post lists.
      this.moments.forProfile(viewerId, row.id, row.momentPostIds ?? []),
    ]);

    const canViewActivity = decide(rel, 'everyone');
    let stats: PublicProfile['stats'] = null;
    if (canViewActivity) {
      const since = new Date(Date.now() - 28 * 86_400_000);
      // Only activities this viewer may see count toward the visible stats.
      const allowed: Visibility[] = rel.self
        ? ['everyone', 'followers', 'only_me']
        : rel.following
          ? ['everyone', 'followers']
          : ['everyone'];
      const [s] = await this.db
        .select({
          n: count(),
          moving: sql<number>`coalesce(sum(${activities.movingSeconds}), 0)::int`,
          dist: sql<number>`coalesce(sum(${activities.distanceM}), 0)::float`,
        })
        .from(activities)
        .where(
          and(
            eq(activities.ownerId, row.id),
            isNull(activities.deletedAt),
            gte(activities.startedAt, since),
            inArray(activities.visibility, allowed),
          ),
        );
      stats = {
        activitiesLast4Weeks: s?.n ?? 0,
        movingMinutesLast4Weeks: Math.round((s?.moving ?? 0) / 60),
        distanceKmLast4Weeks: Math.round((s?.dist ?? 0) / 100) / 10,
      };
    }

    return {
      ...toUserSummary(row),
      bio: row.bio,
      coverUrl: mediaUrl(row.coverKey),
      isPrivate: row.isPrivate,
      followerCount: followers?.n ?? 0,
      followingCount: following?.n ?? 0,
      postCount,
      followStatus: rel.self ? null : rel.following ? 'following' : (pending?.n ?? 0) > 0 ? 'pending' : 'none',
      followsYou: (followsYou?.n ?? 0) > 0,
      mutuals,
      canViewActivity,
      stats,
      moments,
    };
  }

  async follow(viewerId: string, targetId: string): Promise<{ status: 'pending' | 'following' }> {
    if (viewerId === targetId) throw badRequest('self_follow', 'You cannot follow yourself');
    const [target] = await this.db
      .select({ isPrivate: users.isPrivate })
      .from(users)
      .where(and(eq(users.id, targetId), isNull(users.deletedAt)));
    if (!target) throw notFound('Member');
    const rel = await this.visibility.relationship(viewerId, targetId);
    if (rel.blocked) throw notFound('Member');

    const status = target.isPrivate ? 'pending' : 'accepted';
    const inserted = await this.db
      .insert(follows)
      .values({ followerId: viewerId, followeeId: targetId, status })
      .onConflictDoNothing()
      .returning({ status: follows.status });
    if (inserted.length) {
      const kind = status === 'pending' ? 'follow_request' : 'follow';
      await this.db.transaction(async (tx) => {
        // Following again after an unfollow replaces the earlier notice instead of stacking a second one.
        await tx
          .delete(notifications)
          .where(and(eq(notifications.userId, targetId), eq(notifications.actorId, viewerId), eq(notifications.kind, kind)));
        await tx.insert(notifications).values({ userId: targetId, actorId: viewerId, kind });
      });
    }
    const [current] = await this.db
      .select({ status: follows.status })
      .from(follows)
      .where(and(eq(follows.followerId, viewerId), eq(follows.followeeId, targetId)));
    return { status: current?.status === 'accepted' ? 'following' : 'pending' };
  }

  async unfollow(viewerId: string, targetId: string) {
    const [removed] = await this.db
      .delete(follows)
      .where(and(eq(follows.followerId, viewerId), eq(follows.followeeId, targetId)))
      .returning({ status: follows.status });
    // A withdrawn request should not linger in the private account's notifications.
    if (removed?.status === 'pending') {
      await this.db
        .delete(notifications)
        .where(and(eq(notifications.userId, targetId), eq(notifications.actorId, viewerId), eq(notifications.kind, 'follow_request')));
    }
  }

  /** Blocking also removes follows in both directions. */
  async block(viewerId: string, targetId: string) {
    if (viewerId === targetId) throw badRequest('self_block', 'You cannot block yourself');
    await this.db.transaction(async (tx) => {
      await tx.insert(blocks).values({ blockerId: viewerId, blockedId: targetId }).onConflictDoNothing();
      await tx
        .delete(follows)
        .where(
          sql`(${follows.followerId} = ${viewerId} and ${follows.followeeId} = ${targetId}) or (${follows.followerId} = ${targetId} and ${follows.followeeId} = ${viewerId})`,
        );
    });
  }

  /** Unblocking does not bring back the follows that the block removed. */
  async unblock(viewerId: string, targetId: string) {
    await this.db.delete(blocks).where(and(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, targetId)));
  }

  /** Members I have blocked, newest first. */
  async listBlocks(viewerId: string): Promise<UserSummary[]> {
    const rows = await this.db
      .select(userSummaryColumns)
      .from(blocks)
      .innerJoin(users, eq(users.id, blocks.blockedId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(and(eq(blocks.blockerId, viewerId), isNull(users.deletedAt)))
      .orderBy(desc(blocks.createdAt));
    return rows.map(toUserSummary);
  }

  async search(viewerId: string, q: string): Promise<UserSummary[]> {
    const term = q.trim();
    if (term.length < 2) return [];
    const rows = await this.db
      .select(userSummaryColumns)
      .from(users)
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(
        and(
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          sql`(${users.handle} ilike ${term + '%'} or ${users.displayName} ilike ${'%' + term + '%'})`,
          notBlocked(viewerId, users.id),
        ),
      )
      .limit(20);
    return rows.map(toUserSummary);
  }

  /** Up to 3 people the viewer follows who also follow the target (both accepted). */
  private async mutuals(viewerId: string, targetId: string): Promise<UserSummary[]> {
    const viewerFollows = alias(follows, 'viewer_follows');
    const rows = await this.db
      .select(userSummaryColumns)
      .from(follows)
      .innerJoin(
        viewerFollows,
        and(eq(viewerFollows.followeeId, follows.followerId), eq(viewerFollows.followerId, viewerId), eq(viewerFollows.status, 'accepted')),
      )
      .innerJoin(users, eq(users.id, follows.followerId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(
        and(
          eq(follows.followeeId, targetId),
          eq(follows.status, 'accepted'),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          notBlocked(viewerId, users.id),
        ),
      )
      .orderBy(desc(follows.createdAt))
      .limit(3);
    return rows.map(toUserSummary);
  }
}
