import { HttpStatus, Injectable } from '@nestjs/common';
import {
  addDays,
  CLUB_MILESTONES,
  daysBetween,
  localDateOf,
  programDay,
  type Board,
  type CheckinInput,
  type ClubMember,
  type ClubSummary,
  type EnrolmentToday,
  type MilestoneSummary,
  type Page,
  type ProgramTask,
} from '@fitcraft/shared';
import { and, asc, desc, eq, gte, isNull, lte, or, sql } from 'drizzle-orm';
import { beforeCursor, decodeCursor, toPage } from '../../common/cursor';
import { AppError, badRequest, conflict, notFound } from '../../common/errors';
import { mediaUrl, toUserSummary, userSummaryColumns } from '../../common/views';
import { followStatusOf, notBlocked } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import { checkins, clubCheckpoints, clubCohorts, clubs, enrolments, experts, programTasks, programs, users } from '../../db/schema';
import { ClubContext, ensureMembership, todayIn, type ClubRow, type Db, type EnrolmentRow } from './access';
import { BOARD_SIZE, toBoard } from './board';
import { LATE_WINDOW_DAYS, ProgressService } from './progress.service';
import { checkpointStates, jumpTarget, nextCheckpointDay, taskMinutes } from './rules';

const STAGES = ['Foundation', 'Consistency', 'Progress', 'Continuation'] as const;

type TaskRow = typeof programTasks.$inferSelect;
type ProgramRow = typeof programs.$inferSelect;

/** Distinct local dates (enrolment time zone) with at least one check-in. Misses never subtract. */
const checkinDays = sql<number>`(select count(distinct (c.completed_at at time zone ${enrolments.timeZone})::date)::int from ${checkins} c where c.enrolment_id = ${enrolments.id})`;

const BOARD_NOTE = 'Ranked by days checked in, not by intensity. A missed day never removes past days.';

/**
 * Club programs: today's tasks and check-ins for an enrolment, plus the
 * routes older app builds use (list, join, members, board, milestones).
 */
