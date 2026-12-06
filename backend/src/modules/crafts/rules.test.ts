import { describe, expect, it } from 'vitest';
import {
  classAccessLine,
  classEligibility,
  classJoinUrl,
  classReplayUrl,
  classState,
  completeLesson,
  fitsEquipment,
  fitsMinutes,
  fitsPlace,
  homeClass,
  isLocked,
  isRealDate,
  lessonStates,
  matchPractice,
  nextExerciseSlug,
  planContinue,
  planNextWorkout,
  practiceLine,
  resumeAt,
  seriesLine,
  seriesStarts,
  setMatches,
  teacherLanguages,
  teacherTitle,
  typicalMinutes,
  weekdaysText,
  zonedInstant,
  type PracticeCandidate,
} from './rules';

const MIN = 60_000;
/** Thursday 19 Nov 2026, 12:00 UTC (17:30 in India). */
const NOW = new Date('2026-11-19T12:00:00Z');
const at = (minutesFromNow: number) => new Date(NOW.getTime() + minutesFromNow * MIN);

describe('live classes: the clock, eligibility and links', () => {
  const cls = (startsIn: number, o: { durationMin?: number; cancelled?: boolean } = {}) => ({
    startsAt: at(startsIn),
    durationMin: o.durationMin ?? 30,
    cancelledAt: o.cancelled ? at(-60) : null,
  });

  it('runs on the same clock as club sessions: upcoming, open 10 minutes before, live, ended, cancelled', () => {
    expect(classState(cls(11), NOW)).toBe('upcoming');
    expect(classState(cls(10), NOW)).toBe('open');
    expect(classState(cls(1), NOW)).toBe('open');
    expect(classState(cls(0), NOW)).toBe('live');
    expect(classState(cls(-29), NOW)).toBe('live');
    expect(classState(cls(-30), NOW)).toBe('ended');
    expect(classState(cls(5, { cancelled: true }), NOW)).toBe('cancelled');
  });

  it('free classes are for everyone; premium ones for Premium members (and the teacher)', () => {
    expect(classEligibility('free', { premium: false, isTeacher: false })).toEqual({ eligible: true, reason: null });
    expect(classEligibility('premium', { premium: false, isTeacher: false })).toEqual({ eligible: false, reason: 'Premium members only' });
    expect(classEligibility('premium', { premium: true, isTeacher: false })).toEqual({ eligible: true, reason: null });
    expect(classEligibility('premium', { premium: false, isTeacher: true })).toEqual({ eligible: true, reason: null });
    expect(classAccessLine('free')).toBe('Free');
    expect(classAccessLine('premium')).toBe('Premium members');
    expect(isLocked('premium', false)).toBe(true);
    expect(isLocked('premium', true)).toBe(false);
    expect(isLocked('free', false)).toBe(false);
  });

  it('the meeting link only for eligible members while open or live; the replay only once ended', () => {
    const url = 'https://meet.jit.si/FitCraftDemo-Test';
    expect(classJoinUrl('upcoming', true, url)).toBeNull();
    expect(classJoinUrl('open', true, url)).toBe(url);
    expect(classJoinUrl('live', true, url)).toBe(url);
    expect(classJoinUrl('live', false, url)).toBeNull();
    expect(classJoinUrl('ended', true, url)).toBeNull();
    const replay = 'https://videos.example.com/replay.mp4';
    expect(classReplayUrl('ended', true, replay)).toBe(replay);
    expect(classReplayUrl('ended', false, replay)).toBeNull();
    expect(classReplayUrl('live', true, replay)).toBeNull();
    expect(classReplayUrl('cancelled', true, replay)).toBeNull();
    expect(classReplayUrl('ended', true, null)).toBeNull();
  });

  it("the home class: live now, else the next today, else the next this week; laterToday counts the rest of today's", () => {
    const tz = 'UTC';
    const slot = (id: string, startsIn: number, o: { durationMin?: number; cancelled?: boolean } = {}) => ({ id, ...cls(startsIn, o) });
    // 12:00 UTC: one live, two more today, one tomorrow.
    expect(homeClass([slot('later', 120), slot('live', -10), slot('evening', 300), slot('tomorrow', 24 * 60)], NOW, tz)).toEqual({ id: 'live', laterToday: 2 });
    // Nothing live: the next one today.
    expect(homeClass([slot('tomorrow', 24 * 60), slot('later', 120), slot('soon', 5)], NOW, tz)).toEqual({ id: 'soon', laterToday: 1 });
    // Nothing left today (ended and cancelled ones never count): the next one this week.
    expect(homeClass([slot('done', -120), slot('off', 60, { cancelled: true }), slot('in3days', 3 * 24 * 60)], NOW, tz)).toEqual({ id: 'in3days', laterToday: 0 });
    // Nothing within 7 days.
    expect(homeClass([slot('far', 8 * 24 * 60)], NOW, tz)).toEqual({ id: null, laterToday: 0 });
    // "Today" is the member's own date: 12:00 UTC is already 01:00 on the 20th in Auckland (UTC+13),
    // so a class at 00:00 UTC on the 20th (13:00 there) is still today, and one a day later is not.
    expect(homeClass([slot('a', 120), slot('b', 12 * 60)], NOW, 'Pacific/Auckland')).toEqual({ id: 'a', laterToday: 1 });
    expect(homeClass([slot('a', 120), slot('b', 24 * 60)], NOW, 'Pacific/Auckland')).toEqual({ id: 'a', laterToday: 0 });
    // In Los Angeles it is still 04:00 on the 19th: a class at 13:00 UTC on the 20th is tomorrow there.
    expect(homeClass([slot('a', 120), slot('b', 25 * 60)], NOW, 'America/Los_Angeles')).toEqual({ id: 'a', laterToday: 0 });
  });
});

