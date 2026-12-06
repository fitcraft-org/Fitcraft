import { Injectable } from '@nestjs/common';
import {
  CRAFT_ACCESS_LINE,
  CRAFT_SPORT,
  EQUIPMENT,
  type CompleteLessonInput,
  type ContinuePractice,
  type CourseCard,
  type CourseDetail,
  type Craft,
  type CraftTeacher,
  type Equipment,
  type LessonCompleted,
  type LessonDetail,
  type NextWorkout,
  type PracticeMatch,
  type PracticeMatchQuery,
  type SessionDetail,
  type SessionStep,
} from '@fitcraft/shared';
import { and, asc, desc, eq, inArray, ne } from 'drizzle-orm';
import { AppError, notFound } from '../../common/errors';
import { mediaUrl } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { courseLessons, courseProgress, courses, craftState, lessonPositions, lessonRuns, sessions } from '../../db/schema';
import { ActivitiesService } from '../activities/activities.service';
import { SessionsService } from '../sessions/sessions.service';
import { CraftContext, premiumRequired, teacherFrom, type CraftViewer } from './context';
import { ExercisesService, toExercise } from './exercises.service';
import {
  completeLesson,
  isLocked,
  isUuid,
  kitNeeded,
  lessonAfter,
  lessonStates,
  matchPractice,
  nextExerciseSlug,
  planContinue,
  planNextWorkout,
  resumeAt,
  safeLocalDate,
  typicalMinutes,
  type PracticeCandidate,
} from './rules';

export type CourseRow = typeof courses.$inferSelect;
export type LessonDbRow = typeof courseLessons.$inferSelect;
type ProgressRow = typeof courseProgress.$inferSelect;

/** Published courses in order, their lessons, the viewer's progress, teachers and cards: loaded once per request. */
export interface Catalog {
  courses: CourseRow[];
  lessons: Map<string, LessonDbRow[]>;
  progress: Map<string, ProgressRow>;
  teachers: Map<string | null, CraftTeacher>;
  cards: Map<string, CourseCard>;
}

/** Everything the lessons of a course need, in the order of `EQUIPMENT` (`none` when nothing). */
function equipmentOf(lessons: readonly LessonDbRow[]): Equipment[] {
  const needed = new Set<Equipment>(lessons.flatMap((l) => kitNeeded(l.equipment)));
  const out = EQUIPMENT.filter((e) => needed.has(e));
  return out.length ? out : ['none'];
}

/**
 * YogaCraft and GymCraft courses: course cards and pages, lessons, the saved
 * video position, completing a lesson (an activity, progress) and the two
 * home cards (Continue your practice, Your next workout), plus "Adjust today's
 * practice". Each craft keeps its own current course; adjusted practices never
 * move progress.
 */
