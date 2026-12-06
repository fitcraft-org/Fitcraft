import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  addDays,
  localDateOf,
  PRACTICE_SHARE_TYPES,
  REEL_CAPTION_MAX,
  type AdminReelItem,
  type CreateReelInput,
  type DayCount,
  type MovementPref,
  type Page,
  type PracticeShareType,
  type Reel,
  type ReelCollection,
  type ReelDecisionInput,
  type ReelFeed,
  type ReelInsights,
  type ReelNextStep,
  type ReelNextStepType,
  type ReelTopic,
  type ReelViewInput,
  type RemovedFiles,
  type SaveReelResult,
  type Sport,
  type UpdateReelInput,
} from '@fitcraft/shared';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { beforeCursor, decodeCursor, encodeCursor } from '../../common/cursor';
import { AppError, badRequest, notFound } from '../../common/errors';
import { assertOwnMediaKey } from '../../common/media';
import { startedAfter } from '../../common/started';
import { iso, mediaUrl, toUserSummary, userSummaryColumns } from '../../common/views';
import { notBlocked, visibleTo } from '../../common/visibility';
import { env } from '../../config/env';
import { type Database, InjectDb } from '../../db/db.module';
import {
  activities,
  adminAudit,
  challengeDefs,
  challengeRuns,
  challenges,
  clubs,
  experts,
  exploreHides,
  follows,
  healthProfiles,
  kudos,
  notifications,
  postCheers,
  postSaves,
  posts,
  reelCollectionItems,
  reelCollections,
  reels,
  reelViews,
  reports,
  users,
} from '../../db/schema';
import { ContentCheckService, reviewFlags } from '../ai/content-check';
import { loadPracticeItems, practiceKey } from '../crafts/practice-links';
import { riskyClaims } from '../life-stories/rules';
import { notifyReelAuthor } from './review';
import {
  assertVideoExtension,
  checkTrim,
  checkVideoHead,
  decodeRankCursor,
  encodeRankCursor,
  EXPLORE_TRUSTED_REELS,
  exploreStateOnCreate,
  HELD_FLAGGED_NOTE,
  nextStepLabel,
  ownFiles,
  playedPart,
  reelInsightsSummary,
  reelStats,
  SCORE,
  videoUrl,
  viewerTopics,
  whyShown,
  type RankCursor,
} from './rules';

const isPracticeType = (t: string): t is PracticeShareType => (PRACTICE_SHARE_TYPES as readonly string[]).includes(t);

/** The featured reel is the best one from the last two weeks (the last two months when there is none). */
const FEATURED_DAYS = [14, 60] as const;
/** Collections per member. */
const MAX_COLLECTIONS = 50;
/** Days in the insights chart. */
const INSIGHT_DAYS = 14;
/** Moderation queue page. */
const QUEUE_LIMIT = 200;

/** Options for loading reels: the saved list (or one collection), the ranked score, or a moderator's view. */
interface RowsQuery {
  where: SQL;
  orderBy: SQL[];
  limit: number;
  score?: SQL<number>;
  savedBy?: string;
  collectionId?: string;
  /** A moderator's view: stats as the public would see them. */
  moderator?: boolean;
}

/**
 * Reels: a reel is a post (`type: 'reel'`) plus its `reels` row, so cheers,
 * comments, reports, privacy and `/post/{id}` come from posts. Explore lists
 * only public reels from public accounts the viewer hasn't hidden; a reel
 * opened directly follows the post's own visibility. Stats are built at view
 * time from the author's own activity, and only for viewers allowed to see
 * that activity. Cheer counts and insights are for the creator only.
 */
