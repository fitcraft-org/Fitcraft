import { randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { addDays, localDateOf, type CreatePactInput, type PactDetail, type PactMember, type PactSummary } from '@fitcraft/shared';
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { badRequest, conflict, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, experts, notifications, pactMembers, pacts, users } from '../../db/schema';

const MAX_MEMBERS = 5;
const HISTORY_WEEKS = 8;
/** No 0/O or 1/I, so codes read cleanly aloud. */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

type PactRow = typeof pacts.$inferSelect;

/** Monday of the week containing a local date. */
export function weekStartOf(localDate: string): string {
  const dow = (new Date(`${localDate}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(localDate, -dow);
}

/**
 * Consecutive finished weeks, newest first, in which every member met the
 * goal. `weeks` is oldest first; each entry says whether everyone made it.
 */
export function groupStreak(weeks: readonly boolean[]): number {
  let n = 0;
  for (let i = weeks.length - 1; i >= 0 && weeks[i]; i--) n++;
  return n;
}

@Injectable()
export class PactsService {
  constructor(@InjectDb() private readonly db: Database) {}

  async mine(userId: string): Promise<PactSummary[]> {
    const rows = await this.db
      .select({ p: pacts })
      .from(pactMembers)
      .innerJoin(pacts, eq(pacts.id, pactMembers.pactId))
      .where(eq(pactMembers.userId, userId))
      .orderBy(pacts.createdAt);
    const out: PactSummary[] = [];
    for (const { p } of rows) {
      const d = await this.build(p, userId);
      out.push(this.summary(d));
    }
    return out;
  }

  async create(userId: string, input: CreatePactInput): Promise<PactDetail> {
    const [u] = await this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId));
    const owned = await this.db.select({ id: pacts.id }).from(pacts).where(eq(pacts.createdBy, userId));
    if (owned.length >= 10) throw badRequest('too_many_pacts', 'You can create up to 10 pacts');
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
      const [p] = await this.db
        .insert(pacts)
        .values({ name: input.name, daysPerWeek: input.daysPerWeek, minMinutes: input.minMinutes, inviteCode: code, timeZone: u?.tz ?? 'Asia/Kolkata', createdBy: userId })
        .onConflictDoNothing({ target: pacts.inviteCode })
        .returning();
      if (!p) continue;
      await this.db.insert(pactMembers).values({ pactId: p.id, userId });
      return this.build(p, userId);
    }
    throw new Error('Could not allocate a pact code');
  }

  async join(userId: string, code: string): Promise<PactDetail> {
    const [p] = await this.db.select().from(pacts).where(eq(pacts.inviteCode, code.toUpperCase()));
    if (!p) throw notFound('Pact');
    const members = await this.db.select({ userId: pactMembers.userId }).from(pactMembers).where(eq(pactMembers.pactId, p.id));
    if (members.some((m) => m.userId === userId)) return this.build(p, userId);
    if (members.length >= MAX_MEMBERS) throw conflict('pact_full', `A pact has at most ${MAX_MEMBERS} members`);
    await this.db.insert(pactMembers).values({ pactId: p.id, userId }).onConflictDoNothing();
    if (members.length) {
      await this.db.insert(notifications).values(members.map((m) => ({ userId: m.userId, kind: 'pact_joined', actorId: userId, targetType: 'pact', targetId: p.id })));
    }
    return this.build(p, userId);
  }

  async get(userId: string, id: string): Promise<PactDetail> {
    return this.build(await this.memberPact(userId, id), userId);
  }

  /** One gentle reminder per person per day, only to someone still short of the goal. */
  async nudge(userId: string, id: string, targetId: string) {
    const p = await this.memberPact(userId, id);
    if (targetId === userId) throw badRequest('cannot_nudge_self', "You can't nudge yourself");
    const detail = await this.build(p, userId);
    const target = detail.members.find((m) => m.user.id === targetId);
    if (!target) throw notFound('Member');
    if (target.metGoal) throw badRequest('goal_met', 'They have already met this week’s goal');
    const since = new Date(Date.now() - 20 * 3600_000);
    const [recent] = await this.db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, targetId),
          eq(notifications.actorId, userId),
          eq(notifications.kind, 'pact_nudge'),
          eq(notifications.targetId, p.id),
          gte(notifications.createdAt, since),
        ),
      );
    if (recent) throw conflict('already_nudged', 'You nudged them recently; try again tomorrow');
    await this.db.insert(notifications).values({ userId: targetId, kind: 'pact_nudge', actorId: userId, targetType: 'pact', targetId: p.id });
  }

  async leave(userId: string, id: string) {
    const p = await this.memberPact(userId, id);
    await this.db.delete(pactMembers).where(and(eq(pactMembers.pactId, p.id), eq(pactMembers.userId, userId)));
    const [left] = await this.db.select({ n: sql<number>`count(*)::int` }).from(pactMembers).where(eq(pactMembers.pactId, p.id));
    if (!left?.n) await this.db.delete(pacts).where(eq(pacts.id, p.id));
  }

  private async memberPact(userId: string, id: string): Promise<PactRow> {
    const [row] = await this.db
      .select({ p: pacts })
      .from(pacts)
      .innerJoin(pactMembers, and(eq(pactMembers.pactId, pacts.id), eq(pactMembers.userId, userId)))
      .where(eq(pacts.id, id));
    if (!row) throw notFound('Pact');
    return row.p;
  }

  private summary(d: PactDetail): PactSummary {
    return {
      id: d.id,
      name: d.name,
      daysPerWeek: d.daysPerWeek,
      minMinutes: d.minMinutes,
      memberCount: d.memberCount,
      streakWeeks: d.streakWeeks,
      metThisWeek: d.metThisWeek,
      myActiveDays: d.myActiveDays,
    };
  }

  /** Everything about a pact for one viewer: this week per member, history and the shared streak. */
  private async build(p: PactRow, viewerId: string): Promise<PactDetail> {
    const today = localDateOf(new Date(), p.timeZone);
    const weekStart = weekStartOf(today);
    const firstWeek = weekStartOf(localDateOf(p.createdAt, p.timeZone));
    const from = addDays(weekStart, -7 * HISTORY_WEEKS);

    const memberRows = await this.db
      .select({ joinedAt: pactMembers.joinedAt, user: userSummaryColumns })
      .from(pactMembers)
      .innerJoin(users, eq(users.id, pactMembers.userId))
      .leftJoin(experts, eq(experts.userId, pactMembers.userId))
      .where(eq(pactMembers.pactId, p.id))
      .orderBy(pactMembers.joinedAt);
    const ids = memberRows.map((m) => m.user.id);

    // A day counts once a member's clean activities reach the pact's minimum minutes.
    const days = ids.length
      ? await this.db
          .select({ owner: activities.ownerId, localDate: activities.localDate, seconds: sql<number>`sum(${activities.movingSeconds})::int` })
          .from(activities)
          .where(
            and(
              inArray(activities.ownerId, ids),
              gte(activities.localDate, from),
              sql`${activities.deletedAt} is null`,
              sql`${activities.proofFlags} = '[]'::jsonb`,
            ),
          )
          .groupBy(activities.ownerId, activities.localDate)
      : [];
    const counted = new Set(days.filter((d) => d.seconds >= p.minMinutes * 60).map((d) => `${d.owner}|${d.localDate}`));
    const activeIn = (userId: string, start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i)).filter((d) => d <= today && counted.has(`${userId}|${d}`)).length;

    const members: PactMember[] = memberRows.map((m) => {
      const week = Array.from({ length: 7 }, (_, i) => {
        const d = addDays(weekStart, i);
        return d > today ? null : counted.has(`${m.user.id}|${d}`);
      });
      const activeDays = week.filter(Boolean).length;
      return { user: toUserSummary(m.user), isMe: m.user.id === viewerId, week, activeDays, metGoal: activeDays >= p.daysPerWeek };
    });

    const history: PactDetail['history'] = [];
    for (let k = HISTORY_WEEKS; k >= 1; k--) {
      const start = addDays(weekStart, -7 * k);
      if (start < firstWeek) continue;
      const end = addDays(start, 6);
      // Only members who had joined by the end of that week are counted for it.
      const inWeek = memberRows.filter((m) => localDateOf(m.joinedAt, p.timeZone) <= end);
      const met = inWeek.filter((m) => activeIn(m.user.id, start) >= p.daysPerWeek).length;
      history.push({ weekStart: start, everyone: inWeek.length > 0 && met === inWeek.length, met });
    }

    const me = members.find((m) => m.isMe);
    return {
      id: p.id,
      name: p.name,
      daysPerWeek: p.daysPerWeek,
      minMinutes: p.minMinutes,
      memberCount: members.length,
      streakWeeks: groupStreak(history.map((h) => h.everyone)),
      metThisWeek: members.filter((m) => m.metGoal).length,
      myActiveDays: me?.activeDays ?? 0,
      inviteCode: p.inviteCode,
      isOwner: p.createdBy === viewerId,
      weekStart,
      members,
      history,
    };
  }
}
