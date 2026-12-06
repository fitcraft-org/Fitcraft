import { Injectable } from '@nestjs/common';
import { localDateOf, programDay } from '@fitcraft/shared';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, checkins, enrolments, programTasks, programs } from '../../db/schema';
import { taskMinutes } from './rules';

/** How many earlier programme days a task can still be checked in for (marked late). */
export const LATE_WINDOW_DAYS = 2;

/**
 * Links saved activities to club tasks. Crediting is idempotent per activity:
 * a retried upload or a second identical activity never completes a task twice.
 */
@Injectable()
export class ProgressService {
  constructor(@InjectDb() private readonly db: Database) {}

  async creditActivity(userId: string, activity: typeof activities.$inferSelect): Promise<void> {
    const active = await this.db
      .select({ e: enrolments, durationDays: programs.durationDays })
      .from(enrolments)
      .innerJoin(programs, eq(programs.id, enrolments.programId))
      .where(and(eq(enrolments.userId, userId), eq(enrolments.state, 'active')));

    for (const { e, durationDays } of active) {
      const day = programDay(e.startLocalDate, localDateOf(activity.startedAt, e.timeZone));
      if (day < 1 || day > durationDays) continue;

      const tasks = await this.db
        .select()
        .from(programTasks)
        .where(
          and(
            eq(programTasks.programId, e.programId),
            eq(programTasks.programVersion, e.programVersion),
            eq(programTasks.dayIndex, day),
            eq(programTasks.taskType, 'movement'),
            activity.sessionId
              ? or(isNull(programTasks.suggestedSessionId), eq(programTasks.suggestedSessionId, activity.sessionId))
              : isNull(programTasks.suggestedSessionId),
          ),
        );
      // The Day 20 plan changes the minutes of tasks after day 20.
      const eligible = tasks.filter((t) => {
        const minutes = taskMinutes(t.dayIndex, t.targetMinutes, e.plan);
        return minutes == null || activity.movingSeconds >= minutes * 60;
      });
      if (!eligible.length) continue;

      const todayIndex = programDay(e.startLocalDate, localDateOf(new Date(), e.timeZone));
      // One credit per activity per enrolment: the idempotency key ties it to this activity.
      const task = eligible[0]!;
      await this.db
        .insert(checkins)
        .values({
          enrolmentId: e.id,
          taskId: task.id,
          dayIndex: task.dayIndex,
          idempotencyKey: `activity:${activity.id}`,
          sourceRecordId: activity.id,
          isLate: task.dayIndex < todayIndex,
        })
        .onConflictDoNothing();
    }
  }

  /** Task ids already completed for an enrolment. */
  async completedTaskIds(enrolmentId: string, taskIds: string[]): Promise<Map<string, { late: boolean }>> {
    if (!taskIds.length) return new Map();
    const rows = await this.db
      .select({ taskId: checkins.taskId, isLate: checkins.isLate })
      .from(checkins)
      .where(and(eq(checkins.enrolmentId, enrolmentId), inArray(checkins.taskId, taskIds)));
    return new Map(rows.map((r) => [r.taskId, { late: r.isLate }]));
  }
}
