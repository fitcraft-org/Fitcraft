import { Injectable } from '@nestjs/common';
import { addDays, CLUB_MILESTONES, localDateOf, programDay, type Journey } from '@fitcraft/shared';
import { and, eq, gte, isNull, sql } from 'drizzle-orm';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, checkins, clubs, enrolments, foodEntries, programs, users } from '../../db/schema';
import { ActivitiesService } from '../activities/activities.service';
// Pure, in its own file so `users/insights` can use it without importing this
// service (and through it ActivitiesService), which made an import cycle.
import { computeStreak } from './streak';

export { computeStreak };

@Injectable()
export class JourneyService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly activities: ActivitiesService,
  ) {}

  async get(userId: string): Promise<Journey> {
    const [u] = await this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId));
    const tz = u?.tz ?? 'Asia/Kolkata';
    const today = localDateOf(new Date(), tz);
    const since = addDays(today, -400);

    const [acts, checkinDays, foodDays, myEnrolments, recent] = await Promise.all([
      this.db
        .select({ localDate: activities.localDate, moving: activities.movingSeconds, distance: activities.distanceM })
        .from(activities)
        .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), gte(activities.localDate, since))),
      this.db
        .select({ day: sql<string>`to_char(${checkins.completedAt} at time zone ${tz}, 'YYYY-MM-DD')` })
        .from(checkins)
        .innerJoin(enrolments, eq(enrolments.id, checkins.enrolmentId))
        .where(eq(enrolments.userId, userId)),
      this.db
        .selectDistinct({ localDate: foodEntries.localDate })
        .from(foodEntries)
        .where(and(eq(foodEntries.ownerId, userId), gte(foodEntries.localDate, addDays(today, -6)))),
      this.db
        .select({ e: enrolments, clubName: clubs.name, durationDays: programs.durationDays })
        .from(enrolments)
        .innerJoin(clubs, eq(clubs.id, enrolments.clubId))
        .innerJoin(programs, eq(programs.id, enrolments.programId))
        .where(and(eq(enrolments.userId, userId), eq(enrolments.state, 'active'))),
      this.activities.listMine(userId, undefined, 5),
    ]);

    const activeDays = new Set<string>([...acts.map((a) => a.localDate), ...checkinDays.map((c) => c.day)]);
    const window = (days: number) => {
      const from = addDays(today, -(days - 1));
      const inRange = acts.filter((a) => a.localDate >= from && a.localDate <= today);
      return {
        activeDays: [...activeDays].filter((d) => d >= from && d <= today).length,
        movingMinutes: Math.round(inRange.reduce((s, a) => s + a.moving, 0) / 60),
        distanceKm: Math.round(inRange.reduce((s, a) => s + a.distance, 0) / 100) / 10,
        activities: inRange.length,
      };
    };
    const week = window(7);
    const month = window(30);

    return {
      streak: computeStreak(activeDays, today),
      week: {
        activeDays: week.activeDays,
        movingMinutes: week.movingMinutes,
        distanceKm: week.distanceKm,
        foodLoggedDays: foodDays.length,
      },
      month,
      enrolments: myEnrolments.map(({ e, clubName, durationDays }) => {
        const day = Math.min(programDay(e.startLocalDate, localDateOf(new Date(), e.timeZone)), durationDays);
        return {
          enrolmentId: e.id,
          clubName,
          dayIndex: day,
          nextMilestone: CLUB_MILESTONES.find((m) => m >= day) ?? null,
        };
      }),
      recentActivities: recent.items,
      days: Array.from({ length: 84 }, (_, i) => {
        const localDate = addDays(today, i - 83);
        const moving = acts.filter((a) => a.localDate === localDate).reduce((s, a) => s + a.moving, 0);
        return { localDate, minutes: Math.round(moving / 60), active: activeDays.has(localDate) };
      }),
    };
  }
}

