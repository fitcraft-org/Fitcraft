import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PRACTICE_SHARE_CTA,
  PRACTICE_SHARE_TYPES,
  REEL_CAPTION_MAX,
  type Comment,
  type CreateCommentInput,
  type CreatePostInput,
  type Page,
  type PracticeShareType,
  type Post,
  type ReportInput,
} from '@fitcraft/shared';
import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { beforeCursor, decodeCursor, encodeCursor, toPage } from '../../common/cursor';
import { AppError, badRequest, forbidden, notFound } from '../../common/errors';
import { assertOwnMediaKey } from '../../common/media';
import { mediaUrl, toUserSummary, toUserSummaryOrNull, userSummaryColumns } from '../../common/views';
import { notBlocked, visibleTo } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import {
  activities,
  blocks,
  challengeDefs,
  challengeEntries,
  challengeRuns,
  challenges,
  clubMembers,
  clubs,
  comments,
  enrolments,
  experts,
  follows,
  kudos,
  notifications,
  postCheers,
  posts,
  reels,
  reports,
  sessions,
  users,
  web3Marathons,
  web3Sneakers,
  wins,
} from '../../db/schema';
import { goalLabelOf, PRIVATE_RESULT } from '../challenges/rules';
import { loadPracticeItems, practiceKey } from '../crafts/practice-links';
import { holdReelIfReported } from '../reels/review';
import { playedPart, videoUrl } from '../reels/rules';
import { practiceLine } from '../crafts/rules';

const isPracticeType = (t: string | null): t is PracticeShareType => t != null && (PRACTICE_SHARE_TYPES as readonly string[]).includes(t);

/** Clubs the member is in: an active membership (the discussion) or an active enrolment. */
const myClubIds = (viewerId: string) =>
  sql`(select m.club_id from ${clubMembers} m where m.user_id = ${viewerId} and m.status = 'active' union select e.club_id from ${enrolments} e where e.user_id = ${viewerId} and e.state = 'active')`;

/**
 * Your circle, as the Following feed shows it: your own posts, people you follow
 * (accepted), clubs you're in and verified experts' education posts. Expects
 * `experts` joined on the author (as `query` does).
 */
const inCircle = (viewerId: string) =>
  or(
    eq(posts.authorId, viewerId),
    sql`exists (select 1 from ${follows} f where f.follower_id = ${viewerId} and f.followee_id = ${posts.authorId} and f.status = 'accepted')`,
    sql`${posts.clubId} in ${myClubIds(viewerId)}`,
    and(eq(posts.type, 'expert'), isNotNull(experts.verifiedAt)),
  )!;

/** How far back the home feed reaches for public posts from outside your circle. */
export const SUGGESTED_WINDOW_DAYS = 30;
/** Engagement lift in the ranked feed: an hour per like, two per comment, up to this many hours. */
export const LIFT_CAP_HOURS = 24;
/**
 * A suggested post ranks as if it were posted this many hours earlier: more than
 * the most a post can be lifted, so even a lively suggested post sits below what
 * your circle posted in the 12 hours before it, and a quiet one below the last
 * day and a half. A suggestion much newer than your circle's latest still shows first.
 */
export const SUGGESTED_LAG_HOURS = 36;

@Injectable()
export class PostsService {
  constructor(@InjectDb() private readonly db: Database) {}

  /**
   * The home feed. `for_you` (the app's one feed): your circle first (your own posts,
   * accepted follows, your clubs, verified experts' education), then public posts from
   * the wider community in the last 30 days, each marked `suggested`. `following` is
   * the circle alone, newest first, and `clubs` your clubs' posts; both stay for older apps.
   */
  async feed(viewerId: string, cursorRaw: string | undefined, limit: number, tab: 'for_you' | 'following' | 'clubs' = 'following'): Promise<Page<Post>> {
    if (tab === 'clubs') {
      return this.query(viewerId, sql`${posts.clubId} in ${myClubIds(viewerId)}`, cursorRaw, limit);
    }
    const circle = inCircle(viewerId);
    if (tab === 'following') return this.query(viewerId, circle, cursorRaw, limit);
    // For you also brings in public posts from the wider community in the last 30 days.
    const scope = or(circle, and(eq(posts.visibility, 'everyone'), sql`${posts.createdAt} > now() - ${sql.raw(`interval '${SUGGESTED_WINDOW_DAYS} days'`)}`))!;
    return this.query(viewerId, scope, cursorRaw, limit, { circle });
  }

