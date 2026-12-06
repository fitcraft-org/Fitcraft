import {
  addDays,
  localDateOf,
  type Activity,
  type CourseCard,
  type CourseDetail,
  type CraftHome,
  type Exercise,
  type LastSet,
  type LessonCompleted,
  type LessonDetail,
  type PracticeMatch,
  type SavedRoutine,
} from '@fitcraft/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activities, courseProgress, exerciseSets, lessonEvents, lessonPositions, lessonRuns } from '../../db/schema';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { member, type Member } from '../../test-utils/clubs';
import { addCourse, addExercise, addTeacher, exerciseStep, noonZone, type CourseRow, type LessonRow } from '../../test-utils/crafts';

/**
 * YogaCraft and GymCraft over HTTP on the whole app with an in-memory PGlite
 * database: the tab homes, courses and lessons, saved positions, completing
 * lessons (activities, sets, progress), Adjust today's practice, exercises
 * and saved routines. Each test signs in fresh members.
 */

const TZ = 'Asia/Kolkata';
let t: TestApp;
let yogaTeacher: string;
let gymTeacher: string;
type Fixture = { course: CourseRow; lessons: LessonRow[] };
let yogaBasics: Fixture; // free, English: 15 min (none), 20 min (mat), 25 min (mat, blocks)
let yogaDeeper: Fixture; // premium, Hindi: 15 and 20 min (mat)
let gymBasics: Fixture; // free: goblet squat, push-up, plank (dumbbells); then lat pulldown, plank (machines)
let gymPremium: Fixture; // premium: push-ups (no equipment)

beforeAll(async () => {
  t = await createTestApp();
  yogaTeacher = await addTeacher(t.db, { name: 'Test Yoga Teacher', discipline: 'yoga_instructor', languages: ['kn', 'en', 'hi'] });
  gymTeacher = await addTeacher(t.db, { name: 'Test Coach', discipline: 'strength_coach', languages: ['English', 'Hindi'] });
  await addExercise(t.db, { slug: 'goblet-squat', name: 'Goblet squat', measure: 'weight_reps', equipment: ['dumbbells'] });
  await addExercise(t.db, { slug: 'push-up', name: 'Push-up', measure: 'reps' });
  await addExercise(t.db, { slug: 'plank', name: 'Plank', measure: 'time' });
  await addExercise(t.db, { slug: 'lat-pulldown', name: 'Lat pulldown', measure: 'weight_reps', equipment: ['machines'] });

  yogaBasics = await addCourse(t.db, {
    craft: 'yoga',
    teacherId: yogaTeacher,
    position: 1,
    title: 'Yoga Basics',
    lessons: [
      { minutes: 15, equipment: ['none'], title: 'Breathe' },
      { minutes: 20, equipment: ['mat'], title: 'Stand' },
      { minutes: 25, equipment: ['mat', 'blocks'], title: 'Flow' },
    ],
  });
  yogaDeeper = await addCourse(t.db, {
    craft: 'yoga',
    teacherId: yogaTeacher,
    position: 2,
    title: 'Yoga Deeper',
    access: 'premium',
    level: 'intermediate',
    language: 'hi',
    lessons: [
      { minutes: 15, equipment: ['mat'], title: 'Deeper one' },
      { minutes: 20, equipment: ['mat'], title: 'Deeper two' },
    ],
  });
  // Never listed: a draft.
  await addCourse(t.db, { craft: 'yoga', teacherId: yogaTeacher, position: 0, state: 'draft', lessons: [{ minutes: 10 }] });
  gymBasics = await addCourse(t.db, {
    craft: 'gym',
    teacherId: gymTeacher,
    position: 1,
    title: 'Gym Basics',
    lessons: [
      {
        minutes: 20,
        equipment: ['dumbbells'],
        title: 'Squat and push',
        steps: [{ title: 'Warm-up', instructions: 'Move easy.', durationSeconds: 300 }, exerciseStep('goblet-squat'), exerciseStep('push-up', { reps: 8 }), exerciseStep('plank', { seconds: 30 })],
      },
      { minutes: 25, equipment: ['machines'], title: 'Pull', steps: [exerciseStep('lat-pulldown'), exerciseStep('plank', { seconds: 40 })] },
    ],
  });
  gymPremium = await addCourse(t.db, {
    craft: 'gym',
    teacherId: gymTeacher,
    position: 2,
    title: 'Gym Premium',
    access: 'premium',
    challengeHint: { title: 'First pull-up', goalLabel: '1 strict pull-up' },
    lessons: [{ minutes: 15, equipment: ['none'], title: 'Push-ups', steps: [exerciseStep('push-up')] }],
  });
}, 90_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}
const code = (res: { status: number; body: unknown }) => (res.body as { error?: { code: string } } | null)?.error?.code ?? `status ${res.status}`;

