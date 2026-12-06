import { Injectable } from '@nestjs/common';
import type { ContentState, ExpertRequestState, ReviewQueueCounts, UserRole } from '@fitcraft/shared';
import { and, count, desc, eq, gte, ilike, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { mediaUrl } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import {
  activities,
  adminAudit,
  challengeEntries,
  challenges,
  clubs,
  enrolments,
  comments,
  enquiries,
  expertRequests,
  experts,
  foodEntries,
  lifeStories,
  lifeStoryKindWords,
  lifeStoryUpdates,
  messages,
  posts,
  reels,
  reports,
  sessions,
  stories,
  users,
} from '../../db/schema';
import { videoUrl } from '../reels/rules';

export type ReportAction = 'hide' | 'remove' | 'dismiss' | 'suspend_user';

/** Allowed expert-request transitions. A request never jumps straight to a false "confirmed". */
const REQUEST_TRANSITIONS: Record<ExpertRequestState, ExpertRequestState[]> = {
  submitted: ['reviewed', 'declined'],
  reviewed: ['confirmed', 'declined'],
  confirmed: [],
  declined: [],
};

const CONTENT_TRANSITIONS: Record<ContentState, ContentState[]> = {
  draft: ['published', 'archived'],
  published: ['archived'],
  archived: ['draft'],
};

@Injectable()
export class AdminService {
  constructor(@InjectDb() private readonly db: Database) {}

  private audit(actorId: string, action: string, targetType: string, targetId: string, detail?: unknown) {
    return this.db.insert(adminAudit).values({ actorId, action, targetType, targetId, detail: detail ?? null });
  }

  /** Real-member metrics only: demo and staff accounts are excluded. */
  async stats() {
    const since = new Date(Date.now() - 7 * 86_400_000);
    const real = and(eq(users.isDemo, false), eq(users.role, 'member'), isNull(users.deletedAt));
    const [[members], [onboarded], [newMembers], [acts], [meals], [openReports], [newEnquiries], [openRequests]] =
      await Promise.all([
        this.db.select({ n: count() }).from(users).where(real),
        this.db.select({ n: count() }).from(users).where(and(real, sql`${users.onboardedAt} is not null`)),
        this.db.select({ n: count() }).from(users).where(and(real, gte(users.createdAt, since))),
        this.db
          .select({ n: count() })
          .from(activities)
          .innerJoin(users, eq(users.id, activities.ownerId))
          .where(and(real, gte(activities.createdAt, since), isNull(activities.deletedAt))),
        this.db
          .select({ n: count() })
          .from(foodEntries)
          .innerJoin(users, eq(users.id, foodEntries.ownerId))
          .where(and(real, gte(foodEntries.createdAt, since))),
        this.db.select({ n: count() }).from(reports).where(eq(reports.state, 'open')),
        this.db.select({ n: count() }).from(enquiries).where(eq(enquiries.state, 'new')),
        this.db.select({ n: count() }).from(expertRequests).where(eq(expertRequests.state, 'submitted')),
      ]);
    return {
      members: members?.n ?? 0,
      onboardedMembers: onboarded?.n ?? 0,
      newMembersLast7Days: newMembers?.n ?? 0,
      activitiesLast7Days: acts?.n ?? 0,
      foodEntriesLast7Days: meals?.n ?? 0,
      openReports: openReports?.n ?? 0,
      newEnquiries: newEnquiries?.n ?? 0,
      openExpertRequests: openRequests?.n ?? 0,
      note: 'Excludes demo, staff and deleted accounts.',
    };
  }

  // ---------------------------------------------------------------- moderation

  /**
   * `GET /admin/review`: what waits for a moderator. Reels: pending ones and
   * those held automatically (flags or reports) that no moderator has decided yet.
   */
  async reviewCounts(): Promise<ReviewQueueCounts> {
    const [[stories], [updates], [reelRows], [open]] = await Promise.all([
      this.db
        .select({ n: count() })
        .from(lifeStories)
        .innerJoin(users, eq(users.id, lifeStories.authorId))
        .where(and(eq(lifeStories.state, 'in_review'), isNull(users.deletedAt))),
      this.db
        .select({ n: count() })
        .from(lifeStoryUpdates)
        .innerJoin(lifeStories, eq(lifeStories.id, lifeStoryUpdates.storyId))
        .innerJoin(users, eq(users.id, lifeStories.authorId))
        .where(and(eq(lifeStoryUpdates.state, 'in_review'), isNull(users.deletedAt))),
      this.db
        .select({ n: count() })
        .from(reels)
        .innerJoin(posts, eq(posts.id, reels.postId))
        .innerJoin(users, eq(users.id, posts.authorId))
        .where(
          and(
            isNull(posts.deletedAt),
            eq(posts.moderation, 'visible'),
            isNull(users.deletedAt),
            or(eq(reels.exploreState, 'pending'), and(eq(reels.exploreState, 'held'), isNull(reels.exploreReviewedAt))),
          ),
        ),
      this.db.select({ n: count() }).from(reports).where(eq(reports.state, 'open')),
    ]);
    return { stories: stories?.n ?? 0, updates: updates?.n ?? 0, reels: reelRows?.n ?? 0, reports: open?.n ?? 0 };
  }

  async listReports(state: 'open' | 'actioned' | 'dismissed') {
    const reporter = alias(users, 'reporter');
    const rows = await this.db
      .select({ r: reports, reporterHandle: reporter.handle })
      .from(reports)
      .innerJoin(reporter, eq(reporter.id, reports.reporterId))
      .where(eq(reports.state, state))
      .orderBy(desc(reports.createdAt))
      .limit(200);

    return Promise.all(
      rows.map(async ({ r, reporterHandle }) => ({
        id: r.id,
        reason: r.reason,
        details: r.details,
        state: r.state,
        createdAt: r.createdAt.toISOString(),
        reporter: reporterHandle,
        target: { type: r.targetType, id: r.targetId, ...(await this.targetPreview(r.targetType, r.targetId, r.snapshot)) },
      })),
    );
  }

  /**
   * What a moderator sees of a reported thing: up to 280 characters of text,
   * the author, and a picture when there is one (a post's first photo, a
   * reel's poster with its video, a 24-hour story's photo, a real story's cover).
   */
  private async targetPreview(
    type: string,
    id: string,
    snapshot?: string | null,
  ): Promise<{ preview: string; authorId: string | null; imageUrl?: string | null; videoUrl?: string | null }> {
    if (type === 'message') {
      // Chat messages can be edited or deleted after a report, so the preview is what was stored when it was reported.
      const [m] = await this.db.select({ senderId: messages.senderId }).from(messages).where(eq(messages.id, id));
      return { preview: snapshot ?? '(no snapshot)', authorId: m?.senderId ?? null };
    }
    if (type === 'post') {
      // A reel is a post: the preview carries its poster and video.
      const [p] = await this.db
        .select({ body: posts.body, authorId: posts.authorId, type: posts.type, mediaKeys: posts.mediaKeys, posterKey: reels.posterKey, videoKey: reels.videoKey })
        .from(posts)
        .leftJoin(reels, eq(reels.postId, posts.id))
        .where(eq(posts.id, id));
      if (!p) return { preview: '(deleted)', authorId: null, imageUrl: null };
      const reel = p.type === 'reel';
      return {
        preview: (reel ? `Reel: ${p.body}` : p.body).slice(0, 280),
        authorId: p.authorId,
        imageUrl: mediaUrl(reel ? p.posterKey : p.mediaKeys[0]),
        ...(reel ? { videoUrl: videoUrl(p.videoKey) } : {}),
      };
    }
    if (type === 'story') {
      const [s] = await this.db.select({ kind: stories.kind, body: stories.body, mediaKey: stories.mediaKey, authorId: stories.authorId }).from(stories).where(eq(stories.id, id));
      if (!s) return { preview: '(deleted)', authorId: null, imageUrl: null };
      return { preview: (s.body || (s.kind === 'photo' ? 'Photo story' : `${s.kind} story`)).slice(0, 280), authorId: s.authorId, imageUrl: mediaUrl(s.mediaKey) };
    }
    if (type === 'life_story') {
      const [s] = await this.db
        .select({ title: lifeStories.title, summary: lifeStories.summary, coverKey: lifeStories.coverKey, authorId: lifeStories.authorId })
        .from(lifeStories)
        .where(eq(lifeStories.id, id));
      if (!s) return { preview: '(deleted)', authorId: null, imageUrl: null };
      return { preview: [s.title, s.summary].filter(Boolean).join(' — ').slice(0, 280), authorId: s.authorId, imageUrl: mediaUrl(s.coverKey) };
    }
    if (type === 'kind_word') {
      const [k] = await this.db.select({ body: lifeStoryKindWords.body, fromId: lifeStoryKindWords.fromId }).from(lifeStoryKindWords).where(eq(lifeStoryKindWords.id, id));
      return { preview: k?.body.slice(0, 280) ?? '(deleted)', authorId: k?.fromId ?? null };
    }
    if (type === 'comment') {
      const [c] = await this.db
        .select({ body: comments.body, authorId: comments.authorId })
        .from(comments)
        .where(eq(comments.id, id));
      return { preview: c?.body.slice(0, 280) ?? '(deleted)', authorId: c?.authorId ?? null };
    }
    if (type === 'user') {
      const [u] = await this.db.select({ handle: users.handle }).from(users).where(eq(users.id, id));
      return { preview: u ? `@${u.handle}` : '(deleted)', authorId: id };
    }
    if (type === 'activity') {
      const [a] = await this.db
        .select({ title: activities.title, ownerId: activities.ownerId })
        .from(activities)
        .where(eq(activities.id, id));
      return { preview: a?.title ?? '(deleted)', authorId: a?.ownerId ?? null };
    }
    return { preview: '', authorId: null };
  }

  async actOnReport(actorId: string, id: string, action: ReportAction) {
    const [report] = await this.db.select().from(reports).where(eq(reports.id, id));
    if (!report) throw notFound('Report');
    const { authorId } = await this.targetPreview(report.targetType, report.targetId);

    await this.db.transaction(async (tx) => {
      if (action === 'hide' || action === 'remove') {
        const state = action === 'hide' ? 'hidden' : 'removed';
        if (report.targetType === 'post') await tx.update(posts).set({ moderation: state }).where(eq(posts.id, report.targetId));
        if (report.targetType === 'comment') {
          await tx.update(comments).set({ moderation: state }).where(eq(comments.id, report.targetId));
        }
        // A 24-hour story leaves the stories row for everyone, its author included.
        if (report.targetType === 'story') await tx.update(stories).set({ moderation: state }).where(eq(stories.id, report.targetId));
        // A real story is removed (the author sees it as removed); it leaves Explore and Story of the week.
        if (report.targetType === 'life_story') {
          await tx.update(lifeStories).set({ state: 'removed', featuredAt: null, reviewedBy: actorId, reviewedAt: new Date() }).where(eq(lifeStories.id, report.targetId));
        }
        if (report.targetType === 'kind_word') {
          const [k] = await tx
            .update(lifeStoryKindWords)
            .set({ moderation: state })
            .where(and(eq(lifeStoryKindWords.id, report.targetId), eq(lifeStoryKindWords.moderation, 'visible')))
            .returning({ storyId: lifeStoryKindWords.storyId });
          if (k) await tx.update(lifeStories).set({ kindWordCount: sql`greatest(0, ${lifeStories.kindWordCount} - 1)` }).where(eq(lifeStories.id, k.storyId));
        }
        // A chat message has no moderation state: hiding or removing it deletes it for everyone (the report keeps its snapshot).
        if (report.targetType === 'message') {
          await tx
            .update(messages)
            .set({ deletedAt: new Date(), body: '', photoKeys: [], share: null })
            .where(and(eq(messages.id, report.targetId), isNull(messages.deletedAt)));
        }
      }
      if (action === 'suspend_user') {
        if (!authorId) throw badRequest('no_author', 'Could not find the account to suspend');
        await tx.update(users).set({ suspendedAt: new Date() }).where(eq(users.id, authorId));
      }
      // Resolve every open report on the same target together.
      await tx
        .update(reports)
        .set({ state: action === 'dismiss' ? 'dismissed' : 'actioned', handledBy: actorId, handledAt: new Date() })
        .where(and(eq(reports.targetType, report.targetType), eq(reports.targetId, report.targetId), eq(reports.state, 'open')));
    });
    await this.audit(actorId, `report.${action}`, report.targetType, report.targetId, { reportId: id });
  }

  // ---------------------------------------------------------------- enquiries & expert requests

  listEnquiries() {
    return this.db.select().from(enquiries).orderBy(desc(enquiries.createdAt)).limit(500);
  }

  async updateEnquiry(actorId: string, id: string, patch: { state: 'new' | 'in_progress' | 'closed'; ownerAdminId?: string | null }) {
    const res = await this.db.update(enquiries).set(patch).where(eq(enquiries.id, id)).returning({ id: enquiries.id });
    if (!res.length) throw notFound('Enquiry');
    await this.audit(actorId, 'enquiry.update', 'enquiry', id, patch);
  }

  async listExpertRequests() {
    const requester = alias(users, 'requester');
    const expertUser = alias(users, 'expert_user');
    const rows = await this.db
      .select({
        r: expertRequests,
        requester: requester.handle,
        expert: expertUser.displayName,
      })
      .from(expertRequests)
      .innerJoin(requester, eq(requester.id, expertRequests.requesterId))
      .innerJoin(expertUser, eq(expertUser.id, expertRequests.expertId))
      .orderBy(desc(expertRequests.createdAt))
      .limit(500);
    return rows.map((x) => ({ ...x.r, requesterHandle: x.requester, expertName: x.expert }));
  }

  async updateExpertRequest(actorId: string, id: string, next: ExpertRequestState, responseNote?: string) {
    const [current] = await this.db.select().from(expertRequests).where(eq(expertRequests.id, id));
    if (!current) throw notFound('Expert request');
    if (!REQUEST_TRANSITIONS[current.state].includes(next)) {
      throw badRequest('invalid_transition', `A ${current.state} request cannot become ${next}`);
    }
    await this.db
      .update(expertRequests)
      .set({ state: next, responseNote: responseNote ?? current.responseNote, ownerAdminId: current.ownerAdminId ?? actorId })
      .where(eq(expertRequests.id, id));
    await this.audit(actorId, 'expert_request.transition', 'expert_request', id, { from: current.state, to: next });
  }

  // ---------------------------------------------------------------- experts

  async listExperts() {
    return this.db
      .select({ e: experts, handle: users.handle, displayName: users.displayName })
      .from(experts)
      .innerJoin(users, eq(users.id, experts.userId))
      .orderBy(desc(experts.createdAt));
  }

  /** Verification is recorded with reviewer and date; it is never self-assigned. */
  async verifyExpert(actorId: string, userId: string, note: string) {
    const res = await this.db
      .update(experts)
      .set({ verifiedBy: actorId, verifiedAt: new Date(), isListed: true })
      .where(eq(experts.userId, userId))
      .returning({ id: experts.userId });
    if (!res.length) throw notFound('Expert profile');
    await this.db.update(users).set({ role: 'expert' }).where(and(eq(users.id, userId), eq(users.role, 'member')));
    await this.audit(actorId, 'expert.verify', 'expert', userId, { note });
  }

  async unverifyExpert(actorId: string, userId: string, note: string) {
    await this.db.update(experts).set({ verifiedBy: null, verifiedAt: null, isListed: false }).where(eq(experts.userId, userId));
    await this.audit(actorId, 'expert.unverify', 'expert', userId, { note });
  }

  // ---------------------------------------------------------------- content

  listSessions(state?: ContentState) {
    return this.db
      .select({
        id: sessions.id,
        kind: sessions.kind,
        title: sessions.title,
        level: sessions.level,
        durationMinutes: sessions.durationMinutes,
        state: sessions.state,
        isDemo: sessions.isDemo,
        updatedAt: sessions.updatedAt,
      })
      .from(sessions)
      .where(state ? eq(sessions.state, state) : undefined)
      .orderBy(desc(sessions.updatedAt));
  }

  async setSessionState(actorId: string, id: string, next: ContentState) {
    const [current] = await this.db.select({ state: sessions.state }).from(sessions).where(eq(sessions.id, id));
    if (!current) throw notFound('Session');
    if (!CONTENT_TRANSITIONS[current.state].includes(next)) {
      throw badRequest('invalid_transition', `A ${current.state} session cannot become ${next}`);
    }
    await this.db
      .update(sessions)
      .set({ state: next, ...(next === 'published' ? { reviewedBy: actorId } : {}) })
      .where(eq(sessions.id, id));
    await this.audit(actorId, 'session.state', 'session', id, { from: current.state, to: next });
  }

  // ---------------------------------------------------------------- members

  /** Searchable member directory. Health data is never included. */
  async listMembers(filter: { q?: string; role?: UserRole; status: 'all' | 'active' | 'suspended' }) {
    const conds = [isNull(users.deletedAt)];
    if (filter.role) conds.push(eq(users.role, filter.role));
    if (filter.status === 'active') conds.push(isNull(users.suspendedAt));
    if (filter.status === 'suspended') conds.push(isNotNull(users.suspendedAt));
    if (filter.q) {
      const like = `%${filter.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      conds.push(or(ilike(users.handle, like), ilike(users.displayName, like))!);
    }
    const activityCount = sql<number>`(select count(*)::int from ${activities} a where a.owner_id = ${users.id} and a.deleted_at is null)`;
    const activeClubs = sql<number>`(select count(*)::int from ${enrolments} e where e.user_id = ${users.id} and e.state = 'active')`;
    return this.db
      .select({
        id: users.id,
        handle: users.handle,
        displayName: users.displayName,
        role: users.role,
        isDemo: users.isDemo,
        onboardedAt: users.onboardedAt,
        suspendedAt: users.suspendedAt,
        createdAt: users.createdAt,
        activityCount,
        activeClubs,
      })
      .from(users)
      .where(and(...conds))
      .orderBy(desc(users.createdAt))
      .limit(200);
  }

  private async memberOrThrow(id: string) {
    const [row] = await this.db
      .select({ id: users.id, role: users.role, suspendedAt: users.suspendedAt, deletedAt: users.deletedAt })
      .from(users)
      .where(eq(users.id, id));
    if (!row || row.deletedAt) throw notFound('Member');
    return row;
  }

  async setMemberRole(actor: { id: string; role: UserRole }, id: string, role: UserRole) {
    if (actor.id === id) throw badRequest('own_role', 'You cannot change your own role');
    const current = await this.memberOrThrow(id);
    if (current.role === role) return;
    if (current.role === 'admin') {
      const [admins] = await this.db.select({ n: count() }).from(users).where(and(eq(users.role, 'admin'), isNull(users.deletedAt)));
      if ((admins?.n ?? 0) <= 1) throw badRequest('last_admin', 'FitCraft must keep at least one admin');
    }
    await this.db.update(users).set({ role }).where(eq(users.id, id));
    await this.audit(actor.id, 'member.role', 'user', id, { from: current.role, to: role });
  }

  async setMemberSuspended(actor: { id: string; role: UserRole }, id: string, suspend: boolean, note: string) {
    if (actor.id === id) throw badRequest('own_account', 'You cannot suspend your own account');
    const current = await this.memberOrThrow(id);
    if (current.role === 'admin' && actor.role !== 'admin') throw forbidden('Only an admin can suspend another admin');
    if (Boolean(current.suspendedAt) === suspend) return;
    await this.db.update(users).set({ suspendedAt: suspend ? new Date() : null }).where(eq(users.id, id));
    await this.audit(actor.id, suspend ? 'member.suspend' : 'member.reinstate', 'user', id, { note });
  }

  // ---------------------------------------------------------------- clubs and challenges

  async listClubs() {
    const active = sql<number>`(select count(*)::int from ${enrolments} e where e.club_id = ${clubs.id} and e.state = 'active')`;
    const completed = sql<number>`(select count(*)::int from ${enrolments} e where e.club_id = ${clubs.id} and e.state = 'completed')`;
    return this.db
      .select({
        id: clubs.id,
        slug: clubs.slug,
        name: clubs.name,
        description: clubs.description,
        accessTier: clubs.accessTier,
        state: clubs.state,
        isPreview: clubs.isPreview,
        createdAt: clubs.createdAt,
        activeMembers: active,
        completedMembers: completed,
      })
      .from(clubs)
      .orderBy(desc(clubs.createdAt));
  }

  async setClubState(actorId: string, id: string, next: ContentState) {
    const [current] = await this.db.select({ state: clubs.state }).from(clubs).where(eq(clubs.id, id));
    if (!current) throw notFound('Club');
    if (!CONTENT_TRANSITIONS[current.state].includes(next)) {
      throw badRequest('invalid_transition', `A ${current.state} club cannot become ${next}`);
    }
    await this.db.update(clubs).set({ state: next }).where(eq(clubs.id, id));
    await this.audit(actorId, 'club.state', 'club', id, { from: current.state, to: next });
  }

  async listChallenges() {
    const entrants = sql<number>`(select count(*)::int from ${challengeEntries} ce where ce.challenge_id = ${challenges.id})`;
    return this.db
      .select({
        id: challenges.id,
        slug: challenges.slug,
        title: challenges.title,
        kind: challenges.kind,
        organiser: challenges.organiser,
        startsAt: challenges.startsAt,
        endsAt: challenges.endsAt,
        state: challenges.state,
        rules: challenges.rules,
        entrants,
      })
      .from(challenges)
      .orderBy(desc(challenges.startsAt));
  }

  async setChallengeState(actorId: string, id: string, next: ContentState) {
    const [current] = await this.db.select({ state: challenges.state }).from(challenges).where(eq(challenges.id, id));
    if (!current) throw notFound('Challenge');
    if (!CONTENT_TRANSITIONS[current.state].includes(next)) {
      throw badRequest('invalid_transition', `A ${current.state} challenge cannot become ${next}`);
    }
    await this.db.update(challenges).set({ state: next }).where(eq(challenges.id, id));
    await this.audit(actorId, 'challenge.state', 'challenge', id, { from: current.state, to: next });
  }

  // ---------------------------------------------------------------- audit log

  async listAudit(limit: number) {
    const rows = await this.db
      .select({ a: adminAudit, actorHandle: users.handle, actorName: users.displayName })
      .from(adminAudit)
      .innerJoin(users, eq(users.id, adminAudit.actorId))
      .orderBy(desc(adminAudit.createdAt))
      .limit(limit);
    return rows.map((r) => ({ ...r.a, actorHandle: r.actorHandle, actorName: r.actorName }));
  }
}
