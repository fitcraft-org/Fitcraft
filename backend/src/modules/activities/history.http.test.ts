import { localDateOf, type Activity, type ActivityTotals, type Page } from '@fitcraft/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { member, type Member } from '../../test-utils/clubs';

/**
 * The Sports tab: your activity history with a sport or category filter
 * (the same cursor paging as before) and your totals, lifetime and this month
 * in your own time zone. Only ever your own activities.
 */

const TZ = 'Asia/Kolkata';
let t: TestApp;
let m: Member;
let created: Activity[] = [];

beforeAll(async () => {
  t = await createTestApp();
  m = await member(t, { timeZone: TZ });
  // A body weight, so each activity gets an energy estimate.
  expect((await m.call('PUT', '/me/body-metrics', { weightKg: 70 })).status).toBe(200);
  const log = async (sport: string, o: { minutes: number; km?: number; daysAgo?: number }) => {
    const res = await m.call<Activity>('POST', '/activities', {
      idempotencyKey: `history-${randomUUID()}`,
      sport,
      source: 'manual',
      startedAt: new Date(Date.now() - (o.daysAgo ?? 0) * 86_400_000 - 2 * 3_600_000).toISOString(),
      timeZone: TZ,
      elapsedSeconds: o.minutes * 60,
      distanceMeters: o.km ? o.km * 1000 : undefined,
    });
    expect(res.status, res.raw).toBe(201);
    return res.body;
  };
  // Oldest first, so the history (newest first) is the reverse.
  created = [
    await log('run', { minutes: 50, km: 9, daysAgo: 70 }),
    await log('walk', { minutes: 40, km: 3.5 }),
    await log('yoga', { minutes: 20 }),
    await log('gym', { minutes: 45 }),
    await log('run', { minutes: 30, km: 5 }),
  ];
  // Someone else's run never counts.
  const other = await member(t);
  const res = await other.call('POST', '/activities', {
    idempotencyKey: `history-${randomUUID()}`,
    sport: 'run',
    source: 'manual',
    startedAt: new Date(Date.now() - 3_600_000).toISOString(),
    timeZone: TZ,
    elapsedSeconds: 3600,
    distanceMeters: 12_000,
    visibility: 'everyone',
  });
  expect(res.status).toBe(201);
}, 90_000);
afterAll(async () => t?.close());

const history = async (query = '') => {
  const res = await m.call<Page<Activity>>('GET', `/activities${query}`);
  expect(res.status, res.raw).toBe(200);
  return res.body;
};

describe('activity history', () => {
  it('all of your activities, newest first, or one sport or category', async () => {
    expect((await history()).items.map((a) => a.sport)).toEqual(['run', 'gym', 'yoga', 'walk', 'run']);
    expect((await history('?sport=run')).items.map((a) => a.id)).toEqual([created[4]!.id, created[0]!.id]);
    expect((await history('?category=outdoor')).items.map((a) => a.sport)).toEqual(['run', 'walk', 'run']);
    expect((await history('?category=strength')).items.map((a) => a.sport)).toEqual(['gym']);
    expect((await history('?category=mind_body')).items.map((a) => a.sport)).toEqual(['yoga']);
    // Both filters apply.
    expect((await history('?sport=yoga&category=outdoor')).items).toEqual([]);
    expect((await history('?sport=run&category=outdoor')).items).toHaveLength(2);
    expect((await m.call('GET', '/activities?sport=moonwalk')).status).toBe(400);
    expect((await m.call('GET', '/activities?category=space')).status).toBe(400);
  });

  it('pages with the same cursor as before', async () => {
    const first = await history('?category=outdoor&limit=2');
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await history(`?category=outdoor&limit=2&cursor=${first.nextCursor}`);
    expect(second.items.map((a) => a.id)).toEqual([created[0]!.id]);
    expect(second.nextCursor).toBeNull();
  });
});

describe('activity totals', () => {
  it('lifetime and this month (your time zone), for the same filters, only your own', async () => {
    const thisMonth = localDateOf(new Date(), TZ).slice(0, 7);
    const sum = (list: Activity[]) => {
      const month = list.filter((a) => a.localDate.startsWith(thisMonth));
      return {
        activities: list.length,
        movingSeconds: list.reduce((s, a) => s + a.movingSeconds, 0),
        distanceM: list.reduce((s, a) => s + a.distanceM, 0),
        month: { activities: month.length, movingSeconds: month.reduce((s, a) => s + a.movingSeconds, 0), distanceM: month.reduce((s, a) => s + a.distanceM, 0) },
      };
    };
    const totals = async (query = '') => {
      const res = await m.call<ActivityTotals>('GET', `/activities/totals${query}`);
      expect(res.status, res.raw).toBe(200);
      return res.body;
    };

    const all = await totals();
    expect(all).toMatchObject({ ...sum(created), elevationGainM: 0 });
    expect(all.activities).toBe(5);
    expect(all.distanceM).toBe(17_500);
    // The 70-day-old run is never in this month.
    expect(all.month.activities).toBeLessThanOrEqual(4);
    // Energy adds up the estimates; it is null only when no activity has one (below, for racket sports).
    expect(created.every((a) => a.kcalEstimate != null && a.kcalEstimate > 0)).toBe(true);
    expect(all.kcalEstimate).toBe(created.reduce((s, a) => s + a.kcalEstimate!, 0));

    const runs = created.filter((a) => a.sport === 'run');
    expect(await totals('?sport=run')).toMatchObject(sum(runs));
    expect(await totals('?category=outdoor')).toMatchObject(sum(created.filter((a) => a.sport === 'run' || a.sport === 'walk')));
    expect(await totals('?category=racket')).toEqual({ activities: 0, movingSeconds: 0, distanceM: 0, elevationGainM: 0, kcalEstimate: null, month: { activities: 0, movingSeconds: 0, distanceM: 0 } });
    expect((await m.call('GET', '/activities/totals?sport=moonwalk')).status).toBe(400);

    // A deleted activity no longer counts.
    expect((await m.call('DELETE', `/activities/${created[2]!.id}`)).status).toBe(204);
    expect((await totals()).activities).toBe(4);
    expect((await totals('?category=mind_body')).activities).toBe(0);
  });
});
