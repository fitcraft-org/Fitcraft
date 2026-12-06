import { addDays, localDateOf, type CraftHome, type CraftSchedule, type LiveClass } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { liveClasses, liveClassSeries } from '../../db/schema';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { member } from '../../test-utils/clubs';
import { addClass, addSeries, addTeacher, noonZone } from '../../test-utils/crafts';

/**
 * Live yoga and gym classes over HTTP: the class clock, who may join, the
 * meeting link and the replay, reminders for a class and a weekly series,
 * the tab home's live card and the schedule in the member's own time zone.
 */

const MIN = 60_000;
let t: TestApp;
let yogaTeacher: string;
let gymTeacher: string;

beforeAll(async () => {
  t = await createTestApp();
  yogaTeacher = await addTeacher(t.db, { name: 'Class Teacher', discipline: 'yoga_instructor', languages: ['kn', 'en'] });
  gymTeacher = await addTeacher(t.db, { name: 'Class Coach', discipline: 'strength_coach', languages: ['en'] });
}, 90_000);
afterAll(async () => t?.close());
// Each test lays out its own classes.
beforeEach(async () => {
  await t.db.delete(liveClasses);
  await t.db.delete(liveClassSeries);
});

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}
const code = (res: { status: number; body: unknown }) => (res.body as { error?: { code: string } } | null)?.error?.code ?? `status ${res.status}`;
const inMinutes = (n: number) => new Date(Date.now() + n * MIN);

describe('a live class', () => {
  it('runs on the session clock; the link only for eligible members while open or live, the replay only once ended', async () => {
    const m = await member(t);
    const premium = await member(t, { premium: true });
    const replay = 'https://videos.fitcraft-test.invalid/replay.mp4';
    const freeLive = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(-5), language: 'kn' });
    const premiumOpen = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(5), access: 'premium' });
    const upcoming = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(120) });
    const endedFree = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(-120), replayUrl: replay });
    const endedPremium = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(-120), access: 'premium', replayUrl: replay });
    const cancelled = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(-5), cancelled: true });
    const get = (who: typeof m, id: string) => who.call<LiveClass>('GET', `/classes/${id}`).then((r) => ok(r));

    expect(await get(m, freeLive.id)).toMatchObject({
      craft: 'yoga',
      state: 'live',
      access: 'free',
      accessLine: 'Free',
      language: 'kn',
      eligible: true,
      ineligibleReason: null,
      joinUrl: freeLive.meetingUrl,
      replayUrl: null,
      reminded: false,
      series: null,
      sample: false,
      teacher: { title: 'Yoga teacher', languages: ['kn', 'en'], user: { id: yogaTeacher } },
    });
    expect(await get(m, premiumOpen.id)).toMatchObject({ state: 'open', accessLine: 'Premium members', eligible: false, ineligibleReason: 'Premium members only', joinUrl: null });
    expect(await get(premium, premiumOpen.id)).toMatchObject({ state: 'open', eligible: true, joinUrl: premiumOpen.meetingUrl });
    expect(await get(m, upcoming.id)).toMatchObject({ state: 'upcoming', eligible: true, joinUrl: null });
    expect(await get(m, endedFree.id)).toMatchObject({ state: 'ended', joinUrl: null, replayUrl: replay });
    expect(await get(m, endedPremium.id)).toMatchObject({ state: 'ended', eligible: false, replayUrl: null });
    expect(await get(premium, endedPremium.id)).toMatchObject({ state: 'ended', replayUrl: replay });
    expect(await get(m, cancelled.id)).toMatchObject({ state: 'cancelled', joinUrl: null });

    // The teacher of a premium class may always join it.
    const teacher = await member(t, { expert: 'verified', discipline: 'yoga_instructor' });
    const own = await addClass(t.db, { craft: 'yoga', teacherId: teacher.id, startsAt: inMinutes(-1), access: 'premium' });
    expect(await get(teacher, own.id)).toMatchObject({ eligible: true, joinUrl: own.meetingUrl });

    expect((await m.call('GET', `/classes/${randomUUID()}`)).status).toBe(404);
    expect((await m.call('GET', '/classes/not-a-uuid')).status).toBe(400);
  });
});