const completion = (over: Record<string, unknown> = {}) => ({
  idempotencyKey: `lesson-${randomUUID()}`,
  startedAt: new Date(Date.now() - 25 * 60_000).toISOString(),
  timeZone: TZ,
  elapsedSeconds: 20 * 60,
  ...over,
});

const home = async (m: Member, craft: 'yoga' | 'gym') => ok(await m.call<CraftHome>('GET', `/crafts/${craft}/home`));

/** A manual workout with sets, started an hour ago, `daysAgo` days back. */
async function logSets(
  m: Member,
  sets: { exercise: string; setNo: number; reps?: number; weightKg?: number }[],
  o: { daysAgo?: number; visibility?: string; timeZone?: string } = {},
) {
  const startedAt = new Date(Date.now() - (o.daysAgo ?? 0) * 86_400_000 - 60 * 60_000).toISOString();
  return ok(
    await m.call<Activity>('POST', '/activities', {
      idempotencyKey: `sets-${randomUUID()}`,
      sport: 'gym',
      source: 'manual',
      startedAt,
      timeZone: o.timeZone ?? TZ,
      elapsedSeconds: 1800,
      visibility: o.visibility ?? 'followers',
      sets,
    }),
    201,
  );
}

// ---------------------------------------------------------------- sign-in

describe('sign-in', () => {
  it('every Activity page route needs sign-in', async () => {
    const lessonId = yogaBasics.lessons[0]!.id;
    const routes: [string, string][] = [
      ['GET', '/crafts/yoga/home'],
      ['GET', '/crafts/gym/schedule'],
      ['GET', '/crafts/yoga/match?minutes=15&place=home'],
      ['GET', '/courses'],
      ['GET', `/courses/${yogaBasics.course.slug}`],
      ['POST', `/courses/${yogaBasics.course.slug}/start`],
      ['GET', `/lessons/${lessonId}`],
      ['PUT', `/lessons/${lessonId}/position`],
      ['POST', `/lessons/${lessonId}/complete`],
      ['GET', `/classes/${randomUUID()}`],
      ['POST', `/classes/${randomUUID()}/remind`],
      ['POST', `/class-series/${randomUUID()}/remind`],
      ['GET', '/exercises/push-up'],
      ['GET', '/exercises/push-up/last-set'],
      ['POST', '/exercises/push-up/watched'],
      ['GET', '/routines'],
      ['POST', `/routines/${randomUUID()}/save`],
      ['GET', '/activities/totals'],
    ];
    for (const [method, url] of routes) {
      const res = await t.app.inject({ method: method as 'GET', url: `/v1${url}` });
      expect(res.statusCode, `${method} ${url}`).toBe(401);
    }
  });
});

// ---------------------------------------------------------------- homes and courses

