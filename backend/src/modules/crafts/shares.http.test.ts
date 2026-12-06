import type { ChatMessage, ConversationDetail, LessonCompleted, Post, SharedCard } from '@fitcraft/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { member, type Member } from '../../test-utils/clubs';
import { addClass, addCourse, addExercise, addTeacher, exerciseStep, type ClassRow, type CourseRow, type LessonRow } from '../../test-utils/crafts';

/**
 * Sharing YogaCraft and GymCraft practice: cards in chats (messaging) and
 * posts that link a course, lesson, live class or routine. Shares carry the
 * practice (title, craft, level, Free or Premium, a picture, the route), and
 * never anyone's weights, sets or logs.
 */

let t: TestApp;
let yoga: { course: CourseRow; lessons: LessonRow[] };
let gym: { course: CourseRow; lessons: LessonRow[] };
let draft: { course: CourseRow; lessons: LessonRow[] };
let liveClass: ClassRow;
let a: Member;
let b: Member;
let chatId: string;

/** A weight nobody would type by accident: it must never appear in a share. */
const SECRET_WEIGHT = 47.25;

beforeAll(async () => {
  t = await createTestApp();
  const teacher = await addTeacher(t.db, { name: 'Share Teacher', discipline: 'yoga_instructor' });
  const coach = await addTeacher(t.db, { name: 'Share Coach', discipline: 'strength_coach' });
  await addExercise(t.db, { slug: 'goblet-squat', name: 'Goblet squat', measure: 'weight_reps', equipment: ['dumbbells'] });
  yoga = await addCourse(t.db, { craft: 'yoga', teacherId: teacher, title: 'Share Yoga', lessons: [{ minutes: 15, title: 'Breathe' }, { minutes: 20 }] });
  gym = await addCourse(t.db, {
    craft: 'gym',
    teacherId: coach,
    title: 'Share Strength',
    access: 'premium',
    level: 'intermediate',
    lessons: [{ minutes: 20, equipment: ['dumbbells'], title: 'Squats', steps: [exerciseStep('goblet-squat')] }],
  });
  draft = await addCourse(t.db, { craft: 'yoga', teacherId: teacher, state: 'draft', lessons: [{ minutes: 10 }] });
  liveClass = await addClass(t.db, { craft: 'gym', teacherId: coach, startsAt: new Date(Date.now() + 3_600_000), access: 'premium', level: 'intermediate', title: 'Pull-up clinic' });

  a = await member(t, { premium: true, name: 'Asha' });
  b = await member(t, { name: 'Bala' });
  // Bala follows Asha, so Asha's chat lands straight in Bala's chats (not in Requests).
  ok(await b.call('POST', `/users/${a.id}/follow`));
  chatId = ok(await a.call<ConversationDetail>('POST', '/conversations', { kind: 'direct', userId: b.id }), 201).id;

  // Asha's own workout on the gym lesson, with a weight that must never travel with a share.
  ok(
    await a.call<LessonCompleted>('POST', `/lessons/${gym.lessons[0]!.id}/complete`, {
      idempotencyKey: `share-${randomUUID()}`,
      startedAt: new Date(Date.now() - 30 * 60_000).toISOString(),
      timeZone: 'Asia/Kolkata',
      elapsedSeconds: 1200,
      visibility: 'everyone',
      sets: [{ exercise: 'Goblet squat', setNo: 1, reps: 8, weightKg: SECRET_WEIGHT }],
    }),
    201,
  );
}, 90_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}
const code = (res: { status: number; body: unknown }) => (res.body as { error?: { code: string } } | null)?.error?.code ?? `status ${res.status}`;

const share = (type: string, id: string) => a.call<ChatMessage>('POST', `/conversations/${chatId}/messages`, { clientId: randomUUID(), kind: 'share', share: { type, id } });

/** Nothing about anyone's sets or weights in what was sent. */
function noWorkoutLog(raw: string) {
  expect(raw).not.toContain(String(SECRET_WEIGHT));
  expect(raw).not.toMatch(/weight|"sets"|setNo|"reps"/i);
}

