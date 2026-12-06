import { Injectable } from '@nestjs/common';
import { addDays, localDateOf, type SleepLog, type SleepLogInput } from '@fitcraft/shared';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { badRequest, notFound } from '../../common/errors';
import { type Database, InjectDb } from '../../db/db.module';
import { sleepLogs } from '../../db/schema';
import { isRealDate } from '../goals/goals';
import type { FactSleep } from '../intelligence/rules';

type SleepRow = typeof sleepLogs.$inferSelect;

const toSleepLog = (r: SleepRow): SleepLog => ({
  id: r.id,
  localDate: r.localDate,
  minutes: r.minutes,
  bedtime: r.bedtime,
  wakeTime: r.wakeTime,
  source: r.source,
  createdAt: r.createdAt.toISOString(),
});

/**
 * Sleep logs (/sleep): private to the member, one per night and source, dated
 * by the morning they woke up in their own time zone. Intelligence reads them
 * only while the `sleep_water` domain is on.
 */
@Injectable()
export class SleepService {
  constructor(@InjectDb() private readonly db: Database) {}

  /** The last `days` local days, newest night first. */
  async list(userId: string, timeZone: string, days: number): Promise<SleepLog[]> {
    const today = localDateOf(new Date(), timeZone);
    const rows = await this.db
      .select()
      .from(sleepLogs)
      .where(and(eq(sleepLogs.ownerId, userId), gte(sleepLogs.localDate, addDays(today, -(days - 1))), lte(sleepLogs.localDate, today)))
      .orderBy(desc(sleepLogs.localDate), sleepLogs.source);
    return rows.map(toSleepLog);
  }

  /** Creates the night's log for this source, or replaces it. */
  async upsert(userId: string, timeZone: string, input: SleepLogInput): Promise<SleepLog> {
    if (!isRealDate(input.localDate)) throw badRequest('invalid_date', 'That is not a valid date');
    if (input.localDate > localDateOf(new Date(), timeZone)) {
      throw badRequest('invalid_date', 'Sleep is dated by the morning you woke up, and that day has not come yet');
    }
    const values = { minutes: input.minutes, bedtime: input.bedtime ?? null, wakeTime: input.wakeTime ?? null };
    const [row] = await this.db
      .insert(sleepLogs)
      .values({ ownerId: userId, localDate: input.localDate, source: input.source, ...values })
      .onConflictDoUpdate({ target: [sleepLogs.ownerId, sleepLogs.localDate, sleepLogs.source], set: { ...values, updatedAt: new Date() } })
      .returning();
    return toSleepLog(row!);
  }

  async remove(userId: string, id: string): Promise<void> {
    const res = await this.db
      .delete(sleepLogs)
      .where(and(eq(sleepLogs.id, id), eq(sleepLogs.ownerId, userId)))
      .returning({ id: sleepLogs.id });
    if (!res.length) throw notFound('Sleep log');
  }

  /** Logs from a local date up to `to`, for Intelligence and the companion. */
  async between(userId: string, from: string, to: string): Promise<FactSleep[]> {
    return this.db
      .select({
        id: sleepLogs.id,
        localDate: sleepLogs.localDate,
        minutes: sleepLogs.minutes,
        bedtime: sleepLogs.bedtime,
        wakeTime: sleepLogs.wakeTime,
        source: sleepLogs.source,
      })
      .from(sleepLogs)
      .where(and(eq(sleepLogs.ownerId, userId), gte(sleepLogs.localDate, from), lte(sleepLogs.localDate, to)))
      .orderBy(desc(sleepLogs.localDate));
  }
}