describe('tab homes', () => {
  it('YogaCraft: start the first free course; courses in order; teachers as you see them', async () => {
    const m = await member(t);
    const h = await home(m, 'yoga');
    expect(h).toMatchObject({ craft: 'yoga', premium: false, nextWorkout: null, laterToday: 0, live: null });
    expect(h.courses.map((c) => c.title)).toEqual(['Yoga Basics', 'Yoga Deeper']);
    expect(h.courses[1]).toMatchObject({ access: 'premium', locked: true, language: 'hi', level: 'intermediate', lessons: 2, lessonMinutes: 18, progress: null });
    expect(h.courses[0]!.teacher).toMatchObject({ title: 'Yoga teacher', languages: ['kn', 'en', 'hi'], following: false, user: { id: yogaTeacher } });
    expect(h.continue).toMatchObject({
      kind: 'start',
      course: { id: yogaBasics.course.id, progress: null },
      lesson: { id: yogaBasics.lessons[0]!.id, position: 1, total: 3, durationSeconds: 900, resumeAtSeconds: 0 },
      nextLesson: { id: yogaBasics.lessons[1]!.id, title: 'Stand' },
    });

    // Following the teacher shows on their cards.
    ok(await m.call('POST', `/users/${yogaTeacher}/follow`));
    expect((await home(m, 'yoga')).courses[0]!.teacher.following).toBe(true);
  });

  it('GymCraft: start Gym Basics at lesson 1 with its first exercise; Premium shows as the demo switch', async () => {
    const m = await member(t, { premium: true });
    const h = await home(m, 'gym');
    expect(h).toMatchObject({ craft: 'gym', premium: true, continue: null });
    expect(h.courses.map((c) => [c.title, c.locked])).toEqual([
      ['Gym Basics', false],
      ['Gym Premium', false],
    ]);
    expect(h.courses[0]!.teacher).toMatchObject({ title: 'Strength coach', languages: ['en', 'hi'] });
    expect(h.nextWorkout).toMatchObject({
      kind: 'start',
      course: { id: gymBasics.course.id },
      lesson: { id: gymBasics.lessons[0]!.id, position: 1, total: 2, durationSeconds: 1200 },
      exercise: { slug: 'goblet-squat', name: 'Goblet squat', measure: 'weight_reps', cues: ['First cue', 'Second cue', 'Third cue'] },
      lastSet: null,
    });
  });

  it('400 for anything but yoga or gym', async () => {
    const m = await member(t);
    expect(code(await m.call('GET', '/crafts/dance/home'))).toBe('invalid_craft');
    expect(code(await m.call('GET', '/crafts/dance/schedule'))).toBe('invalid_craft');
    expect(code(await m.call('GET', '/courses?craft=dance'))).toBe('validation_failed');
  });
});