describe('sharing practice in a chat', () => {
  it('a course (by slug or id), lesson, live class or routine becomes a card with its route', async () => {
    const course = await share('course', yoga.course.slug);
    const card = ok(course, 201).share!;
    expect(card).toEqual<SharedCard>({
      type: 'course',
      id: yoga.course.slug,
      title: 'Share Yoga',
      subtitle: 'YogaCraft · Beginner · Free',
      metric: null,
      tone: null,
      imageUrl: yoga.course.coverUrl,
      polyline: null,
      url: `/courses/${yoga.course.slug}`,
    });
    expect(ok(await share('course', yoga.course.id), 201).share).toMatchObject({ id: yoga.course.slug, url: `/courses/${yoga.course.slug}` });

    const lesson = ok(await share('lesson', yoga.lessons[0]!.id), 201).share!;
    expect(lesson).toMatchObject({ type: 'lesson', id: yoga.lessons[0]!.id, title: 'Breathe', subtitle: 'YogaCraft · Beginner · Free', imageUrl: yoga.lessons[0]!.posterUrl, url: `/lessons/${yoga.lessons[0]!.id}` });

    const cls = ok(await share('live_class', liveClass.id), 201).share!;
    expect(cls).toMatchObject({ type: 'live_class', id: liveClass.id, title: 'Pull-up clinic', subtitle: 'GymCraft · Intermediate · Premium', url: `/classes/${liveClass.id}` });

    // A routine opens through the app's routine route (which shows its session page); it is Premium because its course is.
    const sessionId = gym.lessons[0]!.sessionId!;
    const routine = ok(await share('routine', sessionId), 201);
    expect(routine.share).toMatchObject({ type: 'routine', id: sessionId, title: 'Share Strength · Squats', subtitle: 'GymCraft · Intermediate · Premium', url: `/routines/${sessionId}` });

    // Bala sees the same cards.
    const seen = ok(await b.call<{ items: ChatMessage[] }>('GET', `/conversations/${chatId}/messages`));
    expect(seen.items.map((m) => m.share?.type)).toEqual(expect.arrayContaining(['course', 'lesson', 'live_class', 'routine']));
  });

  it('missing or unpublished practice is 404', async () => {
    expect(code(await share('course', 'no-such-course'))).toBe('not_found');
    expect(code(await share('course', draft.course.slug))).toBe('not_found');
    expect(code(await share('lesson', draft.lessons[0]!.id))).toBe('not_found');
    expect(code(await share('live_class', randomUUID()))).toBe('not_found');
    expect(code(await share('routine', randomUUID()))).toBe('not_found');
    expect(code(await share('lesson', 'not-a-uuid'))).toBe('not_found');
  });

  it('never carries weights, sets or logs, not even for the lesson Asha just lifted in', async () => {
    const sent = [await share('lesson', gym.lessons[0]!.id), await share('routine', gym.lessons[0]!.sessionId!), await share('course', gym.course.id)];
    for (const res of sent) {
      expect(res.status, res.raw).toBe(201);
      noWorkoutLog(res.raw);
    }
    // Bala's view of the whole chat.
    noWorkoutLog((await b.call('GET', `/conversations/${chatId}/messages?limit=100`)).raw);
  });
});

describe('sharing practice in a post', () => {
  it('links the course, lesson, live class or routine with the matching button', async () => {
    const post = async (linkedType: string, linkedId: string) =>
      ok(await a.call<Post>('POST', '/posts', { body: 'Come practise with me', linkedType, linkedId, visibility: 'everyone' }), 201);

    expect((await post('course', yoga.course.id)).linked).toEqual({
      type: 'course',
      id: yoga.course.id,
      title: 'Share Yoga',
      subtitle: 'YogaCraft · Beginner · Free',
      meta: { craft: 'yoga', access: 'free', cta: 'Try this practice' },
    });
    expect((await post('lesson', yoga.lessons[1]!.id)).linked).toMatchObject({ type: 'lesson', title: 'Lesson 2', meta: { craft: 'yoga', access: 'free', cta: 'Try this practice' } });
    expect((await post('live_class', liveClass.id)).linked).toMatchObject({
      type: 'live_class',
      title: 'Pull-up clinic',
      subtitle: 'GymCraft · Intermediate · Premium',
      meta: { craft: 'gym', access: 'premium', cta: 'See next live class' },
    });
    const routine = await post('routine', gym.lessons[0]!.sessionId!);
    expect(routine.linked).toMatchObject({ type: 'routine', id: gym.lessons[0]!.sessionId, meta: { craft: 'gym', access: 'premium', cta: 'Save this routine' } });

    // Bala reads the post the same way, and nothing of Asha's workout comes with it.
    const read = await b.call<Post>('GET', `/posts/${routine.id}`);
    expect(ok(read).linked).toEqual(routine.linked);
    noWorkoutLog(read.raw);
    noWorkoutLog((await b.call('GET', `/users/${a.id}/posts`)).raw);
  });

  it('only published practice can be linked (400 invalid_link)', async () => {
    const post = (linkedType: string, linkedId: string) => a.call('POST', '/posts', { body: 'x', linkedType, linkedId });
    expect(code(await post('course', draft.course.id))).toBe('invalid_link');
    expect(code(await post('lesson', draft.lessons[0]!.id))).toBe('invalid_link');
    expect(code(await post('live_class', randomUUID()))).toBe('invalid_link');
    expect(code(await post('routine', randomUUID()))).toBe('invalid_link');
  });
});
