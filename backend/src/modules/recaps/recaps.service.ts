import { Injectable } from '@nestjs/common';
import { addDays, localDateOf, type MonthlyRecap, type RecapMonthSummary } from '@fitcraft/shared';
import { and, count, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { notFound } from '../../common/errors';
import { mediaUrl } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, posts } from '../../db/schema';
import { buildMonthlyRecap, coversByMonth, monthOf, monthRange, recapList, recentMonths } from './recap';
import { loadRecapSessions } from './recap-data';

/**
 * Monthly recaps (GET /me/recaps, GET /me/recaps/:month): computed on read
 * from the member's own sessions, never stored. Private to the member.
 */
@Injectable()
export class RecapsService {
  constructor(@InjectDb() private readonly db: Database) {}

  /** The last 12 months (this one included) that have at least one session, newest first. */
  async list(userId: string, timeZone: string): Promise<RecapMonthSummary[]> {
    const today = localDateOf(new Date(), timeZone);
    const months = recentMonths(today);
    const from = monthRange(months.at(-1)!).start;
    const to = monthRange(months[0]!).end;
    const month = sql<string>`to_char(${activities.localDate}, 'YYYY-MM')`;
    const rows = await this.db
      .select({ month, n: count() })
      .from(activities)
      .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), gte(activities.localDate, from), lte(activities.localDate, to)))
      .groupBy(month);
    const counts = new Map(rows.map((r) => [r.month, r.n]));
    if (![...counts.values()].some((n) => n > 0)) return [];
    return recapList(months, counts, await this.covers(userId, timeZone, from, to));
  }

  /** One month's recap; 404 when the month has no sessions (or has not started). */
  async get(userId: string, timeZone: string, month: string): Promise<MonthlyRecap> {
    const today = localDateOf(new Date(), timeZone);
    if (month > monthOf(today)) throw notFound('Recap');
    const { start, end } = monthRange(month);
    const [sessions, covers] = await Promise.all([loadRecapSessions(this.db, userId, end), this.covers(userId, timeZone, start, end)]);
    const recap = buildMonthlyRecap(month, sessions, covers.get(month) ?? null);
    if (!recap) throw notFound('Recap');
    return recap;
  }

  /** The newest photo from the member's own visible posts in each month between two local dates. */
  private async covers(userId: string, timeZone: string, from: string, to: string): Promise<Map<string, string>> {
    const localDate = sql<string>`to_char(${posts.createdAt} at time zone ${timeZone}, 'YYYY-MM-DD')`;
    const rows = await this.db
      .select({ createdAt: posts.createdAt, localDate, key: sql<string | null>`${posts.mediaKeys}[1]` })
      .from(posts)
      .where(
        and(
          eq(posts.authorId, userId),
          isNull(posts.deletedAt),
          eq(posts.moderation, 'visible'),
          sql`cardinality(${posts.mediaKeys}) > 0`,
          // A day of slack either side for time zones; the local-date check below is exact.
          gte(posts.createdAt, new Date(`${addDays(from, -1)}T00:00:00Z`)),
          lte(posts.createdAt, new Date(`${addDays(to, 2)}T00:00:00Z`)),
          sql`(${posts.createdAt} at time zone ${timeZone})::date between ${from}::date and ${to}::date`,
        ),
      )
      .orderBy(desc(posts.createdAt));
    return coversByMonth(rows.map((r) => ({ localDate: r.localDate, createdAt: r.createdAt, url: mediaUrl(r.key) })));
  }
}
