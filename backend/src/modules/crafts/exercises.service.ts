import { Injectable } from '@nestjs/common';
import type { Exercise, ExerciseWatchedInput, LastSet } from '@fitcraft/shared';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { notFound } from '../../common/errors';
import { mediaUrl } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, courseLessons, exerciseSets, exercises, lessonEvents } from '../../db/schema';
import { isUuid } from './rules';

export type ExerciseRow = typeof exercises.$inferSelect;

/** How an exercise's sets were saved: under its name or its slug, compared in lower case. */
const keysOf = (ex: Pick<ExerciseRow, 'slug' | 'name'>) => [...new Set([ex.name.trim().toLowerCase(), ex.slug.trim().toLowerCase()])];

/**
 * The GymCraft exercise library, the member's own last set and form-video
 * watching. Sets are only ever read from the caller's own activities.
 */
@Injectable()
export class ExercisesService {
  constructor(@InjectDb() private readonly db: Database) {}

  async get(slug: string): Promise<Exercise> {
    return toExercise(await this.row(slug));
  }

  async bySlugs(slugs: readonly string[]): Promise<ExerciseRow[]> {
    const wanted = [...new Set(slugs)];
    return wanted.length ? this.db.select().from(exercises).where(inArray(exercises.slug, wanted)) : [];
  }

  /** The caller's own latest set of this exercise, or null. 404 for an unknown exercise. */
  async lastSet(userId: string, slug: string): Promise<LastSet | null> {
    return this.lastSetOf(userId, await this.row(slug));
  }

  /** The latest set (latest activity, then the highest set number) saved under the exercise's name or slug, from the member's own activities. */
  async lastSetOf(userId: string, ex: Pick<ExerciseRow, 'slug' | 'name'>): Promise<LastSet | null> {
    const [row] = await this.db
      .select({ weightKg: exerciseSets.weightKg, reps: exerciseSets.reps, durationSeconds: exerciseSets.durationSeconds, localDate: activities.localDate })
      .from(exerciseSets)
      .innerJoin(activities, eq(activities.id, exerciseSets.activityId))
      .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), inArray(sql`lower(trim(${exerciseSets.exercise}))`, keysOf(ex))))
      .orderBy(desc(activities.startedAt), desc(exerciseSets.setNo), desc(exerciseSets.id))
      .limit(1);
    return row ? { weightKg: row.weightKg, reps: row.reps, durationSeconds: row.durationSeconds, localDate: row.localDate } : null;
  }

  /** Which of these exercises the member logged a set of on a local date (their own activities only). */
  async loggedOn(userId: string, localDate: string, list: readonly Pick<ExerciseRow, 'slug' | 'name'>[]): Promise<Set<string>> {
    if (!list.length) return new Set();
    const rows = await this.db
      .selectDistinct({ exercise: sql<string>`lower(trim(${exerciseSets.exercise}))` })
      .from(exerciseSets)
      .innerJoin(activities, eq(activities.id, exerciseSets.activityId))
      .where(
        and(
          eq(activities.ownerId, userId),
          isNull(activities.deletedAt),
          eq(activities.localDate, localDate),
          inArray(sql`lower(trim(${exerciseSets.exercise}))`, list.flatMap(keysOf)),
        ),
      );
    const logged = new Set(rows.map((r) => r.exercise));
    return new Set(list.filter((ex) => keysOf(ex).some((k) => logged.has(k))).map((ex) => ex.slug));
  }

  /** Watching a form video counts as lesson activity: a `watched` event. Never an activity. */
  async watched(userId: string, slug: string, input: ExerciseWatchedInput): Promise<void> {
    const ex = await this.row(slug);
    if (input.lessonId) {
      const [lesson] = await this.db.select({ id: courseLessons.id }).from(courseLessons).where(eq(courseLessons.id, input.lessonId));
      if (!lesson) throw notFound('Lesson');
    }
    await this.db.insert(lessonEvents).values({ userId, exerciseId: ex.id, lessonId: input.lessonId ?? null, kind: 'watched', seconds: input.seconds });
  }

  private async row(slug: string): Promise<ExerciseRow> {
    const [ex] = await this.db
      .select()
      .from(exercises)
      .where(isUuid(slug) ? eq(exercises.id, slug) : eq(exercises.slug, slug));
    if (!ex) throw notFound('Exercise');
    return ex;
  }
}

export function toExercise(ex: ExerciseRow): Exercise {
  return {
    slug: ex.slug,
    name: ex.name,
    muscles: ex.muscles,
    equipment: ex.equipment,
    cues: ex.cues,
    posterUrl: mediaUrl(ex.posterUrl),
    videoUrl: mediaUrl(ex.videoUrl),
    measure: ex.measure,
  };
}
