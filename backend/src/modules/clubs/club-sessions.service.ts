import { Injectable } from '@nestjs/common';
import { SESSION_ACCESS_LINE, type CreateSessionInput, type ExpertSession } from '@fitcraft/shared';
import { and, asc, eq, inArray, isNull, lte, sql } from 'drizzle-orm';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { clubSessionReminders, clubSessions, clubs, experts, users } from '../../db/schema';
import { ClubContext, type ClubRow, type Viewer } from './access';
import { checkSessionStart, expertTitleOf, joinUrlFor, SESSION_MAX_DAYS_AHEAD, sessionEligibility, sessionState } from './rules';

type SessionRow = typeof clubSessions.$inferSelect;

/** Not cancelled and not over yet. */
const notOver = (now: Date) =>
  and(isNull(clubSessions.cancelledAt), sql`${clubSessions.startsAt} + (${clubSessions.durationMin} * interval '1 minute') > ${now.toISOString()}::timestamptz`);

/**
 * Live expert sessions on the expert's own meeting link. Anyone signed in
 * can see a session; the link is only returned to eligible members while it
 * is open (10 minutes before the start) or live. Reminders are stored here and
 * the app schedules the local notification.
 */
@Injectable()
export class ClubSessionsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly ctx: ClubContext,
  ) {}

  async get(userId: string, id: string): Promise<ExpertSession> {
    const v = await this.ctx.viewer(userId);
    return this.one(v, await this.visibleSession(id));
  }

  /** The club's expert or organiser, admins, or Expert view (demo) on sample expert-led and 40-day clubs. */
  canRun(v: Viewer, club: ClubRow): boolean {
    if (v.role === 'admin' || (club.organiserId != null && club.organiserId === v.id)) return true;
    return v.expertView && club.isDemo && club.kind !== 'community';
  }

  /** 403 `forbidden` for anyone else; 400 `starts_in_past` / `too_far_ahead` (90 days). */
  async create(userId: string, slug: string, input: CreateSessionInput): Promise<ExpertSession> {
    const v = await this.ctx.viewer(userId);
    const club = await this.ctx.publishedClub(slug);
    if (!this.canRun(v, club)) throw forbidden("Only the club's expert or FitCraft can schedule sessions");
    const startsAt = new Date(input.startsAt);
    const bad = checkSessionStart(startsAt, new Date());
    if (bad === 'starts_in_past') throw badRequest(bad, 'Choose a start time in the future');
    if (bad === 'too_far_ahead') throw badRequest(bad, `Sessions can be scheduled up to ${SESSION_MAX_DAYS_AHEAD} days ahead`);
    const [row] = await this.db
      .insert(clubSessions)
      .values({
        clubId: club.id,
        // The club's expert leads it; on a FitCraft club, whoever scheduled it.
        expertId: club.organiserId ?? v.id,
        createdBy: v.id,
        topic: input.topic,
        description: input.description || null,
        startsAt,
        durationMin: input.durationMin,
        access: input.access,
        meetingUrl: input.meetingUrl,
        isDemo: club.isDemo,
      })
      .returning();
    return this.one(v, row!);
  }

  /** Cancels a session (204). The session's expert, or anyone who may schedule sessions for the club. */
  async cancel(userId: string, id: string): Promise<void> {
    const v = await this.ctx.viewer(userId);
    const row = await this.visibleSession(id);
    const club = await this.ctx.publishedClubById(row.clubId);
    if (row.expertId !== v.id && !this.canRun(v, club)) throw forbidden("Only the session's expert or FitCraft can cancel it");
    if (row.cancelledAt) return;
    await this.db.update(clubSessions).set({ cancelledAt: new Date() }).where(eq(clubSessions.id, id));
  }

  /** Turns your reminder on or off. 400 `session_over` when turning it on for an ended or cancelled session. */
  async remind(userId: string, id: string, on: boolean): Promise<ExpertSession> {
    const v = await this.ctx.viewer(userId);
    const row = await this.visibleSession(id);
    if (on) {
      const state = sessionState(row, new Date());
      if (state === 'ended' || state === 'cancelled') throw badRequest('session_over', 'This session is over');
      await this.db.insert(clubSessionReminders).values({ sessionId: id, userId: v.id }).onConflictDoNothing();
    } else {
      await this.db.delete(clubSessionReminders).where(and(eq(clubSessionReminders.sessionId, id), eq(clubSessionReminders.userId, v.id)));
    }
    return this.one(v, row);
  }

  /** A club's coming sessions, soonest first. */
  async forClub(v: Viewer, clubId: string, limit: number): Promise<ExpertSession[]> {
    const now = new Date();
    const rows = await this.db
      .select()
      .from(clubSessions)
      .where(and(eq(clubSessions.clubId, clubId), notOver(now)))
      .orderBy(asc(clubSessions.startsAt), asc(clubSessions.id))
      .limit(limit);
    return this.views(v, rows, now);
  }

  /** Coming sessions in published clubs that start within `withinDays`, soonest first. */
  async upcoming(v: Viewer, withinDays: number, limit: number): Promise<ExpertSession[]> {
    const now = new Date();
    const rows = await this.db
      .select({ s: clubSessions })
      .from(clubSessions)
      .innerJoin(clubs, eq(clubs.id, clubSessions.clubId))
      .where(and(eq(clubs.state, 'published'), notOver(now), lte(clubSessions.startsAt, new Date(now.getTime() + withinDays * 86_400_000))))
      .orderBy(asc(clubSessions.startsAt), asc(clubSessions.id))
      .limit(limit);
    return this.views(
      v,
      rows.map((r) => r.s),
      now,
    );
  }

  /** "Next for you": coming sessions in these clubs that the viewer can join, soonest first. */
  async nextFor(v: Viewer, clubIds: readonly string[], limit: number): Promise<ExpertSession[]> {
    if (!clubIds.length) return [];
    const now = new Date();
    const rows = await this.db
      .select({ s: clubSessions })
      .from(clubSessions)
      .innerJoin(clubs, eq(clubs.id, clubSessions.clubId))
      .where(and(eq(clubs.state, 'published'), inArray(clubSessions.clubId, [...clubIds]), notOver(now)))
      .orderBy(asc(clubSessions.startsAt), asc(clubSessions.id))
      .limit(50);
    const views = await this.views(
      v,
      rows.map((r) => r.s),
      now,
    );
    return views.filter((s) => s.eligible).slice(0, limit);
  }

  /** Sessions as this viewer sees them: eligibility, state, the link only when it may be used, and their reminder. */
  async views(v: Viewer, rows: readonly SessionRow[], now = new Date()): Promise<ExpertSession[]> {
    if (!rows.length) return [];
    const clubIds = [...new Set(rows.map((r) => r.clubId))];
    const expertIds = [...new Set(rows.map((r) => r.expertId))];
    const [clubRows, people, joined, reminders] = await Promise.all([
      this.db.select({ id: clubs.id, slug: clubs.slug, name: clubs.name }).from(clubs).where(inArray(clubs.id, clubIds)),
      this.db
        .select({ user: userSummaryColumns, discipline: experts.discipline })
        .from(users)
        .leftJoin(experts, eq(experts.userId, users.id))
        .where(inArray(users.id, expertIds)),
      this.ctx.joinedClubIds(v.id, clubIds),
      this.db
        .select({ sessionId: clubSessionReminders.sessionId })
        .from(clubSessionReminders)
        .where(and(eq(clubSessionReminders.userId, v.id), inArray(clubSessionReminders.sessionId, rows.map((r) => r.id)))),
    ]);
    const clubById = new Map(clubRows.map((c) => [c.id, c]));
    const personById = new Map(people.map((p) => [p.user.id, p]));
    const reminded = new Set(reminders.map((r) => r.sessionId));
    return rows.flatMap((r): ExpertSession[] => {
      const person = personById.get(r.expertId);
      if (!person) return [];
      const club = clubById.get(r.clubId);
      const state = sessionState(r, now);
      const { eligible, reason } = sessionEligibility(r.access, { isExpert: r.expertId === v.id, member: joined.has(r.clubId), premium: v.premium });
      return [
        {
          id: r.id,
          topic: r.topic,
          description: r.description,
          expert: toUserSummary(person.user),
          expertTitle: expertTitleOf(person.discipline),
          club: club ? { slug: club.slug, name: club.name } : null,
          startsAt: r.startsAt.toISOString(),
          durationMin: r.durationMin,
          access: r.access,
          accessLine: SESSION_ACCESS_LINE[r.access] ?? SESSION_ACCESS_LINE.members,
          eligible,
          ineligibleReason: reason,
          state,
          joinUrl: joinUrlFor(state, eligible, r.meetingUrl),
          reminded: reminded.has(r.id),
          sample: r.isDemo,
        },
      ];
    });
  }

  private async one(v: Viewer, row: SessionRow): Promise<ExpertSession> {
    const [view] = await this.views(v, [row]);
    if (!view) throw notFound('Session');
    return view;
  }

  /** A session in a published club; 404 otherwise. */
  private async visibleSession(id: string): Promise<SessionRow> {
    const [row] = await this.db
      .select({ s: clubSessions })
      .from(clubSessions)
      .innerJoin(clubs, eq(clubs.id, clubSessions.clubId))
      .where(and(eq(clubSessions.id, id), eq(clubs.state, 'published')));
    if (!row) throw notFound('Session');
    return row.s;
  }
}