describe('courses', () => {
  it('lists published courses by craft in position order, never drafts', async () => {
    const m = await member(t);
    expect(ok(await m.call<CourseCard[]>('GET', '/courses?craft=yoga')).map((c) => c.slug)).toEqual([yogaBasics.course.slug, yogaDeeper.course.slug]);
    expect(ok(await m.call<CourseCard[]>('GET', '/courses')).map((c) => c.title)).toEqual(['Gym Basics', 'Gym Premium', 'Yoga Basics', 'Yoga Deeper']);
  });

  it('the course page: lessons with their states, equipment, what Free includes; by slug or id', async () => {
    const m = await member(t);
    const d = ok(await m.call<CourseDetail>('GET', `/courses/${yogaBasics.course.slug}`));
    expect(d).toMatchObject({
      id: yogaBasics.course.id,
      access: 'free',
      locked: false,
      accessLine: 'Foundations and selected live classes',
      equipment: ['mat', 'blocks'],
      challengeHint: null,
      nextLessonId: yogaBasics.lessons[0]!.id,
      coverUrl: expect.stringMatching(/^https:\/\//),
    });
    expect(d.lessonList.map((l) => [l.position, l.kind, l.state])).toEqual([
      [1, 'video', 'current'],
      [2, 'video', 'next'],
      [3, 'video', 'next'],
    ]);
    expect(ok(await m.call<CourseDetail>('GET', `/courses/${yogaBasics.course.id}`)).slug).toBe(yogaBasics.course.slug);

    const premium = ok(await m.call<CourseDetail>('GET', `/courses/${gymPremium.course.slug}`));
    expect(premium).toMatchObject({ locked: true, nextLessonId: null, accessLine: 'Deeper courses, extra class times and selected teacher feedback', challengeHint: { title: 'First pull-up', goalLabel: '1 strict pull-up' } });
    expect(premium.lessonList.every((l) => l.state === 'locked')).toBe(true);
    expect((await m.call('GET', '/courses/no-such-course')).status).toBe(404);
  });

  it('starting a course sets it as the craft’s current course; premium courses need Premium (403)', async () => {
    const m = await member(t);
    expect(code(await m.call('POST', `/courses/${yogaDeeper.course.slug}/start`))).toBe('premium_required');
    const started = ok(await m.call<CourseDetail>('POST', `/courses/${yogaBasics.course.slug}/start`));
    expect(started.progress).toEqual({ done: 0, total: 3, current: 1, finished: false });
    expect((await home(m, 'yoga')).continue).toMatchObject({ kind: 'resume', course: { id: yogaBasics.course.id }, lesson: { id: yogaBasics.lessons[0]!.id } });
    // Starting again keeps the progress.
    expect(ok(await m.call<CourseDetail>('POST', `/courses/${yogaBasics.course.slug}/start`)).progress).toEqual({ done: 0, total: 3, current: 1, finished: false });

    ok(await m.call('PUT', '/me/premium', { active: true }));
    ok(await m.call<CourseDetail>('POST', `/courses/${yogaDeeper.course.slug}/start`));
    expect((await home(m, 'yoga')).continue).toMatchObject({ kind: 'resume', course: { id: yogaDeeper.course.id }, lesson: { id: yogaDeeper.lessons[0]!.id } });
    // Each craft keeps its own current course: GymCraft is untouched.
    expect((await home(m, 'gym')).nextWorkout).toMatchObject({ kind: 'start' });
  });
});

// ---------------------------------------------------------------- lessons

describe('lessons', () => {
  it('a locked lesson has no video, no steps and no saved position', async () => {
    const m = await member(t);
    const locked = ok(await m.call<LessonDetail>('GET', `/lessons/${yogaDeeper.lessons[0]!.id}`));
    expect(locked).toMatchObject({ locked: true, videoUrl: null, session: null, resumeAtSeconds: 0, course: { access: 'premium' } });
    expect(code(await m.call('PUT', `/lessons/${yogaDeeper.lessons[0]!.id}/position`, { positionSeconds: 30 }))).toBe('premium_required');
    expect(ok(await m.call<LessonDetail>('GET', `/lessons/${gymPremium.lessons[0]!.id}`))).toMatchObject({ locked: true, session: null });

    const premium = await member(t, { premium: true });
    expect(ok(await premium.call<LessonDetail>('GET', `/lessons/${yogaDeeper.lessons[0]!.id}`))).toMatchObject({ locked: false, videoUrl: expect.stringMatching(/^https:\/\//) });
  });

  it('video lessons carry the video and chapters; guided lessons their steps with exercise slugs', async () => {
    const m = await member(t);
    const video = ok(await m.call<LessonDetail>('GET', `/lessons/${yogaBasics.lessons[1]!.id}`));
    expect(video).toMatchObject({
      kind: 'video',
      position: 2,
      total: 3,
      done: false,
      locked: false,
      videoUrl: expect.stringMatching(/^https:\/\//),
      session: null,
      nextLesson: { id: yogaBasics.lessons[2]!.id, title: 'Flow' },
      course: { id: yogaBasics.course.id, craft: 'yoga', teacher: { title: 'Yoga teacher' } },
    });
    expect(video.chapters).toEqual([
      { title: 'Start', atSeconds: 0 },
      { title: 'Rest', atSeconds: 900 },
    ]);
    const guided = ok(await m.call<LessonDetail>('GET', `/lessons/${gymBasics.lessons[0]!.id}`));
    expect(guided).toMatchObject({ kind: 'guided', videoUrl: null, session: { id: gymBasics.lessons[0]!.sessionId } });
    expect(guided.session!.steps.map((s) => s.exerciseSlug ?? null)).toEqual([null, 'goblet-squat', 'push-up', 'plank']);
    expect(ok(await m.call<LessonDetail>('GET', `/lessons/${gymBasics.lessons[1]!.id}`)).nextLesson).toBeNull();

    expect((await m.call('GET', '/lessons/not-a-uuid')).status).toBe(400);
    expect((await m.call('GET', `/lessons/${randomUUID()}`)).status).toBe(404);
  });

  it('saves the playback position per member and resumes there, or from the start past 90%', async () => {
    const m = await member(t);
    const other = await member(t);
    const lesson = yogaBasics.lessons[1]!; // 20 min
    expect((await m.call('PUT', `/lessons/${lesson.id}/position`, { positionSeconds: 300 })).status).toBe(204);
    expect(ok(await m.call<LessonDetail>('GET', `/lessons/${lesson.id}`)).resumeAtSeconds).toBe(300);
    // Positions are per member.
    expect(ok(await other.call<LessonDetail>('GET', `/lessons/${lesson.id}`)).resumeAtSeconds).toBe(0);
    ok(await m.call('PUT', `/lessons/${lesson.id}/position`, { positionSeconds: 1140 }), 204);
    expect(ok(await m.call<LessonDetail>('GET', `/lessons/${lesson.id}`)).resumeAtSeconds).toBe(0);
    expect((await m.call('PUT', `/lessons/${lesson.id}/position`, { positionSeconds: -1 })).status).toBe(400);
  });
});

// ---------------------------------------------------------------- completing lessons

describe('completing a lesson', () => {
  it('creates a private (only_me) activity with its sets, once per key, and moves the course on', async () => {
    const m = await member(t);
    const lesson = gymBasics.lessons[0]!;
    const body = completion({
      sets: [
        { exercise: 'Goblet squat', setNo: 1, reps: 10, weightKg: 12 },
        { exercise: 'goblet-squat', setNo: 2, reps: 10, weightKg: 14 },
      ],
    });
    const done = ok(await m.call<LessonCompleted>('POST', `/lessons/${lesson.id}/complete`, body), 201);
    expect(done).toMatchObject({
      finishedCourse: false,
      nextLesson: { id: gymBasics.lessons[1]!.id },
      course: { id: gymBasics.course.id, progress: { done: 1, total: 2, current: 2, finished: false } },
    });
    const activity = ok(await m.call<Activity>('GET', `/activities/${done.activityId}`));
    expect(activity).toMatchObject({ visibility: 'only_me', sport: 'gym', source: 'session', sessionId: lesson.sessionId, title: 'Squat and push', elapsedSeconds: 1200 });
    expect(await t.db.select().from(exerciseSets).where(eq(exerciseSets.activityId, done.activityId))).toHaveLength(2);

    // The same key again: the same answer, nothing doubled.
    const again = ok(await m.call<LessonCompleted>('POST', `/lessons/${lesson.id}/complete`, body), 200);
    expect(again).toEqual(done);
    expect(await t.db.select().from(exerciseSets).where(eq(exerciseSets.activityId, done.activityId))).toHaveLength(2);
    expect(await t.db.select().from(activities).where(eq(activities.ownerId, m.id))).toHaveLength(1);
    expect(await t.db.select().from(lessonRuns).where(eq(lessonRuns.userId, m.id))).toHaveLength(1);

    // GymCraft continues with the current lesson; the lesson page shows it done.
    expect((await home(m, 'gym')).nextWorkout).toMatchObject({ kind: 'continue', lesson: { id: gymBasics.lessons[1]!.id }, exercise: { slug: 'lat-pulldown' } });
    expect(ok(await m.call<LessonDetail>('GET', `/lessons/${lesson.id}`)).done).toBe(true);
    const page = ok(await m.call<CourseDetail>('GET', `/courses/${gymBasics.course.slug}`));
    expect(page.lessonList.map((l) => l.state)).toEqual(['done', 'current']);

    // The last lesson finishes the course; visibility comes from the input.
    const lastBody = completion({ visibility: 'followers' });
    const last = ok(await m.call<LessonCompleted>('POST', `/lessons/${gymBasics.lessons[1]!.id}/complete`, lastBody), 201);
    expect(last).toMatchObject({ finishedCourse: true, nextLesson: null, course: { progress: { done: 2, total: 2, current: 2, finished: true } } });
    expect(ok(await m.call<Activity>('GET', `/activities/${last.activityId}`)).visibility).toBe('followers');
    // A retry of the finishing completion says the same.
    expect(ok(await m.call<LessonCompleted>('POST', `/lessons/${gymBasics.lessons[1]!.id}/complete`, lastBody))).toEqual(last);
    // Repeating a lesson of a finished course does not finish it again.
    expect(ok(await m.call<LessonCompleted>('POST', `/lessons/${gymBasics.lessons[0]!.id}/complete`, completion()), 201)).toMatchObject({ finishedCourse: false, nextLesson: null });
  });

  it('a locked lesson cannot be completed (403)', async () => {
    const m = await member(t);
    expect(code(await m.call('POST', `/lessons/${gymPremium.lessons[0]!.id}/complete`, completion()))).toBe('premium_required');
    expect(await t.db.select().from(activities).where(eq(activities.ownerId, m.id))).toHaveLength(0);
    expect((await m.call('POST', `/lessons/${yogaBasics.lessons[0]!.id}/complete`, completion({ elapsedSeconds: 5 }))).status).toBe(400);
  });

  it('an adjusted practice saves the activity and sets but changes no progress and no saved position', async () => {
    const m = await member(t);
    ok(await m.call('POST', `/courses/${yogaBasics.course.slug}/start`));
    const lesson = yogaBasics.lessons[1]!;
    ok(await m.call('PUT', `/lessons/${lesson.id}/position`, { positionSeconds: 200 }), 204);

    const adjusted = ok(await m.call<LessonCompleted>('POST', `/lessons/${lesson.id}/complete`, completion({ adjusted: true })), 201);
    expect(adjusted).toMatchObject({ finishedCourse: false, nextLesson: { id: yogaBasics.lessons[2]!.id }, course: { progress: { done: 0, current: 1, finished: false } } });
    expect(ok(await m.call<Activity>('GET', `/activities/${adjusted.activityId}`))).toMatchObject({ sport: 'yoga', source: 'session', visibility: 'only_me', sessionId: null });
    expect(ok(await m.call<LessonDetail>('GET', `/lessons/${lesson.id}`))).toMatchObject({ resumeAtSeconds: 200, done: false });
    const [p] = await t.db.select().from(courseProgress).where(and(eq(courseProgress.userId, m.id), eq(courseProgress.courseId, yogaBasics.course.id)));
    expect(p).toMatchObject({ currentPosition: 1, doneCount: 0, finishedAt: null });
    expect((await home(m, 'yoga')).continue).toMatchObject({ kind: 'resume', lesson: { id: yogaBasics.lessons[0]!.id } });

    // The full lesson (not adjusted) counts: done, on to the next lesson not done, the position reset.
    const full = ok(await m.call<LessonCompleted>('POST', `/lessons/${lesson.id}/complete`, completion()), 201);
    expect(full.course.progress).toEqual({ done: 1, total: 3, current: 3, finished: false });
    expect(ok(await m.call<LessonDetail>('GET', `/lessons/${lesson.id}`))).toMatchObject({ resumeAtSeconds: 0, done: true });
    expect(await t.db.select().from(lessonPositions).where(and(eq(lessonPositions.userId, m.id), eq(lessonPositions.lessonId, lesson.id)))).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- home cards

describe('Continue your practice', () => {
  it('start, then finished today with the next lesson, then resume with the saved position', async () => {
    // About noon where the member is, so "today" never crosses their midnight during the test.
    const zone = noonZone();
    const m = await member(t, { timeZone: zone });
    expect((await home(m, 'yoga')).continue?.kind).toBe('start');

    const first = ok(await m.call<LessonCompleted>('POST', `/lessons/${yogaBasics.lessons[0]!.id}/complete`, completion({ timeZone: zone })), 201);
    expect((await home(m, 'yoga')).continue).toMatchObject({
      kind: 'finished',
      course: { id: yogaBasics.course.id, progress: { done: 1, current: 2 } },
      lesson: { id: yogaBasics.lessons[0]!.id, resumeAtSeconds: 0 },
      nextLesson: { id: yogaBasics.lessons[1]!.id, title: 'Stand' },
    });

    // The lesson was finished on an earlier day (the member's date): resume where they left off.
    ok(await m.call('PUT', `/lessons/${yogaBasics.lessons[1]!.id}/position`, { positionSeconds: 120 }), 204);
    await t.db.update(lessonRuns).set({ completedAt: new Date(Date.now() - 2 * 86_400_000) }).where(eq(lessonRuns.activityId, first.activityId));
    expect((await home(m, 'yoga')).continue).toMatchObject({
      kind: 'resume',
      lesson: { id: yogaBasics.lessons[1]!.id, position: 2, resumeAtSeconds: 120 },
      nextLesson: { id: yogaBasics.lessons[2]!.id },
    });
    // An adjusted practice today never shows as finished.
    ok(await m.call('POST', `/lessons/${yogaBasics.lessons[2]!.id}/complete`, completion({ adjusted: true, timeZone: zone })), 201);
    expect((await home(m, 'yoga')).continue?.kind).toBe('resume');
  });
});

describe('Your next workout and the last set', () => {
  it('the first exercise with no set logged today, and your own last set of it; never anyone else’s', async () => {
    const zone = noonZone();
    const m = await member(t, { timeZone: zone });
    const other = await member(t);
    expect((await home(m, 'gym')).nextWorkout).toMatchObject({ kind: 'start', exercise: { slug: 'goblet-squat' }, lastSet: null });
    expect((await m.call('GET', '/exercises/goblet-squat/last-set')).raw).toBe('null');

    // Yesterday's goblet squats (saved by name) are the last set; today's slot is still open.
    const yesterday = await logSets(
      m,
      [
        { exercise: 'Goblet squat', setNo: 1, reps: 10, weightKg: 14 },
        { exercise: 'Goblet squat', setNo: 2, reps: 8, weightKg: 16 },
      ],
      { daysAgo: 1, timeZone: zone },
    );
    expect(yesterday.localDate).toBe(addDays(localDateOf(new Date(), zone), -1));
    const expected: LastSet = { weightKg: 16, reps: 8, durationSeconds: null, localDate: yesterday.localDate };
    expect((await home(m, 'gym')).nextWorkout).toMatchObject({ exercise: { slug: 'goblet-squat' }, lastSet: expected });
    expect(ok(await m.call<LastSet>('GET', '/exercises/goblet-squat/last-set'))).toEqual(expected);

    // Someone else's newer and heavier sets never show up for you, even when their workouts are public.
    await logSets(other, [{ exercise: 'goblet-squat', setNo: 1, reps: 5, weightKg: 40 }], { visibility: 'everyone' });
    expect(ok(await m.call<LastSet>('GET', '/exercises/goblet-squat/last-set'))).toEqual(expected);
    expect(ok(await other.call<LastSet>('GET', '/exercises/goblet-squat/last-set'))).toMatchObject({ weightKg: 40, reps: 5 });
    expect((await other.call('GET', '/exercises/plank/last-set')).body).toBeNull();

    // Goblet squats logged today (saved by slug): on to the push-ups.
    await logSets(m, [{ exercise: 'goblet-squat', setNo: 1, reps: 10, weightKg: 18 }], { timeZone: zone });
    expect((await home(m, 'gym')).nextWorkout).toMatchObject({ kind: 'start', exercise: { slug: 'push-up' }, lastSet: null });
    expect(ok(await m.call<LastSet>('GET', '/exercises/goblet-squat/last-set'))).toMatchObject({ weightKg: 18, localDate: localDateOf(new Date(), zone) });

    // Every exercise done today: back to the first one.
    await logSets(
      m,
      [
        { exercise: 'Push-up', setNo: 1, reps: 12 },
        { exercise: 'plank', setNo: 1 },
      ],
      { timeZone: zone },
    );
    expect((await home(m, 'gym')).nextWorkout?.exercise.slug).toBe('goblet-squat');
    expect((await m.call('GET', '/exercises/no-such-move/last-set')).status).toBe(404);
  });
});

// ---------------------------------------------------------------- exercises and routines

describe('exercises', () => {
  it('reads an exercise; watching its form video records lesson activity but never an activity', async () => {
    const m = await member(t);
    const ex = ok(await m.call<Exercise>('GET', '/exercises/goblet-squat'));
    expect(ex).toEqual({
      slug: 'goblet-squat',
      name: 'Goblet squat',
      muscles: ['Legs'],
      equipment: ['dumbbells'],
      cues: ['First cue', 'Second cue', 'Third cue'],
      posterUrl: null,
      videoUrl: null,
      measure: 'weight_reps',
    });
    expect((await m.call('GET', '/exercises/no-such-move')).status).toBe(404);

    expect((await m.call('POST', '/exercises/goblet-squat/watched', { seconds: 25, lessonId: gymBasics.lessons[0]!.id })).status).toBe(204);
    expect((await m.call('POST', '/exercises/goblet-squat/watched', { seconds: 10 })).status).toBe(204);
    const events = await t.db.select().from(lessonEvents).where(eq(lessonEvents.userId, m.id));
    expect(events.map((e) => [e.kind, e.seconds, e.lessonId])).toEqual(
      expect.arrayContaining([
        ['watched', 25, gymBasics.lessons[0]!.id],
        ['watched', 10, null],
      ]),
    );
    expect(await t.db.select().from(activities).where(eq(activities.ownerId, m.id))).toHaveLength(0);
    expect((await m.call('POST', '/exercises/goblet-squat/watched', { seconds: 10, lessonId: randomUUID() })).status).toBe(404);
    expect((await m.call('POST', '/exercises/goblet-squat/watched', { seconds: 0 })).status).toBe(400);
  });
});

describe('saved routines', () => {
  it('saves a guided session, lists it, and forgets it', async () => {
    const m = await member(t);
    const sessionId = gymBasics.lessons[0]!.sessionId!;
    expect(ok(await m.call('POST', `/routines/${sessionId}/save`, { on: true }))).toEqual({ saved: true });
    expect(ok(await m.call('POST', `/routines/${sessionId}/save`, { on: true }))).toEqual({ saved: true });
    const list = ok(await m.call<SavedRoutine[]>('GET', '/routines'));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ session: { id: sessionId, kind: 'gym', title: 'Gym Basics · Squat and push', instructor: { id: gymTeacher } }, savedAt: expect.any(String) });
    // Saved routines are your own.
    expect(ok(await (await member(t)).call<SavedRoutine[]>('GET', '/routines'))).toEqual([]);
    expect(ok(await m.call('POST', `/routines/${sessionId}/save`, { on: false }))).toEqual({ saved: false });
    expect(ok(await m.call<SavedRoutine[]>('GET', '/routines'))).toEqual([]);
    expect((await m.call('POST', `/routines/${randomUUID()}/save`, { on: true })).status).toBe(404);
    expect((await m.call('POST', `/routines/${sessionId}/save`, {})).status).toBe(400);
  });
});

// ---------------------------------------------------------------- adjust today's practice

describe("Adjust today's practice", () => {
  it('matches one lesson by time, equipment, place and language, and says why', async () => {
    const m = await member(t);
    expect(ok(await m.call<PracticeMatch>('GET', '/crafts/yoga/match?minutes=15&place=home&equipment=none'))).toMatchObject({
      lessonId: yogaBasics.lessons[0]!.id,
      title: 'Breathe',
      courseTitle: 'Yoga Basics',
      minutes: 15,
      language: 'en',
      equipment: ['none'],
      access: 'free',
      locked: false,
      why: ['Fits 15 minutes', 'No equipment', 'In English', 'Beginner friendly'],
      teacher: { title: 'Yoga teacher' },
    });
    // Hindi first: only the premium course is in Hindi; the closest length, shown locked.
    expect(ok(await m.call<PracticeMatch>('GET', '/crafts/yoga/match?minutes=20&place=studio&equipment=mat&language=hi'))).toMatchObject({
      lessonId: yogaDeeper.lessons[1]!.id,
      language: 'hi',
      access: 'premium',
      locked: true,
      why: ['Fits 20 minutes', 'Uses your mat', 'In Hindi', 'Intermediate level'],
    });
    // Tamil: nothing in Tamil, so English.
    expect(ok(await m.call<PracticeMatch>('GET', '/crafts/yoga/match?minutes=25&place=home&equipment=mat,blocks&language=ta'))).toMatchObject({
      lessonId: yogaBasics.lessons[2]!.id,
      why: expect.arrayContaining(['In English (no Tamil lesson fits)', 'Uses your mat and blocks']),
    });
    // Nothing fits in 10 minutes.
    const none = await m.call('GET', '/crafts/yoga/match?minutes=10&place=travel');
    expect(none.status).toBe(200);
    expect(none.raw).toBe('null');

    // GymCraft at home with dumbbells; travelling with nothing finds only the body-weight (premium) lesson.
    expect(ok(await m.call<PracticeMatch>('GET', '/crafts/gym/match?minutes=20&place=home&equipment=dumbbells'))).toMatchObject({ lessonId: gymBasics.lessons[0]!.id, locked: false });
    expect(ok(await m.call<PracticeMatch>('GET', '/crafts/gym/match?minutes=30&place=travel'))).toMatchObject({ lessonId: gymPremium.lessons[0]!.id, locked: true });
    // Machines at the gym when chosen.
    expect(ok(await m.call<PracticeMatch>('GET', '/crafts/gym/match?minutes=25&place=gym&equipment=machines'))).toMatchObject({ lessonId: gymBasics.lessons[1]!.id });

    // Matching never changes course progress.
    expect(await t.db.select().from(courseProgress).where(eq(courseProgress.userId, m.id))).toHaveLength(0);
    expect((await m.call('GET', '/crafts/yoga/match?minutes=2&place=home')).status).toBe(400);
    expect((await m.call('GET', '/crafts/yoga/match?minutes=15&place=moon')).status).toBe(400);
    expect((await m.call('GET', '/crafts/yoga/match?minutes=15&place=home&equipment=rocket')).status).toBe(400);
  });
});
