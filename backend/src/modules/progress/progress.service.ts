import { Injectable } from '@nestjs/common';
import { addDays, localDateOf, type MyProgress, type ProgressQuery } from '@fitcraft/shared';
import { and, asc, eq, gte, isNull, lt, lte, min, sql } from 'drizzle-orm';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, foodEntries, targets, waterLogs, weightLogs } from '../../db/schema';
import {
  dailyAverage,
  dayFlags,
  HR_PACE_DAYS,
  RANGE_WEEKS,
  sinceStart,
  START_WINDOW_DAYS,
  trainingLoad,
  typicalHrPace,
  weekBlocks,
} from './progress';

/** Weight logs reach back this many days (12 weeks). */
const WEIGHT_DAYS = 84;
/** Load needs the last 7 days and the 28 before them. */
const LOAD_DAYS = 35;

/**
 * GET /me/progress: the signed-in member's own training trends and body
 * numbers. Private by design; never call this for anyone but the caller.
 */
@Injectable()
export class MyProgressService {
  constructor(@InjectDb() private readonly db: Database) {}

  async get(userId: string, timeZone: string, q: ProgressQuery): Promise<MyProgress> {
    const today = localDateOf(new Date(), timeZone);
    const weeks = RANGE_WEEKS[q.range];
    const since = addDays(today, -(Math.max(7 * weeks, HR_PACE_DAYS, LOAD_DAYS) - 1));

    // All of the member's own sessions in every visibility; deleted ones never count.
    const mine = and(eq(activities.ownerId, userId), isNull(activities.deletedAt), lte(activities.localDate, today));
    const ofSport = q.sport ? eq(activities.sport, q.sport) : undefined;
    const session = {
      localDate: activities.localDate,
      sport: activities.sport,
      movingSeconds: activities.movingSeconds,
      distanceM: activities.distanceM,
      avgHr: activities.avgHr,
    };
    const firstDay = this.db
      .select({ d: min(activities.localDate) })
      .from(activities)
      .where(and(mine, ofSport));

    const [recent, firstWindow, weights, foodDays, waterDays, proteinTarget] = await Promise.all([
      // Every sport: load counts all training; the sport filter is applied below.
      this.db
        .select(session)
        .from(activities)
        .where(and(mine, gte(activities.localDate, since))),
      // The first 28 days from the first session (in the sport filter), however long ago.
      this.db
        .select(session)
        .from(activities)
        .where(and(mine, ofSport, lt(activities.localDate, sql`${firstDay} + ${sql.raw(String(START_WINDOW_DAYS))}`))),
      this.db
        .select({ localDate: weightLogs.localDate, kg: weightLogs.weightKg })
        .from(weightLogs)
        .where(
          and(
            eq(weightLogs.ownerId, userId),
            gte(weightLogs.localDate, addDays(today, -(WEIGHT_DAYS - 1))),
            lte(weightLogs.localDate, today),
          ),
        )
        .orderBy(asc(weightLogs.localDate)),
      this.db
        .select({
          localDate: foodEntries.localDate,
          total: sql<number>`coalesce(sum(${foodEntries.proteinG}), 0)`.mapWith(Number),
        })
        .from(foodEntries)
        .where(and(eq(foodEntries.ownerId, userId), gte(foodEntries.localDate, addDays(today, -6)), lte(foodEntries.localDate, today)))
        .groupBy(foodEntries.localDate),
      this.db
        .select({ localDate: waterLogs.localDate, total: sql<number>`sum(${waterLogs.ml})`.mapWith(Number) })
        .from(waterLogs)
        .where(and(eq(waterLogs.ownerId, userId), gte(waterLogs.localDate, addDays(today, -13)), lte(waterLogs.localDate, today)))
        .groupBy(waterLogs.localDate),
      // The same protein target the day summary (GET /days/:localDate) returns.
      this.db
        .select({ value: targets.value })
        .from(targets)
        .where(and(eq(targets.ownerId, userId), eq(targets.metric, 'protein_g'))),
    ]);

    const filtered = q.sport ? recent.filter((s) => s.sport === q.sport) : recent;
    const hrPace = typicalHrPace(filtered, today);

    return {
      range: q.range,
      sport: q.sport ?? null,
      sinceStart: sinceStart(firstWindow, filtered, today),
      weeks: weekBlocks(filtered, today, weeks, hrPace),
      hrPaceSecPerKm: hrPace,
      load: trainingLoad(recent, today),
      body: {
        weight: weights,
        proteinAvgG: dailyAverage(foodDays, addDays(today, -6), today),
        proteinTargetG: proteinTarget[0]?.value ?? null,
        foodLogged: dayFlags(foodDays.map((d) => d.localDate), today, 7),
        waterAvgMl: dailyAverage(waterDays, addDays(today, -6), today),
        waterPrevAvgMl: dailyAverage(waterDays, addDays(today, -13), addDays(today, -7)),
      },
    };
  }
}
