import { HttpStatus, Injectable } from '@nestjs/common';
import { localDateOf, type ActivitySource, type Board, type ChallengeSummary, type Sport } from '@fitcraft/shared';
import { and, asc, eq, gte, inArray, isNull, lte, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { AppError, notFound } from '../../common/errors';
import { userSummaryColumns } from '../../common/views';
import { notBlocked } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, challengeEntries, challenges, experts, users } from '../../db/schema';
import { BOARD_SIZE, toBoard } from './board';

type Challenge = typeof challenges.$inferSelect;

const BOARD_NOTE = 'Ranked by qualifying days, not by distance or speed. Only days that meet the challenge rules count.';

/**
 * Activities that count for a challenge: inside the window, from the member's
 * join day (whole day, member time zone), of a qualifying sport and source,
 * and long enough. The daily cap limits records per day, not days.
 */
function qualifying(c: Challenge, owner: string | AnyColumn, joinDay: string | SQL): SQL {
  return and(
    eq(activities.ownerId, owner),
    isNull(activities.deletedAt),
    gte(activities.startedAt, c.startsAt),
    gte(activities.localDate, joinDay),
    lte(activities.startedAt, c.endsAt),
    inArray(activities.sport, c.rules.qualifyingSports as Sport[]),
    inArray(activities.source, c.rules.qualifyingSources as ActivitySource[]),
    sql`${activities.movingSeconds} >= ${c.rules.minMinutes * 60}`,
  )!;
}

/**
 * Challenge progress is computed from qualifying records on read, so a session
 * can never be scored twice and rule changes are versioned on the challenge.
 */
@Injectable()
export class ChallengesService {
  constructor(@InjectDb() private readonly db: Database) {}

  async list(userId: string): Promise<ChallengeSummary[]> {
    const rows = await this.db
      .select()
      .from(challenges)
      .where(eq(challenges.state, 'published'))
      .orderBy(asc(challenges.startsAt));
    return Promise.all(rows.map((c) => this.summary(userId, c)));
  }

  async get(userId: string, slug: string): Promise<ChallengeSummary> {
    return this.summary(userId, await this.published(slug));
  }

  async join(userId: string, slug: string): Promise<ChallengeSummary> {
    const c = await this.published(slug);
    if (c.endsAt.getTime() < Date.now()) {
      throw new AppError(HttpStatus.BAD_REQUEST, 'challenge_ended', 'This challenge has ended');
    }
    await this.db.insert(challengeEntries).values({ challengeId: c.id, userId }).onConflictDoNothing();
    return this.summary(userId, c);
  }

  /** Entrants by qualifying days (ties: earlier join first), plus the viewer's own row. */
  async board(viewerId: string, slug: string): Promise<Board> {
    const c = await this.published(slug);
    const joinDay = sql`(${challengeEntries.joinedAt} at time zone ${users.timeZone})::date`;
    const days = sql<number>`(select count(distinct ${activities.localDate})::int from ${activities} where ${qualifying(c, challengeEntries.userId, joinDay)})`;
    const ranked = this.db
      .select({
        userId: challengeEntries.userId,
        days: sql<number>`${days}`.as('days'),
        rank: sql<number>`row_number() over (order by ${days} desc, ${challengeEntries.joinedAt} asc, ${challengeEntries.id} asc)::int`.as('rank'),
      })
      .from(challengeEntries)
      .innerJoin(users, eq(users.id, challengeEntries.userId))
      .where(
        and(
          eq(challengeEntries.challengeId, c.id),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          notBlocked(viewerId, users.id),
        ),
      )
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

  private async published(slug: string) {
    const [c] = await this.db
      .select()
      .from(challenges)
      .where(and(eq(challenges.slug, slug), eq(challenges.state, 'published')));
    if (!c) throw notFound('Challenge');
    return c;
  }

  private async summary(userId: string, c: Challenge): Promise<ChallengeSummary> {
    const [entry] = await this.db
      .select()
      .from(challengeEntries)
      .where(and(eq(challengeEntries.challengeId, c.id), eq(challengeEntries.userId, userId)));

    let progress: ChallengeSummary['progress'] = null;
    if (entry) {
      const [u] = await this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId));
      const joinDay = localDateOf(entry.joinedAt, u?.tz ?? c.timeZone);
      const rows = await this.db
        .select({ id: activities.id, localDate: activities.localDate })
        .from(activities)
        .where(qualifying(c, userId, joinDay))
        .orderBy(asc(activities.startedAt));

      // Daily cap: at most `dailyCap` qualifying records count per day.
      const perDay = new Map<string, string[]>();
      for (const r of rows) {
        const list = perDay.get(r.localDate) ?? [];
        if (list.length < c.rules.dailyCap) list.push(r.id);
        perDay.set(r.localDate, list);
      }
      progress = {
        qualifyingDays: perDay.size,
        targetDays: c.rules.targetDays,
        qualifyingActivityIds: [...perDay.values()].flat(),
      };
    }

    return {
      id: c.id,
      slug: c.slug,
      title: c.title,
      description: c.description,
      kind: c.kind,
      organiser: c.organiser,
      startsAt: c.startsAt.toISOString(),
      endsAt: c.endsAt.toISOString(),
      rules: c.rules,
      joined: !!entry,
      progress,
    };
  }
}
