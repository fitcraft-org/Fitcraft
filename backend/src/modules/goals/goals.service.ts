import { Injectable, Logger } from '@nestjs/common';
import { localDateOf, type GoalInput, type GoalPatch, type PersonalGoal, type Sport } from '@fitcraft/shared';
import { and, asc, count, eq, gte, isNull, sql } from 'drizzle-orm';
import { badRequest, notFound } from '../../common/errors';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, goals, notifications, users } from '../../db/schema';
import {
  earliestStart,
  evaluateGoal,
  goalWindow,
  isRealDate,
  isTimeGoal,
  MAX_ACTIVE_GOALS,
  newlyReached,
  sessionCounts,
  type GoalRecord,
  type GoalSession,
} from './goals';

type GoalRow = typeof goals.$inferSelect;

const toRecord = (g: GoalRow): GoalRecord => ({
  id: g.id,
  metric: g.metric,
  period: g.period,
  target: g.target,
  sport: g.sport,
  startsOn: g.startsOn,
  endsOn: g.endsOn,
  createdAt: g.createdAt,
});

const tooMany = () => badRequest('too_many_goals', `You can have up to ${MAX_ACTIVE_GOALS} goals at a time. Archive one to add another.`);

/**
 * Personal goals (/me/goals): private to the member, counted from their own
 * sessions in every visibility. Progress is computed on read; `completed_at`
 * only remembers when a goal was reached so the notice is sent once per period.
 */
@Injectable()
export class GoalsService {
  private readonly logger = new Logger('Goals');

  constructor(@InjectDb() private readonly db: Database) {}

  async list(userId: string, timeZone: string): Promise<PersonalGoal[]> {
    const today = localDateOf(new Date(), timeZone);
    const rows = await this.db
      .select()
      .from(goals)
      .where(and(eq(goals.userId, userId), isNull(goals.archivedAt)))
      .orderBy(asc(goals.createdAt), asc(goals.id));
    if (!rows.length) return [];
    const sessions = await this.sessionsFrom(userId, earliestStart(rows, today));
    return rows.map((g) => evaluateGoal(toRecord(g), sessions, today));
  }

  async create(userId: string, timeZone: string, input: GoalInput): Promise<PersonalGoal> {
    const today = localDateOf(new Date(), timeZone);
    const endsOn = input.period === 'by_date' ? input.endsOn : null;
    if (input.period === 'by_date') this.assertEndsOn(endsOn, today);

    const row = await this.db.transaction(async (tx) => {
      // Serialise this member's goal writes so two quick taps cannot pass the limit together.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
      const [active] = await tx
        .select({ n: count() })
        .from(goals)
        .where(and(eq(goals.userId, userId), isNull(goals.archivedAt)));
      if ((active?.n ?? 0) >= MAX_ACTIVE_GOALS) throw tooMany();
      const [created] = await tx
        .insert(goals)
        .values({
          userId,
          metric: input.metric,
          period: input.period,
          target: input.target,
          sport: isTimeGoal(input.metric) ? null : input.sport,
          startsOn: today,
          endsOn,
        })
        .returning();
      return created!;
    });
    return this.evaluateAndMark(row, today, timeZone);
  }

  async update(userId: string, timeZone: string, id: string, patch: GoalPatch): Promise<PersonalGoal> {
    const today = localDateOf(new Date(), timeZone);
    const [row] = await this.db.select().from(goals).where(and(eq(goals.id, id), eq(goals.userId, userId)));
    if (!row) throw notFound('Goal');

    // Week and month goals have no end date: null is accepted as "none", a date is not.
    const byDate = row.period === 'by_date';
    if (patch.endsOn != null && !byDate) throw badRequest('invalid_ends_on', 'Only goals with a date have an end date');
    if (patch.endsOn !== undefined && byDate) this.assertEndsOn(patch.endsOn, today);

    const set: Partial<typeof goals.$inferInsert> = {};
    if (patch.target !== undefined) set.target = patch.target;
    if (patch.endsOn != null && byDate) set.endsOn = patch.endsOn;
    // A changed target or date is a new goal to reach: forget the earlier "reached".
    if ((set.target !== undefined && set.target !== row.target) || (set.endsOn !== undefined && set.endsOn !== row.endsOn)) {
      set.completedAt = null;
    }
    if (patch.archived === true && !row.archivedAt) set.archivedAt = new Date();

    const updated = await this.db.transaction(async (tx) => {
      if (patch.archived === false && row.archivedAt) {
        await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('update');
        const [active] = await tx
          .select({ n: count() })
          .from(goals)
          .where(and(eq(goals.userId, userId), isNull(goals.archivedAt)));
        if ((active?.n ?? 0) >= MAX_ACTIVE_GOALS) throw tooMany();
        set.archivedAt = null;
      }
      if (!Object.keys(set).length) return row;
      const [u] = await tx.update(goals).set(set).where(eq(goals.id, row.id)).returning();
      return u ?? row;
    });
    return this.evaluateAndMark(updated, today, timeZone);
  }