describe('the tab home', () => {
  it('live now, else the next class today, else the next one this week; laterToday counts the rest of today', async () => {
    const zone = noonZone();
    const m = await member(t, { timeZone: zone });
    const live = async () => {
      const h = ok(await m.call<CraftHome>('GET', '/crafts/yoga/home'));
      return { id: h.live?.id ?? null, laterToday: h.laterToday };
    };
    expect(await live()).toEqual({ id: null, laterToday: 0 });

    const in3days = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(3 * 24 * 60) });
    await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(8 * 24 * 60) });
    expect(await live()).toEqual({ id: in3days.id, laterToday: 0 });

    const later = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(120) });
    expect(await live()).toEqual({ id: later.id, laterToday: 0 });
    await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(180) });
    // Cancelled and ended classes never count.
    await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(150), cancelled: true });
    await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(-90) });
    expect(await live()).toEqual({ id: later.id, laterToday: 1 });

    const now = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(-10) });
    expect(await live()).toEqual({ id: now.id, laterToday: 2 });
    // GymCraft has its own classes.
    expect(ok(await m.call<CraftHome>('GET', '/crafts/gym/home')).live).toBeNull();
  });
});

describe('reminders', () => {
  it('a class reminder on and off; never for a class that is over', async () => {
    const m = await member(t);
    const other = await member(t);
    const c = await addClass(t.db, { craft: 'gym', teacherId: gymTeacher, startsAt: inMinutes(60) });
    expect(ok(await m.call<LiveClass>('POST', `/classes/${c.id}/remind`, { on: true })).reminded).toBe(true);
    expect(ok(await m.call<LiveClass>('POST', `/classes/${c.id}/remind`, { on: true })).reminded).toBe(true);
    expect(ok(await m.call<LiveClass>('GET', `/classes/${c.id}`)).reminded).toBe(true);
    // Reminders are your own.
    expect(ok(await other.call<LiveClass>('GET', `/classes/${c.id}`)).reminded).toBe(false);
    expect(ok(await m.call<LiveClass>('POST', `/classes/${c.id}/remind`, { on: false })).reminded).toBe(false);
    expect(ok(await m.call<LiveClass>('GET', `/classes/${c.id}`)).reminded).toBe(false);

    const ended = await addClass(t.db, { craft: 'gym', teacherId: gymTeacher, startsAt: inMinutes(-120) });
    expect(code(await m.call('POST', `/classes/${ended.id}/remind`, { on: true }))).toBe('class_over');
    expect(ok(await m.call<LiveClass>('POST', `/classes/${ended.id}/remind`, { on: false })).reminded).toBe(false);
    expect((await m.call('POST', `/classes/${c.id}/remind`, {})).status).toBe(400);
  });

  it('a series reminder covers the series and returns its next class', async () => {
    const m = await member(t, { timeZone: 'Asia/Kolkata' });
    const series = await addSeries(t.db, { craft: 'yoga', teacherId: yogaTeacher, weekdays: [1, 2, 3, 4, 5, 6, 7], localTime: '06:30', timeZone: 'Asia/Kolkata', title: 'Daily dawn' });
    const on = ok(await m.call<LiveClass>('POST', `/class-series/${series.id}/remind`, { on: true }));
    expect(on).toMatchObject({ title: 'Daily dawn', reminded: false, series: { id: series.id, line: 'Every day at 06:30', reminded: true } });
    expect(new Date(on.startsAt).getTime()).toBeGreaterThan(Date.now() - 30 * MIN);
    // Every class of the series shows the series reminder.
    const schedule = ok(await m.call<CraftSchedule>('GET', '/crafts/yoga/schedule'));
    const classes = schedule.days.flatMap((d) => d.classes);
    expect(classes.length).toBeGreaterThanOrEqual(6);
    expect(classes.every((c) => c.series?.reminded === true)).toBe(true);

    const off = ok(await m.call<LiveClass>('POST', `/class-series/${series.id}/remind`, { on: false }));
    expect(off).toMatchObject({ id: on.id, series: { reminded: false } });
    expect((await m.call('POST', `/class-series/${randomUUID()}/remind`, { on: true })).status).toBe(404);
  });
});