@Injectable()
export class ClubsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly progress: ProgressService,
    private readonly ctx: ClubContext,
  ) {}

  /** Older app builds: every published club with your active enrolment. */
  async list(userId: string): Promise<ClubSummary[]> {
    const rows = await this.db
      .select({
        club: clubs,
        durationDays: programs.durationDays,
        myEnrolmentId: enrolments.id,
      })
      .from(clubs)
      .leftJoin(programs, eq(programs.id, clubs.programId))
      .leftJoin(
        enrolments,
        and(eq(enrolments.clubId, clubs.id), eq(enrolments.userId, userId), eq(enrolments.state, 'active')),
      )
      .where(eq(clubs.state, 'published'))
      .orderBy(asc(clubs.isPreview), asc(clubs.name));
    return rows.map((r) => this.toSummary(r.club, r.durationDays, r.myEnrolmentId));
  }

  /**
   * Older app builds: start the free self-paced program of a community club,
   * which also makes you a member. 409 `already_joined` while enrolled.
   */
  async join(userId: string, slug: string, timeZone: string): Promise<EnrolmentToday> {
    const club = await this.ctx.publishedClub(slug);
    if (club.isPreview) throw new AppError(HttpStatus.FORBIDDEN, 'club_preview', 'This club is a preview and not open yet');
    if (club.kind !== 'community' || club.accessTier !== 'free') {
      throw new AppError(HttpStatus.FORBIDDEN, 'paid_unavailable', 'Paid clubs are not open yet');
    }
    const program = await this.freeProgram(club);
    if (!program) throw badRequest('no_program', 'This club has no programme yet');

    const id = await this.db.transaction(async (tx) => {
      const enrolmentId = await this.startSelfPaced(tx, userId, club, program, timeZone);
      if (!enrolmentId) return null;
      await ensureMembership(tx, club.id, userId, timeZone);
      return enrolmentId;
    });
    if (!id) throw conflict('already_joined', 'You are already in this club');
    return this.today(userId, id);
  }

  /** The published program of a community club, if it has one. */
  async freeProgram(club: ClubRow): Promise<ProgramRow | null> {
    if (!club.programId) return null;
    const [program] = await this.db.select().from(programs).where(eq(programs.id, club.programId));
    return program && program.state === 'published' ? program : null;
  }

  /** Starts a free program today, on the member's own calendar. Null when they already have an active enrolment in the club. */
  async startSelfPaced(db: Db, userId: string, club: ClubRow, program: ProgramRow, timeZone: string): Promise<string | null> {
    const [row] = await db
      .insert(enrolments)
      .values({
        userId,
        clubId: club.id,
        programId: program.id,
        programVersion: program.version,
        startLocalDate: todayIn(timeZone),
        timeZone,
      })
      .onConflictDoNothing()
      .returning({ id: enrolments.id });
    return row?.id ?? null;
  }

  /** Leaves the program only; the free membership (the discussion) stays. */
  async leave(userId: string, enrolmentId: string) {
    const e = await this.ownEnrolment(userId, enrolmentId);
    if (e.state !== 'active') return;
    await this.db.update(enrolments).set({ state: 'left', leftAt: new Date() }).where(eq(enrolments.id, e.id));
  }

  async today(userId: string, enrolmentId: string): Promise<EnrolmentToday> {
    return this.todayFor(await this.ownEnrolment(userId, enrolmentId));
  }

  /**
   * Today in an enrolment, in its own time zone. Before a cohort starts the
   * day is 0 and there are no tasks; the Day 0 checkpoint is already open.
   * Callers check who may read it.
   */
  async todayFor(e: EnrolmentRow): Promise<EnrolmentToday> {
    const [program] = await this.db.select().from(programs).where(eq(programs.id, e.programId));
    const [club] = await this.db.select().from(clubs).where(eq(clubs.id, e.clubId));
    if (!program || !club) throw notFound('Programme');
    const [cohort] = e.cohortId ? await this.db.select().from(clubCohorts).where(eq(clubCohorts.id, e.cohortId)) : [];

    const todayLocal = todayIn(e.timeZone);
    const rawDay = programDay(e.startLocalDate, todayLocal);
    const started = rawDay >= 1;
    const dayIndex = started ? Math.min(rawDay, program.durationDays) : 0;
    const finished = rawDay > program.durationDays;

    const windowStart = Math.max(1, dayIndex - LATE_WINDOW_DAYS);
    const tasks = started
      ? await this.db
          .select()
          .from(programTasks)
          .where(
            and(
              eq(programTasks.programId, e.programId),
              eq(programTasks.programVersion, e.programVersion),
              gte(programTasks.dayIndex, windowStart),
              lte(programTasks.dayIndex, dayIndex),
            ),
          )
          .orderBy(asc(programTasks.dayIndex), asc(programTasks.title))
      : [];
    const done = await this.progress.completedTaskIds(
      e.id,
      tasks.map((t) => t.id),
    );
    const view = (t: TaskRow): ProgramTask => ({
      id: t.id,
      dayIndex: t.dayIndex,
      title: t.title,
      body: t.body,
      taskType: t.taskType,
      // The Day 20 choice changes the minutes of every task after day 20.
      targetMinutes: taskMinutes(t.dayIndex, t.targetMinutes, e.plan),
      suggestedSessionId: t.suggestedSessionId,
      done: done.has(t.id),
      doneLate: done.get(t.id)?.late ?? false,
    });

    const [counts] = await this.db
      .select({
        completed: sql<number>`(select count(*)::int from ${checkins} c where c.enrolment_id = ${e.id})`,
        total: sql<number>`(select count(*)::int from ${programTasks} t where t.program_id = ${e.programId} and t.program_version = ${e.programVersion} and t.day_index <= ${dayIndex})`,
      })
      .from(enrolments)
      .where(eq(enrolments.id, e.id));

    const rows = await this.db
      .select({ day: clubCheckpoints.day, submittedAt: clubCheckpoints.submittedAt, noteBody: clubCheckpoints.noteBody })
      .from(clubCheckpoints)
      .where(eq(clubCheckpoints.enrolmentId, e.id));
    const checkpoints = checkpointStates({
      startLocalDate: e.startLocalDate,
      enrolledOn: todayIn(e.timeZone, e.createdAt),
      rawDay,
      durationDays: program.durationDays,
      rows: rows.map((r) => ({ day: r.day, submittedAt: r.submittedAt, hasNote: r.noteBody != null })),
    });

    return {
      enrolmentId: e.id,
      club: { id: club.id, slug: club.slug, name: club.name },
      state: finished && e.state === 'active' ? 'completed' : e.state,
      startLocalDate: e.startLocalDate,
      todayLocalDate: todayLocal,
      dayIndex,
      durationDays: program.durationDays,
      tasks: finished ? [] : tasks.filter((t) => t.dayIndex === dayIndex).map(view),
      missedTasks: tasks.filter((t) => t.dayIndex < dayIndex && !done.has(t.id)).map(view),
      completedTaskCount: counts?.completed ?? 0,
      totalTaskCountToDate: counts?.total ?? 0,
      nextMilestone: nextCheckpointDay(checkpoints),
      kind: club.kind,
      premium: e.premium,
      startsInDays: started ? null : daysBetween(todayLocal, e.startLocalDate),
      cohort: cohort ? { id: cohort.id, label: cohort.label, startsOn: cohort.startsOn } : null,
      checkpoints,
      plan: e.plan,
      canJumpAhead: club.isDemo && e.state === 'active' && jumpTarget(rawDay) != null,
      sample: club.isDemo,
    };
  }

  /**
   * Demo (sample clubs only, else 403 `not_sample`): moves the start back so
   * today becomes the next of day 1, 10, 20 and 40. 400 `jump_unavailable` from day 40.
   */
  async jump(userId: string, enrolmentId: string): Promise<EnrolmentToday> {
    const e = await this.ownEnrolment(userId, enrolmentId);
    const [club] = await this.db.select({ isDemo: clubs.isDemo }).from(clubs).where(eq(clubs.id, e.clubId));
    if (!club?.isDemo) throw new AppError(HttpStatus.FORBIDDEN, 'not_sample', 'Jumping ahead is only for sample clubs');
    if (e.state !== 'active') throw badRequest('enrolment_inactive', 'This enrolment is not active');
    const today = todayIn(e.timeZone);
    const target = jumpTarget(programDay(e.startLocalDate, today));
    if (target == null) throw badRequest('jump_unavailable', 'You are already at the last checkpoint');
    await this.db
      .update(enrolments)
      .set({ startLocalDate: addDays(today, -(target - 1)) })
      .where(eq(enrolments.id, e.id));
    return this.today(userId, enrolmentId);
  }

  async checkin(userId: string, enrolmentId: string, input: CheckinInput): Promise<EnrolmentToday> {
    const e = await this.ownEnrolment(userId, enrolmentId);
    if (e.state !== 'active') throw badRequest('enrolment_inactive', 'This enrolment is not active');
    const dayIndex = programDay(e.startLocalDate, todayIn(e.timeZone));
    if (dayIndex < 1) throw badRequest('cohort_not_started', 'Your cohort has not started yet. Tasks open on day 1.');

    const [task] = await this.db
      .select()
      .from(programTasks)
      .where(
        and(
          eq(programTasks.id, input.taskId),
          eq(programTasks.programId, e.programId),
          eq(programTasks.programVersion, e.programVersion),
        ),
      );
    if (!task) throw notFound('Task');

    if (task.dayIndex > dayIndex) throw badRequest('task_not_open', 'This task opens on a later day');
    if (task.dayIndex < dayIndex - LATE_WINDOW_DAYS) {
      throw badRequest('late_window_closed', `Tasks can be checked in up to ${LATE_WINDOW_DAYS} days late`);
    }

    // Unique on (enrolment, task) and (enrolment, key): replays and double taps are no-ops.
    await this.db
      .insert(checkins)
      .values({
        enrolmentId: e.id,
        taskId: task.id,
        dayIndex: task.dayIndex,
        idempotencyKey: input.idempotencyKey,
        note: input.note,
        sourceRecordId: input.sourceRecordId,
        isLate: task.dayIndex < dayIndex,
      })
      .onConflictDoNothing();
    return this.today(userId, enrolmentId);
  }

  async milestones(userId: string, enrolmentId: string): Promise<MilestoneSummary> {
    const e = await this.ownEnrolment(userId, enrolmentId);
    const dayIndex = programDay(e.startLocalDate, localDateOf(new Date(), e.timeZone));
    const rows = await this.db
      .select({
        dayIndex: programTasks.dayIndex,
        done: sql<boolean>`exists (select 1 from ${checkins} c where c.enrolment_id = ${e.id} and c.task_id = ${programTasks.id})`,
      })
      .from(programTasks)
      .where(and(eq(programTasks.programId, e.programId), eq(programTasks.programVersion, e.programVersion)));

    return {
      enrolmentId: e.id,
      milestones: CLUB_MILESTONES.map((day, i) => {
        const from = i === 0 ? 1 : CLUB_MILESTONES[i - 1]! + 1;
        const stageTasks = rows.filter((r) => r.dayIndex >= from && r.dayIndex <= day && r.dayIndex <= dayIndex);
        return {
          day,
          stage: STAGES[i]!,
          // Reaching a stage is calendar-based; completion counts stay honest alongside it.
          reached: dayIndex >= day,
          tasksCompleted: stageTasks.filter((r) => r.done).length,
          tasksAvailable: stageTasks.length,
        };
      }),
    };
  }

  /** Active members, newest joiners first. Blocked (either way), suspended and deleted members are left out. */
  async members(viewerId: string, slug: string, cursorRaw: string | undefined, limit: number): Promise<Page<ClubMember>> {
    const club = await this.ctx.publishedClub(slug);
    const cursor = decodeCursor(cursorRaw);
    const rows = await this.db
      .select({
        id: enrolments.id,
        createdAt: enrolments.createdAt,
        startLocalDate: enrolments.startLocalDate,
        timeZone: enrolments.timeZone,
        durationDays: programs.durationDays,
        checkinDays,
        followStatus: followStatusOf(viewerId, users.id),
        user: userSummaryColumns,
      })
      .from(enrolments)
      .innerJoin(programs, eq(programs.id, enrolments.programId))
      .innerJoin(users, eq(users.id, enrolments.userId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(
        and(
          this.activeMembersOf(viewerId, club.id),
          beforeCursor(enrolments.createdAt, enrolments.id, cursor),
        ),
      )
      .orderBy(desc(enrolments.createdAt), desc(enrolments.id))
      .limit(limit + 1);
    const now = new Date();
    return toPage(rows, limit, (r) => ({
      user: toUserSummary(r.user),
      // Same rule as `today`: the personal calendar day, kept within the programme.
      dayIndex: Math.min(Math.max(programDay(r.startLocalDate, localDateOf(now, r.timeZone)), 1), r.durationDays),
      checkinDays: r.checkinDays,
      joinedAt: r.createdAt.toISOString(),
      followStatus: r.user.id === viewerId ? null : r.followStatus,
    }));
  }

  /** Top members by days checked in (ties: earlier join first), plus the viewer's own row. */
  async board(viewerId: string, slug: string): Promise<Board> {
    const club = await this.ctx.publishedClub(slug);
    const ranked = this.db
      .select({
        userId: enrolments.userId,
        days: sql<number>`${checkinDays}`.as('days'),
        rank: sql<number>`row_number() over (order by ${checkinDays} desc, ${enrolments.createdAt} asc, ${enrolments.id} asc)::int`.as('rank'),
      })
      .from(enrolments)
      .innerJoin(users, eq(users.id, enrolments.userId))
      .where(this.activeMembersOf(viewerId, club.id))
      .as('ranked');
    const rows = await this.db
      .select({ rank: ranked.rank, days: ranked.days, user: userSummaryColumns })
      .from(ranked)
      .innerJoin(users, eq(users.id, ranked.userId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(or(lte(ranked.rank, BOARD_SIZE), eq(ranked.userId, viewerId)))
      .orderBy(asc(ranked.rank));
    return toBoard(rows, viewerId, BOARD_NOTE);
  }

  /** Your own enrolment; anyone else's id is 404. */
  async ownEnrolment(userId: string, enrolmentId: string): Promise<EnrolmentRow> {
    const [e] = await this.db
      .select()
      .from(enrolments)
      .where(and(eq(enrolments.id, enrolmentId), eq(enrolments.userId, userId)));
    if (!e) throw notFound('Enrolment');
    return e;
  }

  // ---------------------------------------------------------------- internals

  /** Active enrolments in a club whose member the viewer may see. Expects `users` joined on the member. */
  private activeMembersOf(viewerId: string, clubId: string) {
    return and(
      eq(enrolments.clubId, clubId),
      eq(enrolments.state, 'active'),
      isNull(users.deletedAt),
      isNull(users.suspendedAt),
      notBlocked(viewerId, users.id),
    );
  }

  private toSummary(club: ClubRow, durationDays: number | null, myEnrolmentId: string | null): ClubSummary {
    return {
      id: club.id,
      slug: club.slug,
      name: club.name,
      description: club.description,
      coverUrl: mediaUrl(club.coverKey),
      accessTier: club.accessTier === 'paid' ? 'paid' : 'free',
      isPreview: club.isPreview,
      memberCount: club.memberCount,
      durationDays,
      myEnrolmentId,
    };
  }
}
