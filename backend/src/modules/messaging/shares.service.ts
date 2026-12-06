import { HttpStatus, Injectable } from '@nestjs/common';
import { localDateOf, recapMonthSchema, type PracticeShareType, type ShareRef, type SharedCard, type Units } from '@fitcraft/shared';
import { and, desc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { AppError, badRequest, notFound } from '../../common/errors';
import { mediaUrl, toUserSummary, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, blocks, challenges, clubs, experts, follows, lifeStories, posts, programs, reels, users } from '../../db/schema';
import { loadPracticeItems, practiceKey } from '../crafts/practice-links';
import { practiceLine } from '../crafts/rules';
import { GoalsService } from '../goals/goals.service';
import { readMinutes } from '../life-stories/rules';
import { loadRecapSessions } from '../recaps/recap-data';
import { RecapsService } from '../recaps/recaps.service';
import { computeRecords } from '../users/insights';
import { normalizePrivacy } from '../users/privacy';
import { shareNoun } from './rules';
import {
  activityCard,
  challengeCard,
  clubCard,
  everyoneCanSee,
  goalCard,
  isUuid,
  lifeStoryCard,
  parseRecordRef,
  postCard,
  practiceCard,
  profileCard,
  recapCard,
  recordCard,
  UNSHAREABLE_POST_TYPES,
  visibleToMember,
  type MemberRel,
  type ShareRule,
} from './share-cards';

export interface Sharer {
  id: string;
  units: Units;
  timeZone: string;
}

export const notVisible = () => new AppError(HttpStatus.FORBIDDEN, 'not_visible', "Some people in this chat can't see this");

/**
 * Builds the `SharedCard` snapshot for a share at send time, from the
 * sender's point of view. The sender must be able to see the thing (404
 * otherwise, so nothing leaks) and so must every current member of the chat
 * (403 `not_visible`). Opening the card later goes through the normal screen,
 * which checks access again.
 */
@Injectable()
export class SharesService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly goals: GoalsService,
    private readonly recaps: RecapsService,
  ) {}

  /** `memberIds`: everyone currently in the chat, the sender included. */
  async build(sender: Sharer, memberIds: readonly string[], ref: ShareRef): Promise<{ card: SharedCard; noun: string }> {
    switch (ref.type) {
      case 'activity':
        return this.activity(sender, memberIds, ref.id);
      case 'post':
        return this.post(sender, memberIds, ref.id);
      case 'record':
        return this.record(sender, memberIds, ref.id);
      case 'goal':
        return this.goal(sender, memberIds, ref.id);
      case 'recap':
        return this.recap(sender, memberIds, ref.id);
      case 'profile':
        return this.profile(sender, memberIds, ref.id);
      case 'challenge':
        return this.challenge(ref.id);
      case 'club':
        return this.club(ref.id);
      case 'course':
      case 'lesson':
      case 'live_class':
      case 'routine':
        return this.practice(ref.type, ref.id);
      case 'life_story':
        return this.lifeStory(sender, memberIds, ref.id);
    }
  }

  // ---------------------------------------------------------------- per type

  private async activity(sender: Sharer, memberIds: readonly string[], id: string) {
    if (!isUuid(id)) throw notFound('Activity');
    const [a] = await this.db
      .select({
        id: activities.id,
        ownerId: activities.ownerId,
        title: activities.title,
        sport: activities.sport,
        movingSeconds: activities.movingSeconds,
        distanceM: activities.distanceM,
        visibility: activities.visibility,
        // Trimmed around the owner's privacy zones when it was saved: the same line the feed shows. Raw GPS is never read.
        polyline: activities.polyline,
        hideMap: activities.hideMap,
      })
      .from(activities)
      .innerJoin(users, eq(users.id, activities.ownerId))
      .where(and(eq(activities.id, id), isNull(activities.deletedAt), isNull(users.deletedAt), isNull(users.suspendedAt)));
    if (!a) throw notFound('Activity');
    await this.check(a.ownerId, sender.id, memberIds, { kind: 'content', visibility: a.visibility }, 'Activity');
    return { card: activityCard(a, sender.units), noun: shareNoun('activity', a.sport) };
  }

  private async post(sender: Sharer, memberIds: readonly string[], id: string) {
    if (!isUuid(id)) throw notFound('Post');
    const [p] = await this.db
      .select({
        id: posts.id,
        authorId: posts.authorId,
        type: posts.type,
        body: posts.body,
        mediaKeys: posts.mediaKeys,
        visibility: posts.visibility,
        authorName: users.displayName,
        authorHandle: users.handle,
        posterKey: reels.posterKey,
      })
      .from(posts)
      .innerJoin(users, eq(users.id, posts.authorId))
      .leftJoin(reels, eq(reels.postId, posts.id))
      .where(and(eq(posts.id, id), isNull(posts.deletedAt), eq(posts.moderation, 'visible'), isNull(users.deletedAt), isNull(users.suspendedAt)));
    if (!p) throw notFound('Post');
    await this.check(p.authorId, sender.id, memberIds, { kind: 'content', visibility: p.visibility }, 'Post');
    if (UNSHAREABLE_POST_TYPES.includes(p.type)) throw badRequest('not_shareable', "Food, water, weight and body data can't be shared in chats");
    const reel = p.type === 'reel';
    return { card: postCard({ ...p, reel, imageUrl: mediaUrl(reel ? p.posterKey : p.mediaKeys[0]) }), noun: reel ? 'reel' : shareNoun('post') };
  }

  /** `activityId:recordKey`: the sender's own mark that was a record when it was set (the insights records computation). */
  private async record(sender: Sharer, memberIds: readonly string[], id: string) {
    const ref = parseRecordRef(id);
    if (!ref) throw notFound('Record');
    const [a] = await this.db
      .select({ id: activities.id, title: activities.title, visibility: activities.visibility, localDate: activities.localDate, startedAt: activities.startedAt })
      .from(activities)
      .where(and(eq(activities.id, ref.activityId), eq(activities.ownerId, sender.id), isNull(activities.deletedAt)));
    if (!a) throw notFound('Record');
    const sessions = await loadRecapSessions(this.db, sender.id, a.localDate);
    const upTo = sessions.filter((s) => s.startedAt.getTime() < a.startedAt.getTime() || (s.startedAt.getTime() === a.startedAt.getTime() && s.id <= a.id));
    const record = computeRecords(upTo).find((r) => r.key === ref.key && r.activityId === a.id);
    if (!record) throw notFound('Record');
    const [owner] = await this.db.select({ profilePrivacy: users.profilePrivacy }).from(users).where(eq(users.id, sender.id));
    const rule: ShareRule = { kind: 'record', visibility: a.visibility, records: normalizePrivacy(owner?.profilePrivacy).records };
    await this.check(sender.id, sender.id, memberIds, rule, 'Record');
    return { card: recordCard(record, a.title, sender.units), noun: shareNoun('record') };
  }

  private async goal(sender: Sharer, memberIds: readonly string[], id: string) {
    if (!isUuid(id)) throw notFound('Goal');
    const goal = (await this.goals.list(sender.id, sender.timeZone)).find((g) => g.id === id);
    if (!goal) throw notFound('Goal');
    await this.check(sender.id, sender.id, memberIds, { kind: 'own' }, 'Goal');
    return { card: goalCard(goal, sender.units), noun: shareNoun('goal') };
  }

  private async recap(sender: Sharer, memberIds: readonly string[], month: string) {
    if (!recapMonthSchema.safeParse(month).success) throw notFound('Recap');
    const recap = await this.recaps.get(sender.id, sender.timeZone, month);
    const rels = await this.check(sender.id, sender.id, memberIds, { kind: 'own' }, 'Recap');
    return { card: recapCard(recap, await this.recapCover(sender, month, rels), sender.units), noun: shareNoun('recap') };
  }

  /** The newest photo from the sender's posts that month that everyone in the chat may see (the recap's own cover may be from a private post). */
  private async recapCover(sender: Sharer, month: string, rels: readonly MemberRel[]): Promise<string | null> {
    const rows = await this.db
      .select({ key: sql<string | null>`${posts.mediaKeys}[1]`, visibility: posts.visibility })
      .from(posts)
      .where(
        and(
          eq(posts.authorId, sender.id),
          isNull(posts.deletedAt),
          eq(posts.moderation, 'visible'),
          sql`cardinality(${posts.mediaKeys}) > 0`,
          sql`to_char(${posts.createdAt} at time zone ${sender.timeZone}, 'YYYY-MM') = ${month}`,
        ),
      )
      .orderBy(desc(posts.createdAt))
      .limit(20);
    const p = rows.find((r) => everyoneCanSee({ kind: 'content', visibility: r.visibility }, rels));
    return mediaUrl(p?.key);
  }

  private async profile(sender: Sharer, memberIds: readonly string[], id: string) {
    if (!isUuid(id)) throw notFound('Profile');
    const [u] = await this.db
      .select({
        ...userSummaryColumns,
        followerCount: sql<number>`(select count(*)::int from ${follows} f where f.followee_id = ${users.id} and f.status = 'accepted')`,
      })
      .from(users)
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(and(eq(users.id, id), isNull(users.deletedAt), isNull(users.suspendedAt)));
    if (!u) throw notFound('Profile');
    await this.check(u.id, sender.id, memberIds, { kind: 'person' }, 'Profile');
    return { card: profileCard({ ...toUserSummary(u), followerCount: u.followerCount }), noun: shareNoun('profile') };
  }

  /** By slug, like the challenge routes. */
  private async challenge(slug: string) {
    const [c] = await this.db.select().from(challenges).where(and(eq(challenges.slug, slug), eq(challenges.state, 'published')));
    if (!c) throw notFound('Challenge');
    const card = challengeCard({
      slug: c.slug,
      title: c.title,
      organiser: c.organiser,
      targetDays: c.rules.targetDays,
      endsOn: localDateOf(c.endsAt, c.timeZone),
      ended: c.endsAt.getTime() < Date.now(),
    });
    return { card, noun: shareNoun('challenge') };
  }

  /** By slug, like the club routes (`/clubs/:slug`). */
  private async club(slug: string) {
    const [c] = await this.db
      .select({ slug: clubs.slug, name: clubs.name, coverKey: clubs.coverKey, memberCount: clubs.memberCount, durationDays: programs.durationDays })
      .from(clubs)
      .leftJoin(programs, eq(programs.id, clubs.programId))
      .where(and(eq(clubs.slug, slug), eq(clubs.state, 'published')));
    if (!c) throw notFound('Club');
    return { card: clubCard({ ...c, coverUrl: mediaUrl(c.coverKey) }), noun: shareNoun('club') };
  }

  /**
   * A YogaCraft or GymCraft course (slug or id; published), lesson, live class
   * or routine (a published session): public practice content everyone may
   * see. The card never carries anyone's weights, sets or logs.
   */
  private async practice(type: PracticeShareType, id: string) {
    const item = (await loadPracticeItems(this.db, [{ type, id }])).get(practiceKey(type, id));
    const what = { course: 'Course', lesson: 'Lesson', live_class: 'Class', routine: 'Routine' }[type];
    if (!item) throw notFound(what);
    const card = practiceCard({ type, id: item.cardId, title: item.title, subtitle: practiceLine(item), imageUrl: item.imageUrl, url: item.url });
    return { card, noun: shareNoun(type) };
  }

  /**
   * A real story: published (approved, when it is for Everyone) and readable
   * by the sender and everyone in the chat, as the story itself (visibility,
   * private accounts, blocks).
   */
  private async lifeStory(sender: Sharer, memberIds: readonly string[], id: string) {
    if (!isUuid(id)) throw notFound('Story');
    const [s] = await this.db
      .select({ s: lifeStories, authorName: users.displayName })
      .from(lifeStories)
      .innerJoin(users, eq(users.id, lifeStories.authorId))
      .where(and(eq(lifeStories.id, id), eq(lifeStories.state, 'published'), isNull(users.deletedAt), isNull(users.suspendedAt)));
    if (!s || (s.s.visibility === 'everyone' && !s.s.approvedAt)) throw notFound('Story');
    await this.check(s.s.authorId, sender.id, memberIds, { kind: 'content', visibility: s.s.visibility }, 'Story');
    const card = lifeStoryCard({ id: s.s.id, title: s.s.title, authorName: s.authorName, readMinutes: readMinutes(s.s), coverUrl: mediaUrl(s.s.coverKey) });
    return { card, noun: shareNoun('life_story') };
  }

  // ---------------------------------------------------------------- access

  /**
   * The sender must see it (else 404) and every other member too (else 403
   * `not_visible`). Returns each member's relationship to the owner, sender first.
   */
  private async check(ownerId: string, senderId: string, memberIds: readonly string[], rule: ShareRule, what: string): Promise<MemberRel[]> {
    const viewers = [senderId, ...memberIds.filter((m) => m !== senderId)];
    const rels = await this.relationships(ownerId, viewers);
    if (!visibleToMember(rule, rels[0]!)) throw notFound(what);
    if (!everyoneCanSee(rule, rels.slice(1))) throw notVisible();
    return rels;
  }

  /** Each viewer's relationship to `ownerId`, in order (as `VisibilityService.relationship`, batched). */
  private async relationships(ownerId: string, viewerIds: readonly string[]): Promise<MemberRel[]> {
    const others = viewerIds.filter((v) => v !== ownerId);
    const [owner] = await this.db.select({ isPrivate: users.isPrivate }).from(users).where(eq(users.id, ownerId));
    const [blockRows, followRows] = others.length
      ? await Promise.all([
          this.db
            .select({ blocker: blocks.blockerId, blocked: blocks.blockedId })
            .from(blocks)
            .where(or(and(eq(blocks.blockerId, ownerId), inArray(blocks.blockedId, others)), and(eq(blocks.blockedId, ownerId), inArray(blocks.blockerId, others)))),
          this.db
            .select({ follower: follows.followerId })
            .from(follows)
            .where(and(eq(follows.followeeId, ownerId), inArray(follows.followerId, others), eq(follows.status, 'accepted'))),
        ])
      : [[], []];
    const blocked = new Set(blockRows.map((r) => (r.blocker === ownerId ? r.blocked : r.blocker)));
    const following = new Set(followRows.map((r) => r.follower));
    return viewerIds.map((v) =>
      v === ownerId
        ? { self: true, blocked: false, following: true, ownerPrivate: false }
        : { self: false, blocked: blocked.has(v), following: following.has(v), ownerPrivate: owner?.isPrivate ?? true },
    );
  }
}