describe('weekly series', () => {
  it('turns a local date and time in a zone into an instant, also across daylight saving', () => {
    expect(zonedInstant('2026-11-19', '06:30', 'Asia/Kolkata').toISOString()).toBe('2026-11-19T01:00:00.000Z');
    // New York: EST (UTC−5) before 8 March 2026, EDT (UTC−4) after.
    expect(zonedInstant('2026-03-06', '07:00', 'America/New_York').toISOString()).toBe('2026-03-06T12:00:00.000Z');
    expect(zonedInstant('2026-03-09', '07:00', 'America/New_York').toISOString()).toBe('2026-03-09T11:00:00.000Z');
  });

  it('makes a series’ classes on its weekdays, in its own zone', () => {
    const morning = { weekdays: [1, 2, 3, 4, 5, 6], localTime: '06:30', timeZone: 'Asia/Kolkata' };
    // Thu 19 Nov to Wed 25 Nov 2026: no class on Sunday the 22nd.
    const starts = seriesStarts(morning, '2026-11-19', '2026-11-25').map((d) => d.toISOString());
    expect(starts).toHaveLength(6);
    expect(starts[0]).toBe('2026-11-19T01:00:00.000Z');
    expect(starts.some((s) => s.startsWith('2026-11-22'))).toBe(false);
  });

  it('says when a series runs in the viewer’s own zone; days shift with it', () => {
    const morning = { weekdays: [1, 2, 3, 4, 5, 6], localTime: '06:30', timeZone: 'Asia/Kolkata' };
    expect(seriesLine(morning, 'Asia/Kolkata', NOW)).toBe('Mon–Sat at 06:30');
    expect(seriesLine(morning, 'UTC', NOW)).toBe('Mon–Sat at 01:00');
    // 06:30 in India is 17:00 the evening before in Los Angeles.
    expect(seriesLine(morning, 'America/Los_Angeles', NOW)).toBe('Sun–Fri at 17:00');
    expect(seriesLine({ weekdays: [2, 4], localTime: '18:30', timeZone: 'Asia/Kolkata' }, 'Asia/Kolkata', NOW)).toBe('Tue and Thu at 18:30');
    expect(weekdaysText([1, 2, 3, 4, 5, 6, 7])).toBe('Every day');
    expect(weekdaysText([5, 1, 3])).toBe('Mon, Wed and Fri');
    expect(weekdaysText([6, 7])).toBe('Sat and Sun');
    expect(weekdaysText([7, 1, 2])).toBe('Sun–Tue');
    expect(weekdaysText([1, 2, 4, 5])).toBe('Mon, Tue, Thu and Fri');
  });
});

