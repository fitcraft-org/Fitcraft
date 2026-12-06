/**
 * Helpers for the YogaCraft and GymCraft HTTP tests: teachers, courses with
 * video (yoga) or guided (gym) lessons, exercises, live classes and series,
 * written straight to the in-memory database.
 */
import type { ClassLanguage, Craft, CraftAccess, Equipment, Experience, SessionStep } from '@fitcraft/shared';
import { randomUUID } from 'node:crypto';
import type { Database } from '../db/client';
import { courseLessons, courses, exercises, experts, liveClasses, liveClassSeries, sessions } from '../db/schema';
import { addUser } from './pglite';

/** A verified expert who teaches (not signed in). */
export async function addTeacher(db: Database, o: { name?: string; discipline?: string; languages?: string[] } = {}): Promise<string> {
  const id = await addUser(db, { displayName: o.name ?? 'Test Teacher' });
  await db.insert(experts).values({
    userId: id,
    discipline: o.discipline ?? 'yoga_instructor',
    headline: 'Teaches',
    biography: 'Teaches people.',
    languages: o.languages ?? ['en'],
    services: [],
    credentials: [],
    verifiedAt: new Date(),
  });
  return id;
}

export interface LessonInput {
  minutes: number;
  equipment?: Equipment[];
  title?: string;
  /** Guided (gym) lessons: the session's steps. */
  steps?: SessionStep[];
}

export type CourseRow = typeof courses.$inferSelect;
export type LessonRow = typeof courseLessons.$inferSelect;

/** A course with its lessons: video lessons for yoga, guided lessons (each with a published session) for gym. */
export async function addCourse(
  db: Database,
  o: {
    craft: Craft;
    teacherId: string | null;
    access?: CraftAccess;
    level?: Experience;
    language?: ClassLanguage;
    position?: number;
    title?: string;
    state?: 'draft' | 'published';
    challengeHint?: { title: string; goalLabel: string };
    lessons: LessonInput[];
  },
): Promise<{ course: CourseRow; lessons: LessonRow[] }> {
  const slug = `course-${randomUUID().slice(0, 8)}`;
  const [course] = await db
    .insert(courses)
    .values({
      slug,
      craft: o.craft,
      title: o.title ?? `Course ${slug.slice(7)}`,
      outcome: 'Practise well',
      summary: 'A course for the tests.',
      goal: o.craft === 'gym' ? 'Get stronger' : null,
      level: o.level ?? 'beginner',
      access: o.access ?? 'free',
      language: o.language ?? 'en',
      teacherId: o.teacherId,
      coverUrl: `https://images.fitcraft-test.invalid/${slug}.jpg`,
      challengeHint: o.challengeHint ?? null,
      position: o.position ?? 1,
      state: o.state ?? 'published',
    })
    .returning();
  const lessons: LessonRow[] = [];
  for (const [i, l] of o.lessons.entries()) {
    const position = i + 1;
    let sessionId: string | null = null;
    if (o.craft === 'gym') {
      const [s] = await db
        .insert(sessions)
        .values({
          kind: 'gym',
          title: `${course!.title} · ${l.title ?? `Lesson ${position}`}`,
          summary: 'A guided lesson.',
          level: o.level ?? 'beginner',
          durationMinutes: l.minutes,
          steps: l.steps ?? [],
          instructorId: o.teacherId,
          state: 'published',
        })
        .returning({ id: sessions.id });
      sessionId = s!.id;
    }
    const [row] = await db
      .insert(courseLessons)
      .values({
        courseId: course!.id,
        position,
        title: l.title ?? `Lesson ${position}`,
        summary: 'A lesson.',
        kind: o.craft === 'gym' ? 'guided' : 'video',
        sessionId,
        videoUrl: o.craft === 'gym' ? null : `https://videos.fitcraft-test.invalid/${slug}/${position}.mp4`,
        posterUrl: `https://images.fitcraft-test.invalid/${slug}/${position}.jpg`,
        chapters: o.craft === 'gym' ? [] : [{ title: 'Start', atSeconds: 0 }, { title: 'Rest', atSeconds: l.minutes * 45 }],
        durationSeconds: l.minutes * 60,
        equipment: l.equipment ?? ['none'],
      })
      .returning();
    lessons.push(row!);
  }
  return { course: course!, lessons };
}

export async function addExercise(
  db: Database,
  o: { slug: string; name: string; measure?: 'weight_reps' | 'reps' | 'time'; equipment?: Equipment[] },
): Promise<void> {
  await db.insert(exercises).values({
    slug: o.slug,
    name: o.name,
    muscles: ['Legs'],
    equipment: o.equipment ?? ['none'],
    cues: ['First cue', 'Second cue', 'Third cue'],
    measure: o.measure ?? 'reps',
  });
}

/** A step of a guided lesson for one exercise. */
export const exerciseStep = (slug: string, o: { sets?: number; reps?: number; seconds?: number } = {}): SessionStep => ({
  title: slug,
  instructions: 'Move well.',
  exerciseSlug: slug,
  sets: o.sets ?? 3,
  ...(o.seconds ? { durationSeconds: o.seconds } : { reps: o.reps ?? 10 }),
  restSeconds: 60,
});

export type ClassRow = typeof liveClasses.$inferSelect;

export async function addClass(
  db: Database,
  o: {
    craft: Craft;
    teacherId: string;
    startsAt: Date;
    durationMin?: number;
    access?: CraftAccess;
    language?: ClassLanguage;
    level?: Experience;
    title?: string;
    replayUrl?: string | null;
    cancelled?: boolean;
    seriesId?: string | null;
  },
): Promise<ClassRow> {
  const [row] = await db
    .insert(liveClasses)
    .values({
      seriesId: o.seriesId ?? null,
      craft: o.craft,
      teacherId: o.teacherId,
      title: o.title ?? 'Test class',
      startsAt: o.startsAt,
      durationMin: o.durationMin ?? 30,
      language: o.language ?? 'en',
      level: o.level ?? 'beginner',
      access: o.access ?? 'free',
      meetingUrl: `https://meet.jit.si/FitCraftTest-${randomUUID().slice(0, 8)}`,
      replayUrl: o.replayUrl ?? null,
      cancelledAt: o.cancelled ? new Date() : null,
    })
    .returning();
  return row!;
}

export async function addSeries(
  db: Database,
  o: { craft: Craft; teacherId: string; weekdays: number[]; localTime: string; timeZone: string; access?: CraftAccess; language?: ClassLanguage; title?: string },
) {
  const [row] = await db
    .insert(liveClassSeries)
    .values({
      craft: o.craft,
      teacherId: o.teacherId,
      title: o.title ?? 'Test series',
      weekdays: o.weekdays,
      localTime: o.localTime,
      timeZone: o.timeZone,
      durationMin: 30,
      language: o.language ?? 'en',
      level: 'beginner',
      access: o.access ?? 'free',
      meetingUrl: `https://meet.jit.si/FitCraftTest-${randomUUID().slice(0, 8)}`,
    })
    .returning();
  return row!;
}

/**
 * A fixed-offset zone where it is about noon right now, so tests about
 * "today" never cross a member's midnight. Etc/GMT-5 is UTC+5.
 */
export function noonZone(now = new Date()): string {
  const offset = 12 - now.getUTCHours();
  return offset === 0 ? 'Etc/GMT' : offset > 0 ? `Etc/GMT-${offset}` : `Etc/GMT+${-offset}`;
}