  async clubPosts(viewerId: string, slug: string, cursorRaw: string | undefined, limit: number): Promise<Page<Post>> {
    const [club] = await this.db
      .select({ id: clubs.id })
      .from(clubs)
      .where(and(eq(clubs.slug, slug), eq(clubs.state, 'published')));
    if (!club) throw notFound('Club');
    return this.query(viewerId, eq(posts.clubId, club.id), cursorRaw, limit);
  }

  /** A member's profile posts. Missing, deleted or blocked (either way) members are 404. */
  async authorPosts(viewerId: string, authorId: string, cursorRaw: string | undefined, limit: number): Promise<Page<Post>> {
    const [author] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, authorId),
          isNull(users.deletedAt),
          notBlocked(viewerId, users.id),
        ),
      );
    if (!author) throw notFound('Member');
    return this.query(viewerId, eq(posts.authorId, authorId), cursorRaw, limit);
  }

  /** How many of a member's posts the viewer may see (same rules as the lists). */
  async countByAuthor(viewerId: string, authorId: string): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.authorId))
      .where(this.visible(viewerId, eq(posts.authorId, authorId)));
    return row?.n ?? 0;
  }

  /**
   * A member's posts with at least one photo that the viewer may see (same
   * rules as the lists), newest first; only `ids` when given. Used for My Moments.
   */
  async photoPosts(viewerId: string, authorId: string, ids: readonly string[] | null, limit: number): Promise<{ id: string; mediaKeys: string[]; createdAt: Date }[]> {
    if (ids && !ids.length) return [];
    return this.db
      .select({ id: posts.id, mediaKeys: posts.mediaKeys, createdAt: posts.createdAt })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.authorId))
      .where(
        this.visible(
          viewerId,
          and(eq(posts.authorId, authorId), sql`cardinality(${posts.mediaKeys}) > 0`, ids ? inArray(posts.id, [...ids]) : undefined)!,
        ),
      )
      .orderBy(desc(posts.createdAt), desc(posts.id))
      .limit(limit);
  }

  async get(viewerId: string, id: string): Promise<Post> {
    const page = await this.query(viewerId, eq(posts.id, id), undefined, 1);
    const post = page.items[0];
    if (!post) throw notFound('Post');
    return post;
  }

  async create(viewerId: string, input: CreatePostInput): Promise<Post> {
    // A reel needs its video row; it is made with POST /reels.
    if (input.type === 'reel') throw badRequest('use_reels', 'Post reels with POST /reels');
    if (!input.body && input.mediaKeys.length === 0 && !input.linkedId) {
      throw badRequest('empty_post', 'Write something or attach a photo');
    }
    for (const key of input.mediaKeys) assertOwnMediaKey(viewerId, key, 'post');
    let clubId: string | null = null;
    if (input.linkedType && input.linkedId) {
      clubId = await this.validateLink(viewerId, input.linkedType, input.linkedId);
    }
    const [row] = await this.db
      .insert(posts)
      .values({
        authorId: viewerId,
        type: input.type,
        body: input.body,
        mediaKeys: input.mediaKeys,
        visibility: input.visibility,
        linkedType: input.linkedType,
        linkedId: input.linkedId,
        clubId,
      })
      .returning({ id: posts.id });
    return this.get(viewerId, row!.id);
  }

  async update(viewerId: string, id: string, body: string): Promise<Post> {
    const [own] = await this.db.select({ type: posts.type }).from(posts).where(and(eq(posts.id, id), eq(posts.authorId, viewerId), isNull(posts.deletedAt)));
    if (own?.type === 'reel' && body.length > REEL_CAPTION_MAX) throw badRequest('caption_too_long', `A reel's caption can be up to ${REEL_CAPTION_MAX} characters`);
    const [row] = await this.db
      .update(posts)
      .set({ body, editedAt: new Date() })
      .where(and(eq(posts.id, id), eq(posts.authorId, viewerId), isNull(posts.deletedAt)))
      .returning({ id: posts.id });
    if (!row) throw notFound('Post');
    return this.get(viewerId, id);
  }

  async remove(viewerId: string, id: string) {
    const [row] = await this.db
      .update(posts)
      .set({ deletedAt: new Date() })
      .where(and(eq(posts.id, id), eq(posts.authorId, viewerId), isNull(posts.deletedAt)))
      .returning({ id: posts.id });
    if (!row) throw notFound('Post');
  }

  async addKudos(viewerId: string, postId: string) {
    const post = await this.get(viewerId, postId);
    await this.db.transaction(async (tx) => {
      const inserted = await tx.insert(kudos).values({ postId, userId: viewerId }).onConflictDoNothing().returning();
      if (!inserted.length) return;
      await tx.update(posts).set({ kudosCount: sql`${posts.kudosCount} + 1` }).where(eq(posts.id, postId));
      if (post.author.id !== viewerId) {
        await tx.insert(notifications).values({
          userId: post.author.id,
          actorId: viewerId,
          kind: 'kudos',
          targetType: 'post',
          targetId: postId,
        });
      }
    });
    return this.kudosState(viewerId, postId);
  }

  async removeKudos(viewerId: string, postId: string) {
    await this.get(viewerId, postId);
    await this.db.transaction(async (tx) => {
      const deleted = await tx
        .delete(kudos)
        .where(and(eq(kudos.postId, postId), eq(kudos.userId, viewerId)))
        .returning();
      if (deleted.length) {
        await tx
          .update(posts)
          .set({ kudosCount: sql`greatest(0, ${posts.kudosCount} - 1)` })
          .where(eq(posts.id, postId));
      }
    });
    return this.kudosState(viewerId, postId);
  }

  async addCheer(viewerId: string, postId: string) {
    const post = await this.get(viewerId, postId);
    await this.db.transaction(async (tx) => {
      const inserted = await tx.insert(postCheers).values({ postId, userId: viewerId }).onConflictDoNothing().returning();
      if (!inserted.length) return;
      await tx.update(posts).set({ cheerCount: sql`${posts.cheerCount} + 1` }).where(eq(posts.id, postId));
      if (post.author.id !== viewerId) {
        await tx.insert(notifications).values({
          userId: post.author.id,
          actorId: viewerId,
          kind: 'cheer',
          targetType: 'post',
          targetId: postId,
        });
      }
    });
    return this.cheerState(viewerId, postId);
  }

  async removeCheer(viewerId: string, postId: string) {
    await this.get(viewerId, postId);
    await this.db.transaction(async (tx) => {
      const deleted = await tx
        .delete(postCheers)
        .where(and(eq(postCheers.postId, postId), eq(postCheers.userId, viewerId)))
        .returning();
      if (deleted.length) {
        await tx
          .update(posts)
          .set({ cheerCount: sql`greatest(0, ${posts.cheerCount} - 1)` })
          .where(eq(posts.id, postId));
      }
    });
    return this.cheerState(viewerId, postId);
  }

  /**
   * Join the challenge a post carries. Someone already in it stays as they
   * are (and is not counted for this post), so a repeat tap is a no-op.
   */
  async takeChallenge(viewerId: string, postId: string) {
    const post = await this.get(viewerId, postId);
    if (!post.challenge) throw badRequest('no_challenge', 'This post has no challenge');
    // A member's own challenge is joined from its preview, with your own starting point.
    if (post.challenge.kind === 'personal') {
      throw badRequest('personal_challenge', 'Open the challenge to join it with your own starting point');
    }
    if (!post.challenge.open) {
      const [c] = await this.db.select({ state: challenges.state }).from(challenges).where(eq(challenges.id, post.challenge.id));
      // Same code as POST /challenges/:slug/join for an ended challenge, so clients handle one case.
      throw c?.state === 'published'
        ? badRequest('challenge_ended', 'This challenge has ended')
        : badRequest('challenge_unavailable', 'This challenge is no longer open');
    }
    await this.db
      .insert(challengeEntries)
      .values({ challengeId: post.challenge.id, userId: viewerId, sourcePostId: postId })
      .onConflictDoNothing();
    return this.challengeState(viewerId, postId);
  }

  async listComments(viewerId: string, postId: string, cursorRaw: string | undefined, limit: number): Promise<Page<Comment>> {
    await this.get(viewerId, postId);
    const cursor = decodeCursor(cursorRaw);
    const rows = await this.db
      .select({ c: comments, author: userSummaryColumns })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.authorId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(
        and(
          eq(comments.postId, postId),
          isNull(comments.deletedAt),
          eq(comments.moderation, 'visible'),
          cursor
            ? or(gt(comments.createdAt, cursor.at), and(eq(comments.createdAt, cursor.at), gt(comments.id, cursor.id)))
            : undefined,
          sql`not exists (select 1 from blocks b where (b.blocker_id = ${viewerId} and b.blocked_id = ${comments.authorId}) or (b.blocker_id = ${comments.authorId} and b.blocked_id = ${viewerId}))`,
        ),
      )
      .orderBy(asc(comments.createdAt), asc(comments.id))
      .limit(limit + 1);
    const hasMore = rows.length > limit;
    const slice = rows.slice(0, limit);
    const last = slice[slice.length - 1];
    return {
      items: slice.map((r) => this.toComment(r.c, r.author, viewerId)),
      nextCursor: hasMore && last ? encodeCursor({ at: last.c.createdAt, id: last.c.id }) : null,
    };
  }

  async addComment(viewerId: string, postId: string, input: CreateCommentInput): Promise<Comment> {
    const post = await this.get(viewerId, postId);
    if (post.type === 'reel') {
      const [reel] = await this.db.select({ allowComments: reels.allowComments }).from(reels).where(eq(reels.postId, postId));
      if (reel && !reel.allowComments) throw new AppError(HttpStatus.FORBIDDEN, 'comments_off', 'Comments are turned off for this reel');
    }
    const row = await this.db.transaction(async (tx) => {
      const [c] = await tx.insert(comments).values({ postId, authorId: viewerId, body: input.body }).returning();
      await tx.update(posts).set({ commentCount: sql`${posts.commentCount} + 1` }).where(eq(posts.id, postId));
      if (post.author.id !== viewerId) {
        await tx.insert(notifications).values({
          userId: post.author.id,
          actorId: viewerId,
          kind: 'comment',
          targetType: 'post',
          targetId: postId,
        });
      }
      return c!;
    });
    const [author] = await this.db
      .select(userSummaryColumns)
      .from(users)
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(eq(users.id, viewerId));
    return this.toComment(row, author!, viewerId);
  }

  /** A comment can be removed by its author or by the author of the post. */
  async removeComment(viewerId: string, commentId: string) {
    const [row] = await this.db
      .select({ id: comments.id, authorId: comments.authorId, postId: comments.postId, postAuthorId: posts.authorId })
      .from(comments)
      .innerJoin(posts, eq(posts.id, comments.postId))
      .where(and(eq(comments.id, commentId), isNull(comments.deletedAt)));
    if (!row) throw notFound('Comment');
    if (row.authorId !== viewerId && row.postAuthorId !== viewerId) throw forbidden();
    await this.db.transaction(async (tx) => {
      await tx.update(comments).set({ deletedAt: new Date() }).where(eq(comments.id, commentId));
      await tx
        .update(posts)
        .set({ commentCount: sql`greatest(0, ${posts.commentCount} - 1)` })
        .where(eq(posts.id, row.postId));
    });
  }

  /** One report per member and target. Three open reports on a reel hold it from Explore until a moderator looks. */
  async report(viewerId: string, input: ReportInput) {
    const added = await this.db
      .insert(reports)
      .values({ reporterId: viewerId, ...input })
      .onConflictDoNothing()
      .returning({ id: reports.id });
    if (added.length && input.targetType === 'post') await holdReelIfReported(this.db, input.targetId);
  }

  // ---------------------------------------------------------------- internals

  private async kudosState(viewerId: string, postId: string) {
    const [row] = await this.db
      .select({
        kudosCount: posts.kudosCount,
        hasKudos: sql<boolean>`exists (select 1 from ${kudos} k where k.post_id = ${postId} and k.user_id = ${viewerId})`,
      })
      .from(posts)
      .where(eq(posts.id, postId));
    return row!;
  }

  private async cheerState(viewerId: string, postId: string) {
    const [row] = await this.db
      .select({
        cheerCount: posts.cheerCount,
        hasCheered: sql<boolean>`exists (select 1 from ${postCheers} pc where pc.post_id = ${postId} and pc.user_id = ${viewerId})`,
      })
      .from(posts)
      .where(eq(posts.id, postId));
    return row!;
  }

  private async challengeState(viewerId: string, postId: string) {
    const [row] = await this.db
      .select({
        takenCount: sql<number>`(select count(*)::int from ${challengeEntries} ce where ce.source_post_id = ${postId})`,
        hasTaken: sql<boolean>`exists (select 1 from ${challengeEntries} ce where ce.challenge_id = ${posts.linkedId} and ce.user_id = ${viewerId})`,
      })
      .from(posts)
      .where(eq(posts.id, postId));
    return row!;
  }

  /**
   * Only your own activities, clubs you belong to, published challenges and
   * personalised challenges you created or are taking part in can be linked.
   * Returns the club id for club posts.
   */
  private async validateLink(viewerId: string, type: string, id: string): Promise<string | null> {
    if (type === 'activity') {
      const [a] = await this.db
        .select({ id: activities.id })
        .from(activities)
        .where(and(eq(activities.id, id), eq(activities.ownerId, viewerId), isNull(activities.deletedAt)));
      if (!a) throw badRequest('invalid_link', 'You can only share your own activities');
      return null;
    }
    if (type === 'session') {
      const [s] = await this.db.select({ id: sessions.id }).from(sessions).where(and(eq(sessions.id, id), eq(sessions.state, 'published')));
      if (!s) throw badRequest('invalid_link', 'Session not found');
      return null;
    }
    if (type === 'club') {
      // Members of the discussion and anyone enrolled in the club's program can post in it.
      const [c] = await this.db
        .select({ id: clubs.id })
        .from(clubs)
        .where(and(eq(clubs.id, id), eq(clubs.state, 'published'), sql`${clubs.id} in ${myClubIds(viewerId)}`));
      if (!c) throw badRequest('invalid_link', 'Join the club to post in it');
      return c.id;
    }
    if (type === 'challenge') {
      const [c] = await this.db
        .select({ id: challenges.id })
        .from(challenges)
        .where(and(eq(challenges.id, id), eq(challenges.state, 'published')));
      if (!c) throw badRequest('invalid_link', 'Challenge not found');
      return null;
    }
    if (isPracticeType(type)) {
      // A published course or one of its lessons, a live class, or a routine (a published session).
      const found = await loadPracticeItems(this.db, [{ type, id }]);
      if (!found.has(practiceKey(type, id))) throw badRequest('invalid_link', 'Not found');
      return null;
    }
    if (type === 'personal_challenge') {
      // `id` is the challenge definition. Its creator, or someone actively in it, may attach it
      // (a winner shares through POST /me/wins/:id/share, which attaches it with the badge).
      const [d] = await this.db.select({ creatorId: challengeDefs.creatorId }).from(challengeDefs).where(eq(challengeDefs.id, id));
      if (!d) throw badRequest('invalid_link', 'Challenge not found');
      if (d.creatorId !== viewerId) {
        const [r] = await this.db
          .select({ id: challengeRuns.id })
          .from(challengeRuns)
          .where(and(eq(challengeRuns.defId, id), eq(challengeRuns.userId, viewerId), eq(challengeRuns.state, 'active')));
        if (!r) throw badRequest('invalid_link', 'Only the creator, or someone taking part, can share this challenge');
      }
      return null;
    }
    return null;
  }

  /** Posts in `scope` the viewer may see. Expects `users` joined as the author. */
  private visible(viewerId: string, scope: SQL): SQL {
    return and(
      scope,
      isNull(posts.deletedAt),
      isNull(users.deletedAt),
      isNull(users.suspendedAt),
      eq(posts.moderation, 'visible'),
      visibleTo(viewerId, posts.authorId, posts.visibility, users.isPrivate),
    )!;
  }

  /**
   * One page of posts. With `forYou` the page is ranked (the For you feed): recency
   * lifted by engagement, each like moving a post an hour later and each comment two,
   * up to a day, so lively posts stay near the top without burying new ones. Posts
   * outside `forYou.circle` are marked `suggested` and rank SUGGESTED_LAG_HOURS
   * back, so at similar recency your circle's posts come first.
   */
  private async query(viewerId: string, scope: SQL, cursorRaw: string | undefined, limit: number, forYou?: { circle: SQL }): Promise<Page<Post>> {
    const cursor = decodeCursor(cursorRaw);
    const ranked = !!forYou;
    const suggested = forYou ? sql<boolean>`(not coalesce((${forYou.circle}), false))` : sql<boolean>`false`;
    // Whole milliseconds, so the cursor (a JS Date) names a row's rank exactly.
    const rankAt = sql`date_trunc('milliseconds', ${posts.createdAt} + least(${posts.kudosCount} + 2 * ${posts.commentCount}, ${sql.raw(String(LIFT_CAP_HOURS))}) * interval '1 hour' - case when ${suggested} then ${sql.raw(`interval '${SUGGESTED_LAG_HOURS} hours'`)} else interval '0 hours' end)`;
    const page = ranked
      ? cursor
        ? sql`(${rankAt}, ${posts.id}) < (${cursor.at.toISOString()}::timestamptz, ${cursor.id}::uuid)`
        : undefined
      : beforeCursor(posts.createdAt, posts.id, cursor);
    const linkedActivity = alias(activities, 'linked_activity');
    const linkedSession = alias(sessions, 'linked_session');
    const linkedChallenge = alias(challenges, 'linked_challenge');
    const postClub = alias(clubs, 'post_club');
    // A member's own challenge (`personal_challenge`), its creator, a shared win's badge and a joinable marathon.
    const linkedDef = alias(challengeDefs, 'linked_def');
    const defCreator = alias(users, 'def_creator');
    const defCreatorExpert = alias(experts, 'def_creator_expert');
    const postWin = alias(wins, 'post_win');
    const linkedMarathon = alias(web3Marathons, 'linked_marathon');

    const rows = await this.db
      .select({
        p: posts,
        author: userSummaryColumns,
        hasKudos: sql<boolean>`exists (select 1 from ${kudos} k where k.post_id = ${posts.id} and k.user_id = ${viewerId})`,
        hasCheered: sql<boolean>`exists (select 1 from ${postCheers} pc where pc.post_id = ${posts.id} and pc.user_id = ${viewerId})`,
        chId: linkedChallenge.id,
        chSlug: linkedChallenge.slug,
        chTitle: linkedChallenge.title,
        chState: linkedChallenge.state,
        chEndsAt: linkedChallenge.endsAt,
        chTaken: sql<number>`case when ${linkedChallenge.id} is null then 0 else (select count(*)::int from ${challengeEntries} ce where ce.source_post_id = ${posts.id}) end`,
        chHasTaken: sql<boolean>`exists (select 1 from ${challengeEntries} ce where ce.challenge_id = ${linkedChallenge.id} and ce.user_id = ${viewerId})`,
        def: {
          id: linkedDef.id,
          title: linkedDef.title,
          goal: linkedDef.goal,
          rule: linkedDef.rule,
          unit: linkedDef.unit,
          target: linkedDef.target,
          targetIsChange: linkedDef.targetIsChange,
          perWeek: linkedDef.perWeek,
          weeks: linkedDef.weeks,
          days: linkedDef.days,
          variation: linkedDef.variation,
          state: linkedDef.state,
        },
        defCreator: {
          id: defCreator.id,
          handle: defCreator.handle,
          displayName: defCreator.displayName,
          avatarKey: defCreator.avatarKey,
          verifiedAt: defCreatorExpert.verifiedAt,
        },
        // People who joined from this post and are still in it.
        defTaken: sql<number>`case when ${linkedDef.id} is null then 0 else (select count(*)::int from ${challengeRuns} cr where cr.source_post_id = ${posts.id} and cr.def_id = ${linkedDef.id} and cr.state <> 'left') end`,
        defHasTaken: sql<boolean>`case when ${linkedDef.id} is null then false else exists (select 1 from ${challengeRuns} cr where cr.def_id = ${linkedDef.id} and cr.user_id = ${viewerId} and cr.state <> 'left') end`,
        defCreatorBlocked: sql<boolean>`case when ${linkedDef.id} is null then false else exists (select 1 from ${blocks} b where (b.blocker_id = ${viewerId} and b.blocked_id = ${linkedDef.creatorId}) or (b.blocker_id = ${linkedDef.creatorId} and b.blocked_id = ${viewerId})) end`,
        win: {
          id: postWin.id,
          kind: postWin.kind,
          title: postWin.title,
          result: postWin.result,
          bodyData: postWin.bodyData,
          sharedNumbers: postWin.sharedNumbers,
          completedOn: postWin.completedOn,
          marathon: postWin.marathon,
        },
        lmId: linkedMarathon.id,
        lmEndsAt: linkedMarathon.endsAt,
        lmSettledAt: linkedMarathon.settledAt,
        actTitle: linkedActivity.title,
        actDistance: linkedActivity.distanceM,
        actMoving: linkedActivity.movingSeconds,
        actSport: linkedActivity.sport,
        actPolyline: linkedActivity.polyline,
        actHideMap: linkedActivity.hideMap,
        // The linked activity is shown only if the viewer may see the activity itself.
        actVisible: sql<boolean>`coalesce(${visibleTo(viewerId, linkedActivity.ownerId, linkedActivity.visibility, users.isPrivate)}, false)`,
        sessTitle: linkedSession.title,
        sessMinutes: linkedSession.durationMinutes,
        clubId: postClub.id,
        clubSlug: postClub.slug,
        clubName: postClub.name,
        snkToken: web3Sneakers.tokenId,
        snkClass: web3Sneakers.sneakerClass,
        snkRarity: web3Sneakers.rarity,
        snkLevel: web3Sneakers.level,
        snkSeed: web3Sneakers.seed,
        snkHatchAt: web3Sneakers.hatchAt,
        rankAt: sql<string>`${rankAt}::text`,
        suggested,
        reelVideo: {
          key: reels.videoKey,
          posterKey: reels.posterKey,
          durationSeconds: reels.durationSeconds,
          trimStart: reels.trimStart,
          trimEnd: reels.trimEnd,
          width: reels.width,
          height: reels.height,
          exploreState: reels.exploreState,
        },
        latestComment: sql<{ authorName: string; authorHandle: string; body: string } | null>`(
          select json_build_object('authorName', cu.display_name, 'authorHandle', cu.handle, 'body', c.body)
          from ${comments} c join ${users} cu on cu.id = c.author_id
          where c.post_id = ${posts.id} and c.deleted_at is null and c.moderation = 'visible' and cu.deleted_at is null
          order by c.created_at desc limit 1
        )`,
      })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.authorId))
      .leftJoin(experts, eq(experts.userId, posts.authorId))
      .leftJoin(
        linkedActivity,
        and(eq(posts.linkedType, 'activity'), eq(linkedActivity.id, posts.linkedId), isNull(linkedActivity.deletedAt)),
      )
      .leftJoin(linkedSession, and(eq(posts.linkedType, 'session'), eq(linkedSession.id, posts.linkedId)))
      .leftJoin(linkedChallenge, and(eq(posts.linkedType, 'challenge'), eq(linkedChallenge.id, posts.linkedId)))
      .leftJoin(postClub, eq(postClub.id, posts.clubId))
      .leftJoin(web3Sneakers, and(eq(posts.linkedType, 'sneaker'), eq(web3Sneakers.id, posts.linkedId)))
      .leftJoin(linkedDef, and(eq(posts.linkedType, 'personal_challenge'), eq(linkedDef.id, posts.linkedId)))
      .leftJoin(defCreator, eq(defCreator.id, linkedDef.creatorId))
      .leftJoin(defCreatorExpert, eq(defCreatorExpert.userId, linkedDef.creatorId))
      .leftJoin(postWin, eq(postWin.sharedPostId, posts.id))
      .leftJoin(linkedMarathon, and(eq(posts.linkedType, 'marathon'), eq(linkedMarathon.id, posts.linkedId)))
      .leftJoin(reels, eq(reels.postId, posts.id))
      .where(and(this.visible(viewerId, scope), page))
      .orderBy(...(ranked ? [desc(rankAt), desc(posts.id)] : [desc(posts.createdAt), desc(posts.id)]))
      .limit(limit + 1);

    // YogaCraft and GymCraft shares: the course, lesson, live class or routine, never anyone's weights or sets.
    const practice = await loadPracticeItems(
      this.db,
      rows.flatMap((r) => (isPracticeType(r.p.linkedType) && r.p.linkedId ? [{ type: r.p.linkedType, id: r.p.linkedId }] : [])),
    );

    return toPage(
      rows.map((r) => ({ ...r, createdAt: ranked ? new Date(r.rankAt) : r.p.createdAt, id: r.p.id })),
      limit,
      (r): Post => {
        let linked: Post['linked'] = null;
        if (r.p.linkedType === 'activity' && r.actTitle != null && r.actVisible) {
          const km = (r.actDistance ?? 0) / 1000;
          const minutes = Math.round((r.actMoving ?? 0) / 60);
          const paceSecPerKm = km > 0.2 ? Math.round((r.actMoving ?? 0) / km) : null;
          linked = {
            type: 'activity',
            id: r.p.linkedId!,
            title: r.actTitle,
            subtitle: km > 0 ? `${km.toFixed(2)} km · ${minutes} min` : `${minutes} min`,
            polyline: r.actHideMap ? null : r.actPolyline,
            meta: { sport: r.actSport, distanceM: r.actDistance ?? 0, movingSeconds: r.actMoving ?? 0, paceSecPerKm },
          };
        } else if (r.p.linkedType === 'session' && r.sessTitle) {
          linked = { type: 'session', id: r.p.linkedId!, title: r.sessTitle, subtitle: `${r.sessMinutes} min` };
        } else if (isPracticeType(r.p.linkedType) && r.p.linkedId && practice.has(practiceKey(r.p.linkedType, r.p.linkedId))) {
          const item = practice.get(practiceKey(r.p.linkedType, r.p.linkedId))!;
          linked = {
            type: r.p.linkedType,
            id: r.p.linkedId,
            title: item.title,
            subtitle: practiceLine(item),
            meta: { craft: item.craft, access: item.access, cta: PRACTICE_SHARE_CTA[r.p.linkedType] },
          };
        } else if (r.p.linkedType === 'sneaker' && r.snkToken != null) {
          // A sneaker still in its 108-second Oxygen stage keeps its class and rarity hidden.
          const hatched = !r.snkHatchAt || r.snkHatchAt.getTime() <= Date.now();
          const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
          linked = {
            type: 'sneaker',
            id: r.p.linkedId!,
            title: hatched ? `${cap(r.snkRarity!)} ${cap(r.snkClass!)} #${r.snkToken}` : `Sneaker #${r.snkToken}`,
            subtitle: hatched ? `Level ${r.snkLevel}` : 'In Oxygen',
            meta: { tokenId: r.snkToken, class: hatched ? r.snkClass : null, rarity: hatched ? r.snkRarity : null, seed: r.snkSeed, hatched },
          };
        } else if (r.win?.id) {
          // A shared win: the badge. Body numbers only when the member chose to include them.
          const m = r.win.marathon;
          linked = {
            type: 'win',
            id: r.win.id,
            title: r.win.title,
            subtitle: r.win.bodyData && !r.win.sharedNumbers ? PRIVATE_RESULT : r.win.result,
            meta: {
              kind: r.win.kind,
              completedOn: r.win.completedOn,
              format: m?.format ?? null,
              tier: m?.tier ?? null,
              rank: m?.rank ?? null,
              entrants: m?.entrants ?? null,
              // A marathon win shared while its edition was open links the edition; friends can join until it closes.
              marathonId: r.lmId ?? null,
              open: r.lmId != null && !r.lmSettledAt && (r.lmEndsAt?.getTime() ?? 0) > Date.now(),
            },
          };
        }
        const def = r.def?.id ? r.def : null;
        return {
          id: r.p.id,
          author: toUserSummary(r.author),
          type: r.p.type,
          body: r.p.body,
          mediaUrls: r.p.mediaKeys.map((k) => mediaUrl(k)).filter((u): u is string => !!u),
          // Reels: the feed and profiles show the poster and open /reels/{id}.
          ...(r.p.type === 'reel' && r.reelVideo?.key
            ? {
                video: {
                  url: videoUrl(r.reelVideo.key) ?? '',
                  posterUrl: mediaUrl(r.reelVideo.posterKey),
                  width: r.reelVideo.width!,
                  height: r.reelVideo.height!,
                  // The kept part when the reel is trimmed.
                  ...playedPart({ durationSeconds: r.reelVideo.durationSeconds!, trimStart: r.reelVideo.trimStart, trimEnd: r.reelVideo.trimEnd }),
                  // Whether it is in Explore: the creator's own only.
                  exploreState: r.p.authorId === viewerId ? r.reelVideo.exploreState : null,
                },
              }
            : {}),
          visibility: r.p.visibility,
          linked,
          club: r.clubId ? { id: r.clubId, slug: r.clubSlug!, name: r.clubName! } : null,
          isSponsored: r.p.isSponsored,
          isDemo: r.p.isDemo,
          kudosCount: r.p.kudosCount,
          commentCount: r.p.commentCount,
          hasKudos: r.hasKudos,
          cheerCount: r.p.cheerCount,
          hasCheered: r.hasCheered,
          challenge: r.chId
            ? {
                kind: 'fitcraft',
                id: r.chId,
                slug: r.chSlug!,
                title: r.chTitle!,
                takenCount: r.chTaken,
                hasTaken: r.chHasTaken,
                // Still shown once closed, so the post keeps its context; the app then opens it read-only.
                open: r.chState === 'published' && r.chEndsAt!.getTime() > Date.now(),
              }
            : def
              ? {
                  kind: 'personal',
                  id: def.id,
                  // Personal challenges open by id (their preview); the slug is the id too.
                  slug: def.id,
                  title: def.title,
                  creator: r.defCreatorBlocked ? null : toUserSummaryOrNull(r.defCreator),
                  goalLabel: goalLabelOf({
                    goal: def.goal,
                    rule: def.rule,
                    unit: def.unit,
                    target: def.target,
                    targetIsChange: def.targetIsChange,
                    perWeek: def.perWeek,
                    weeks: def.weeks,
                    days: def.days,
                    variation: def.variation,
                  }),
                  takenCount: r.defTaken,
                  hasTaken: r.defHasTaken,
                  // Closed once the creator left; a block with the creator can't join either.
                  open: def.state === 'open' && !r.defCreatorBlocked,
                }
              : null,
          isMine: r.p.authorId === viewerId,
          // Only the For you feed marks posts from outside your circle.
          suggested: !!r.suggested,
          editedAt: r.p.editedAt?.toISOString() ?? null,
          createdAt: r.p.createdAt.toISOString(),
          latestComment: r.latestComment,
        };
      },
    );
  }

  private toComment(c: typeof comments.$inferSelect, author: Parameters<typeof toUserSummary>[0], viewerId: string): Comment {
    return {
      id: c.id,
      postId: c.postId,
      author: toUserSummary(author),
      body: c.body,
      isMine: c.authorId === viewerId,
      editedAt: c.editedAt?.toISOString() ?? null,
      createdAt: c.createdAt.toISOString(),
    };
  }
}
