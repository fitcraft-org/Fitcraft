import { HttpStatus, Injectable } from '@nestjs/common';
import type {
  CircleCheckin,
  CircleCheckinInput,
  CircleDetail,
  CircleMyStatus,
  CircleRequest,
  CircleRequestInput,
  CircleSummary,
  CreateCircleInput,
  MyCircleRow,
  UserSummary,
} from '@fitcraft/shared';
import { and, asc, count, desc, eq, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { notBlocked } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import {
  blocks,
  circleCheckinCheers,
  circleCheckins,
  circleMembers,
  circles,
  clubMembers,
  clubs,
  conversationMembers,
  conversations,
  enrolments,
  experts,
  messages,
  users,
} from '../../db/schema';
import { ChatEvents } from '../messaging/chat-events.service';
import { systemLine } from '../messaging/views';
import { ClubContext, type Tx, type Viewer } from './access';
import { ClubNotifier } from './notify.service';
import { circleRowStatus } from './rules';

type CircleRow = typeof circles.$inferSelect;
type MemberRow = typeof circleMembers.$inferSelect;
const cm = conversationMembers;

/** A member organises at most this many active Circles. */
export const MAX_ORGANISED_CIRCLES = 3;
/** Demo: a request to a sample member's Circle in a sample club is approved this long after it was sent. */
export const SAMPLE_AUTO_APPROVE_MS = 30_000;
const CHECKINS_SHOWN = 50;

/** Notes on the sample requests a new Circle in a sample club receives (demo). */
const SAMPLE_REQUEST_NOTES = [
  'I check in most mornings and would love a smaller group to keep me going.',
  'New to the club. Happy to cheer everyone on.',
  'Looking for people on a similar routine. Count me in?',
];

const clubMembersOnly = () => new AppError(HttpStatus.FORBIDDEN, 'club_members_only', 'Join the club to take part in its Circles');
const circleFull = () => conflict('circle_full', 'This Circle is full');
const circlePrivate = () => new AppError(HttpStatus.FORBIDDEN, 'circle_private', 'This Circle stays private');
const organiserOnly = () => new AppError(HttpStatus.FORBIDDEN, 'organiser_only', "Only the Circle's organiser can do this");
const notInCircle = () => new AppError(HttpStatus.FORBIDDEN, 'not_in_circle', 'Only members of this Circle can do this');

function statusOf(c: CircleRow, viewerId: string, row: MemberRow | undefined): CircleMyStatus {
  if (c.organiserId === viewerId) return 'organiser';
  switch (row?.status) {
    case 'approved':
      return 'member';
    case 'pending':
      return 'pending';
    case 'declined':
    case 'removed':
      return 'declined';
    default:
      return 'none';
  }
}
const isInside = (s: CircleMyStatus) => s === 'organiser' || s === 'member';

type Approval = 'approved' | 'full' | 'gone';

/**
 * Circles: invite-only groups of 10–20 inside a club. Any club member can
 * create one and organise it; other members ask to join and the organiser
 * approves or declines. Inside (organiser and approved members only): the
 * member list, private check-ins with cheers, and the Circle's chat in Share.
 * Declined and removed members cannot ask again.
 */
@Injectable()
export class CirclesService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly ctx: ClubContext,
    private readonly events: ChatEvents,
    private readonly notifier: ClubNotifier,
  ) {}

  // ---------------------------------------------------------------- creating and reading

  /**
   * 403 `club_members_only`; 409 `circle_limit` past 3 active Circles. Creates
   * the Circle's private chat (kind `circle`). In a sample club, 3 sample
   * members ask to join straight away (demo).
   */
  async create(userId: string, slug: string, input: CreateCircleInput): Promise<CircleDetail> {
    const v = await this.ctx.viewer(userId);
    const club = await this.ctx.publishedClub(slug);
    if (!(await this.ctx.isClubMember(v.id, club.id))) throw clubMembersOnly();
    const now = new Date();
    const { circleId, conversationId } = await this.db.transaction(async (tx) => {
      // Serialise this member's Circles so two quick taps cannot pass the limit together.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, v.id)).for('update');
      const [organised] = await tx
        .select({ n: count() })
        .from(circles)
        .where(and(eq(circles.organiserId, v.id), eq(circles.state, 'active')));
      if ((organised?.n ?? 0) >= MAX_ORGANISED_CIRCLES) {
        throw conflict('circle_limit', `You can organise up to ${MAX_ORGANISED_CIRCLES} Circles at a time`);
      }
      const [conv] = await tx
        .insert(conversations)
        .values({ kind: 'circle', title: input.name, createdBy: v.id, createdAt: now, lastMessageAt: now })
        .returning({ id: conversations.id });
      await tx.insert(cm).values({ conversationId: conv!.id, userId: v.id, role: 'owner', status: 'active', joinedAt: now });
      await tx.insert(messages).values({ conversationId: conv!.id, kind: 'system', body: systemLine.created(v.displayName, input.name), createdAt: now });
      const [c] = await tx
        .insert(circles)
        .values({ clubId: club.id, name: input.name, purpose: input.purpose, capacity: input.capacity, organiserId: v.id, conversationId: conv!.id, isDemo: club.isDemo, createdAt: now })
        .returning({ id: circles.id });
      await tx.insert(circleMembers).values({ circleId: c!.id, userId: v.id, role: 'organiser', status: 'approved', requestedAt: now, decidedAt: now });
      if (club.isDemo) await this.addSampleRequests(tx, c!.id, club.id, v.id, now);
      return { circleId: c!.id, conversationId: conv!.id };
    });
    void this.events.conversation(conversationId);
    return this.detail(v, circleId);
  }

  /** The Circle as the viewer sees it; inside fields are null for anyone not in it. */
  async get(userId: string, id: string): Promise<CircleDetail> {
    const v = await this.ctx.viewer(userId);
    await this.settleSampleRequests({ circleId: id });
    return this.detail(v, id);
  }

  /** A club's active Circles: yours first, then the others, oldest first. */
  async forClub(v: Viewer, clubId: string): Promise<CircleSummary[]> {
    const rows = await this.db
      .select()
      .from(circles)
      .where(and(eq(circles.clubId, clubId), eq(circles.state, 'active'), notBlocked(v.id, circles.organiserId)))
      .orderBy(asc(circles.createdAt), asc(circles.id));
    const rank = (s: CircleSummary) => (isInside(s.myStatus) ? 0 : s.myStatus === 'pending' ? 1 : 2);
    return (await this.summaries(v.id, rows)).sort((a, b) => rank(a) - rank(b));
  }

  /** Circles you organise, belong to, or asked to join (pending), newest first. */
  async mine(v: Viewer): Promise<MyCircleRow[]> {
    const rows = await this.db
      .select({ c: circles })
      .from(circleMembers)
      .innerJoin(circles, eq(circles.id, circleMembers.circleId))
      .innerJoin(clubs, eq(clubs.id, circles.clubId))
      .where(
        and(
          eq(circleMembers.userId, v.id),
          inArray(circleMembers.status, ['approved', 'pending']),
          eq(circles.state, 'active'),
          eq(clubs.state, 'published'),
          notBlocked(v.id, circles.organiserId),
        ),
      )
      .orderBy(desc(circleMembers.requestedAt), desc(circles.id));
    const summaries = await this.summaries(
      v.id,
      rows.map((r) => r.c),
    );
    return summaries.map((circle) => ({ circle, status: circleRowStatus(circle.myStatus, circle.pendingRequests) }));
  }

  // ---------------------------------------------------------------- requests

  /**
   * Ask to join. 403 `club_members_only`; 403 `circle_private` once declined or
   * removed; 409 `circle_full`. Asking again while pending (or once in) changes nothing.
   */
  async request(userId: string, id: string, input: CircleRequestInput): Promise<CircleDetail> {
    const v = await this.ctx.viewer(userId);
    const c = await this.activeCircle(id, v.id);
    if (c.organiserId === v.id) return this.detail(v, id);
    if (!(await this.ctx.isClubMember(v.id, c.clubId))) throw clubMembersOnly();
    const mine = await this.memberRow(c.id, v.id);
    if (mine?.status === 'approved' || mine?.status === 'pending') return this.detail(v, id);
    if (mine?.status === 'declined' || mine?.status === 'removed') throw circlePrivate();
    if ((await this.approvedCount(c.id)) >= c.capacity) throw circleFull();
    const now = new Date();
    const note = input.note?.trim() || null;
    await this.db
      .insert(circleMembers)
      .values({ circleId: c.id, userId: v.id, role: 'member', status: 'pending', note, sample: false, requestedAt: now })
      .onConflictDoUpdate({
        target: [circleMembers.circleId, circleMembers.userId],
        set: { role: 'member', status: 'pending', note, sample: false, requestedAt: now, decidedAt: null },
        setWhere: sql`${circleMembers.status} = 'left'`,
      });
    await this.notifier.notify({
      userId: c.organiserId,
      actorId: v.id,
      kind: 'circle_request',
      targetType: 'circle',
      targetId: c.id,
      push: { title: c.name, body: `${v.displayName} asked to join your Circle`, url: `/clubs/circle/${c.id}` },
    });
    return this.detail(v, id);
  }

  /** Withdraw your pending request (you may ask again later). */
  async cancelRequest(userId: string, id: string): Promise<void> {
    await this.db
      .update(circleMembers)
      .set({ status: 'left', decidedAt: new Date() })
      .where(and(eq(circleMembers.circleId, id), eq(circleMembers.userId, userId), eq(circleMembers.status, 'pending')));
  }

  /** Organiser only. 409 `circle_full`. The member joins the Circle's chat and is told (`circle_approved`). */
  async approve(userId: string, id: string, applicantId: string): Promise<CircleDetail> {
    const v = await this.ctx.viewer(userId);
    const c = await this.activeCircle(id, v.id);
    if (c.organiserId !== v.id) throw organiserOnly();
    const req = await this.memberRow(c.id, applicantId);
    if (!req || req.status !== 'pending' || (await this.blockedEitherWay(v.id, applicantId))) throw notFound('Request');
    const outcome = await this.approveRequest(c, applicantId, v.displayName);
    if (outcome === 'full') throw circleFull();
    if (outcome === 'gone') throw notFound('Request');
    await this.notifier.notify({
      userId: applicantId,
      actorId: v.id,
      kind: 'circle_approved',
      targetType: 'circle',
      targetId: c.id,
      push: { title: c.name, body: `${v.displayName} approved your request. Welcome to the Circle.`, url: `/clubs/circle/${c.id}` },
    });
    return this.detail(v, id);
  }

  /** Organiser only. The Circle stays private to them; nobody is notified. */
  async decline(userId: string, id: string, applicantId: string): Promise<CircleDetail> {
    const v = await this.ctx.viewer(userId);
    const c = await this.activeCircle(id, v.id);
    if (c.organiserId !== v.id) throw organiserOnly();
    const [row] = await this.db
      .update(circleMembers)
      .set({ status: 'declined', decidedAt: new Date() })
      .where(and(eq(circleMembers.circleId, c.id), eq(circleMembers.userId, applicantId), eq(circleMembers.status, 'pending')))
      .returning({ userId: circleMembers.userId });
    if (!row) throw notFound('Request');
    return this.detail(v, id);
  }

  // ---------------------------------------------------------------- membership

  /** Leave a Circle (and its chat). 409 `organiser_cannot_leave`: the organiser closes it instead. */
  async leave(userId: string, id: string): Promise<void> {
    const v = await this.ctx.viewer(userId);
    const c = await this.activeCircle(id, v.id, false);
    if (c.organiserId === v.id) throw conflict('organiser_cannot_leave', 'As the organiser, close the Circle instead of leaving it');
    const mine = await this.memberRow(c.id, v.id);
    if (mine?.status === 'pending') return this.cancelRequest(v.id, c.id);
    if (mine?.status !== 'approved') return;
    await this.removeFromCircle(c, v.id, 'left', systemLine.left(v.displayName));
  }

  /** Organiser only: remove a member. They leave the chat and cannot ask again. */
  async remove(userId: string, id: string, memberId: string): Promise<void> {
    const v = await this.ctx.viewer(userId);
    const c = await this.activeCircle(id, v.id, false);
    if (c.organiserId !== v.id) throw organiserOnly();
    if (memberId === v.id) throw badRequest('organiser_cannot_leave', 'Close the Circle instead of removing yourself');
    const [u] = await this.db.select({ name: users.displayName }).from(users).where(eq(users.id, memberId));
    const removed = await this.removeFromCircle(c, memberId, 'removed', systemLine.removed(v.displayName, u?.name ?? 'a member'));
    if (!removed) throw notFound('Member');
  }

  /** Organiser only: closes the Circle; everyone leaves its chat. */
  async close(userId: string, id: string): Promise<void> {
    const v = await this.ctx.viewer(userId);
    const c = await this.activeCircle(id, v.id, false);
    if (c.organiserId !== v.id) throw organiserOnly();
    const now = new Date();
    const left = await this.db.transaction(async (tx) => {
      await tx.update(circles).set({ state: 'closed', closedAt: now }).where(eq(circles.id, c.id));
      if (!c.conversationId) return [];
      const rows = await tx
        .update(cm)
        .set({ status: 'left', role: 'member', pinnedAt: null })
        .where(and(eq(cm.conversationId, c.conversationId), inArray(cm.status, ['active', 'request', 'pending'])))
        .returning({ userId: cm.userId });
      await tx.insert(messages).values({ conversationId: c.conversationId, kind: 'system', body: `${v.displayName} closed ${c.name}`, createdAt: now });
      await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, c.conversationId));
      return rows.map((r) => r.userId);
    });
    for (const uid of left) void this.events.removed(uid, c.conversationId!);
  }

  /** True when the member organises an active Circle in this club. */
  async organisesIn(userId: string, clubId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: circles.id })
      .from(circles)
      .where(and(eq(circles.clubId, clubId), eq(circles.organiserId, userId), eq(circles.state, 'active')))
      .limit(1);
    return !!row;
  }

  /** Leaving a club: you leave its Circles (and their chats) and your pending requests there are withdrawn. */
  async leaveClubCircles(userId: string, clubId: string): Promise<void> {
    const rows = await this.db
      .select({ c: circles, status: circleMembers.status })
      .from(circleMembers)
      .innerJoin(circles, eq(circles.id, circleMembers.circleId))
      .where(
        and(
          eq(circleMembers.userId, userId),
          eq(circles.clubId, clubId),
          eq(circles.state, 'active'),
          ne(circles.organiserId, userId),
          inArray(circleMembers.status, ['approved', 'pending']),
        ),
      );
    if (!rows.length) return;
    const [u] = await this.db.select({ name: users.displayName }).from(users).where(eq(users.id, userId));
    for (const r of rows) {
      if (r.status === 'pending') await this.cancelRequest(userId, r.c.id);
      else await this.removeFromCircle(r.c, userId, 'left', systemLine.left(u?.name ?? 'A member'));
    }
  }

  // ---------------------------------------------------------------- check-ins

  /** Inside only (403 `not_in_circle`). Private to the Circle: never on the public feed. */
  async checkin(userId: string, id: string, input: CircleCheckinInput): Promise<CircleCheckin> {
    const v = await this.ctx.viewer(userId);
    const c = await this.activeCircle(id, v.id);
    if (!isInside(statusOf(c, v.id, await this.memberRow(c.id, v.id)))) throw notInCircle();
    const [row] = await this.db
      .insert(circleCheckins)
      .values({ circleId: c.id, userId: v.id, body: input.body, minutes: input.minutes ?? null })
      .returning({ id: circleCheckins.id });
    return this.checkinOrThrow(v.id, c.id, row!.id);
  }

  /** Inside only; not on your own check-in (400 `own_checkin`). */
  async cheer(userId: string, id: string, checkinId: string, on: boolean): Promise<CircleCheckin> {
    const v = await this.ctx.viewer(userId);
    const c = await this.activeCircle(id, v.id);
    if (!isInside(statusOf(c, v.id, await this.memberRow(c.id, v.id)))) throw notInCircle();
    const [chk] = await this.db
      .select({ userId: circleCheckins.userId })
      .from(circleCheckins)
      .where(and(eq(circleCheckins.id, checkinId), eq(circleCheckins.circleId, c.id)));
    if (!chk || (await this.blockedEitherWay(v.id, chk.userId))) throw notFound('Check-in');
    if (chk.userId === v.id) throw badRequest('own_checkin', "You can't cheer your own check-in");
    if (on) await this.db.insert(circleCheckinCheers).values({ checkinId, userId: v.id }).onConflictDoNothing();
    else await this.db.delete(circleCheckinCheers).where(and(eq(circleCheckinCheers.checkinId, checkinId), eq(circleCheckinCheers.userId, v.id)));
    return this.checkinOrThrow(v.id, c.id, checkinId);
  }

  /** Your own check-ins only. */
  async deleteCheckin(userId: string, id: string, checkinId: string): Promise<void> {
    const [chk] = await this.db
      .select({ userId: circleCheckins.userId })
      .from(circleCheckins)
      .where(and(eq(circleCheckins.id, checkinId), eq(circleCheckins.circleId, id)));
    if (!chk) throw notFound('Check-in');
    if (chk.userId !== userId) throw forbidden('You can only delete your own check-ins');
    await this.db.delete(circleCheckins).where(eq(circleCheckins.id, checkinId));
  }

  // ---------------------------------------------------------------- demo

  /**
   * Demo: a request to a sample member's Circle in a sample club is approved
   * 30 seconds after it was sent. Checked whenever that Circle (or the asker's
   * Clubs home) is read; never applies to real clubs or real organisers.
   */
  async settleSampleRequests(scope: { circleId?: string; userId?: string }): Promise<void> {
    const organiser = alias(users, 'organiser');
    const rows = await this.db
      .select({ c: circles, applicantId: circleMembers.userId, organiserName: organiser.displayName })
      .from(circleMembers)
      .innerJoin(circles, eq(circles.id, circleMembers.circleId))
      .innerJoin(clubs, eq(clubs.id, circles.clubId))
      .innerJoin(organiser, eq(organiser.id, circles.organiserId))
      .where(
        and(
          eq(circleMembers.status, 'pending'),
          eq(circles.state, 'active'),
          eq(clubs.isDemo, true),
          eq(organiser.isDemo, true),
          lte(circleMembers.requestedAt, new Date(Date.now() - SAMPLE_AUTO_APPROVE_MS)),
          scope.circleId ? eq(circleMembers.circleId, scope.circleId) : undefined,
          scope.userId ? eq(circleMembers.userId, scope.userId) : undefined,
        ),
      )
      .orderBy(asc(circleMembers.requestedAt));
    for (const r of rows) {
      if (await this.blockedEitherWay(r.c.organiserId, r.applicantId)) continue;
      if ((await this.approveRequest(r.c, r.applicantId, r.organiserName)) !== 'approved') continue;
      await this.notifier.notify({
        userId: r.applicantId,
        actorId: r.c.organiserId,
        kind: 'circle_approved',
        targetType: 'circle',
        targetId: r.c.id,
        push: { title: r.c.name, body: `${r.organiserName} approved your request. Welcome to the Circle.`, url: `/clubs/circle/${r.c.id}` },
      });
    }
  }

  /** Up to 3 sample members of the club ask to join a new Circle in a sample club (demo). */
  private async addSampleRequests(tx: Tx, circleId: string, clubId: string, organiserId: string, now: Date): Promise<void> {
    const people = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.isDemo, true),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          ne(users.id, organiserId),
          or(
            sql`exists (select 1 from ${clubMembers} m where m.club_id = ${clubId} and m.user_id = ${users.id} and m.status = 'active')`,
            sql`exists (select 1 from ${enrolments} e where e.club_id = ${clubId} and e.user_id = ${users.id} and e.state = 'active')`,
          ),
          notBlocked(organiserId, users.id),
        ),
      )
      .orderBy(asc(users.id))
      .limit(SAMPLE_REQUEST_NOTES.length);
    if (!people.length) return;
    await tx.insert(circleMembers).values(
      people.map((p, i) => ({
        circleId,
        userId: p.id,
        role: 'member' as const,
        status: 'pending' as const,
        note: SAMPLE_REQUEST_NOTES[i]!,
        sample: true,
        requestedAt: new Date(now.getTime() + i + 1),
      })),
    );
  }

  // ---------------------------------------------------------------- internals

  private async detail(v: Viewer, id: string): Promise<CircleDetail> {
    const c = await this.activeCircle(id, v.id);
    const [summary] = await this.summaries(v.id, [c]);
    const mine = await this.memberRow(c.id, v.id);
    const status = summary!.myStatus;
    const inside = isInside(status);
    const [members, checkins, requests] = await Promise.all([
      inside ? this.memberList(v.id, c.id) : null,
      inside ? this.checkinViews(v.id, c.id) : null,
      status === 'organiser' ? this.pendingRequests(v.id, c.id) : null,
    ]);
    return {
      ...summary!,
      members,
      checkins,
      conversationId: inside ? c.conversationId : null,
      requests,
      requestedAt: (status === 'pending' || status === 'declined') && mine ? mine.requestedAt.toISOString() : null,
    };
  }

  /** An active Circle in a published club; 404 otherwise, and (by default) when the viewer and the organiser blocked each other. */
  private async activeCircle(id: string, viewerId: string, respectBlocks = true): Promise<CircleRow> {
    const [row] = await this.db
      .select({ c: circles })
      .from(circles)
      .innerJoin(clubs, eq(clubs.id, circles.clubId))
      .where(
        and(
          eq(circles.id, id),
          eq(circles.state, 'active'),
          eq(clubs.state, 'published'),
          respectBlocks ? notBlocked(viewerId, circles.organiserId) : undefined,
        ),
      );
    if (!row) throw notFound('Circle');
    return row.c;
  }

  private async memberRow(circleId: string, userId: string): Promise<MemberRow | undefined> {
    const [row] = await this.db
      .select()
      .from(circleMembers)
      .where(and(eq(circleMembers.circleId, circleId), eq(circleMembers.userId, userId)));
    return row;
  }

  private async approvedCount(circleId: string): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(circleMembers)
      .where(and(eq(circleMembers.circleId, circleId), eq(circleMembers.status, 'approved')));
    return row?.n ?? 0;
  }

  private async blockedEitherWay(a: string, b: string): Promise<boolean> {
    const [row] = await this.db
      .select({ x: sql`1` })
      .from(blocks)
      .where(or(and(eq(blocks.blockerId, a), eq(blocks.blockedId, b)), and(eq(blocks.blockerId, b), eq(blocks.blockedId, a))))
      .limit(1);
    return !!row;
  }

  private async summaries(viewerId: string, rows: readonly CircleRow[]): Promise<CircleSummary[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [counts, mine, people, clubRows] = await Promise.all([
      this.db
        .select({
          circleId: circleMembers.circleId,
          approved: sql<number>`(count(*) filter (where ${circleMembers.status} = 'approved'))::int`,
          // Requests the organiser can see: none from people they blocked or who blocked them.
          pending: sql<number>`(count(*) filter (where ${circleMembers.status} = 'pending' and not exists (select 1 from ${blocks} b where (b.blocker_id = ${circles.organiserId} and b.blocked_id = ${circleMembers.userId}) or (b.blocker_id = ${circleMembers.userId} and b.blocked_id = ${circles.organiserId}))))::int`,
        })
        .from(circleMembers)
        .innerJoin(circles, eq(circles.id, circleMembers.circleId))
        .where(inArray(circleMembers.circleId, ids))
        .groupBy(circleMembers.circleId),
      this.db
        .select()
        .from(circleMembers)
        .where(and(inArray(circleMembers.circleId, ids), eq(circleMembers.userId, viewerId))),
      this.db
        .select(userSummaryColumns)
        .from(users)
        .leftJoin(experts, eq(experts.userId, users.id))
        .where(inArray(users.id, [...new Set(rows.map((r) => r.organiserId))])),
      this.db
        .select({ id: clubs.id, slug: clubs.slug, name: clubs.name })
        .from(clubs)
        .where(inArray(clubs.id, [...new Set(rows.map((r) => r.clubId))])),
    ]);
    const countBy = new Map(counts.map((r) => [r.circleId, r]));
    const mineBy = new Map(mine.map((r) => [r.circleId, r]));
    const personBy = new Map(people.map((p) => [p.id, toUserSummary(p)]));
    const clubBy = new Map(clubRows.map((c) => [c.id, c]));
    return rows.map((c) => {
      const n = countBy.get(c.id);
      const myStatus = statusOf(c, viewerId, mineBy.get(c.id));
      const memberCount = Number(n?.approved ?? 1);
      const club = clubBy.get(c.clubId);
      return {
        id: c.id,
        name: c.name,
        purpose: c.purpose,
        capacity: c.capacity,
        memberCount,
        club: { slug: club?.slug ?? '', name: club?.name ?? '' },
        organiser: personBy.get(c.organiserId) ?? { id: c.organiserId, handle: 'member', displayName: 'FitCraft member', avatarUrl: null, isVerifiedExpert: false },
        myStatus,
        isFull: memberCount >= c.capacity,
        pendingRequests: myStatus === 'organiser' ? Number(n?.pending ?? 0) : 0,
        sample: c.isDemo,
      };
    });
  }

  /** Approved members (the organiser first), leaving out anyone the viewer blocked or who blocked them. */
  private async memberList(viewerId: string, circleId: string): Promise<UserSummary[]> {
    const rows = await this.db
      .select({ user: userSummaryColumns })
      .from(circleMembers)
      .innerJoin(users, eq(users.id, circleMembers.userId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(
        and(
          eq(circleMembers.circleId, circleId),
          eq(circleMembers.status, 'approved'),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          notBlocked(viewerId, users.id),
        ),
      )
      .orderBy(sql`case when ${circleMembers.role} = 'organiser' then 0 else 1 end`, asc(circleMembers.decidedAt), asc(users.id));
    return rows.map((r) => toUserSummary(r.user));
  }

  private async pendingRequests(viewerId: string, circleId: string): Promise<CircleRequest[]> {
    const rows = await this.db
      .select({ user: userSummaryColumns, note: circleMembers.note, requestedAt: circleMembers.requestedAt, sample: circleMembers.sample })
      .from(circleMembers)
      .innerJoin(users, eq(users.id, circleMembers.userId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(
        and(
          eq(circleMembers.circleId, circleId),
          eq(circleMembers.status, 'pending'),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          notBlocked(viewerId, users.id),
        ),
      )
      .orderBy(asc(circleMembers.requestedAt), asc(users.id));
    return rows.map((r) => ({ user: toUserSummary(r.user), note: r.note, at: r.requestedAt.toISOString(), sample: r.sample }));
  }

  /** Newest first, at most 50; one check-in when `only` is given. Never from people blocked either way. */
  private async checkinViews(viewerId: string, circleId: string, only?: string): Promise<CircleCheckin[]> {
    const rows = await this.db
      .select({
        c: circleCheckins,
        user: userSummaryColumns,
        cheers: sql<number>`(select count(*)::int from ${circleCheckinCheers} x where x.checkin_id = ${circleCheckins.id})`,
        cheeredByMe: sql<boolean>`exists (select 1 from ${circleCheckinCheers} x where x.checkin_id = ${circleCheckins.id} and x.user_id = ${viewerId})`,
      })
      .from(circleCheckins)
      .innerJoin(users, eq(users.id, circleCheckins.userId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(
        and(
          eq(circleCheckins.circleId, circleId),
          isNull(users.deletedAt),
          notBlocked(viewerId, users.id),
          only ? eq(circleCheckins.id, only) : undefined,
        ),
      )
      .orderBy(desc(circleCheckins.createdAt), desc(circleCheckins.id))
      .limit(CHECKINS_SHOWN);
    return rows.map((r) => ({
      id: r.c.id,
      user: toUserSummary(r.user),
      body: r.c.body,
      minutes: r.c.minutes,
      at: r.c.createdAt.toISOString(),
      cheers: Number(r.cheers),
      cheeredByMe: !!r.cheeredByMe,
      mine: r.c.userId === viewerId,
    }));
  }

  private async checkinOrThrow(viewerId: string, circleId: string, checkinId: string): Promise<CircleCheckin> {
    const [view] = await this.checkinViews(viewerId, circleId, checkinId);
    if (!view) throw notFound('Check-in');
    return view;
  }

  /** Approves a pending request (unless the Circle is full) and adds the member to the Circle's chat. */
  private async approveRequest(c: CircleRow, applicantId: string, actorName: string): Promise<Approval> {
    const now = new Date();
    const result = await this.db.transaction(async (tx): Promise<{ outcome: Approval; systemId: string | null }> => {
      // Lock the Circle so two approvals at once cannot pass its capacity together.
      await tx.select({ id: circles.id }).from(circles).where(eq(circles.id, c.id)).for('update');
      const [n] = await tx
        .select({ n: count() })
        .from(circleMembers)
        .where(and(eq(circleMembers.circleId, c.id), eq(circleMembers.status, 'approved')));
      if ((n?.n ?? 0) >= c.capacity) return { outcome: 'full', systemId: null };
      const [row] = await tx
        .update(circleMembers)
        .set({ status: 'approved', decidedAt: now })
        .where(and(eq(circleMembers.circleId, c.id), eq(circleMembers.userId, applicantId), eq(circleMembers.status, 'pending')))
        .returning({ userId: circleMembers.userId });
      if (!row) return { outcome: 'gone', systemId: null };
      const systemId = c.conversationId ? await this.joinChat(tx, c.conversationId, applicantId, actorName, now) : null;
      return { outcome: 'approved', systemId };
    });
    if (result.systemId && c.conversationId) {
      void this.events.message(c.conversationId, result.systemId, { created: true, actorId: null, inbox: true, unread: false });
    }
    return result.outcome;
  }

  /** Adds someone to the Circle's chat as an active member (fresh, if they were in it before) with a system line. */
  private async joinChat(tx: Tx, conversationId: string, userId: string, actorName: string, now: Date): Promise<string> {
    await tx
      .insert(cm)
      .values({ conversationId, userId, role: 'member', status: 'active', joinedAt: now })
      .onConflictDoUpdate({
        target: [cm.conversationId, cm.userId],
        set: { role: 'member', status: 'active', joinedAt: now, lastReadMessageId: null, lastReadAt: null, pinnedAt: null, muted: false, archivedAt: null, requestNotifiedAt: null },
      });
    const [u] = await tx.select({ name: users.displayName }).from(users).where(eq(users.id, userId));
    await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, conversationId));
    const [m] = await tx
      .insert(messages)
      .values({ conversationId, kind: 'system', body: systemLine.added(actorName, [u?.name ?? 'a member']), createdAt: now })
      .returning({ id: messages.id });
    return m!.id;
  }

  /** An approved member leaves (or is removed): they leave the chat too. Returns false when they were not in it. */
  private async removeFromCircle(c: CircleRow, memberId: string, status: 'left' | 'removed', line: string): Promise<boolean> {
    const now = new Date();
    const systemId = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(circleMembers)
        .set({ status, decidedAt: now })
        .where(and(eq(circleMembers.circleId, c.id), eq(circleMembers.userId, memberId), eq(circleMembers.status, 'approved'), ne(circleMembers.role, 'organiser')))
        .returning({ userId: circleMembers.userId });
      if (!row) return undefined;
      if (!c.conversationId) return null;
      await tx
        .update(cm)
        .set({ status: 'left', role: 'member', pinnedAt: null })
        .where(and(eq(cm.conversationId, c.conversationId), eq(cm.userId, memberId)));
      await tx.update(conversations).set({ lastMessageAt: now }).where(eq(conversations.id, c.conversationId));
      const [m] = await tx.insert(messages).values({ conversationId: c.conversationId, kind: 'system', body: line, createdAt: now }).returning({ id: messages.id });
      return m!.id;
    });
    if (systemId === undefined) return false;
    if (c.conversationId) {
      void this.events.removed(memberId, c.conversationId);
      if (systemId) void this.events.message(c.conversationId, systemId, { created: true, actorId: null, inbox: true, unread: false });
    }
    return true;
  }
}
