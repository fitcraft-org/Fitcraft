import { HttpStatus, Injectable } from '@nestjs/common';
import { addDays, localDateOf, type InsightTotals, type ProfileInsights, type Visibility } from '@fitcraft/shared';
import { and, asc, count, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { AppError, notFound } from '../../common/errors';
import { VisibilityService, decide } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, checkins, enrolments, healthProfiles, programs, users } from '../../db/schema';
import { buildInsights, type EnrolmentProgress } from './insights';
import { hiddenSections, maskInsights, normalizePrivacy } from './privacy';

/**
 * Profile insights (GET /users/:id/insights). Same access rules as the
 * profile: blocked or deleted → 404, a private account you do not follow → 403
 * `private_profile`. Only activities the viewer may see are counted. Health
 * data is read only for the viewer's own goal, never for someone else.
 */
@Injectable()
export class InsightsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly visibility: VisibilityService,
  ) {}

  async get(viewerId: string, ownerId: string): Promise<ProfileInsights> {
    const [owner] = await this.db
      .select({ timeZone: users.timeZone, createdAt: users.createdAt, profilePrivacy: users.profilePrivacy })
      .from(users)
      .where(and(eq(users.id, ownerId), isNull(users.deletedAt)));
    if (!owner) throw notFound('Profile');

    const rel = await this.visibility.relationship(viewerId, ownerId);
    if (rel.blocked) throw notFound('Profile');
    if (!decide(rel, 'everyone')) {
      throw new AppError(HttpStatus.FORBIDDEN, 'private_profile', 'This account is private. Follow them to see their activity.');
    }

    // Only activities this viewer may see count (as in UsersService.profile).
    const allowed: Visibility[] = rel.self
      ? ['everyone', 'followers', 'only_me']
      : rel.following
        ? ['everyone', 'followers']
        : ['everyone'];
    const now = new Date();
    const tz = owner.timeZone;
    const today = localDateOf(now, tz);

    const [acts, checkinDays, enrolmentRows, health, viewerTotals] = await Promise.all([
      this.db
        .select({
          id: activities.id,
          sport: activities.sport,
          startedAt: activities.startedAt,
          localDate: activities.localDate,
          hour: sql<number>`extract(hour from ${activities.startedAt} at time zone ${activities.timeZone})::int`,
          movingSeconds: activities.movingSeconds,
          distanceM: activities.distanceM,
          elevationGainM: activities.elevationGainM,
          bestEfforts: activities.bestEfforts,
        })
        .from(activities)
        .where(and(eq(activities.ownerId, ownerId), isNull(activities.deletedAt), inArray(activities.visibility, allowed)))
        .orderBy(asc(activities.startedAt), asc(activities.id)),
      rel.self
        ? this.db
            .selectDistinct({ day: sql<string>`to_char(${checkins.completedAt} at time zone ${tz}, 'YYYY-MM-DD')` })
            .from(checkins)
            .innerJoin(enrolments, eq(enrolments.id, checkins.enrolmentId))
            .where(eq(enrolments.userId, ownerId))
        : [],
      rel.self
        ? this.db
            .select({
              state: enrolments.state,
              startLocalDate: enrolments.startLocalDate,
              timeZone: enrolments.timeZone,
              durationDays: programs.durationDays,
            })
            .from(enrolments)
            .innerJoin(programs, eq(programs.id, enrolments.programId))
            .where(and(eq(enrolments.userId, ownerId), inArray(enrolments.state, ['active', 'completed'])))
        : [],
      rel.self
        ? this.db.select({ minutesPerDay: healthProfiles.minutesPerDay }).from(healthProfiles).where(eq(healthProfiles.userId, viewerId))
        : [],
      rel.self ? null : this.viewerTotals(viewerId, addDays(today, -27), today),
    ]);

    const insights = buildInsights({
      today,
      joinedOn: localDateOf(owner.createdAt, tz),
      self: rel.self,
      activities: acts,
      checkinDays: checkinDays.map((c) => c.day),
      enrolments: rel.self
        ? enrolmentRows.map(
            (e): EnrolmentProgress => ({
              state: e.state,
              startLocalDate: e.startLocalDate,
              todayLocal: localDateOf(now, e.timeZone),
              durationDays: e.durationDays,
            }),
          )
        : null,
      minutesPerDay: health[0]?.minutesPerDay ?? null,
      viewerTotals,
    });
    // Sections the owner keeps from this viewer come back empty; the owner sees everything.
    return maskInsights(insights, hiddenSections(normalizePrivacy(owner.profilePrivacy), rel));
  }

  /** The viewer's own totals (every activity of theirs) between two local dates. */
  private async viewerTotals(viewerId: string, from: string, to: string): Promise<InsightTotals> {
    const [s] = await this.db
      .select({
        n: count(),
        moving: sql<number>`coalesce(sum(${activities.movingSeconds}), 0)::float`,
        dist: sql<number>`coalesce(sum(${activities.distanceM}), 0)::float`,
      })
      .from(activities)
      .where(
        and(
          eq(activities.ownerId, viewerId),
          isNull(activities.deletedAt),
          gte(activities.localDate, from),
          lte(activities.localDate, to),
        ),
      );
    return {
      sessions: s?.n ?? 0,
      minutes: Math.round((s?.moving ?? 0) / 60),
      distanceKm: Math.round((s?.dist ?? 0) / 100) / 10,
    };
  }
}
