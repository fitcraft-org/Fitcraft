import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import type { Database } from '../../db/db.module';
import { notifications, posts, reels, reports, users } from '../../db/schema';
import { HELD_REPORTS_NOTE, REEL_HOLD_REPORTS } from './rules';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Tells a reel's author about an Explore decision (sample members are never notified). */
export async function notifyReelAuthor(db: Database | Tx, postId: string, kind: 'reel_explore_approved' | 'reel_explore_held') {
  const [p] = await db
    .select({ authorId: posts.authorId, isDemo: users.isDemo })
    .from(posts)
    .innerJoin(users, eq(users.id, posts.authorId))
    .where(eq(posts.id, postId));
  if (!p || p.isDemo) return;
  await db.insert(notifications).values({ userId: p.authorId, kind, targetType: 'reel', targetId: postId });
}

/**
 * After a report on a post: a reel with `REEL_HOLD_REPORTS` (3) or more open
 * reports leaves Explore (`held`) until a moderator decides, and its author
 * is told. Followers, the profile and the feed still show it.
 */
export async function holdReelIfReported(db: Database, postId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [r] = await tx
      .select({ state: reels.exploreState })
      .from(reels)
      .innerJoin(posts, eq(posts.id, reels.postId))
      .where(and(eq(reels.postId, postId), isNull(posts.deletedAt)));
    if (!r || r.state === 'held') return false;
    const [open] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(reports)
      .where(and(eq(reports.targetType, 'post'), eq(reports.targetId, postId), eq(reports.state, 'open')));
    if ((open?.n ?? 0) < REEL_HOLD_REPORTS) return false;
    const held = await tx
      .update(reels)
      .set({ exploreState: 'held', exploreNote: HELD_REPORTS_NOTE, exploreReviewedBy: null, exploreReviewedAt: null })
      .where(and(eq(reels.postId, postId), ne(reels.exploreState, 'held')))
      .returning({ id: reels.postId });
    if (!held.length) return false;
    await notifyReelAuthor(tx, postId, 'reel_explore_held');
    return true;
  });
}
