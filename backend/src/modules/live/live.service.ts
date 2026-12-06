import { Injectable } from '@nestjs/common';
import type { LiveFriend, LiveHeartbeat } from '@fitcraft/shared';
import { and, eq, gte, ne, sql } from 'drizzle-orm';
import { badRequest, conflict, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { blocks, enrolments, experts, follows, liveStatus, notifications, users } from '../../db/schema';

/** A recording that hasn't sent an update for this long is treated as finished. */
const STALE_MS = 3 * 60_000;

@Injectable()
export class LiveService {
  constructor(@InjectDb() private readonly db: Database) {}

  async heartbeat(userId: string, input: LiveHeartbeat) {
    const startedAt = new Date(input.startedAt);
    if (startedAt.getTime() > Date.now() + 60_000) throw badRequest('future_start', 'Start time is in the future');
    const values = { sport: input.sport, startedAt, movingSeconds: input.movingSeconds, distanceM: input.distanceM, updatedAt: new Date() };
    await this.db.insert(liveStatus).values({ userId, ...values }).onConflictDoUpdate({ target: liveStatus.userId, set: values });
  }

  async stop(userId: string) {
    await this.db.delete(liveStatus).where(eq(liveStatus.userId, userId));
  }

  /**
   * People working out right now whom the viewer may see: accepted follows and
   * club-mates, never anyone either side has blocked, and only if they share.
   */
  async now(viewerId: string): Promise<LiveFriend[]> {
    const fresh = new Date(Date.now() - STALE_MS);
    const following = sql<boolean>`exists (select 1 from ${follows} f where f.follower_id = ${viewerId} and f.followee_id = ${liveStatus.userId} and f.status = 'accepted')`;
    const clubMate = sql<boolean>`exists (
      select 1 from ${enrolments} mine join ${enrolments} theirs on theirs.club_id = mine.club_id
      where mine.user_id = ${viewerId} and mine.state = 'active' and theirs.user_id = ${liveStatus.userId} and theirs.state = 'active')`;
    const blocked = sql<boolean>`exists (select 1 from ${blocks} b where (b.blocker_id = ${viewerId} and b.blocked_id = ${liveStatus.userId}) or (b.blocker_id = ${liveStatus.userId} and b.blocked_id = ${viewerId}))`;
    const rows = await this.db
      .select({ l: liveStatus, user: userSummaryColumns, following })
      .from(liveStatus)
      .innerJoin(users, eq(users.id, liveStatus.userId))
      .leftJoin(experts, eq(experts.userId, liveStatus.userId))
      .where(
        and(
          ne(liveStatus.userId, viewerId),
          gte(liveStatus.updatedAt, fresh),
          eq(users.shareLive, true),
          sql`(${following} or ${clubMate})`,
          sql`not ${blocked}`,
        ),
      )
      .orderBy(liveStatus.startedAt)
      .limit(30);
    return rows.map((r) => ({
      user: toUserSummary(r.user),
      sport: r.l.sport,
      startedAt: r.l.startedAt.toISOString(),
      movingSeconds: r.l.movingSeconds,
      distanceM: r.l.distanceM,
      updatedAt: r.l.updatedAt.toISOString(),
      via: r.following ? 'following' : 'club',
    }));
  }

  /** A cheer for someone who is moving right now; at most one per person every 30 minutes. */
  async cheer(viewerId: string, targetId: string) {
    const visible = await this.now(viewerId);
    if (!visible.some((f) => f.user.id === targetId)) throw notFound('Live activity');
    const since = new Date(Date.now() - 30 * 60_000);
    const [recent] = await this.db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.userId, targetId), eq(notifications.actorId, viewerId), eq(notifications.kind, 'live_cheer'), gte(notifications.createdAt, since)));
    if (recent) throw conflict('already_cheered', 'You cheered them a moment ago');
    await this.db.insert(notifications).values({ userId: targetId, kind: 'live_cheer', actorId: viewerId });
  }
}
