import { HttpStatus, Injectable } from '@nestjs/common';
import type { MarathonFormat, MarathonTier, Post, ShareWinInput, Win, WinKind } from '@fitcraft/shared';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AppError, conflict, notFound } from '../../common/errors';
import { decide, VisibilityService, visibleTo } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import { challengeRuns, notifications, posts, users, web3Marathons, wins } from '../../db/schema';
import { PostsService } from '../social/posts.service';
import { normalizePrivacy, sectionVisible } from '../users/privacy';
import { PRIVATE_RESULT } from './rules';

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Db = Database | Tx;
type WinRow = typeof wins.$inferSelect;

export interface NewWin {
  userId: string;
  kind: WinKind;
  title: string;
  result: string;
  completedOn: string;
  /** The run (personal) or the marathon edition (marathon). */
  refId: string;
  marathon: { format: MarathonFormat; tier: MarathonTier; rank: number | null; entrants: number } | null;
  bodyData: boolean;
  /** Where the `challenge_won` notification leads: the run, the marathon, or the club enrolment. */
  target: { type: 'challenge_run' | 'marathon' | 'enrolment'; id: string };
  /** Default true. Club finisher badges are earned by the member's own Day 40 check-in, so they are not notified. */
  notify?: boolean;
}

/**
 * My Wins: badges for personal challenges, marathon editions and finished
 * club programs (`club`, one per enrolment), one per member and run, edition
 * or enrolment. Body-data results (weight, body fat) are shown
 * only to their owner; anyone else sees a win like that only once it was
 * shared to a post they may see, and never its numbers.
 */