@Injectable()
export class ReelsService {
  private readonly logger = new Logger('Reels');

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly check: ContentCheckService,
  ) {}

  // ================================================================ reads

  /**
   * `GET /reels`: For you (no topic, ranked), a topic (ranked within it) or
   * your saved reels (newest saved first; `collection` narrows to one of your collections).
   */
  async list(viewerId: string, feed: ReelFeed | undefined, cursorRaw: string | undefined, limit: number, collectionId?: string): Promise<Page<Reel>> {
    if (feed === 'saved') return this.saved(viewerId, cursorRaw, limit, collectionId);
    const cursor = decodeRankCursor(cursorRaw);
    const asOf = cursor?.asOf ?? new Date();
    const mine = await this.topicsOf(viewerId);
    const score = this.score(viewerId, asOf, mine);
    const rows = await this.rows(viewerId, {
      where: and(
        this.explore(viewerId),
        sql`${posts.createdAt} <= ${asOf.toISOString()}::timestamptz`,
        feed ? sql`${reels.topics} @> array[${feed}]::text[]` : undefined,
        cursor ? sql`(${score}, ${posts.id}) < (${cursor.score}::int, ${cursor.id}::uuid)` : undefined,
      )!,
      orderBy: [desc(score), desc(posts.id)],
      limit: limit + 1,
      score,
    });
    const hasMore = rows.length > limit;
    const slice = rows.slice(0, limit);
    const last = slice[slice.length - 1];
    const next: RankCursor | null = hasMore && last ? { asOf, score: last.score ?? 0, id: last.p.id } : null;
    return { items: await this.toReels(viewerId, slice, mine), nextCursor: next ? encodeRankCursor(next) : null };
  }

  /** Your saved reels you may still see, newest saved first; or one of your collections, newest added first. */
  private async saved(viewerId: string, cursorRaw: string | undefined, limit: number, collectionId?: string): Promise<Page<Reel>> {
    const cursor = decodeCursor(cursorRaw);
    if (collectionId) await this.ownCollection(viewerId, collectionId);
    const rows = await this.rows(
      viewerId,
      collectionId
        ? {
            where: and(this.readable(viewerId), beforeCursor(reelCollectionItems.addedAt, reelCollectionItems.postId, cursor))!,
            orderBy: [desc(reelCollectionItems.addedAt), desc(reelCollectionItems.postId)],
            limit: limit + 1,
            collectionId,
          }
        : {
            where: and(this.readable(viewerId), beforeCursor(postSaves.createdAt, postSaves.postId, cursor))!,
            orderBy: [desc(postSaves.createdAt), desc(postSaves.postId)],
            limit: limit + 1,
            savedBy: viewerId,
          },
    );
    const hasMore = rows.length > limit;
    const slice = rows.slice(0, limit);
    const last = slice[slice.length - 1];
    return {
      items: await this.toReels(viewerId, slice, await this.topicsOf(viewerId)),
      nextCursor: hasMore && last?.savedAt ? encodeCursor({ at: last.savedAt, id: last.p.id }) : null,
    };
  }

  /** `GET /reels/featured`: the hero, the best recent public reel; null when there is none. */
  async featured(viewerId: string): Promise<Reel | null> {
    const views = sql`(select count(*)::int from ${reelViews} rv where rv.post_id = ${posts.id})`;
    const finishes = sql`(select count(*)::int from ${reelViews} rv where rv.post_id = ${posts.id} and rv.finished)`;
    // Demo-friendly: a reel with a stats line and a poster wins ties.
    const best = sql`(2 * ${posts.cheerCount} + 3 * ${finishes} + ${views} + case when ${reels.activityId} is not null and ${reels.showStats} then 50 else 0 end + case when ${reels.posterKey} is not null then 20 else 0 end)`;
    for (const days of FEATURED_DAYS) {
      const rows = await this.rows(viewerId, {
        where: and(this.explore(viewerId), gte(posts.createdAt, new Date(Date.now() - days * 86_400_000)))!,
        orderBy: [desc(best), desc(posts.createdAt), desc(posts.id)],
        limit: 1,
      });
      if (rows.length) return (await this.toReels(viewerId, rows, await this.topicsOf(viewerId)))[0]!;
    }
    return null;
  }

  /** `GET /reels/:id`: the post's own visibility (followers-only reels open for followers). 404 when not visible. */
  async get(viewerId: string, id: string): Promise<Reel> {
    const rows = await this.rows(viewerId, { where: and(this.readable(viewerId), eq(posts.id, id))!, orderBy: [], limit: 1 });
    if (!rows.length) throw notFound('Reel');
    return (await this.toReels(viewerId, rows, await this.topicsOf(viewerId)))[0]!;
  }

  /** `GET /reels/:id/replies`: verified experts' form checks on a reel you can see, newest first. */
  async replies(viewerId: string, id: string, cursorRaw: string | undefined, limit: number): Promise<Page<Reel>> {
    await this.visibleRow(viewerId, id);
    const cursor = decodeCursor(cursorRaw);
    const rows = await this.rows(viewerId, {
      where: and(this.readable(viewerId), eq(reels.replyTo, id), beforeCursor(posts.createdAt, posts.id, cursor))!,
      orderBy: [desc(posts.createdAt), desc(posts.id)],
      limit: limit + 1,
    });
    const hasMore = rows.length > limit;
    const slice = rows.slice(0, limit);
    const last = slice[slice.length - 1];
    return {
      items: await this.toReels(viewerId, slice, await this.topicsOf(viewerId)),
      nextCursor: hasMore && last ? encodeCursor({ at: last.p.createdAt, id: last.p.id }) : null,
    };
  }

  /**
   * `GET /reels/:id/insights`: the creator's numbers for one reel, with views
   * by day over the last 14 days in their time zone and one plain sentence.
   */
  async insightsOf(viewerId: string, id: string): Promise<ReelInsights> {
    await this.ownReel(viewerId, id);
    const [[me], [post], [saves], [avg]] = await Promise.all([
      this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, viewerId)),
      this.db
        .select({ cheers: posts.cheerCount, comments: posts.commentCount, r: reels })
        .from(posts)
        .innerJoin(reels, eq(reels.postId, posts.id))
        .where(eq(posts.id, id)),
      this.db.select({ n: sql<number>`count(*)::int` }).from(postSaves).where(eq(postSaves.postId, id)),
      this.db
        .select({ s: sql<number>`coalesce(avg(${reelViews.watchedSeconds}), 0)::float` })
        .from(reelViews)
        .where(eq(reelViews.postId, id)),
    ]);
    const tz = me?.tz ?? 'UTC';
    const ref = post?.r.nextStepType && post.r.nextStepId ? { type: post.r.nextStepType, id: post.r.nextStepId } : null;
    const step = ref ? ((await this.nextSteps(viewerId, [ref])).get(`${ref.type}:${ref.id}`) ?? null) : null;
    const base = await this.insights(id, step);
    const today = localDateOf(new Date(), tz);
    const from = addDays(today, -(INSIGHT_DAYS - 1));
    const day = sql<string>`to_char(${reelViews.firstViewedAt} at time zone ${tz}, 'YYYY-MM-DD')`;
    const byDay = await this.db
      .select({ d: day, n: sql<number>`count(*)::int` })
      .from(reelViews)
      .where(and(eq(reelViews.postId, id), gte(reelViews.firstViewedAt, new Date(Date.now() - (INSIGHT_DAYS + 1) * 86_400_000))))
      // By position: the time zone is a parameter, so the expression can't be repeated here.
      .groupBy(sql`1`);
    const viewsByDay: DayCount[] = Array.from({ length: INSIGHT_DAYS }, (_, i) => {
      const date = addDays(from, i);
      return { date, n: byDay.find((x) => x.d === date)?.n ?? 0 };
    });
    const avgWatchSeconds = Math.round(Number(avg?.s ?? 0) * 10) / 10;
    const played = post ? playedPart(post.r) : { durationSeconds: 0 };
    return {
      views: base.views,
      finishedShare: base.finishedShare,
      avgWatchSeconds,
      cheers: post?.cheers ?? 0,
      comments: post?.comments ?? 0,
      saves: saves?.n ?? 0,
      triedNextStep: base.triedNextStep,
      viewsByDay,
      summary: reelInsightsSummary({ ...base, avgWatchSeconds, durationSeconds: played.durationSeconds }),
    };
  }

  /** Public reels whose caption or topic matches `q` (Explore search). Never stored or logged. */
  async search(viewerId: string, q: string, limit: number): Promise<Reel[]> {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const term = q.trim().toLowerCase();
    const topics = (Object.entries({
      running: 'running run',
      strength: 'strength gym lifting',
      yoga: 'yoga',
      walking: 'walking walk',
      cycling: 'cycling ride bike',
      form_tips: 'form tips technique',
      beginners: 'beginners beginner starting',
    }) as [ReelTopic, string][]).filter(([, words]) => words.split(' ').some((w) => w.startsWith(term) || term.startsWith(w)));
    const topicMatch = topics.length
      ? sql`${reels.topics} && array[${sql.join(
          topics.map(([t]) => sql`${t}`),
          sql`, `,
        )}]::text[]`
      : sql`false`;
    const rows = await this.rows(viewerId, {
      where: and(this.explore(viewerId), sql`(${posts.body} ilike ${like} or ${topicMatch})`)!,
      orderBy: [desc(posts.createdAt), desc(posts.id)],
      limit,
    });
    return this.toReels(viewerId, rows, await this.topicsOf(viewerId));
  }

  // ================================================================ writes

  /**
   * `POST /reels`. Checks the keys, the trim, the linked activity and next
   * step, and a form check's rules (verified experts only, on a reel that
   * asked for one and that they can see). Then the automatic check decides
   * Explore: flagged → held; a creator with 3+ reels in Explore → approved;
   * otherwise pending until a moderator approves it. Followers see it at once.
   */
  async create(viewerId: string, input: CreateReelInput): Promise<Reel> {
    assertOwnMediaKey(viewerId, input.videoKey, 'reel');
    assertVideoExtension(input.videoKey);
    if (input.posterKey) assertOwnMediaKey(viewerId, input.posterKey, 'reel');
    const trim = checkTrim(input);
    let askerId: string | null = null;
    if (input.replyTo) {
      const [expert] = await this.db.select({ verifiedAt: experts.verifiedAt }).from(experts).where(eq(experts.userId, viewerId));
      if (!expert?.verifiedAt) throw new AppError(HttpStatus.FORBIDDEN, 'experts_only', 'Only verified experts can post a form check');
      const target = await this.visibleRow(viewerId, input.replyTo);
      if (target.authorId === viewerId) throw badRequest('own_reel', "You can't post a form check on your own reel");
      if (!target.askFormCheck) throw badRequest('form_check_not_asked', "This reel didn't ask for a form check");
      askerId = target.authorId;
    }
    if (input.activityId) {
      const [a] = await this.db
        .select({ id: activities.id })
        .from(activities)
        .where(and(eq(activities.id, input.activityId), eq(activities.ownerId, viewerId), isNull(activities.deletedAt)));
      if (!a) throw badRequest('invalid_link', 'You can only link your own activities');
    }
    if (input.nextStep) await this.validateNextStep(viewerId, input.nextStep.type, input.nextStep.id);
    await this.probe(input.videoKey);

    const flags = await this.flagsFor(input.caption);
    const exploreState = exploreStateOnCreate({ approvedReels: await this.approvedReels(viewerId), flagged: flags.length > 0 });
    const id = await this.db.transaction(async (tx) => {
      const [p] = await tx
        .insert(posts)
        .values({ authorId: viewerId, type: 'reel', body: input.caption, visibility: input.visibility })
        .returning({ id: posts.id });
      await tx.insert(reels).values({
        postId: p!.id,
        videoKey: input.videoKey,
        posterKey: input.posterKey ?? null,
        durationSeconds: trim.fileSeconds,
        trimStart: trim.trimStart,
        trimEnd: trim.trimEnd,
        width: input.width,
        height: input.height,
        topics: input.topics,
        activityId: input.activityId ?? null,
        showStats: input.showStats,
        allowComments: input.allowComments,
        nextStepType: input.nextStep?.type ?? null,
        nextStepId: input.nextStep?.id ?? null,
        exploreState,
        exploreFlags: flags,
        exploreNote: exploreState === 'held' ? HELD_FLAGGED_NOTE : null,
        // A form check answers someone else's question; it doesn't ask one.
        askFormCheck: input.replyTo ? false : input.askFormCheck,
        replyTo: input.replyTo ?? null,
      });
      if (askerId) {
        const [who] = await tx.select({ isDemo: users.isDemo }).from(users).where(eq(users.id, askerId));
        if (who && !who.isDemo) {
          await tx.insert(notifications).values({ userId: askerId, actorId: viewerId, kind: 'reel_form_check', targetType: 'reel', targetId: p!.id });
        }
      }
      return p!.id;
    });
    return this.get(viewerId, id);
  }

  /**
   * `PATCH /reels/:id`. A changed caption is checked again: a new flag holds
   * the reel from Explore (followers still see it); otherwise it keeps its state.
   */
  async update(viewerId: string, id: string, input: UpdateReelInput): Promise<Reel> {
    await this.ownReel(viewerId, id);
    const [current] = await this.db
      .select({ state: reels.exploreState, flags: reels.exploreFlags, body: posts.body })
      .from(reels)
      .innerJoin(posts, eq(posts.id, reels.postId))
      .where(eq(reels.postId, id));
    const flags = input.caption !== undefined && input.caption !== current?.body ? await this.flagsFor(input.caption) : null;
    await this.db.transaction(async (tx) => {
      const post: Partial<typeof posts.$inferInsert> = {};
      if (input.caption !== undefined) Object.assign(post, { body: input.caption.slice(0, REEL_CAPTION_MAX), editedAt: new Date() });
      if (input.visibility !== undefined) post.visibility = input.visibility;
      if (Object.keys(post).length) await tx.update(posts).set(post).where(eq(posts.id, id));
      const reel: Partial<typeof reels.$inferInsert> = {};
      if (input.topics !== undefined) reel.topics = input.topics;
      if (input.showStats !== undefined) reel.showStats = input.showStats;
      if (input.allowComments !== undefined) reel.allowComments = input.allowComments;
      if (input.askFormCheck !== undefined) reel.askFormCheck = input.askFormCheck;
      if (flags) {
        reel.exploreFlags = flags;
        const added = flags.filter((f) => !(current?.flags ?? []).includes(f));
        if (added.length && current?.state !== 'held') {
          Object.assign(reel, { exploreState: 'held', exploreNote: HELD_FLAGGED_NOTE, exploreReviewedBy: null, exploreReviewedAt: null });
        }
      }
      if (Object.keys(reel).length) await tx.update(reels).set(reel).where(eq(reels.postId, id));
    });
    return this.get(viewerId, id);
  }

  /**
   * Soft-deletes the post (the reel leaves every list, the feed and profiles)
   * and returns the stored files the app should delete with the member's own
   * token: the video and poster in their own folder (never sample URLs).
   */
  async remove(viewerId: string, id: string): Promise<RemovedFiles> {
    await this.ownReel(viewerId, id);
    const [r] = await this.db.select({ videoKey: reels.videoKey, posterKey: reels.posterKey }).from(reels).where(eq(reels.postId, id));
    await this.db.update(posts).set({ deletedAt: new Date() }).where(eq(posts.id, id));
    return {
      removed: true,
      files: ownFiles(viewerId, [
        { bucket: 'reels', key: r?.videoKey },
        { bucket: 'media', key: r?.posterKey },
      ]),
    };
  }

  /** Records a view once per viewer (the longest watch and the first finish are kept). Your own views are not counted. */
  async view(viewerId: string, id: string, input: ReelViewInput): Promise<void> {
    const reel = await this.visibleRow(viewerId, id);
    if (reel.authorId === viewerId) return;
    const now = new Date();
    await this.db
      .insert(reelViews)
      .values({ postId: id, viewerId, watchedSeconds: input.watchedSeconds, finished: input.finished, finishedAt: input.finished ? now : null })
      .onConflictDoUpdate({
        target: [reelViews.postId, reelViews.viewerId],
        set: {
          watchedSeconds: sql`greatest(${reelViews.watchedSeconds}, excluded.watched_seconds)`,
          finished: sql`${reelViews.finished} or excluded.finished`,
          finishedAt: sql`coalesce(${reelViews.finishedAt}, excluded.finished_at)`,
          lastViewedAt: now,
        },
      });
  }

  /**
   * Saves to "All saved". With `collectionIds`, the reel ends up in exactly
   * those of your collections (an empty list takes it out of all of them);
   * without, its collections are left as they are. 404 for a collection that isn't yours.
   */
  async save(viewerId: string, id: string, collectionIds?: string[]): Promise<SaveReelResult> {
    await this.visibleRow(viewerId, id);
    await this.db.transaction(async (tx) => {
      await tx.insert(postSaves).values({ postId: id, userId: viewerId }).onConflictDoNothing();
      if (collectionIds === undefined) return;
      const wanted = [...new Set(collectionIds)];
      if (wanted.length) {
        const own = await tx
          .select({ id: reelCollections.id })
          .from(reelCollections)
          .where(and(inArray(reelCollections.id, wanted), eq(reelCollections.ownerId, viewerId)));
        if (own.length !== wanted.length) throw notFound('Collection');
      }
      const held = (
        await tx
          .select({ id: reelCollectionItems.collectionId })
          .from(reelCollectionItems)
          .innerJoin(reelCollections, eq(reelCollections.id, reelCollectionItems.collectionId))
          .where(and(eq(reelCollectionItems.postId, id), eq(reelCollections.ownerId, viewerId)))
      ).map((r) => r.id);
      const out = held.filter((c) => !wanted.includes(c));
      const add = wanted.filter((c) => !held.includes(c));
      if (out.length) await tx.delete(reelCollectionItems).where(and(eq(reelCollectionItems.postId, id), inArray(reelCollectionItems.collectionId, out)));
      if (add.length) await tx.insert(reelCollectionItems).values(add.map((collectionId) => ({ collectionId, postId: id }))).onConflictDoNothing();
      const touched = [...out, ...add];
      if (touched.length) await tx.update(reelCollections).set({ updatedAt: new Date() }).where(inArray(reelCollections.id, touched));
    });
    return { isSaved: true, collectionIds: (await this.collectionIdsOf(viewerId, [id])).get(id) ?? [] };
  }

  /** Unsaves: out of "All saved" and every one of your collections. */
  async unsave(viewerId: string, id: string): Promise<SaveReelResult> {
    await this.db.transaction(async (tx) => {
      await tx.delete(postSaves).where(and(eq(postSaves.postId, id), eq(postSaves.userId, viewerId)));
      const mine = tx.select({ id: reelCollections.id }).from(reelCollections).where(eq(reelCollections.ownerId, viewerId));
      const removed = await tx
        .delete(reelCollectionItems)
        .where(and(eq(reelCollectionItems.postId, id), inArray(reelCollectionItems.collectionId, mine)))
        .returning({ id: reelCollectionItems.collectionId });
      if (removed.length) {
        await tx
          .update(reelCollections)
          .set({ updatedAt: new Date() })
          .where(
            inArray(
              reelCollections.id,
              removed.map((r) => r.id),
            ),
          );
      }
    });
    return { isSaved: false, collectionIds: [] };
  }

  // ================================================================ collections

  /** `GET /me/collections`: yours, most recently changed first, each with a count and its newest reel's poster. */
  async collections(viewerId: string): Promise<ReelCollection[]> {
    const live = sql`p.deleted_at is null and p.moderation = 'visible'`;
    const rows = await this.db
      .select({
        c: reelCollections,
        count: sql<number>`(select count(*)::int from ${reelCollectionItems} ci join ${posts} p on p.id = ci.post_id where ci.collection_id = ${reelCollections}.id and ${live})`,
        cover: sql<
          string | null
        >`(select r.poster_key from ${reelCollectionItems} ci join ${posts} p on p.id = ci.post_id join ${reels} r on r.post_id = ci.post_id where ci.collection_id = ${reelCollections}.id and ${live} order by ci.added_at desc limit 1)`,
      })
      .from(reelCollections)
      .where(eq(reelCollections.ownerId, viewerId))
      .orderBy(desc(reelCollections.updatedAt), desc(reelCollections.id));
    return rows.map((r) => ({ id: r.c.id, name: r.c.name, count: r.count, coverUrl: mediaUrl(r.cover), updatedAt: r.c.updatedAt.toISOString() }));
  }

  /** `POST /me/collections`. Up to 50 per member (400 `too_many_collections`). */
  async createCollection(viewerId: string, name: string): Promise<ReelCollection> {
    const [n] = await this.db.select({ n: sql<number>`count(*)::int` }).from(reelCollections).where(eq(reelCollections.ownerId, viewerId));
    if ((n?.n ?? 0) >= MAX_COLLECTIONS) throw badRequest('too_many_collections', `You can have up to ${MAX_COLLECTIONS} collections`);
    const [c] = await this.db.insert(reelCollections).values({ ownerId: viewerId, name }).returning({ id: reelCollections.id });
    return this.collection(viewerId, c!.id);
  }

  async renameCollection(viewerId: string, id: string, name: string): Promise<ReelCollection> {
    await this.ownCollection(viewerId, id);
    await this.db.update(reelCollections).set({ name }).where(eq(reelCollections.id, id));
    return this.collection(viewerId, id);
  }

  /** Deletes the collection; its reels stay in "All saved". */
  async deleteCollection(viewerId: string, id: string): Promise<void> {
    await this.ownCollection(viewerId, id);
    await this.db.delete(reelCollections).where(eq(reelCollections.id, id));
  }

  private async collection(viewerId: string, id: string): Promise<ReelCollection> {
    const found = (await this.collections(viewerId)).find((c) => c.id === id);
    if (!found) throw notFound('Collection');
    return found;
  }

  private async ownCollection(viewerId: string, id: string) {
    const [c] = await this.db
      .select({ id: reelCollections.id })
      .from(reelCollections)
      .where(and(eq(reelCollections.id, id), eq(reelCollections.ownerId, viewerId)));
    if (!c) throw notFound('Collection');
  }

  /** Which of the viewer's collections hold each reel, oldest added first. */
  private async collectionIdsOf(viewerId: string, postIds: string[]): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    if (!postIds.length) return out;
    const rows = await this.db
      .select({ postId: reelCollectionItems.postId, id: reelCollectionItems.collectionId })
      .from(reelCollectionItems)
      .innerJoin(reelCollections, eq(reelCollections.id, reelCollectionItems.collectionId))
      .where(and(inArray(reelCollectionItems.postId, postIds), eq(reelCollections.ownerId, viewerId)))
      .orderBy(asc(reelCollectionItems.addedAt), asc(reelCollections.createdAt), asc(reelCollectionItems.collectionId));
    for (const r of rows) out.set(r.postId, [...(out.get(r.postId) ?? []), r.id]);
    return out;
  }

  // ================================================================ moderation

  /**
   * `GET /admin/reels?state=`: `pending` is every reel no person has reviewed
   * yet (pending, and held by the automatic check), so its length matches the
   * queue count; `held` is the reels a person held. Oldest first, with why they are there.
   */
  async forReview(moderatorId: string, state: 'pending' | 'held'): Promise<AdminReelItem[]> {
    const which =
      state === 'pending'
        ? or(eq(reels.exploreState, 'pending'), and(eq(reels.exploreState, 'held'), isNull(reels.exploreReviewedAt)))
        : and(eq(reels.exploreState, 'held'), isNotNull(reels.exploreReviewedAt));
    const rows = await this.rows(moderatorId, {
      where: and(eq(posts.type, 'reel'), isNull(posts.deletedAt), eq(posts.moderation, 'visible'), isNull(users.deletedAt), which)!,
      orderBy: [asc(posts.createdAt), asc(posts.id)],
      limit: QUEUE_LIMIT,
      moderator: true,
    });
    return this.toAdminItems(moderatorId, rows);
  }

  /**
   * A moderator's Explore decision: `approve` (into Explore), `hold` (out of
   * Explore, with a note the creator sees; required) or `remove` (the post is
   * removed everywhere and its open reports are resolved). Audited; the
   * creator is told about approve and hold.
   */
  async decide(actorId: string, id: string, input: ReelDecisionInput): Promise<AdminReelItem> {
    const [r] = await this.db
      .select({ state: reels.exploreState })
      .from(reels)
      .innerJoin(posts, eq(posts.id, reels.postId))
      .where(and(eq(reels.postId, id), isNull(posts.deletedAt)));
    if (!r) throw notFound('Reel');
    if (input.decision === 'hold' && !input.note) throw badRequest('note_required', 'Tell the creator why it is held');
    const now = new Date();
    await this.db.transaction(async (tx) => {
      const reviewed = { exploreReviewedBy: actorId, exploreReviewedAt: now };
      if (input.decision === 'approve') {
        await tx.update(reels).set({ ...reviewed, exploreState: 'approved', exploreNote: null }).where(eq(reels.postId, id));
        if (r.state !== 'approved') await notifyReelAuthor(tx, id, 'reel_explore_approved');
      } else if (input.decision === 'hold') {
        await tx.update(reels).set({ ...reviewed, exploreState: 'held', exploreNote: input.note! }).where(eq(reels.postId, id));
        await notifyReelAuthor(tx, id, 'reel_explore_held');
      } else {
        await tx.update(reels).set({ ...reviewed, exploreState: 'held', exploreNote: input.note ?? null }).where(eq(reels.postId, id));
        await tx.update(posts).set({ moderation: 'removed' }).where(eq(posts.id, id));
        await tx
          .update(reports)
          .set({ state: 'actioned', handledBy: actorId, handledAt: now })
          .where(and(eq(reports.targetType, 'post'), eq(reports.targetId, id), eq(reports.state, 'open')));
      }
      await tx.insert(adminAudit).values({ actorId, action: `reel.${input.decision}`, targetType: 'post', targetId: id, detail: { from: r.state, note: input.note ?? null } });
    });
    const rows = await this.rows(actorId, { where: and(eq(posts.type, 'reel'), eq(posts.id, id))!, orderBy: [], limit: 1, moderator: true });
    return (await this.toAdminItems(actorId, rows))[0]!;
  }

  private async toAdminItems(moderatorId: string, rows: Awaited<ReturnType<ReelsService['rows']>>): Promise<AdminReelItem[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.p.id);
    const authors = [...new Set(rows.map((r) => r.p.authorId))];
    const [open, approved, out] = await Promise.all([
      this.db
        .select({ id: reports.targetId, n: sql<number>`count(*)::int` })
        .from(reports)
        .where(and(eq(reports.targetType, 'post'), inArray(reports.targetId, ids), eq(reports.state, 'open')))
        .groupBy(reports.targetId),
      this.db
        .select({ authorId: posts.authorId, id: posts.id })
        .from(reels)
        .innerJoin(posts, eq(posts.id, reels.postId))
        .where(and(inArray(posts.authorId, authors), eq(reels.exploreState, 'approved'), isNull(posts.deletedAt), eq(posts.moderation, 'visible'))),
      this.toReels(moderatorId, rows, [], { moderator: true }),
    ]);
    return rows.map((r, i) => ({
      reel: out[i]!,
      exploreState: r.r.exploreState,
      reviewedAt: iso(r.r.exploreReviewedAt),
      flags: reviewFlags(r.r.exploreFlags, {
        openReports: open.find((o) => o.id === r.p.id)?.n ?? 0,
        newMember: r.r.exploreState !== 'approved' && approved.filter((a) => a.authorId === r.p.authorId && a.id !== r.p.id).length < EXPLORE_TRUSTED_REELS,
      }),
    }));
  }

  /** "Not interested" (this reel) or "Hide this person" (their reels on Explore). */
  async hide(viewerId: string, id: string, scope: 'reel' | 'author'): Promise<void> {
    const reel = await this.visibleRow(viewerId, id);
    if (reel.authorId === viewerId) throw badRequest('own_reel', "You can't hide your own reels");
    await this.db
      .insert(exploreHides)
      .values({ userId: viewerId, targetType: scope, targetId: scope === 'reel' ? id : reel.authorId })
      .onConflictDoNothing();
  }

  // ================================================================ internals

  /** Every read: the post exists, is visible and the viewer may see it (`visibleTo`). Expects `users` joined as the author. */
  private readable(viewerId: string): SQL {
    return and(
      eq(posts.type, 'reel'),
      isNull(posts.deletedAt),
      eq(posts.moderation, 'visible'),
      isNull(users.deletedAt),
      isNull(users.suspendedAt),
      visibleTo(viewerId, posts.authorId, posts.visibility, users.isPrivate),
    )!;
  }

  /** Explore lists: approved public reels from public accounts the viewer hasn't hidden (blocks are part of `readable`). */
  private explore(viewerId: string): SQL {
    return and(
      this.readable(viewerId),
      eq(reels.exploreState, 'approved'),
      eq(posts.visibility, 'everyone'),
      eq(users.isPrivate, false),
      sql`not exists (select 1 from ${exploreHides} h where h.user_id = ${viewerId} and ((h.target_type = 'reel' and h.target_id = ${posts.id}) or (h.target_type = 'author' and h.target_id = ${posts.authorId})))`,
    )!;
  }

  /** The ranked score "as of" a moment (see rules.ts `SCORE`): freshness, topic match, finish rate and following. */
  private score(viewerId: string, asOf: Date, mine: readonly ReelTopic[]): SQL<number> {
    const at = sql`${asOf.toISOString()}::timestamptz`;
    const fresh = sql`greatest(0, ${sql.raw(String(SCORE.fresh))} - extract(epoch from (${at} - ${posts.createdAt})) / ${sql.raw(String((SCORE.freshHours * 3600) / SCORE.fresh))})`;
    const views = sql`(select count(*) from ${reelViews} rv where rv.post_id = ${posts.id} and rv.first_viewed_at <= ${at})`;
    const finishes = sql`(select count(*) from ${reelViews} rv where rv.post_id = ${posts.id} and rv.finished_at <= ${at})`;
    const finish = sql`case when ${views} >= ${sql.raw(String(SCORE.minViews))} then ${sql.raw(String(SCORE.finish))}.0 * ${finishes} / ${views} else 0 end`;
    const topic = mine.length
      ? sql`case when ${reels.topics} && array[${sql.join(
          mine.map((t) => sql`${t}`),
          sql`, `,
        )}]::text[] then ${sql.raw(String(SCORE.topic))} else 0 end`
      : sql`0`;
    const following = sql`case when exists (select 1 from ${follows} f where f.follower_id = ${viewerId} and f.followee_id = ${posts.authorId} and f.status = 'accepted') then ${sql.raw(String(SCORE.following))} else 0 end`;
    return sql<number>`floor(${fresh} + ${topic} + ${finish} + ${following})::int`;
  }

  private async rows(viewerId: string, q: RowsQuery) {
    const act = alias(activities, 'reel_activity');
    const query = this.db
      .select({
        p: posts,
        r: reels,
        author: userSummaryColumns,
        hasCheered: sql<boolean>`exists (select 1 from ${postCheers} pc where pc.post_id = ${posts.id} and pc.user_id = ${viewerId})`,
        hasKudos: sql<boolean>`exists (select 1 from ${kudos} k where k.post_id = ${posts.id} and k.user_id = ${viewerId})`,
        isSaved: sql<boolean>`exists (select 1 from ${postSaves} ps where ps.post_id = ${posts.id} and ps.user_id = ${viewerId})`,
        following: sql<boolean>`exists (select 1 from ${follows} f where f.follower_id = ${viewerId} and f.followee_id = ${posts.authorId} and f.status = 'accepted')`,
        weekViews: sql<number>`(select count(*)::int from ${reelViews} rv where rv.post_id = ${posts.id} and rv.first_viewed_at > now() - interval '7 days')`,
        act: {
          id: act.id,
          sport: act.sport,
          distanceM: act.distanceM,
          movingSeconds: act.movingSeconds,
          elevationGainM: act.elevationGainM,
          localDate: act.localDate,
          trustLevel: act.trustLevel,
          proofFlags: act.proofFlags,
          verification: act.verification,
          deviceName: act.deviceName,
        },
        // The stats line only for viewers allowed to see the activity itself (a moderator sees it as the public would).
        actVisible: q.moderator
          ? sql<boolean>`coalesce(${act.visibility} = 'everyone' and not ${users.isPrivate}, false)`
          : sql<boolean>`coalesce(${visibleTo(viewerId, act.ownerId, act.visibility, users.isPrivate)}, false)`,
        score: q.score ?? sql<number | null>`null::int`,
        savedAt: q.collectionId ? reelCollectionItems.addedAt : q.savedBy ? postSaves.createdAt : sql<Date | null>`null::timestamptz`,
      })
      .from(reels)
      .innerJoin(posts, eq(posts.id, reels.postId))
      .innerJoin(users, eq(users.id, posts.authorId))
      .leftJoin(experts, eq(experts.userId, posts.authorId))
      .leftJoin(act, and(eq(act.id, reels.activityId), eq(act.ownerId, posts.authorId), isNull(act.deletedAt)));
    const joined = q.collectionId
      ? query.innerJoin(reelCollectionItems, and(eq(reelCollectionItems.postId, posts.id), eq(reelCollectionItems.collectionId, q.collectionId)))
      : q.savedBy
        ? query.innerJoin(postSaves, and(eq(postSaves.postId, posts.id), eq(postSaves.userId, q.savedBy)))
        : query;
    const rows = await joined
      .where(q.where)
      .orderBy(...q.orderBy)
      .limit(q.limit);
    return rows.map((r) => ({ ...r, score: r.score == null ? null : Number(r.score), savedAt: r.savedAt ? new Date(r.savedAt) : null }));
  }

  private async toReels(
    viewerId: string,
    rows: Awaited<ReturnType<ReelsService['rows']>>,
    mine: readonly ReelTopic[],
    opts: { moderator?: boolean } = {},
  ): Promise<Reel[]> {
    const ids = rows.map((r) => r.p.id);
    const [steps, replyNames, formChecks, collections] = await Promise.all([
      this.nextSteps(viewerId, rows.flatMap((r) => (r.r.nextStepType && r.r.nextStepId ? [{ type: r.r.nextStepType, id: r.r.nextStepId }] : []))),
      this.replyNames(viewerId, [...new Set(rows.flatMap((r) => (r.r.replyTo ? [r.r.replyTo] : [])))], opts.moderator ?? false),
      this.formCheckCounts(ids),
      this.collectionIdsOf(viewerId, ids),
    ]);
    const insights = new Map<string, Reel['insights']>();
    for (const r of rows) if (r.p.authorId === viewerId) insights.set(r.p.id, await this.insights(r.p.id, steps.get(`${r.r.nextStepType}:${r.r.nextStepId}`) ?? null));
    return rows.map((r) => {
      const isMine = r.p.authorId === viewerId;
      const reviewer = isMine || (opts.moderator ?? false);
      const replyName = r.r.replyTo ? replyNames.get(r.r.replyTo) : undefined;
      return {
        id: r.p.id,
        author: toUserSummary(r.author),
        caption: r.p.body,
        topics: r.r.topics,
        video: { url: videoUrl(r.r.videoKey) ?? '', posterUrl: mediaUrl(r.r.posterKey), width: r.r.width, height: r.r.height, ...playedPart(r.r) },
        visibility: r.p.visibility,
        allowComments: r.r.allowComments,
        stats: r.r.showStats && r.act?.id && r.actVisible ? reelStats({ ...r.act, id: r.act.id, proofFlags: r.act.proofFlags ?? [] } as Parameters<typeof reelStats>[0]) : null,
        nextStep: r.r.nextStepType && r.r.nextStepId ? (steps.get(`${r.r.nextStepType}:${r.r.nextStepId}`) ?? null) : null,
        cheerCount: isMine ? r.p.cheerCount : null,
        hasCheered: r.hasCheered,
        // Likes are public, as on every post.
        kudosCount: r.p.kudosCount,
        hasKudos: r.hasKudos,
        commentCount: r.p.commentCount,
        isSaved: r.isSaved,
        insights: isMine ? (insights.get(r.p.id) ?? null) : null,
        whyShown: opts.moderator ? null : whyShown({ isMine, following: r.following, topics: r.r.topics, weekViews: r.weekViews }, mine),
        exploreState: reviewer ? r.r.exploreState : null,
        exploreNote: reviewer ? r.r.exploreNote : null,
        askFormCheck: r.r.askFormCheck,
        replyTo: r.r.replyTo && replyName ? { id: r.r.replyTo, authorName: replyName } : null,
        formCheckCount: formChecks.get(r.p.id) ?? 0,
        collectionIds: collections.get(r.p.id) ?? [],
        isMine,
        isDemo: r.p.isDemo,
        createdAt: r.p.createdAt.toISOString(),
      };
    });
  }

  /** The author's name of each reel a form check answers, when that reel is still there (and visible to the viewer). */
  private async replyNames(viewerId: string, ids: string[], moderator: boolean): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (!ids.length) return out;
    const rows = await this.db
      .select({ id: posts.id, name: users.displayName })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.authorId))
      .where(and(inArray(posts.id, ids), moderator ? and(eq(posts.type, 'reel'), isNull(posts.deletedAt), isNull(users.deletedAt)) : this.readable(viewerId)));
    for (const r of rows) out.set(r.id, r.name);
    return out;
  }

  /** Expert form checks on each reel (replies that are still up). */
  private async formCheckCounts(ids: string[]): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    if (!ids.length) return out;
    const rows = await this.db
      .select({ id: reels.replyTo, n: sql<number>`count(*)::int` })
      .from(reels)
      .innerJoin(posts, eq(posts.id, reels.postId))
      .where(and(inArray(reels.replyTo, ids), isNull(posts.deletedAt), eq(posts.moderation, 'visible')))
      .groupBy(reels.replyTo);
    for (const r of rows) if (r.id) out.set(r.id, r.n);
    return out;
  }

  /** The automatic check's flags for a caption: risky-claim codes, plus the AI's label when AI is on. */
  private async flagsFor(caption: string): Promise<string[]> {
    return [...riskyClaims(caption), ...(await this.check.aiFlags(caption))];
  }

  /** The member's reels in Explore now. */
  private async approvedReels(authorId: string): Promise<number> {
    const [row] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(reels)
      .innerJoin(posts, eq(posts.id, reels.postId))
      .where(and(eq(posts.authorId, authorId), eq(reels.exploreState, 'approved'), isNull(posts.deletedAt), eq(posts.moderation, 'visible')));
    return row?.n ?? 0;
  }

  /** Views, the share watched to the end and how many viewers then started the next step (own reels only). */
  private async insights(postId: string, step: ReelNextStep | null): Promise<NonNullable<Reel['insights']>> {
    const tried = step ? startedAfter([{ type: step.type, id: step.id }], reelViews.viewerId, reelViews.firstViewedAt) : sql`false`;
    const [row] = await this.db
      .select({
        views: sql<number>`count(*)::int`,
        finished: sql<number>`count(*) filter (where ${reelViews.finished})::int`,
        tried: sql<number>`count(*) filter (where ${tried})::int`,
      })
      .from(reelViews)
      .where(eq(reelViews.postId, postId));
    const views = row?.views ?? 0;
    return { views, finishedShare: views ? Math.round(((row?.finished ?? 0) / views) * 100) / 100 : 0, triedNextStep: row?.tried ?? 0 };
  }

  /** Titles and labels for next steps that still exist (published, open, not blocked); keyed `type:id`. */
  private async nextSteps(viewerId: string, refs: { type: ReelNextStepType; id: string }[]): Promise<Map<string, ReelNextStep>> {
    const out = new Map<string, ReelNextStep>();
    if (!refs.length) return out;
    const ids = (t: ReelNextStepType) => [...new Set(refs.filter((r) => r.type === t).map((r) => r.id))];
    const put = (type: ReelNextStepType, id: string, title: string, slug: string | null = null) =>
      out.set(`${type}:${id}`, { type, id, title, label: nextStepLabel(type, title), slug });

    const ch = ids('challenge');
    if (ch.length) {
      const rows = await this.db
        .select({ id: challenges.id, title: challenges.title, slug: challenges.slug })
        .from(challenges)
        .where(and(inArray(challenges.id, ch), eq(challenges.state, 'published')));
      for (const r of rows) put('challenge', r.id, r.title, r.slug);
    }
    const cl = ids('club');
    if (cl.length) {
      const rows = await this.db.select({ id: clubs.id, name: clubs.name, slug: clubs.slug }).from(clubs).where(and(inArray(clubs.id, cl), eq(clubs.state, 'published')));
      for (const r of rows) put('club', r.id, r.name, r.slug);
    }
    const pc = ids('personal_challenge');
    if (pc.length) {
      const rows = await this.db
        .select({ id: challengeDefs.id, title: challengeDefs.title })
        .from(challengeDefs)
        .where(and(inArray(challengeDefs.id, pc), eq(challengeDefs.state, 'open'), notBlocked(viewerId, challengeDefs.creatorId)));
      for (const r of rows) put('personal_challenge', r.id, r.title);
    }
    const practice = refs.filter((r): r is { type: PracticeShareType; id: string } => isPracticeType(r.type));
    if (practice.length) {
      const items = await loadPracticeItems(this.db, practice);
      for (const r of practice) {
        const item = items.get(practiceKey(r.type, r.id));
        // A course opens by its slug (the card id); lessons, classes and routines by id.
        if (item) put(r.type, r.id, item.title, r.type === 'course' ? item.cardId : null);
      }
    }
    return out;
  }

  /** As posts' `validateLink`, except a club only needs to be published (the reel isn't posted inside it). */
  private async validateNextStep(viewerId: string, type: ReelNextStepType, id: string) {
    if (type === 'challenge') {
      const [c] = await this.db.select({ id: challenges.id }).from(challenges).where(and(eq(challenges.id, id), eq(challenges.state, 'published')));
      if (!c) throw badRequest('invalid_link', 'Challenge not found');
      return;
    }
    if (type === 'club') {
      const [c] = await this.db.select({ id: clubs.id }).from(clubs).where(and(eq(clubs.id, id), eq(clubs.state, 'published')));
      if (!c) throw badRequest('invalid_link', 'Club not found');
      return;
    }
    if (type === 'personal_challenge') {
      const [d] = await this.db.select({ creatorId: challengeDefs.creatorId, state: challengeDefs.state }).from(challengeDefs).where(eq(challengeDefs.id, id));
      if (!d || d.state !== 'open') throw badRequest('invalid_link', 'Challenge not found');
      if (d.creatorId !== viewerId) {
        const [r] = await this.db
          .select({ id: challengeRuns.id })
          .from(challengeRuns)
          .where(and(eq(challengeRuns.defId, id), eq(challengeRuns.userId, viewerId), eq(challengeRuns.state, 'active')));
        if (!r) throw badRequest('invalid_link', 'Only the creator, or someone taking part, can share this challenge');
      }
      return;
    }
    const found = await loadPracticeItems(this.db, [{ type, id }]);
    if (!found.has(practiceKey(type, id))) throw badRequest('invalid_link', 'Not found');
  }

  /**
   * HEAD-checks the uploaded video's public URL (exists, MP4 or MOV, within the
   * size limit). Skipped in tests, where there is no Storage.
   */
  private async probe(key: string) {
    if (env().NODE_ENV === 'test') return;
    const url = videoUrl(key);
    if (!url) throw badRequest('video_not_found', "We couldn't find the uploaded video. Try posting again.");
    let res: Response;
    try {
      res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000) });
    } catch (err) {
      this.logger.warn(`Reel video check failed: ${(err as Error).name}`);
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'storage_unavailable', "We couldn't check the uploaded video. Try again in a moment.");
    }
    const length = res.headers.get('content-length');
    checkVideoHead({ status: res.status, contentType: res.headers.get('content-type'), contentLength: length != null && length !== '' ? Number(length) : null });
  }

  /** The reel's author, when the viewer may see it; 404 otherwise. */
  private async visibleRow(viewerId: string, id: string): Promise<{ authorId: string; askFormCheck: boolean }> {
    const [row] = await this.db
      .select({ authorId: posts.authorId, askFormCheck: reels.askFormCheck })
      .from(reels)
      .innerJoin(posts, eq(posts.id, reels.postId))
      .innerJoin(users, eq(users.id, posts.authorId))
      .where(and(eq(reels.postId, id), this.readable(viewerId)));
    if (!row) throw notFound('Reel');
    return row;
  }

  private async ownReel(viewerId: string, id: string) {
    const [row] = await this.db
      .select({ id: posts.id })
      .from(reels)
      .innerJoin(posts, eq(posts.id, reels.postId))
      .where(and(eq(reels.postId, id), eq(posts.authorId, viewerId), isNull(posts.deletedAt)));
    if (!row) throw notFound('Reel');
  }

  /** The viewer's matching topics: sports in the last 90 days, onboarding movement, and beginners while new. */
  private async topicsOf(viewerId: string): Promise<ReelTopic[]> {
    const [sports, profile, total] = await Promise.all([
      this.db
        .selectDistinct({ sport: activities.sport })
        .from(activities)
        .where(and(eq(activities.ownerId, viewerId), isNull(activities.deletedAt), gte(activities.startedAt, new Date(Date.now() - 90 * 86_400_000)))),
      this.db.select({ prefs: healthProfiles.movementPrefs }).from(healthProfiles).where(eq(healthProfiles.userId, viewerId)),
      this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(activities)
        .where(and(eq(activities.ownerId, viewerId), isNull(activities.deletedAt))),
    ]);
    return viewerTopics(
      sports.map((s) => s.sport as Sport),
      (profile[0]?.prefs ?? []) as MovementPref[],
      total[0]?.n ?? 0,
    );
  }
}

