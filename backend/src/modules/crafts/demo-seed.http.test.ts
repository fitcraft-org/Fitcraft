import { addDays, localDateOf, type CourseDetail, type CraftHome, type CraftSchedule, type LessonDetail, type SessionStep } from '@fitcraft/shared';
import { eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { courseLessons, courses, exercises, experts, liveClasses, liveClassSeries, sessions, users } from '../../db/schema';
import { seedDemoCommunity } from '../../db/seed/demo';
import { CRAFTS_MEDIA } from '../../db/seed/demo-crafts-media';
import { DEMO_REPLAY_SERIES, DEMO_SERIES, demoCraftSessionIds } from '../../db/seed/demo-crafts';
import { demoId } from '../../db/seed/demo-util';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { addFortyDayProgram, member } from '../../test-utils/clubs';
import { seriesStarts } from './rules';

/**
 * The demo seed's YogaCraft and GymCraft content, run twice against the
 * in-memory database (as re-running the seed would), then read through the
 * API like the app does.
 */

const TZ = 'Asia/Kolkata';
let t: TestApp;
let firstRun: Record<string, number>;

async function counts(): Promise<Record<string, number>> {
  const n = async (rows: Promise<unknown[]>) => (await rows).length;
  return {
    courses: await n(t.db.select().from(courses)),
    lessons: await n(t.db.select().from(courseLessons)),
    exercises: await n(t.db.select().from(exercises)),
    series: await n(t.db.select().from(liveClassSeries)),
    classes: await n(t.db.select().from(liveClasses)),
    sessions: await n(t.db.select().from(sessions).where(inArray(sessions.id, demoCraftSessionIds()))),
    teachers: await n(t.db.select().from(users).where(inArray(users.handle, ['yoga.ananya', 'coach.arjun']))),
  };
}

beforeAll(async () => {
  t = await createTestApp();
  // The base seed's 40-day program, so the club experts (who teach a course each) exist too.
  await addFortyDayProgram(t.db);
  // Never upload photos from a test.
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await seedDemoCommunity(t.db);
  firstRun = await counts();
  await seedDemoCommunity(t.db);
  log.mockRestore();
}, 120_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}

describe('demo seed: YogaCraft and GymCraft', () => {
  it('makes the same content on every run, all of it sample (isDemo)', async () => {
    const today = localDateOf(new Date(), TZ);
    const expectedClasses = DEMO_SERIES.reduce((n, s) => {
      const rule = { weekdays: s.weekdays, localTime: s.localTime, timeZone: TZ };
      const past = DEMO_REPLAY_SERIES.includes(s.key) && seriesStarts(rule, addDays(today, -7), addDays(today, -1)).length ? 1 : 0;
      return n + seriesStarts(rule, today, addDays(today, 6)).length + past;
    }, 0);
    expect(firstRun).toEqual({ courses: 8, lessons: 38, exercises: 19, series: 4, classes: expectedClasses, sessions: 19, teachers: 2 });
    expect(await counts()).toEqual(firstRun);

    expect((await t.db.select().from(courses)).every((c) => c.isDemo && c.state === 'published')).toBe(true);
    expect((await t.db.select().from(courseLessons)).every((l) => l.isDemo)).toBe(true);
    expect((await t.db.select().from(exercises)).every((e) => e.isDemo)).toBe(true);
    expect((await t.db.select().from(liveClassSeries)).every((s) => s.isDemo)).toBe(true);
    expect((await t.db.select().from(liveClasses)).every((c) => c.isDemo)).toBe(true);
    expect((await t.db.select().from(sessions).where(inArray(sessions.id, demoCraftSessionIds()))).every((s) => s.isDemo && s.state === 'published')).toBe(true);
  });

  it('two sample teachers, unlisted, with their disciplines and languages', async () => {
    const rows = await t.db
      .select({ handle: users.handle, name: users.displayName, isDemo: users.isDemo, discipline: experts.discipline, languages: experts.languages, listed: experts.isListed })
      .from(users)
      .innerJoin(experts, eq(experts.userId, users.id))
      .where(inArray(users.handle, ['yoga.ananya', 'coach.arjun']));
    expect(rows.sort((a, b) => a.handle.localeCompare(b.handle))).toEqual([
      { handle: 'coach.arjun', name: 'Arjun Mehra', isDemo: true, discipline: 'fitness_trainer', languages: ['en', 'hi'], listed: false },
      { handle: 'yoga.ananya', name: 'Ananya Rao', isDemo: true, discipline: 'yoga_instructor', languages: ['kn', 'en', 'hi'], listed: false },
    ]);
  });

  it('courses: free and premium per craft, video lessons with chapters, guided lessons with exercise steps', async () => {
    const all = await t.db.select().from(courses);
    const bySlug = new Map(all.map((c) => [c.slug, c]));
    const shape = (slug: string) => {
      const c = bySlug.get(slug)!;
      return [c.craft, c.access, c.level, c.position];
    };
    expect(shape('yoga-foundations')).toEqual(['yoga', 'free', 'beginner', 1]);
    expect(shape('build-your-morning-flow')).toEqual(['yoga', 'premium', 'intermediate', 2]);
    expect(shape('hips-and-lower-back')).toEqual(['yoga', 'free', 'beginner', 3]);
    expect(shape('breath-and-balance')).toEqual(['yoga', 'premium', 'intermediate', 4]);
    expect(shape('gym-foundations')).toEqual(['gym', 'free', 'beginner', 1]);
    expect(shape('first-pull-up')).toEqual(['gym', 'premium', 'beginner', 2]);
    expect(shape('dumbbell-strength-at-home')).toEqual(['gym', 'free', 'beginner', 3]);
    expect(shape('lower-body-power')).toEqual(['gym', 'premium', 'intermediate', 4]);
    expect(bySlug.get('first-pull-up')!.challengeHint).toEqual({ title: 'First pull-up', goalLabel: '1 strict pull-up' });
    // The club experts teach a course each.
    expect(bySlug.get('breath-and-balance')!.teacherId).toBe(demoId('expert:yoga.nikhil'));
    expect(bySlug.get('lower-body-power')!.teacherId).toBe(demoId('expert:coach.aditi'));

    const lessons = await t.db.select().from(courseLessons);
    const of = (slug: string) => lessons.filter((l) => l.courseId === bySlug.get(slug)!.id).sort((a, b) => a.position - b.position);
    const foundations = of('yoga-foundations');
    expect(foundations.map((l) => l.title)).toEqual(['Breath and posture', 'Standing poses', 'Balance', 'Floor flow', 'Rest and reset']);
    expect(foundations.every((l) => l.kind === 'video' && l.durationSeconds >= 15 * 60 && l.durationSeconds <= 25 * 60 && l.chapters.length >= 3 && l.chapters[0]!.atSeconds === 0)).toBe(true);
    expect([of('build-your-morning-flow'), of('hips-and-lower-back'), of('breath-and-balance')].map((x) => x.length)).toEqual([6, 4, 4]);
    expect([of('gym-foundations'), of('first-pull-up'), of('dumbbell-strength-at-home'), of('lower-body-power')].map((x) => x.length)).toEqual([5, 6, 4, 4]);

    // Guided lessons: a published session whose exercise steps carry the slug, sets, reps (or time) and rest.
    const slugs = new Set((await t.db.select({ slug: exercises.slug }).from(exercises)).map((e) => e.slug));
    const gymCourses = new Set(all.filter((c) => c.craft === 'gym').map((c) => c.id));
    const gymLessons = lessons.filter((l) => gymCourses.has(l.courseId));
    expect(gymLessons).toHaveLength(19);
    expect(gymLessons.every((l) => l.kind === 'guided' && l.sessionId && !l.videoUrl)).toBe(true);
    expect(lessons.filter((l) => !gymCourses.has(l.courseId)).every((l) => l.kind === 'video' && !l.sessionId)).toBe(true);
    const steps = (await t.db.select({ steps: sessions.steps }).from(sessions).where(inArray(sessions.id, demoCraftSessionIds()))).flatMap((s) => s.steps as SessionStep[]);
    const moves = steps.filter((s) => s.exerciseSlug);
    expect(moves.length).toBeGreaterThan(40);
    expect(moves.every((s) => slugs.has(s.exerciseSlug!) && s.sets && (s.reps || s.durationSeconds) && s.restSeconds)).toBe(true);
    // Every exercise is used somewhere.
    expect([...slugs].filter((slug) => !moves.some((s) => s.exerciseSlug === slug))).toEqual([]);
    // Home courses need nothing a home does not have.
    expect(of('dumbbell-strength-at-home').every((l) => l.equipment.every((e) => e === 'dumbbells' || e === 'none'))).toBe(true);
  });

  it('exercises: three cues each and the right measure', async () => {
    const rows = await t.db.select().from(exercises);
    expect(rows.every((e) => e.cues.length === 3 && e.muscles.length > 0)).toBe(true);
    const measure = Object.fromEntries(rows.map((e) => [e.slug, e.measure]));
    for (const slug of ['dumbbell-row', 'goblet-squat', 'romanian-deadlift', 'bench-press', 'lat-pulldown', 'overhead-press', 'lunge', 'bicep-curl', 'kettlebell-swing', 'farmer-carry']) {
      expect(measure[slug], slug).toBe('weight_reps');
    }
    for (const slug of ['push-up', 'glute-bridge', 'band-pull-apart', 'pull-up-negative', 'bird-dog', 'dead-bug', 'hip-hinge-drill', 'tricep-dip']) {
      expect(measure[slug], slug).toBe('reps');
    }
    expect(measure.plank).toBe('time');
  });

  it('live classes: four weekly series on Jitsi, times set in India and stored in UTC, two past classes with replays', async () => {
    const series = await t.db.select().from(liveClassSeries);
    expect(series.map((s) => [s.title, s.craft, s.localTime, s.language, s.level, s.access]).sort()).toEqual(
      [
        ['Evening unwind', 'yoga', '19:00', 'hi', 'beginner', 'premium'],
        ['Morning Yoga with Ananya', 'yoga', '06:30', 'kn', 'beginner', 'free'],
        ['Pull-up clinic', 'gym', '18:30', 'en', 'intermediate', 'premium'],
        ['Strength Basics with Arjun', 'gym', '07:00', 'en', 'beginner', 'free'],
      ].sort(),
    );
    expect(series.find((s) => s.title === 'Morning Yoga with Ananya')).toMatchObject({ weekdays: [1, 2, 3, 4, 5, 6], durationMin: 25, timeZone: TZ, teacherId: demoId('expert:yoga.ananya') });

    const classes = await t.db.select().from(liveClasses);
    expect(classes.every((c) => c.meetingUrl.startsWith('https://meet.jit.si/FitCraftDemo-') && c.seriesId)).toBe(true);
    // 06:30 in India is 01:00 UTC.
    const morning = classes.filter((c) => c.title === 'Morning Yoga with Ananya');
    expect(morning.every((c) => c.startsAt.toISOString().endsWith('T01:00:00.000Z'))).toBe(true);
    const today = localDateOf(new Date(), TZ);
    const past = classes.filter((c) => localDateOf(c.startsAt, TZ) < today);
    expect(past.map((c) => c.title).sort()).toEqual(['Morning Yoga with Ananya', 'Strength Basics with Arjun']);
    // The replays come from the media file (placeholders are null until real media is added).
    for (const c of past) {
      const key = c.title === 'Morning Yoga with Ananya' ? 'morning-yoga-ananya' : 'strength-basics-arjun';
      expect(c.replayUrl).toBe(CRAFTS_MEDIA.replay[key] ?? null);
    }
    expect(classes.filter((c) => localDateOf(c.startsAt, TZ) >= today).every((c) => c.replayUrl === null)).toBe(true);
  });

  it('reads through the API like the app', async () => {
    const m = await member(t, { timeZone: TZ });
    const yoga = ok(await m.call<CraftHome>('GET', '/crafts/yoga/home'));
    expect(yoga.courses.map((c) => [c.title, c.access, c.sample])).toEqual([
      ['Yoga Foundations', 'free', true],
      ['Build your morning flow', 'premium', true],
      ['Hips and lower back', 'free', true],
      ['Breath and balance', 'premium', true],
    ]);
    expect(yoga.continue).toMatchObject({ kind: 'start', course: { slug: 'yoga-foundations', teacher: { title: 'Yoga teacher', languages: ['kn', 'en', 'hi'] } }, lesson: { title: 'Breath and posture', position: 1, total: 5 } });
    expect(yoga.live).toMatchObject({ craft: 'yoga', sample: true });

    const gym = ok(await m.call<CraftHome>('GET', '/crafts/gym/home'));
    expect(gym.nextWorkout).toMatchObject({ kind: 'start', course: { slug: 'gym-foundations', teacher: { title: 'Fitness coach' } }, lesson: { position: 1 }, exercise: { slug: 'goblet-squat', measure: 'weight_reps' }, lastSet: null });
    expect(gym.live).toMatchObject({ craft: 'gym', sample: true });

    const pullUp = ok(await m.call<CourseDetail>('GET', '/courses/first-pull-up'));
    expect(pullUp).toMatchObject({ locked: true, goal: 'Your first strict pull-up', challengeHint: { goalLabel: '1 strict pull-up' }, equipment: expect.arrayContaining(['pullup_bar']) });
    // Media placeholders are null until the media file is filled in; the API carries them as null.
    const first = ok(await m.call<LessonDetail>('GET', `/lessons/${demoId('craft-lesson:yoga-foundations:1')}`));
    expect(first).toMatchObject({ kind: 'video', locked: false, videoUrl: CRAFTS_MEDIA.video['yoga-foundations/1'] ?? null, posterUrl: CRAFTS_MEDIA.poster['yoga-foundations/1'] ?? null });

    const schedule = ok(await m.call<CraftSchedule>('GET', '/crafts/yoga/schedule?language=kn'));
    const kannada = schedule.days.flatMap((d) => d.classes);
    expect(kannada.length).toBeGreaterThanOrEqual(5);
    expect(kannada.every((c) => c.title === 'Morning Yoga with Ananya' && c.series?.line === 'Mon–Sat at 06:30' && c.access === 'free')).toBe(true);
    expect(schedule.languages).toEqual(['hi', 'kn']);
  });
});