describe('progress', () => {
  it('resumes at the saved position, or from the start on a first visit or once past 90% of the video', () => {
    expect(resumeAt(null, 900)).toBe(0);
    expect(resumeAt(0, 900)).toBe(0);
    expect(resumeAt(312.6, 900)).toBe(312);
    expect(resumeAt(809, 900)).toBe(809);
    expect(resumeAt(810, 900)).toBe(0);
    expect(resumeAt(2000, 900)).toBe(0);
  });

  it('an adjusted practice leaves progress and the saved position exactly where they were', () => {
    const before = { positions: [1, 2, 3, 4, 5], done: new Set([1]), current: 2, finished: false };
    expect(completeLesson({ ...before, completed: 2, adjusted: true })).toEqual({
      moves: false,
      current: 2,
      done: 1,
      finished: false,
      finishedNow: false,
      newlyDone: false,
      resetPosition: false,
    });
    // Even the last lesson: an adjusted practice never finishes a course.
    expect(completeLesson({ positions: [1, 2], done: new Set([1]), current: 2, finished: false, completed: 2, adjusted: true })).toMatchObject({ finished: false, finishedNow: false });
  });

  it('a completion marks the lesson done once, moves on and finishes the course when every lesson is done', () => {
    const positions = [1, 2, 3];
    const first = completeLesson({ positions, done: new Set(), current: 1, finished: false, completed: 1, adjusted: false });
    expect(first).toEqual({ moves: true, current: 2, done: 1, finished: false, finishedNow: false, newlyDone: true, resetPosition: true });
    // Repeating a done lesson counts nothing again and keeps the place.
    expect(completeLesson({ positions, done: new Set([1]), current: 2, finished: false, completed: 1, adjusted: false })).toMatchObject({ current: 2, done: 1, newlyDone: false });
    // Doing a later lesson first: on to the next one not done after it, else the first not done.
    expect(completeLesson({ positions, done: new Set([1]), current: 2, finished: false, completed: 3, adjusted: false })).toMatchObject({ current: 2, done: 2, finished: false });
    const last = completeLesson({ positions, done: new Set([1, 2]), current: 3, finished: false, completed: 3, adjusted: false });
    expect(last).toMatchObject({ current: 3, done: 3, finished: true, finishedNow: true });
    // Repeating after finishing keeps it finished but does not finish it again.
    expect(completeLesson({ positions, done: new Set([1, 2, 3]), current: 3, finished: true, completed: 2, adjusted: false })).toMatchObject({ finished: true, finishedNow: false, current: 3 });
  });

  it('lesson states: all locked when the course is; else done, current and next', () => {
    const lessons = [
      { id: 'a', position: 1 },
      { id: 'b', position: 2 },
      { id: 'c', position: 3 },
    ];
    expect(lessonStates(lessons, { done: new Set(), current: null, locked: false })).toEqual(['current', 'next', 'next']);
    expect(lessonStates(lessons, { done: new Set(['a']), current: 2, locked: false })).toEqual(['done', 'current', 'next']);
    expect(lessonStates(lessons, { done: new Set(['a']), current: 2, locked: true })).toEqual(['locked', 'locked', 'locked']);
  });

  it('typical lesson length is the median, in minutes', () => {
    expect(typicalMinutes([900, 1200, 1200, 1500, 900])).toBe(20);
    expect(typicalMinutes([600, 1200])).toBe(15);
    expect(typicalMinutes([])).toBe(0);
  });
});

describe('Continue your practice (YogaCraft)', () => {
  const lessons = [
    { id: 'l1', position: 1 },
    { id: 'l2', position: 2 },
    { id: 'l3', position: 3 },
  ];
  const firstFree = { courseId: 'foundations', lessons };

  it('start: no current course, so the first free course at lesson 1', () => {
    expect(planContinue({ current: null, firstFree, lastRun: null, today: '2026-11-19' })).toEqual({ kind: 'start', courseId: 'foundations', lessonId: 'l1', nextLessonId: 'l2' });
    expect(planContinue({ current: null, firstFree: null, lastRun: null, today: '2026-11-19' })).toBeNull();
  });

  it('resume: the current lesson', () => {
    const current = { courseId: 'flow', lessons, progress: { current: 2, finished: false } };
    expect(planContinue({ current, firstFree, lastRun: null, today: '2026-11-19' })).toEqual({ kind: 'resume', courseId: 'flow', lessonId: 'l2', nextLessonId: 'l3' });
    // A lesson finished on an earlier day is not today's news.
    expect(planContinue({ current, firstFree, lastRun: { lessonId: 'l1', localDate: '2026-11-18' }, today: '2026-11-19' })).toMatchObject({ kind: 'resume', lessonId: 'l2' });
    // Started but nothing done yet.
    expect(planContinue({ current: { courseId: 'flow', lessons, progress: null }, firstFree, lastRun: null, today: '2026-11-19' })).toMatchObject({ kind: 'resume', lessonId: 'l1' });
  });

  it('finished: a lesson finished today, with the lesson to do next (none once the course is done)', () => {
    const current = { courseId: 'flow', lessons, progress: { current: 2, finished: false } };
    expect(planContinue({ current, firstFree, lastRun: { lessonId: 'l1', localDate: '2026-11-19' }, today: '2026-11-19' })).toEqual({
      kind: 'finished',
      courseId: 'flow',
      lessonId: 'l1',
      nextLessonId: 'l2',
    });
    const done = { courseId: 'flow', lessons, progress: { current: 3, finished: true } };
    expect(planContinue({ current: done, firstFree, lastRun: { lessonId: 'l3', localDate: '2026-11-19' }, today: '2026-11-19' })).toEqual({
      kind: 'finished',
      courseId: 'flow',
      lessonId: 'l3',
      nextLessonId: null,
    });
  });
});