@Injectable()
export class CoursesService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly ctx: CraftContext,
    private readonly activities: ActivitiesService,
    private readonly sessions: SessionsService,
    private readonly exercises: ExercisesService,
  ) {}

  // ---------------------------------------------------------------- courses

  /** Published courses (of a craft, or both), in position order. */
  async list(userId: string, craft?: Craft): Promise<CourseCard[]> {
    const v = await this.ctx.viewer(userId);
    const cat = await this.catalog(v, craft);
    return cat.courses.map((c) => cat.cards.get(c.id)!);
  }

  async detail(userId: string, slugOrId: string): Promise<CourseDetail> {
    const v = await this.ctx.viewer(userId);
    return this.detailFor(v, await this.publishedCourse(slugOrId));
  }

  /** Makes it the craft's current course and starts its progress (kept when it already exists). 403 `premium_required`. */
  async start(userId: string, slugOrId: string): Promise<CourseDetail> {
    const v = await this.ctx.viewer(userId);
    const course = await this.publishedCourse(slugOrId);
    if (isLocked(course.access, v.premium)) throw premiumRequired();
    await this.db.transaction(async (tx) => {
      await tx.insert(courseProgress).values({ userId: v.id, courseId: course.id }).onConflictDoNothing();
      await tx
        .insert(craftState)
        .values({ userId: v.id, craft: course.craft, currentCourseId: course.id })
        .onConflictDoUpdate({ target: [craftState.userId, craftState.craft], set: { currentCourseId: course.id, updatedAt: new Date() } });
    });
    return this.detailFor(v, course);
  }

  /** Published courses (of a craft, or both) in order, with what the cards need. */
  async catalog(v: CraftViewer, craft?: Craft): Promise<Catalog> {
    const rows = await this.db
      .select()
      .from(courses)
      .where(and(eq(courses.state, 'published'), craft ? eq(courses.craft, craft) : undefined))
      .orderBy(asc(courses.craft), asc(courses.position), asc(courses.title), asc(courses.id));
    return this.catalogOf(v, rows);
  }

  private async catalogOf(v: CraftViewer, rows: CourseRow[]): Promise<Catalog> {
    const ids = rows.map((r) => r.id);
    const [lessonRows, progressRows, teachers] = await Promise.all([
      ids.length ? this.db.select().from(courseLessons).where(inArray(courseLessons.courseId, ids)).orderBy(asc(courseLessons.position)) : [],
      ids.length
        ? this.db
            .select()
            .from(courseProgress)
            .where(and(eq(courseProgress.userId, v.id), inArray(courseProgress.courseId, ids)))
        : [],
      this.ctx.teachers(
        v.id,
        rows.map((r) => r.teacherId),
      ),
    ]);
    const lessons = new Map<string, LessonDbRow[]>(ids.map((id) => [id, []]));
    for (const l of lessonRows) lessons.get(l.courseId)?.push(l);
    const progress = new Map(progressRows.map((p) => [p.courseId, p]));
    const cards = new Map(rows.map((c) => [c.id, this.card(v, c, lessons.get(c.id) ?? [], progress.get(c.id) ?? null, teacherFrom(teachers, c.teacherId))]));
    return { courses: rows, lessons, progress, teachers, cards };
  }

  private card(v: CraftViewer, c: CourseRow, lessons: readonly LessonDbRow[], p: ProgressRow | null, teacher: CraftTeacher): CourseCard {
    return {
      id: c.id,
      slug: c.slug,
      craft: c.craft,
      title: c.title,
      outcome: c.outcome,
      level: c.level,
      access: c.access,
      language: c.language,
      lessons: lessons.length,
      lessonMinutes: typicalMinutes(lessons.map((l) => l.durationSeconds)),
      teacher,
      coverUrl: mediaUrl(c.coverUrl),
      locked: isLocked(c.access, v.premium),
      progress: p ? { done: Math.min(p.doneCount, lessons.length), total: lessons.length, current: p.currentPosition, finished: p.finishedAt != null } : null,
      sample: c.isDemo,
    };
  }

  private async detailFor(v: CraftViewer, course: CourseRow): Promise<CourseDetail> {
    const cat = await this.catalogOf(v, [course]);
    const lessons = cat.lessons.get(course.id) ?? [];
    const progress = cat.progress.get(course.id) ?? null;
    const done = await this.doneLessonIds(
      v.id,
      lessons.map((l) => l.id),
    );
    const locked = isLocked(course.access, v.premium);
    const states = lessonStates(lessons, { done, current: progress?.currentPosition ?? null, locked });
    const next = locked ? null : (lessons.find((l) => l.position === progress?.currentPosition) ?? lessons[0] ?? null);
    return {
      ...cat.cards.get(course.id)!,
      summary: course.summary,
      goal: course.goal,
      equipment: course.equipment.length ? course.equipment : equipmentOf(lessons),
      lessonList: lessons.map((l, i) => ({
        id: l.id,
        position: l.position,
        title: l.title,
        kind: l.kind,
        durationSeconds: l.durationSeconds,
        posterUrl: mediaUrl(l.posterUrl),
        state: states[i]!,
      })),
      challengeHint: course.challengeHint ?? null,
      nextLessonId: next?.id ?? null,
      accessLine: CRAFT_ACCESS_LINE[course.access],
    };
  }

  // ---------------------------------------------------------------- lessons

  /** A lesson of a published course. Locked (premium, Premium off): no video, no steps, `locked: true`. */
  async lesson(userId: string, id: string): Promise<LessonDetail> {
    const v = await this.ctx.viewer(userId);
    const { lesson, course } = await this.publishedLesson(id);
    const locked = isLocked(course.access, v.premium);
    const [siblings, teachers, saved, done, session] = await Promise.all([
      this.lessonsOf(course.id),
      this.ctx.teachers(v.id, [course.teacherId]),
      this.savedPosition(v.id, lesson.id),
      this.doneLessonIds(v.id, [lesson.id]),
      lesson.kind === 'guided' && lesson.sessionId && !locked ? this.sessionDetail(lesson.sessionId) : Promise.resolve(null),
    ]);
    const next = lessonAfter(siblings, lesson.position);
    return {
      id: lesson.id,
      course: { id: course.id, slug: course.slug, title: course.title, craft: course.craft, access: course.access, teacher: teacherFrom(teachers, course.teacherId) },
      position: lesson.position,
      total: siblings.length,
      title: lesson.title,
      kind: lesson.kind,
      summary: lesson.summary,
      durationSeconds: lesson.durationSeconds,
      posterUrl: mediaUrl(lesson.posterUrl),
      videoUrl: locked || lesson.kind !== 'video' ? null : mediaUrl(lesson.videoUrl),
      chapters: lesson.chapters ?? [],
      session,
      resumeAtSeconds: locked ? 0 : resumeAt(saved, lesson.durationSeconds),
      done: done.has(lesson.id),
      locked,
      nextLesson: next ? { id: next.id, title: next.title } : null,
    };
  }

  /** Saves where the video is, for this member and lesson. 403 `premium_required` while locked. */
  async savePosition(userId: string, id: string, seconds: number): Promise<void> {
    const v = await this.ctx.viewer(userId);
    const { lesson, course } = await this.publishedLesson(id);
    if (isLocked(course.access, v.premium)) throw premiumRequired();
    await this.db
      .insert(lessonPositions)
      .values({ userId: v.id, lessonId: lesson.id, seconds })
      .onConflictDoUpdate({ target: [lessonPositions.userId, lessonPositions.lessonId], set: { seconds, updatedAt: new Date() } });
  }

  /**
   * Completes a lesson: one activity per key (sport from the craft, source
   * `session`, `only_me` unless chosen, the sets in `exercise_sets`). A retry
   * with the same key returns the same result and changes nothing. An adjusted
   * practice is saved but moves no progress and no saved position; otherwise
   * the lesson is done (once), the course moves on and becomes the craft's
   * current course. 403 `premium_required` while locked.
   */
  async complete(userId: string, id: string, input: CompleteLessonInput): Promise<{ result: LessonCompleted; created: boolean }> {
    const v = await this.ctx.viewer(userId);
    const { lesson, course } = await this.publishedLesson(id);
    if (isLocked(course.access, v.premium)) throw premiumRequired();
    const { activity, created } = await this.activities.create(
      v.id,
      {
        idempotencyKey: input.idempotencyKey,
        sport: CRAFT_SPORT[course.craft],
        source: 'session',
        title: lesson.title,
        startedAt: input.startedAt,
        timeZone: input.timeZone,
        elapsedSeconds: input.elapsedSeconds,
        perceivedEffort: input.perceivedEffort,
        visibility: input.visibility,
        hideMap: true,
        sessionId: lesson.kind === 'guided' ? (lesson.sessionId ?? undefined) : undefined,
      },
      { sets: input.sets },
    );
    const siblings = await this.lessonsOf(course.id);
    const completedAt = new Date(Math.min(Date.now(), new Date(input.startedAt).getTime() + input.elapsedSeconds * 1000));

    const recorded = await this.db.transaction(async (tx) => {
      const [run] = await tx
        .insert(lessonRuns)
        .values({ userId: v.id, lessonId: lesson.id, activityId: activity.id, adjusted: input.adjusted, completedAt })
        .onConflictDoNothing()
        .returning({ id: lessonRuns.id });
      if (!run) return null; // a retry: this activity's lesson was already recorded
      if (input.adjusted) return { finishedNow: false };

      const positionOf = new Map(siblings.map((l) => [l.id, l.position]));
      const before = await tx
        .selectDistinct({ lessonId: lessonRuns.lessonId })
        .from(lessonRuns)
        .where(
          and(
            eq(lessonRuns.userId, v.id),
            eq(lessonRuns.adjusted, false),
            inArray(
              lessonRuns.lessonId,
              siblings.map((l) => l.id),
            ),
            ne(lessonRuns.id, run.id),
          ),
        );
      const [p] = await tx
        .select()
        .from(courseProgress)
        .where(and(eq(courseProgress.userId, v.id), eq(courseProgress.courseId, course.id)));
      const out = completeLesson({
        positions: siblings.map((l) => l.position),
        done: new Set(before.map((r) => positionOf.get(r.lessonId)).filter((x): x is number => x != null)),
        current: p?.currentPosition ?? 1,
        finished: p?.finishedAt != null,
        completed: lesson.position,
        adjusted: false,
      });
      const set = { currentPosition: out.current, doneCount: out.done, finishedAt: out.finished ? (p?.finishedAt ?? completedAt) : null, updatedAt: new Date() };
      await tx
        .insert(courseProgress)
        .values({ userId: v.id, courseId: course.id, ...set })
        .onConflictDoUpdate({ target: [courseProgress.userId, courseProgress.courseId], set });
      if (out.resetPosition) await tx.delete(lessonPositions).where(and(eq(lessonPositions.userId, v.id), eq(lessonPositions.lessonId, lesson.id)));
      await tx
        .insert(craftState)
        .values({ userId: v.id, craft: course.craft, currentCourseId: course.id })
        .onConflictDoUpdate({ target: [craftState.userId, craftState.craft], set: { currentCourseId: course.id, updatedAt: new Date() } });
      return { finishedNow: out.finishedNow };
    });

    if (!recorded) return { result: await this.replayed(v, activity.id), created: false };
    return { result: await this.completedView(v, course, lesson, siblings, activity.id, input.adjusted, recorded.finishedNow), created };
  }

  /** The same answer for a retried completion, from the lesson run already recorded for the activity. */
  private async replayed(v: CraftViewer, activityId: string): Promise<LessonCompleted> {
    const [row] = await this.db
      .select({ run: lessonRuns, lesson: courseLessons, course: courses })
      .from(lessonRuns)
      .innerJoin(courseLessons, eq(courseLessons.id, lessonRuns.lessonId))
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .where(and(eq(lessonRuns.activityId, activityId), eq(lessonRuns.userId, v.id)));
    if (!row) throw notFound('Lesson');
    const [p] = await this.db
      .select({ finishedAt: courseProgress.finishedAt })
      .from(courseProgress)
      .where(and(eq(courseProgress.userId, v.id), eq(courseProgress.courseId, row.course.id)));
    const finishedNow = !row.run.adjusted && p?.finishedAt != null && p.finishedAt.getTime() === row.run.completedAt.getTime();
    return this.completedView(v, row.course, row.lesson, await this.lessonsOf(row.course.id), activityId, row.run.adjusted, finishedNow);
  }

  /** After a completion: the course card, and the lesson to do next (adjusted: the lesson after this one). */
  private async completedView(
    v: CraftViewer,
    course: CourseRow,
    lesson: LessonDbRow,
    siblings: readonly LessonDbRow[],
    activityId: string,
    adjusted: boolean,
    finishedNow: boolean,
  ): Promise<LessonCompleted> {
    const cat = await this.catalogOf(v, [course]);
    const p = cat.progress.get(course.id);
    const next = adjusted ? lessonAfter(siblings, lesson.position) : !p || p.finishedAt ? null : (siblings.find((l) => l.position === p.currentPosition) ?? null);
    return { activityId, course: cat.cards.get(course.id)!, nextLesson: next ? { id: next.id, title: next.title } : null, finishedCourse: finishedNow };
  }

  // ---------------------------------------------------------------- home cards

  /** Continue your practice (YogaCraft): start, resume or finished (see `planContinue`). */
  async continueFor(v: CraftViewer, craft: Craft, cat: Catalog): Promise<ContinuePractice | null> {
    const current = await this.currentCourse(v, craft, cat);
    const last = current ? await this.lastRun(v.id, cat.lessons.get(current.id) ?? []) : null;
    const firstFree = cat.courses.find((c) => c.craft === craft && c.access === 'free');
    const plan = planContinue({
      current: current ? this.facts(cat, current) : null,
      firstFree: firstFree ? { courseId: firstFree.id, lessons: cat.lessons.get(firstFree.id) ?? [] } : null,
      lastRun: last ? { lessonId: last.lessonId, localDate: safeLocalDate(last.completedAt, v.timeZone) } : null,
      today: v.today,
    });
    if (!plan) return null;
    const lessons = cat.lessons.get(plan.courseId) ?? [];
    const lesson = lessons.find((l) => l.id === plan.lessonId);
    if (!lesson) return null;
    const next = plan.nextLessonId ? lessons.find((l) => l.id === plan.nextLessonId) : undefined;
    const card = cat.cards.get(plan.courseId)!;
    const saved = card.locked ? null : await this.savedPosition(v.id, lesson.id);
    return {
      kind: plan.kind,
      course: card,
      lesson: {
        id: lesson.id,
        title: lesson.title,
        position: lesson.position,
        total: lessons.length,
        durationSeconds: lesson.durationSeconds,
        posterUrl: mediaUrl(lesson.posterUrl),
        resumeAtSeconds: resumeAt(saved, lesson.durationSeconds),
      },
      nextLesson: next ? { id: next.id, title: next.title } : null,
    };
  }

  /** Your next workout (GymCraft): the lesson, its next exercise (the first without a set logged today) and your last set of it. */
  async nextWorkoutFor(v: CraftViewer, cat: Catalog): Promise<NextWorkout | null> {
    const current = await this.currentCourse(v, 'gym', cat);
    const firstFree = cat.courses.find((c) => c.craft === 'gym' && c.access === 'free');
    const plan = planNextWorkout({
      current: current ? this.facts(cat, current) : null,
      firstFree: firstFree ? { courseId: firstFree.id, lessons: cat.lessons.get(firstFree.id) ?? [] } : null,
    });
    if (!plan) return null;
    const lessons = cat.lessons.get(plan.courseId) ?? [];
    const lesson = lessons.find((l) => l.id === plan.lessonId);
    if (!lesson) return null;
    const steps = await this.stepsOf(lesson.sessionId);
    const known = await this.exercises.bySlugs(steps.map((s) => s.exerciseSlug).filter((s): s is string => !!s));
    const bySlug = new Map(known.map((e) => [e.slug, e]));
    const logged = await this.exercises.loggedOn(v.id, v.today, known);
    const slug = nextExerciseSlug(
      steps.filter((s) => s.exerciseSlug && bySlug.has(s.exerciseSlug)),
      logged,
    );
    const ex = slug ? bySlug.get(slug) : undefined;
    if (!ex) return null;
    return {
      kind: plan.kind,
      course: cat.cards.get(plan.courseId)!,
      lesson: { id: lesson.id, title: lesson.title, position: lesson.position, total: lessons.length, durationSeconds: lesson.durationSeconds },
      exercise: toExercise(ex),
      lastSet: await this.exercises.lastSetOf(v.id, ex),
    };
  }

  // ---------------------------------------------------------------- adjust today's practice

  /** FitCraft Intelligence, as plain rules (see `matchPractice`). Reads only; never changes progress. */
  async match(userId: string, craft: Craft, q: PracticeMatchQuery): Promise<PracticeMatch | null> {
    const v = await this.ctx.viewer(userId);
    const cat = await this.catalog(v, craft);
    const candidates: PracticeCandidate[] = cat.courses.flatMap((c, i) =>
      (cat.lessons.get(c.id) ?? []).map((l) => ({
        lessonId: l.id,
        durationSeconds: l.durationSeconds,
        equipment: l.equipment,
        language: c.language,
        level: c.level,
        access: c.access,
        order: i * 1000 + l.position,
      })),
    );
    const m = matchPractice(candidates, q, v.premium);
    if (!m) return null;
    const course = cat.courses.find((c) => (cat.lessons.get(c.id) ?? []).some((l) => l.id === m.lessonId))!;
    const lesson = cat.lessons.get(course.id)!.find((l) => l.id === m.lessonId)!;
    return {
      lessonId: lesson.id,
      title: lesson.title,
      courseTitle: course.title,
      teacher: teacherFrom(cat.teachers, course.teacherId),
      minutes: Math.max(1, Math.round(lesson.durationSeconds / 60)),
      language: course.language,
      equipment: lesson.equipment.length ? lesson.equipment : ['none'],
      posterUrl: mediaUrl(lesson.posterUrl),
      why: m.why,
      access: course.access,
      locked: isLocked(course.access, v.premium),
    };
  }

  // ---------------------------------------------------------------- reads

  private facts(cat: Catalog, course: CourseRow) {
    const p = cat.progress.get(course.id);
    return { courseId: course.id, lessons: cat.lessons.get(course.id) ?? [], progress: p ? { current: p.currentPosition, finished: p.finishedAt != null } : null };
  }

  /** The craft's current course, while it is still published. */
  private async currentCourse(v: CraftViewer, craft: Craft, cat: Catalog): Promise<CourseRow | null> {
    const [s] = await this.db
      .select({ id: craftState.currentCourseId })
      .from(craftState)
      .where(and(eq(craftState.userId, v.id), eq(craftState.craft, craft)));
    return s?.id ? (cat.courses.find((c) => c.id === s.id) ?? null) : null;
  }

  /** The member's latest completion (not adjusted) among these lessons. */
  private async lastRun(userId: string, lessons: readonly LessonDbRow[]): Promise<{ lessonId: string; completedAt: Date } | null> {
    if (!lessons.length) return null;
    const [run] = await this.db
      .select({ lessonId: lessonRuns.lessonId, completedAt: lessonRuns.completedAt })
      .from(lessonRuns)
      .where(
        and(
          eq(lessonRuns.userId, userId),
          eq(lessonRuns.adjusted, false),
          inArray(
            lessonRuns.lessonId,
            lessons.map((l) => l.id),
          ),
        ),
      )
      .orderBy(desc(lessonRuns.completedAt), desc(lessonRuns.id))
      .limit(1);
    return run ?? null;
  }

  /** Lessons the member has completed (not adjusted), by id. */
  private async doneLessonIds(userId: string, lessonIds: readonly string[]): Promise<Set<string>> {
    if (!lessonIds.length) return new Set();
    const rows = await this.db
      .selectDistinct({ lessonId: lessonRuns.lessonId })
      .from(lessonRuns)
      .where(and(eq(lessonRuns.userId, userId), eq(lessonRuns.adjusted, false), inArray(lessonRuns.lessonId, [...lessonIds])));
    return new Set(rows.map((r) => r.lessonId));
  }

  private async savedPosition(userId: string, lessonId: string): Promise<number | null> {
    const [row] = await this.db
      .select({ seconds: lessonPositions.seconds })
      .from(lessonPositions)
      .where(and(eq(lessonPositions.userId, userId), eq(lessonPositions.lessonId, lessonId)));
    return row?.seconds ?? null;
  }

  private lessonsOf(courseId: string): Promise<LessonDbRow[]> {
    return this.db.select().from(courseLessons).where(eq(courseLessons.courseId, courseId)).orderBy(asc(courseLessons.position));
  }

  private async stepsOf(sessionId: string | null): Promise<SessionStep[]> {
    if (!sessionId) return [];
    const [s] = await this.db.select({ steps: sessions.steps }).from(sessions).where(eq(sessions.id, sessionId));
    return (s?.steps ?? []) as SessionStep[];
  }

  /** A guided lesson's session (published), or null. */
  private async sessionDetail(id: string): Promise<SessionDetail | null> {
    try {
      return await this.sessions.get(id);
    } catch (err) {
      if (err instanceof AppError && err.code === 'not_found') return null;
      throw err;
    }
  }

  /** A published course by slug (or id); 404 otherwise. */
  private async publishedCourse(slugOrId: string): Promise<CourseRow> {
    const [c] = await this.db
      .select()
      .from(courses)
      .where(and(eq(courses.state, 'published'), isUuid(slugOrId) ? eq(courses.id, slugOrId) : eq(courses.slug, slugOrId)));
    if (!c) throw notFound('Course');
    return c;
  }

  /** A lesson of a published course; 404 otherwise. */
  private async publishedLesson(id: string): Promise<{ lesson: LessonDbRow; course: CourseRow }> {
    if (!isUuid(id)) throw notFound('Lesson');
    const [row] = await this.db
      .select({ lesson: courseLessons, course: courses })
      .from(courseLessons)
      .innerJoin(courses, eq(courses.id, courseLessons.courseId))
      .where(and(eq(courseLessons.id, id), eq(courses.state, 'published')));
    if (!row) throw notFound('Lesson');
    return row;
  }
}
