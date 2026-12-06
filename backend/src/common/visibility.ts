import { Injectable } from '@nestjs/common';
import type { Visibility } from '@fitcraft/shared';
import { and, eq, or, sql, type SQL, type AnyColumn } from 'drizzle-orm';
import { type Database, InjectDb } from '../db/db.module';
import { blocks, follows, users } from '../db/schema';

/**
 * The single access policy for social content. Enforced on the server for
 * every read — hiding buttons in the UI is never the protection.
 */
@Injectable()
export class VisibilityService {
  constructor(@InjectDb() private readonly db: Database) {}

  async relationship(viewerId: string, ownerId: string) {
    if (viewerId === ownerId) return { self: true, blocked: false, following: true, ownerPrivate: false };
    const [owner] = await this.db.select({ isPrivate: users.isPrivate }).from(users).where(eq(users.id, ownerId));
    const [block] = await this.db
      .select({ x: sql`1` })
      .from(blocks)
      .where(
        or(
          and(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, ownerId)),
          and(eq(blocks.blockerId, ownerId), eq(blocks.blockedId, viewerId)),
        ),
      )
      .limit(1);
    const [follow] = await this.db
      .select({ status: follows.status })
      .from(follows)
      .where(and(eq(follows.followerId, viewerId), eq(follows.followeeId, ownerId)));
    return {
      self: false,
      blocked: !!block,
      following: follow?.status === 'accepted',
      ownerPrivate: owner?.isPrivate ?? true,
    };
  }

  async canView(viewerId: string, ownerId: string, visibility: Visibility): Promise<boolean> {
    const r = await this.relationship(viewerId, ownerId);
    return decide(r, visibility);
  }
}

export function decide(
  r: { self: boolean; blocked: boolean; following: boolean; ownerPrivate: boolean },
  visibility: Visibility,
): boolean {
  if (r.self) return true;
  if (r.blocked) return false;
  if (visibility === 'only_me') return false;
  if (visibility === 'followers') return r.following;
  return r.ownerPrivate ? r.following : true;
}

/**
 * SQL predicate equivalent to `decide` for list queries.
 * `ownerCol` / `visibilityCol` / `ownerPrivateCol` refer to the joined row.
 */
export function visibleTo(
  viewerId: string,
  ownerCol: AnyColumn,
  visibilityCol: AnyColumn,
  ownerPrivateCol: AnyColumn,
): SQL {
  const following = sql`exists (select 1 from ${follows} f where f.follower_id = ${viewerId} and f.followee_id = ${ownerCol} and f.status = 'accepted')`;
  const blocked = sql`exists (select 1 from ${blocks} b where (b.blocker_id = ${viewerId} and b.blocked_id = ${ownerCol}) or (b.blocker_id = ${ownerCol} and b.blocked_id = ${viewerId}))`;
  return sql`(${ownerCol} = ${viewerId} or (not ${blocked} and (
    (${visibilityCol} = 'followers' and ${following}) or
    (${visibilityCol} = 'everyone' and (not ${ownerPrivateCol} or ${following}))
  )))`;
}

/** SQL predicate: no block between the viewer and `userCol`, in either direction. */
export function notBlocked(viewerId: string, userCol: AnyColumn): SQL {
  return sql`not exists (select 1 from ${blocks} b where (b.blocker_id = ${viewerId} and b.blocked_id = ${userCol}) or (b.blocker_id = ${userCol} and b.blocked_id = ${viewerId}))`;
}

/** SQL expression: the viewer's follow status towards `userCol` ('none' | 'pending' | 'following'). */
export function followStatusOf(viewerId: string, userCol: AnyColumn): SQL<'none' | 'pending' | 'following'> {
  return sql<'none' | 'pending' | 'following'>`coalesce((select case f.status when 'accepted' then 'following' else 'pending' end from ${follows} f where f.follower_id = ${viewerId} and f.followee_id = ${userCol}), 'none')`;
}

/** SQL expression: `userCol` follows the viewer (accepted). */
export function followsViewer(viewerId: string, userCol: AnyColumn): SQL<boolean> {
  return sql<boolean>`exists (select 1 from ${follows} f where f.follower_id = ${userCol} and f.followee_id = ${viewerId} and f.status = 'accepted')`;
}