@Injectable()
export class WinsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly visibility: VisibilityService,
    private readonly posts: PostsService,
  ) {}

  /**
   * Saves a badge once (per member, kind and run or edition) and tells the
   * member with a `challenge_won` notification. Runs inside the caller's
   * transaction. Returns the new win's id, or null when it already existed.
   */
  async award(db: Db, w: NewWin): Promise<string | null> {
    const [row] = await db
      .insert(wins)
      .values({
        userId: w.userId,
        kind: w.kind,
        title: w.title,
        result: w.result,
        completedOn: w.completedOn,
        refId: w.refId,
        marathon: w.marathon,
        bodyData: w.bodyData,
      })
      .onConflictDoNothing({ target: [wins.userId, wins.kind, wins.refId] })
      .returning({ id: wins.id });
    if (!row) return null;
    if (w.notify !== false) {
      await db.insert(notifications).values({ userId: w.userId, kind: 'challenge_won', targetType: w.target.type, targetId: w.target.id });
    }
    return row.id;
  }

  /** At settlement: the final placement (Ambition), the number of entrants and the final result on a marathon badge. */
  async placeMarathon(db: Db, userId: string, marathonId: string, p: { rank: number | null; entrants: number; result: string }): Promise<void> {
    const [row] = await db
      .select({ id: wins.id, marathon: wins.marathon })
      .from(wins)
      .where(and(eq(wins.userId, userId), eq(wins.kind, 'marathon'), eq(wins.refId, marathonId)));
    if (!row?.marathon) return;
    await db
      .update(wins)
      .set({ marathon: { ...row.marathon, rank: p.rank, entrants: p.entrants }, result: p.result })
      .where(eq(wins.id, row.id));
  }

  /** The win ids of personal runs, by run id. */
  async forRuns(userId: string, runIds: readonly string[]): Promise<Map<string, string>> {
    if (!runIds.length) return new Map();
    const rows = await this.db
      .select({ id: wins.id, refId: wins.refId })
      .from(wins)
      .where(and(eq(wins.userId, userId), eq(wins.kind, 'personal'), inArray(wins.refId, [...runIds])));
    return new Map(rows.map((r) => [r.refId, r.id]));
  }

  /** GET /me/wins: every badge, newest first (with your own numbers). */
  async mine(userId: string, limit = 200): Promise<Win[]> {
    const rows = await this.db
      .select({ w: wins, postAlive: sql<boolean>`coalesce(${posts.id} is not null and ${posts.deletedAt} is null, false)` })
      .from(wins)
      .leftJoin(posts, eq(posts.id, wins.sharedPostId))
      .where(eq(wins.userId, userId))
      .orderBy(desc(wins.completedOn), desc(wins.createdAt), desc(wins.id))
      .limit(limit);
    return rows.map((r) => toWin(r.w, true, r.postAlive));
  }

  /**
   * GET /users/:handle/wins. The same audience as the member's profile
   * records: blocked or deleted → 404; a private account you don't follow →
   * 403 `private_profile`; a Records section hidden from you → empty. Body-data
   * wins appear only once shared to a post you may see, and never with numbers.
   */
  async forProfile(viewerId: string, handle: string): Promise<Win[]> {
    const [owner] = await this.db
      .select({ id: users.id, profilePrivacy: users.profilePrivacy })
      .from(users)
      .where(and(sql`lower(${users.handle}) = lower(${handle})`, isNull(users.deletedAt)));
    if (!owner) throw notFound('Profile');
    if (owner.id === viewerId) return this.mine(viewerId);

    const rel = await this.visibility.relationship(viewerId, owner.id);
    if (rel.blocked) throw notFound('Profile');
    if (!decide(rel, 'everyone')) {
      throw new AppError(HttpStatus.FORBIDDEN, 'private_profile', 'This account is private. Follow them to see their wins.');
    }
    if (!sectionVisible(normalizePrivacy(owner.profilePrivacy).records, rel)) return [];

    const sharedAuthor = alias(users, 'shared_author');
    const rows = await this.db
      .select({
        w: wins,
        postVisible: sql<boolean>`coalesce(${posts.id} is not null and ${posts.deletedAt} is null and ${posts.moderation} = 'visible' and ${sharedAuthor.deletedAt} is null and ${visibleTo(viewerId, posts.authorId, posts.visibility, sharedAuthor.isPrivate)}, false)`,
      })
      .from(wins)
      .leftJoin(posts, eq(posts.id, wins.sharedPostId))
      .leftJoin(sharedAuthor, eq(sharedAuthor.id, posts.authorId))
      .where(eq(wins.userId, owner.id))
      .orderBy(desc(wins.completedOn), desc(wins.createdAt), desc(wins.id))
      .limit(200);
    return rows.filter((r) => !r.w.bodyData || r.postVisible).map((r) => toWin(r.w, false, r.postVisible));
  }

  /**
   * Share My Win: a normal post in the member's own words with the badge.
   * A personal win carries its challenge (`personal_challenge`), so friends
   * can join from the post with their own starting point. A marathon win
   * links its edition while the edition is open (friends can still join),
   * and only the badge once it has closed. Body numbers appear on the post
   * only with `includeNumbers`. 409 `already_shared` while the earlier post exists.
   */
  async share(userId: string, winId: string, input: ShareWinInput): Promise<Post> {
    const postId = await this.db.transaction(async (tx) => {
      const [w] = await tx
        .select()
        .from(wins)
        .where(and(eq(wins.id, winId), eq(wins.userId, userId)))
        .for('update');
      if (!w) throw notFound('Win');
      if (w.sharedPostId) {
        const [p] = await tx.select({ id: posts.id }).from(posts).where(and(eq(posts.id, w.sharedPostId), isNull(posts.deletedAt)));
        if (p) throw conflict('already_shared', 'You have already shared this win. Edit or delete that post to change it.');
      }
      let link: { type: string; id: string } = { type: 'win', id: w.id };
      if (w.kind === 'personal') {
        const [run] = await tx.select({ defId: challengeRuns.defId }).from(challengeRuns).where(eq(challengeRuns.id, w.refId));
        if (run) link = { type: 'personal_challenge', id: run.defId };
      } else if (w.kind === 'marathon') {
        const [m] = await tx
          .select({ id: web3Marathons.id, endsAt: web3Marathons.endsAt, settledAt: web3Marathons.settledAt })
          .from(web3Marathons)
          .where(eq(web3Marathons.id, w.refId));
        if (m && !m.settledAt && m.endsAt.getTime() > Date.now()) link = { type: 'marathon', id: m.id };
      }
      const [p] = await tx
        .insert(posts)
        .values({ authorId: userId, type: 'progress', body: input.caption, visibility: input.visibility, linkedType: link.type, linkedId: link.id })
        .returning({ id: posts.id });
      await tx
        .update(wins)
        .set({ sharedPostId: p!.id, sharedNumbers: w.bodyData ? input.includeNumbers : true })
        .where(eq(wins.id, w.id));
      return p!.id;
    });
    return this.posts.get(userId, postId);
  }
}

/** A badge as the viewer may see it: body numbers and the shared post only when they are allowed to. */
export function toWin(w: WinRow, owner: boolean, postVisible: boolean): Win {
  return {
    id: w.id,
    kind: w.kind,
    title: w.title,
    result: owner || !w.bodyData ? w.result : PRIVATE_RESULT,
    completedOn: w.completedOn,
    marathon: w.marathon ?? null,
    refId: w.refId,
    sharedPostId: postVisible ? w.sharedPostId : null,
    bodyData: w.bodyData,
  };
}