  async remove(userId: string, id: string): Promise<void> {
    const res = await this.db
      .delete(goals)
      .where(and(eq(goals.id, id), eq(goals.userId, userId)))
      .returning({ id: goals.id });
    if (!res.length) throw notFound('Goal');
  }

  /**
   * Called right after a new activity is saved. Marks goals the session
   * completes and sends one `goal_reached` notice per goal and period. Cheap
   * when the member has no goals (one indexed query) and never throws: a
   * failure here must not fail the activity save.
   */
  async onActivityCreated(userId: string, activity: { localDate: string; sport: Sport }): Promise<void> {
    try {
      const rows = await this.db
        .select({ goal: goals, timeZone: users.timeZone })
        .from(goals)
        .innerJoin(users, eq(users.id, goals.userId))
        .where(and(eq(goals.userId, userId), isNull(goals.archivedAt)));
      if (!rows.length) return;
      const timeZone = rows[0]!.timeZone;
      const today = localDateOf(new Date(), timeZone);

      const candidates = rows
        .map((r) => r.goal)
        .filter((g) => {
          const w = goalWindow(g, today);
          const completedOn = g.completedAt ? localDateOf(g.completedAt, timeZone) : null;
          return sessionCounts(g, activity.localDate, activity.sport, today) && newlyReached(true, completedOn, w.start);
        });
      if (!candidates.length) return;

      const sessions = await this.sessionsFrom(userId, earliestStart(candidates, today));
      for (const g of candidates) {
        const result = evaluateGoal(toRecord(g), sessions, today);
        if (result.done) await this.markReached(userId, g.id, goalWindow(g, today).start, timeZone, true);
      }
    } catch (err) {
      this.logger.warn(`Goal check after an activity failed: ${(err as Error).message}`);
    }
  }

  // ---------------------------------------------------------------- internals

  private assertEndsOn(endsOn: string | null | undefined, today: string): asserts endsOn is string {
    if (!endsOn) throw badRequest('invalid_ends_on', 'Choose the date to reach this goal by');
    if (!isRealDate(endsOn)) throw badRequest('invalid_ends_on', 'That is not a valid date');
    if (endsOn < today) throw badRequest('invalid_ends_on', 'Choose today or a later date');
  }

  /**
   * After a create or edit: if the goal is already reached, remember it
   * quietly (the member is looking at it, so no notice is sent).
   */
  private async evaluateAndMark(row: GoalRow, today: string, timeZone: string): Promise<PersonalGoal> {
    const w = goalWindow(row, today);
    const sessions = await this.sessionsFrom(row.userId, w.start);
    const result = evaluateGoal(toRecord(row), sessions, today);
    if (result.done && !row.archivedAt) {
      const completedOn = row.completedAt ? localDateOf(row.completedAt, timeZone) : null;
      if (newlyReached(true, completedOn, w.start)) await this.markReached(row.userId, row.id, w.start, timeZone, false);
    }
    return result;
  }

  /**
   * Sets `completed_at` unless it is already set in this period (checked in
   * the update itself, so concurrent saves notify once) and, when asked,
   * creates the `goal_reached` notification.
   */
  private async markReached(userId: string, goalId: string, windowStart: string, timeZone: string, notify: boolean) {
    await this.db.transaction(async (tx) => {
      const marked = await tx
        .update(goals)
        .set({ completedAt: new Date() })
        .where(
          and(
            eq(goals.id, goalId),
            sql`(${goals.completedAt} is null or (${goals.completedAt} at time zone ${timeZone})::date < ${windowStart}::date)`,
          ),
        )
        .returning({ id: goals.id });
      if (marked.length && notify) {
        await tx.insert(notifications).values({ userId, kind: 'goal_reached', targetType: 'goal', targetId: goalId });
      }
    });
  }

  /** The member's own sessions (every visibility, deleted ones excepted) from a local date on. */
  private sessionsFrom(userId: string, from: string): Promise<GoalSession[]> {
    return this.db
      .select({
        localDate: activities.localDate,
        sport: activities.sport,
        movingSeconds: activities.movingSeconds,
        distanceM: activities.distanceM,
        bestEfforts: activities.bestEfforts,
      })
      .from(activities)
      .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), gte(activities.localDate, from)));
  }
}
