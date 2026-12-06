import { HttpStatus, Injectable } from '@nestjs/common';
import {
  CHECKPOINT_DAYS,
  programDay,
  type CheckpointDay,
  type CheckpointDetail,
  type ClubsHome,
  type ExpertHome,
  type ExpertMemberDetail,
  type ExpertMemberRow,
} from '@fitcraft/shared';
import { and, asc, count, eq, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { AppError, badRequest, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { notBlocked } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import { checkins, clubCheckpoints, clubs, enrolments, experts, programs, users } from '../../db/schema';
import { ClubContext, todayIn, type ClubRow, type Viewer } from './access';
import { CheckpointsService } from './checkpoints.service';
import { ClubSessionsService } from './club-sessions.service';
import { ClubNotifier } from './notify.service';
import { checkpointStates } from './rules';

/** A club the viewer reviews. `demo`: Expert view over a sample club, sample members only. */
interface Scope {
  club: ClubRow;
  demo: boolean;
}

const expertOnly = () => new AppError(HttpStatus.FORBIDDEN, 'expert_only', 'This is for experts who lead a club');

/**
 * The expert's review: their premium members' check-ins and checkpoints, and
 * notes on submitted checkpoints. Expert view (demo) opens the same screens
 * for sample expert-led and 40-day clubs, with sample members only: never a
 * real member's data.
 */
@Injectable()
export class ExpertReviewService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly ctx: ClubContext,
    private readonly checkpoints: CheckpointsService,
    private readonly sessions: ClubSessionsService,
    private readonly notifier: ClubNotifier,
  ) {}

  /** 403 `expert_only` when you lead no clubs and Expert view (demo) is off. */
  async home(userId: string): Promise<ExpertHome> {
    const v = await this.ctx.viewer(userId);
    const scopes = await this.scopes(v);
    if (!scopes.length && !v.expertView) throw expertOnly();
    const cards = await this.ctx.cards(
      v,
      scopes.map((s) => s.club),
    );
    const clubsOut = await Promise.all(
      scopes.map(async (s, i) => ({
        club: cards[i]!,
        enrolled: await this.enrolledCount(v, s),
        notesDue: await this.notesDue(v, s),
        nextSession: (await this.sessions.forClub(v, s.club.id, 1))[0] ?? null,
      })),
    );
    return { demo: this.isDemo(v, scopes), clubs: clubsOut };
  }

  /** For Clubs home: null unless you lead clubs or Expert view (demo) is on. */
  async summaryFor(v: Viewer): Promise<ClubsHome['expert']> {
    const scopes = await this.scopes(v);
    if (!scopes.length && !v.expertView) return null;
    let notesDue = 0;
    for (const s of scopes) notesDue += await this.notesDue(v, s);
    return { clubs: scopes.length, notesDue, demo: this.isDemo(v, scopes) };
  }

  /** Premium members of a club you review, notes due first. */
  async members(userId: string, slug: string): Promise<ExpertMemberRow[]> {
    const v = await this.ctx.viewer(userId);
    const club = await this.ctx.publishedClub(slug);
    const scope = this.scopeFor(v, club);
    if (!scope) throw expertOnly();
    const rows = await this.db
      .select({ e: enrolments, user: userSummaryColumns, isDemo: users.isDemo, durationDays: programs.durationDays })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.userId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .innerJoin(programs, eq(programs.id, enrolments.programId))
      .where(this.reviewable(v, scope))
      .orderBy(asc(users.displayName), asc(enrolments.id));
    if (!rows.length) return [];
    const ids = rows.map((r) => r.e.id);
    const [cps, days] = await Promise.all([
      this.db
        .select({ enrolmentId: clubCheckpoints.enrolmentId, day: clubCheckpoints.day, submittedAt: clubCheckpoints.submittedAt, noteBody: clubCheckpoints.noteBody })
        .from(clubCheckpoints)
        .where(inArray(clubCheckpoints.enrolmentId, ids)),
      this.db
        .select({ enrolmentId: checkins.enrolmentId, n: sql<number>`count(distinct ${checkins.dayIndex})::int` })
        .from(checkins)
        .where(inArray(checkins.enrolmentId, ids))
        .groupBy(checkins.enrolmentId),
    ]);
    const daysBy = new Map(days.map((d) => [d.enrolmentId, Number(d.n)]));
    const out = rows.map((r): ExpertMemberRow => {
      const mine = cps.filter((c) => c.enrolmentId === r.e.id);
      const rawDay = programDay(r.e.startLocalDate, todayIn(r.e.timeZone));
      const states = checkpointStates({
        startLocalDate: r.e.startLocalDate,
        enrolledOn: todayIn(r.e.timeZone, r.e.createdAt),
        rawDay,
        durationDays: r.durationDays,
        rows: mine.map((c) => ({ day: c.day, submittedAt: c.submittedAt, hasNote: c.noteBody != null })),
      });
      return {
        enrolmentId: r.e.id,
        user: toUserSummary(r.user),
        dayIndex: rawDay >= 1 ? Math.min(rawDay, r.durationDays) : 0,
        durationDays: r.durationDays,
        checkinDays: daysBy.get(r.e.id) ?? 0,
        checkpoints: states.map((s) => ({ day: s.day, state: s.state, noted: s.hasNote })),
        noteDue: states.find((s) => s.state === 'done' && !s.hasNote)?.day ?? null,
        sample: r.isDemo,
      };
    });
    // Members waiting for a note first (earliest checkpoint first); the rest keep their order.
    const rank = (m: ExpertMemberRow) => (m.noteDue == null ? 100 : m.noteDue);
    return out.map((m, i) => ({ m, i })).sort((a, b) => rank(a.m) - rank(b.m) || a.i - b.i).map((x) => x.m);
  }

  /** One premium member's program and checkpoints. Weight only where the member shared it. */
  async enrolment(userId: string, enrolmentId: string): Promise<ExpertMemberDetail> {
    const v = await this.ctx.viewer(userId);
    const { scope, e } = await this.reviewableEnrolment(v, enrolmentId);
    const f = await this.checkpoints.facts(e);
    return {
      enrolmentId: e.id,
      user: { id: f.member.id, handle: f.member.handle, displayName: f.member.displayName, avatarUrl: f.member.avatarUrl, isVerifiedExpert: f.member.isVerifiedExpert },
      club: { slug: scope.club.slug, name: scope.club.name },
      dayIndex: f.rawDay >= 1 ? Math.min(f.rawDay, f.program.durationDays) : 0,
      durationDays: f.program.durationDays,
      checkinDays: this.checkpoints.checkinDayCount(f),
      plan: e.plan,
      checkpoints: await this.checkpoints.buildAll(f, 'expert'),
    };
  }

  /**
   * A note on a submitted checkpoint of a premium enrolment (400
   * `checkpoint_not_submitted`). The member is told (`club_note`), except in
   * Expert view (demo), where notes are marked sample.
   */
  async note(userId: string, enrolmentId: string, day: CheckpointDay, body: string): Promise<CheckpointDetail> {
    const v = await this.ctx.viewer(userId);
    const { scope, e } = await this.reviewableEnrolment(v, enrolmentId);
    const [row] = await this.db
      .select({ id: clubCheckpoints.id })
      .from(clubCheckpoints)
      .where(and(eq(clubCheckpoints.enrolmentId, e.id), eq(clubCheckpoints.day, day)));
    if (!row) throw badRequest('checkpoint_not_submitted', 'Notes can only be left on a submitted checkpoint');
    // In Expert view (demo) the note is the sample club's expert's, so no member's name is attached to it.
    const author = scope.demo ? (scope.club.organiserId ?? v.id) : v.id;
    await this.db
      .update(clubCheckpoints)
      .set({ noteBody: body, noteAuthorId: author, noteAt: new Date(), noteSample: scope.demo })
      .where(eq(clubCheckpoints.id, row.id));
    if (!scope.demo) {
      await this.notifier.notify({
        userId: e.userId,
        actorId: v.id,
        kind: 'club_note',
        targetType: 'enrolment',
        targetId: e.id,
        push: { title: 'A note from your expert', body: `${v.displayName} left a note on your Day ${day} checkpoint`, url: `/enrolment/${e.id}/checkpoint/${day}` },
      });
    }
    return this.checkpoints.build(await this.checkpoints.facts(e), day, 'expert');
  }

  // ---------------------------------------------------------------- internals

  /** Expert-led and 40-day clubs you lead; with Expert view (demo), also the sample ones. */
  private async scopes(v: Viewer): Promise<Scope[]> {
    const mine = eq(clubs.organiserId, v.id);
    const rows = await this.db
      .select()
      .from(clubs)
      .where(and(eq(clubs.state, 'published'), inArray(clubs.kind, ['expert', 'transformation']), v.expertView ? or(mine, eq(clubs.isDemo, true)) : mine))
      .orderBy(asc(clubs.name), asc(clubs.id));
    return rows.map((club) => ({ club, demo: club.organiserId !== v.id }));
  }

  private scopeFor(v: Viewer, club: ClubRow): Scope | null {
    if (club.kind !== 'expert' && club.kind !== 'transformation') return null;
    if (club.organiserId === v.id) return { club, demo: false };
    if (v.expertView && club.isDemo) return { club, demo: true };
    return null;
  }

  private isDemo(v: Viewer, scopes: readonly Scope[]): boolean {
    return scopes.some((s) => s.demo) || (!scopes.length && v.expertView);
  }

  /** Premium enrolments in the scope's club the viewer may review. Expects `users` joined on the member. */
  private reviewable(v: Viewer, scope: Scope): SQL {
    return and(
      eq(enrolments.clubId, scope.club.id),
      eq(enrolments.premium, true),
      ne(enrolments.state, 'left'),
      isNull(users.deletedAt),
      isNull(users.suspendedAt),
      ne(users.id, v.id),
      notBlocked(v.id, users.id),
      // Expert view (demo): sample members only, never a real member's data.
      scope.demo ? eq(users.isDemo, true) : undefined,
    )!;
  }

  private async reviewableEnrolment(v: Viewer, enrolmentId: string) {
    const [row] = await this.db
      .select({ e: enrolments, club: clubs })
      .from(enrolments)
      .innerJoin(clubs, eq(clubs.id, enrolments.clubId))
      .where(and(eq(enrolments.id, enrolmentId), eq(clubs.state, 'published')));
    if (!row) throw notFound('Enrolment');
    const scope = this.scopeFor(v, row.club);
    if (!scope) throw expertOnly();
    const [ok] = await this.db
      .select({ id: enrolments.id })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.userId))
      .where(and(eq(enrolments.id, enrolmentId), this.reviewable(v, scope)));
    if (!ok) throw notFound('Enrolment');
    return { scope, e: row.e };
  }

  private async enrolledCount(v: Viewer, scope: Scope): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.userId))
      .where(this.reviewable(v, scope));
    return row?.n ?? 0;
  }

  /** Submitted checkpoints still waiting for a note. */
  private async notesDue(v: Viewer, scope: Scope): Promise<number> {
    const [row] = await this.db
      .select({ n: count() })
      .from(clubCheckpoints)
      .innerJoin(enrolments, eq(enrolments.id, clubCheckpoints.enrolmentId))
      .innerJoin(users, eq(users.id, enrolments.userId))
      .where(and(this.reviewable(v, scope), isNull(clubCheckpoints.noteBody), inArray(clubCheckpoints.day, [...CHECKPOINT_DAYS])));
    return row?.n ?? 0;
  }
}
