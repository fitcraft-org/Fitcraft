import { Injectable } from '@nestjs/common';
import { localDateOf, type ClubCard, type ClubOrganiser, type CohortSummary, type PremiumState, type UserRole, type UserSummary } from '@fitcraft/shared';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { notFound } from '../../common/errors';
import { FITCRAFT_ACCOUNT_ID } from '../../common/fitcraft';
import { iso, mediaUrl, toUserSummary, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { clubCohorts, clubMembers, clubs, enrolments, experts, users } from '../../db/schema';
import { ACCESS_OF, cohortView, expertTitleOf, takesEnrolments } from './rules';

export type ClubRow = typeof clubs.$inferSelect;
export type EnrolmentRow = typeof enrolments.$inferSelect;
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Db = Database | Tx;

/** The signed-in member as the club routes need them. */
export interface Viewer {
  id: string;
  role: UserRole;
  displayName: string;
  timeZone: string;
  /** The viewer's own local date. */
  today: string;
  isDemo: boolean;
  /** Premium (demo switch) is on. */
  premium: boolean;
  premiumSince: Date | null;
  /** Expert view (demo) over sample clubs. */
  expertView: boolean;
  verifiedExpert: boolean;
}

const FITCRAFT_FALLBACK: UserSummary = { id: FITCRAFT_ACCOUNT_ID, handle: 'fitcraft', displayName: 'FitCraft', avatarUrl: null, isVerifiedExpert: false };

/** The member's own local date; a broken zone falls back to UTC rather than failing. */
export function todayIn(timeZone: string, now = new Date()): string {
  try {
    return localDateOf(now, timeZone);
  } catch {
    return localDateOf(now, 'UTC');
  }
}

export function premiumStateOf(premiumSince: Date | null): PremiumState {
  return { active: premiumSince != null, since: iso(premiumSince), demo: true };
}

/**
 * Makes someone an active member of a club (new or returning) and keeps
 * `member_count` in step. Returns true when they were not a member before.
 */
export async function ensureMembership(db: Db, clubId: string, userId: string, timeZone: string): Promise<boolean> {
  const now = new Date();
  const [row] = await db
    .insert(clubMembers)
    .values({ clubId, userId, timeZone, status: 'active', joinedAt: now })
    .onConflictDoUpdate({
      target: [clubMembers.clubId, clubMembers.userId],
      set: { status: 'active', timeZone, joinedAt: now, leftAt: null },
      setWhere: sql`${clubMembers.status} <> 'active'`,
    })
    .returning({ clubId: clubMembers.clubId });
  if (!row) return false;
  await db.update(clubs).set({ memberCount: sql`${clubs.memberCount} + 1` }).where(eq(clubs.id, clubId));
  return true;
}

/** Ends an active membership; returns true when there was one. */
export async function endMembership(db: Db, clubId: string, userId: string): Promise<boolean> {
  const [row] = await db
    .update(clubMembers)
    .set({ status: 'left', leftAt: new Date() })
    .where(and(eq(clubMembers.clubId, clubId), eq(clubMembers.userId, userId), eq(clubMembers.status, 'active')))
    .returning({ clubId: clubMembers.clubId });
  if (!row) return false;
  await db
    .update(clubs)
    .set({ memberCount: sql`greatest(0, ${clubs.memberCount} - 1)` })
    .where(eq(clubs.id, clubId));
  return true;
}

/**
 * Reads shared by every club route: who is asking (premium, demo tools),
 * membership, organisers and the club cards as this viewer sees them.
 */
@Injectable()
export class ClubContext {
  constructor(@InjectDb() private readonly db: Database) {}

  async viewer(userId: string): Promise<Viewer> {
    const [row] = await this.db
      .select({ u: users, verifiedAt: experts.verifiedAt })
      .from(users)
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(eq(users.id, userId));
    if (!row) throw notFound('Account');
    const u = row.u;
    return {
      id: u.id,
      role: u.role,
      displayName: u.displayName,
      timeZone: u.timeZone,
      today: todayIn(u.timeZone),
      isDemo: u.isDemo,
      premium: u.premiumSince != null,
      premiumSince: u.premiumSince,
      expertView: u.demoExpertView,
      verifiedExpert: row.verifiedAt != null,
    };
  }

  async publishedClub(slug: string): Promise<ClubRow> {
    const [club] = await this.db
      .select()
      .from(clubs)
      .where(and(eq(clubs.slug, slug), eq(clubs.state, 'published')));
    if (!club) throw notFound('Club');
    return club;
  }

  async publishedClubById(id: string): Promise<ClubRow> {
    const [club] = await this.db
      .select()
      .from(clubs)
      .where(and(eq(clubs.id, id), eq(clubs.state, 'published')));
    if (!club) throw notFound('Club');
    return club;
  }

  /** Clubs (of `clubIds`, or all) where the member is an active member or has an active enrolment. */
  async joinedClubIds(userId: string, clubIds?: readonly string[]): Promise<Set<string>> {
    if (clubIds && !clubIds.length) return new Set();
    const [m, e] = await Promise.all([
      this.db
        .select({ clubId: clubMembers.clubId })
        .from(clubMembers)
        .where(and(eq(clubMembers.userId, userId), eq(clubMembers.status, 'active'), clubIds ? inArray(clubMembers.clubId, [...clubIds]) : undefined)),
      this.db
        .select({ clubId: enrolments.clubId })
        .from(enrolments)
        .where(and(eq(enrolments.userId, userId), eq(enrolments.state, 'active'), clubIds ? inArray(enrolments.clubId, [...clubIds]) : undefined)),
    ]);
    return new Set([...m, ...e].map((r) => r.clubId));
  }

  async isClubMember(userId: string, clubId: string): Promise<boolean> {
    return (await this.joinedClubIds(userId, [clubId])).has(clubId);
  }

  /** The FitCraft account as a member summary (a fixed stand-in until the base seed has created it). */
  async fitcraft(): Promise<UserSummary> {
    const [row] = await this.db.select(userSummaryColumns).from(users).leftJoin(experts, eq(experts.userId, users.id)).where(eq(users.id, FITCRAFT_ACCOUNT_ID));
    return row ? toUserSummary(row) : FITCRAFT_FALLBACK;
  }

  /** Each club's organiser: FitCraft, or the expert who leads it. Keyed by club id. */
  async organisers(rows: readonly ClubRow[]): Promise<Map<string, ClubOrganiser>> {
    const ids = [...new Set(rows.map((r) => r.organiserId).filter((x): x is string => !!x))];
    const people = ids.length
      ? await this.db
          .select({ user: userSummaryColumns, discipline: experts.discipline })
          .from(users)
          .leftJoin(experts, eq(experts.userId, users.id))
          .where(inArray(users.id, ids))
      : [];
    const byId = new Map(people.map((p) => [p.user.id, p]));
    const fitcraft = rows.some((r) => !r.organiserId || !byId.has(r.organiserId)) ? await this.fitcraft() : FITCRAFT_FALLBACK;
    return new Map(
      rows.map((r): [string, ClubOrganiser] => {
        const p = r.organiserId ? byId.get(r.organiserId) : undefined;
        return [
          r.id,
          p
            ? { user: toUserSummary(p.user), kind: 'expert', title: expertTitleOf(p.discipline), verified: p.user.verifiedAt != null }
            : { user: fitcraft, kind: 'fitcraft', title: 'FitCraft', verified: true },
        ];
      }),
    );
  }

  /** Cohorts of these clubs, soonest first, as of `today` (the viewer's local date). */
  async cohortsOf(clubIds: readonly string[], today: string): Promise<Map<string, CohortSummary[]>> {
    const out = new Map<string, CohortSummary[]>();
    if (!clubIds.length) return out;
    const rows = await this.db
      .select({
        c: clubCohorts,
        enrolled: sql<number>`(select count(*)::int from ${enrolments} e where e.cohort_id = ${clubCohorts.id} and e.state <> 'left')`,
      })
      .from(clubCohorts)
      .where(inArray(clubCohorts.clubId, [...clubIds]))
      .orderBy(asc(clubCohorts.startsOn), asc(clubCohorts.id));
    for (const r of rows) {
      const list = out.get(r.c.clubId) ?? [];
      list.push(cohortView(r.c, Number(r.enrolled), today));
      out.set(r.c.clubId, list);
    }
    return out;
  }

  /** Club rows as list cards for this viewer. */
  async cards(v: Viewer, rows: readonly ClubRow[]): Promise<ClubCard[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [organisers, cohorts, joined] = await Promise.all([this.organisers(rows), this.cohortsOf(ids, v.today), this.joinedClubIds(v.id, ids)]);
    return rows.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      goal: c.goal,
      kind: c.kind,
      access: ACCESS_OF[c.kind] ?? 'free',
      coverUrl: mediaUrl(c.coverKey),
      city: c.city,
      organiser: organisers.get(c.id)!,
      memberCount: c.memberCount,
      tracks: c.kind === 'transformation' ? c.tracks : [],
      nextCohort: c.kind === 'community' ? null : ((cohorts.get(c.id) ?? []).find(takesEnrolments) ?? null),
      isPreview: c.isPreview,
      sample: c.isDemo,
      joined: joined.has(c.id),
    }));
  }
}