describe('Your next workout (GymCraft)', () => {
  const lessons = [
    { id: 'g1', position: 1 },
    { id: 'g2', position: 2 },
  ];

  it('start with Gym Foundations at lesson 1, else continue the current lesson', () => {
    expect(planNextWorkout({ current: null, firstFree: { courseId: 'gym-foundations', lessons } })).toEqual({ kind: 'start', courseId: 'gym-foundations', lessonId: 'g1' });
    expect(planNextWorkout({ current: { courseId: 'gym-foundations', lessons, progress: { current: 2, finished: false } }, firstFree: null })).toEqual({
      kind: 'continue',
      courseId: 'gym-foundations',
      lessonId: 'g2',
    });
  });

  it('the next exercise is the first one with no set logged today, else the first one', () => {
    const steps = [{ exerciseSlug: undefined }, { exerciseSlug: 'goblet-squat' }, { exerciseSlug: 'push-up' }, { exerciseSlug: 'plank' }];
    expect(nextExerciseSlug(steps, new Set())).toBe('goblet-squat');
    expect(nextExerciseSlug(steps, new Set(['goblet-squat']))).toBe('push-up');
    expect(nextExerciseSlug(steps, new Set(['goblet-squat', 'push-up', 'plank']))).toBe('goblet-squat');
    expect(nextExerciseSlug([{ exerciseSlug: undefined }], new Set())).toBeNull();
  });

  it('a set belongs to an exercise when saved under its name or its slug', () => {
    const ex = { slug: 'goblet-squat', name: 'Goblet squat' };
    expect(setMatches('Goblet squat', ex)).toBe(true);
    expect(setMatches(' goblet SQUAT ', ex)).toBe(true);
    expect(setMatches('goblet-squat', ex)).toBe(true);
    expect(setMatches('Squat', ex)).toBe(false);
  });
});