describe('the schedule', () => {
  it("lists each day in the member's time zone, with language, level and access filters and the languages present", async () => {
    const zone = noonZone();
    const m = await member(t, { timeZone: zone });
    const today = localDateOf(new Date(), zone);
    const todayKn = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(60), language: 'kn' });
    const tomorrowHi = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(24 * 60), language: 'hi', level: 'intermediate', access: 'premium' });
    const day2En = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(2 * 24 * 60), language: 'en' });
    const day8 = await addClass(t.db, { craft: 'yoga', teacherId: yogaTeacher, startsAt: inMinutes(8 * 24 * 60), language: 'ta' });
    await addClass(t.db, { craft: 'gym', teacherId: gymTeacher, startsAt: inMinutes(90) });

    const s = ok(await m.call<CraftSchedule>('GET', '/crafts/yoga/schedule'));
    expect(s).toMatchObject({ craft: 'yoga', timeZone: zone, languages: ['en', 'hi', 'kn'] });
    expect(s.days.map((d) => d.localDate)).toEqual(Array.from({ length: 7 }, (_, i) => addDays(today, i)));
    expect(s.days.map((d) => d.classes.map((c) => c.id))).toEqual([[todayKn.id], [tomorrowHi.id], [day2En.id], [], [], [], []]);
    expect(s.days[1]!.classes[0]).toMatchObject({ eligible: false, ineligibleReason: 'Premium members only' });

    const ids = async (query: string) => ok(await m.call<CraftSchedule>('GET', `/crafts/yoga/schedule?${query}`)).days.flatMap((d) => d.classes.map((c) => c.id));
    expect(await ids('language=hi')).toEqual([tomorrowHi.id]);
    expect(await ids('level=beginner')).toEqual([todayKn.id, day2En.id]);
    expect(await ids('access=premium')).toEqual([tomorrowHi.id]);
    expect(await ids('days=14')).toEqual([todayKn.id, tomorrowHi.id, day2En.id, day8.id]);
    expect(await ids(`from=${addDays(today, 1)}&days=1`)).toEqual([tomorrowHi.id]);
    // Filters never hide the language choices.
    expect(ok(await m.call<CraftSchedule>('GET', '/crafts/yoga/schedule?language=hi')).languages).toEqual(['en', 'hi', 'kn']);
    expect(ok(await m.call<CraftSchedule>('GET', '/crafts/gym/schedule')).days[0]!.classes).toHaveLength(1);

    expect(code(await m.call('GET', '/crafts/yoga/schedule?from=2026-02-30'))).toBe('invalid_date');
    expect((await m.call('GET', '/crafts/yoga/schedule?days=15')).status).toBe(400);
    expect((await m.call('GET', '/crafts/yoga/schedule?timeZone=Mars/Olympus')).status).toBe(400);
  });

  it('days follow the time zone asked for: a late class is on the next day further east', async () => {
    const m = await member(t, { timeZone: 'UTC' });
    const tomorrow = addDays(localDateOf(new Date(), 'UTC'), 1);
    // 23:30 UTC tomorrow is 13:30 the day after in Kiritimati (UTC+14).
    const late = await addClass(t.db, { craft: 'gym', teacherId: gymTeacher, startsAt: new Date(`${tomorrow}T23:30:00Z`) });
    const utc = ok(await m.call<CraftSchedule>('GET', `/crafts/gym/schedule?from=${tomorrow}&days=1`));
    expect(utc.days[0]!.classes.map((c) => c.id)).toEqual([late.id]);
    const east = ok(await m.call<CraftSchedule>('GET', `/crafts/gym/schedule?from=${tomorrow}&days=2&timeZone=Pacific/Kiritimati`));
    expect(east).toMatchObject({ timeZone: 'Pacific/Kiritimati' });
    expect(east.days.map((d) => [d.localDate, d.classes.map((c) => c.id)])).toEqual([
      [tomorrow, []],
      [addDays(tomorrow, 1), [late.id]],
    ]);
  });

  it('a weekly series makes its classes ahead, once, in its own time zone', async () => {
    const m = await member(t, { timeZone: 'Asia/Kolkata' });
    const series = await addSeries(t.db, { craft: 'gym', teacherId: gymTeacher, weekdays: [2, 4], localTime: '18:30', timeZone: 'Asia/Kolkata', access: 'premium', title: 'Clinic' });
    const read = async () => ok(await m.call<CraftSchedule>('GET', '/crafts/gym/schedule?days=14')).days.flatMap((d) => d.classes);
    const first = await read();
    expect(first.length).toBeGreaterThanOrEqual(3);
    expect(first.length).toBeLessThanOrEqual(5);
    expect(first.every((c) => c.title === 'Clinic' && c.access === 'premium' && c.series?.line === 'Tue and Thu at 18:30')).toBe(true);
    // 18:30 in India is 13:00 UTC.
    expect(first.every((c) => c.startsAt.endsWith('T13:00:00.000Z'))).toBe(true);
    expect((await read()).map((c) => c.id)).toEqual(first.map((c) => c.id));
    // Made once: one class per start time, however often the schedule is read.
    const made = await t.db.select().from(liveClasses).where(eq(liveClasses.seriesId, series.id));
    expect(new Set(made.map((c) => c.startsAt.getTime())).size).toBe(made.length);
    expect(made.length).toBeGreaterThanOrEqual(first.length);
  });
});