describe("Adjust today's practice (FitCraft Intelligence, plain rules)", () => {
  let n = 0;
  const lesson = (over: Partial<PracticeCandidate> = {}): PracticeCandidate => ({
    lessonId: `l${++n}`,
    durationSeconds: 15 * 60,
    equipment: ['mat'],
    language: 'en',
    level: 'beginner',
    access: 'free',
    order: n,
    ...over,
  });
  const q = (over: Partial<Parameters<typeof matchPractice>[1]> = {}) => ({ minutes: 15, place: 'home' as const, equipment: ['mat' as const], ...over });

  it('fits the time with up to 2 minutes over', () => {
    expect(fitsMinutes({ durationSeconds: 17 * 60 }, 15)).toBe(true);
    expect(fitsMinutes({ durationSeconds: 17 * 60 + 1 }, 15)).toBe(false);
    const short = lesson({ durationSeconds: 10 * 60 });
    expect(matchPractice([lesson({ durationSeconds: 25 * 60 }), short], q(), false)?.lessonId).toBe(short.lessonId);
    expect(matchPractice([lesson({ durationSeconds: 25 * 60 })], q(), false)).toBeNull();
  });

  it('needs only the chosen equipment (none is always fine)', () => {
    expect(fitsEquipment({ equipment: ['none'] }, [])).toBe(true);
    expect(fitsEquipment({ equipment: [] }, [])).toBe(true);
    expect(fitsEquipment({ equipment: ['mat', 'blocks'] }, ['mat'])).toBe(false);
    expect(fitsEquipment({ equipment: ['mat', 'blocks'] }, ['mat', 'blocks', 'strap'])).toBe(true);
    const bodyweight = lesson({ equipment: ['none'] });
    expect(matchPractice([lesson({ equipment: ['mat', 'blocks'] }), bodyweight], q({ equipment: [] }), false)?.lessonId).toBe(bodyweight.lessonId);
  });

  it('home, travel and outdoors never need machines, a cable, a barbell or a bench unless chosen', () => {
    expect(fitsPlace({ equipment: ['bench', 'dumbbells'] }, 'home', ['dumbbells'])).toBe(false);
    expect(fitsPlace({ equipment: ['machines'] }, 'travel', [])).toBe(false);
    expect(fitsPlace({ equipment: ['barbell'] }, 'outdoors', ['barbell'])).toBe(true);
    expect(fitsPlace({ equipment: ['cable'] }, 'gym', [])).toBe(true);
    expect(fitsPlace({ equipment: ['dumbbells'] }, 'home', ['dumbbells'])).toBe(true);
    const machines = lesson({ equipment: ['machines'] });
    expect(matchPractice([machines], q({ place: 'travel', equipment: [] }), false)).toBeNull();
    expect(matchPractice([machines], q({ place: 'gym', equipment: ['machines'] }), false)?.lessonId).toBe(machines.lessonId);
  });

  it('the chosen language first, else English, else nothing', () => {
    const hindi = lesson({ language: 'hi' });
    const english = lesson({ language: 'en' });
    const kannada = lesson({ language: 'kn' });
    expect(matchPractice([english, hindi, kannada], q({ language: 'hi' }), false)).toMatchObject({ lessonId: hindi.lessonId, why: expect.arrayContaining(['In Hindi']) });
    expect(matchPractice([english, kannada], q({ language: 'ta' }), false)).toMatchObject({ lessonId: english.lessonId, why: expect.arrayContaining(['In English (no Tamil lesson fits)']) });
    expect(matchPractice([kannada], q({ language: 'ta' }), false)).toBeNull();
    // No language chosen: any language.
    expect(matchPractice([kannada], q(), false)?.lessonId).toBe(kannada.lessonId);
  });

  it('prefers unlocked, then the closest length, then the lower level', () => {
    const lockedPerfect = lesson({ access: 'premium', durationSeconds: 15 * 60 });
    const freeShort = lesson({ durationSeconds: 8 * 60 });
    expect(matchPractice([lockedPerfect, freeShort], q(), false)?.lessonId).toBe(freeShort.lessonId);
    // With Premium on, nothing is locked: the closest length wins.
    expect(matchPractice([lockedPerfect, freeShort], q(), true)?.lessonId).toBe(lockedPerfect.lessonId);
    const close = lesson({ durationSeconds: 14 * 60, level: 'intermediate' });
    const far = lesson({ durationSeconds: 9 * 60 });
    expect(matchPractice([far, close], q(), false)?.lessonId).toBe(close.lessonId);
    const advanced = lesson({ durationSeconds: 15 * 60, level: 'advanced' });
    const beginner = lesson({ durationSeconds: 15 * 60, level: 'beginner' });
    expect(matchPractice([advanced, beginner], q(), false)?.lessonId).toBe(beginner.lessonId);
    // Only locked lessons fit: still a match (the app shows the lock).
    expect(matchPractice([lockedPerfect], q(), false)?.lessonId).toBe(lockedPerfect.lessonId);
  });

  it('explains itself in plain lines', () => {
    expect(matchPractice([lesson({ equipment: ['none'], language: 'hi' })], q({ language: 'hi' }), false)?.why).toEqual(['Fits 15 minutes', 'No equipment', 'In Hindi', 'Beginner friendly']);
    expect(matchPractice([lesson({ equipment: ['mat', 'blocks'], level: 'intermediate' })], q({ equipment: ['mat', 'blocks'] }), false)?.why).toEqual([
      'Fits 15 minutes',
      'Uses your mat and blocks',
      'In English',
      'Intermediate level',
    ]);
  });
});

describe('teachers, shares and dates', () => {
  it('teacher titles come from the discipline; languages read codes or names', () => {
    expect(teacherTitle('yoga_instructor')).toBe('Yoga teacher');
    expect(teacherTitle('strength_coach')).toBe('Strength coach');
    expect(teacherTitle(null)).toBe('Expert');
    expect(teacherLanguages(['kn', 'en', 'hi'])).toEqual(['kn', 'en', 'hi']);
    expect(teacherLanguages(['English', 'Marathi', 'Hindi', 'Klingon', 'en'])).toEqual(['en', 'mr', 'hi']);
    expect(teacherLanguages(null)).toEqual([]);
  });

  it('a practice share reads "craft · level · Free/Premium"', () => {
    expect(practiceLine({ craft: 'yoga', level: 'beginner', access: 'free' })).toBe('YogaCraft · Beginner · Free');
    expect(practiceLine({ craft: 'gym', level: 'intermediate', access: 'premium' })).toBe('GymCraft · Intermediate · Premium');
  });

  it('only real calendar dates', () => {
    expect(isRealDate('2026-11-19')).toBe(true);
    expect(isRealDate('2026-02-30')).toBe(false);
    expect(isRealDate('19-11-2026')).toBe(false);
  });
});
