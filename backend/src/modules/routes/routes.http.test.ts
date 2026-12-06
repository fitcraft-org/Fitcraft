import { decodePolyline, encodePolyline, type LatLng } from '@fitcraft/geo';
import { ROUTE_PLANS_PER_DAY, type PersonalHeatmap, type PlannedRoute, type SavedRoute } from '@fitcraft/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { activities, privacyZones } from '../../db/schema';
import { caller, createTestApp, type Caller, type TestApp } from '../../test-utils/app';
import { MAPS_FETCH } from './routing';

/**
 * Maps in Record: saved routes (from your own activities, privacy-trimmed,
 * or planned), the Valhalla proxy (cache, daily limit, straight-line
 * fallback) and the personal heatmap. Nothing here reaches the network: the
 * maps fetch is a fake that answers like Valhalla.
 */

// A ~1.1 km line going east in Bengaluru.
const LINE: LatLng[] = Array.from({ length: 11 }, (_, i) => ({ lat: 12.97, lng: 77.59 + i * 0.001 }));
const valhalla = vi.fn(async (url: string, init?: RequestInit) => {
  if (!url.includes('valhalla')) return new Response('no tiles in tests', { status: 404 });
  const body = JSON.parse(String(init?.body)) as { locations: { lat: number; lon: number }[] };
  // Pretend the path wiggles a little between each pair of points.
  const legs = body.locations.slice(1).map((to, i) => {
    const from = body.locations[i]!;
    const mid = { lat: (from.lat + to.lat) / 2 + 0.0003, lng: (from.lon + to.lon) / 2 };
    return { shape: encodePolyline([{ lat: from.lat, lng: from.lon }, mid, { lat: to.lat, lng: to.lon }], 6) };
  });
  return new Response(JSON.stringify({ trip: { legs } }), { status: 200 });
});

let t: TestApp;
let me: Caller;
let other: Caller;
let runId: string;

async function addActivity(ownerId: string, line: LatLng[], o: { daysAgo?: number; deleted?: boolean } = {}) {
  const started = new Date(Date.now() - (o.daysAgo ?? 1) * 86_400_000);
  const [row] = await t.db
    .insert(activities)
    .values({
      ownerId,
      idempotencyKey: `route-${randomUUID()}`,
      sport: 'run',
      source: 'recorded',
      title: 'Morning run',
      startedAt: started,
      timeZone: 'Asia/Kolkata',
      localDate: started.toISOString().slice(0, 10),
      elapsedSeconds: 600,
      movingSeconds: 600,
      distanceM: 1100,
      elevationGainM: 12,
      polyline: encodePolyline(line),
      deletedAt: o.deleted ? new Date() : null,
    })
    .returning({ id: activities.id });
  return row!.id;
}

beforeAll(async () => {
  t = await createTestApp({ overrides: [[MAPS_FETCH, valhalla]] });
  me = await caller(t.app);
  other = await caller(t.app);
  await me.call('GET', '/me');
  await other.call('GET', '/me');
  runId = await addActivity(me.id, LINE);
}, 60_000);
afterAll(async () => t?.close());

describe('saved routes', () => {
  it('saves a route from your own activity, trimmed by your privacy zones', async () => {
    // Home at the start of the line.
    await t.db.insert(privacyZones).values({ ownerId: me.id, label: 'Home', lat: 12.97, lng: 77.59, radiusM: 250 });
    const res = await me.call<SavedRoute>('POST', '/routes', { name: 'River loop', source: 'activity', activityId: runId });
    expect(res.status, res.raw).toBe(201);
    expect(res.body).toMatchObject({ name: 'River loop', source: 'activity', activityId: runId, sport: 'run', climbM: 12, elevation: null });
    const pts = decodePolyline(res.body.polyline);
    expect(pts[0]!.lng).toBeGreaterThan(77.592); // the first ~250 m are hidden
    expect(res.body.distanceM).toBeGreaterThan(700);
    expect(res.body.distanceM).toBeLessThan(900);
    await t.db.delete(privacyZones);
  });

  it("refuses someone else's activity, and one with no route", async () => {
    expect((await other.call('POST', '/routes', { name: 'Not mine', source: 'activity', activityId: runId })).status).toBe(404);
    const [noMap] = await t.db
      .insert(activities)
      .values({ ownerId: me.id, idempotencyKey: `route-${randomUUID()}`, sport: 'yoga', source: 'manual', title: 'Yoga', startedAt: new Date(), timeZone: 'UTC', localDate: '2026-11-20', elapsedSeconds: 600, movingSeconds: 600 })
      .returning({ id: activities.id });
    const res = await me.call('POST', '/routes', { name: 'Yoga', source: 'activity', activityId: noMap!.id });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('no_route');
  });

  it('saves a planned route with its elevation and climb', async () => {
    const res = await me.call<SavedRoute>('POST', '/routes', {
      name: 'Hill reps',
      source: 'planned',
      polyline: encodePolyline(LINE),
      sport: 'run',
      elevation: [900, 905, 912, 908, 925],
    });
    expect(res.status, res.raw).toBe(201);
    expect(res.body).toMatchObject({ source: 'planned', activityId: null, climbM: 29, elevation: [900, 905, 912, 908, 925] });
    const bad = await me.call('POST', '/routes', { name: 'Broken', source: 'planned', polyline: '!!' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('invalid_route');
  });

  it('lists, renames and deletes only your own routes', async () => {
    const list = await me.call<SavedRoute[]>('GET', '/routes');
    expect(list.body.map((r) => r.name)).toEqual(['Hill reps', 'River loop']);
    expect((await other.call<SavedRoute[]>('GET', '/routes')).body).toEqual([]);

    const id = list.body[0]!.id;
    expect((await other.call('PATCH', `/routes/${id}`, { name: 'Mine now' })).status).toBe(404);
    const renamed = await me.call<SavedRoute>('PATCH', `/routes/${id}`, { name: 'Hill repeats' });
    expect(renamed.body.name).toBe('Hill repeats');
    expect((await me.call<SavedRoute>('GET', `/routes/${id}`)).body.name).toBe('Hill repeats');

    expect((await other.call('DELETE', `/routes/${id}`)).status).toBe(404);
    expect((await me.call('DELETE', `/routes/${id}`)).status).toBe(204);
    expect((await me.call<SavedRoute[]>('GET', '/routes')).body).toHaveLength(1);
  });
});

describe('route planner', () => {
  const points = [
    [77.59, 12.97],
    [77.6, 12.975],
  ];

  it('snaps through Valhalla, then answers the same plan from the cache', async () => {
    valhalla.mockClear();
    const res = await me.call<PlannedRoute>('POST', '/routes/plan', { points, profile: 'foot', loop: true });
    expect(res.status, res.raw).toBe(200);
    expect(res.body.snapped).toBe(true);
    expect(res.body.fallbackReason).toBeUndefined();
    // Loop: A → B → A, each leg with one wiggle point.
    expect(decodePolyline(res.body.polyline).length).toBeGreaterThanOrEqual(4);
    expect(res.body.distanceM).toBeGreaterThan(2000);
    expect(res.body.elevation).toBeNull(); // no terrain tiles in tests
    const routingCalls = valhalla.mock.calls.filter(([u]) => String(u).includes('valhalla')).length;
    expect(routingCalls).toBe(1);

    const again = await other.call<PlannedRoute>('POST', '/routes/plan', { points: [[77.59001, 12.97001], [77.60002, 12.975]], profile: 'foot', loop: true });
    expect(again.body).toEqual(res.body);
    expect(valhalla.mock.calls.filter(([u]) => String(u).includes('valhalla')).length).toBe(1);
  });

  it(`allows ${ROUTE_PLANS_PER_DAY} routing calls a day, then draws straight lines`, async () => {
    const planner = await caller(t.app);
    for (let i = 0; i < ROUTE_PLANS_PER_DAY; i++) {
      const res = await planner.call<PlannedRoute>('POST', '/routes/plan', { points: [[77.5 + i * 0.01, 12.9], [77.51 + i * 0.01, 12.91]], profile: 'bike' });
      expect(res.body.snapped).toBe(true);
    }
    const over = await planner.call<PlannedRoute>('POST', '/routes/plan', { points: [[78, 13], [78.01, 13.01]], profile: 'bike' });
    expect(over.status).toBe(200);
    expect(over.body).toMatchObject({ snapped: false, fallbackReason: 'limit', elevation: null, climbM: null });
    expect(decodePolyline(over.body.polyline)).toHaveLength(2);
    // A plan already in the cache is still snapped.
    const cached = await planner.call<PlannedRoute>('POST', '/routes/plan', { points: [[77.5, 12.9], [77.51, 12.91]], profile: 'bike' });
    expect(cached.body.snapped).toBe(true);
  });

  it('falls back to straight lines when routing does not answer', async () => {
    valhalla.mockImplementationOnce(async () => new Response('down', { status: 502 }));
    const res = await me.call<PlannedRoute>('POST', '/routes/plan', { points: [[10, 50], [10.01, 50.01], [10.02, 50]], profile: 'foot' });
    expect(res.body).toMatchObject({ snapped: false, fallbackReason: 'unavailable' });
    expect(decodePolyline(res.body.polyline)).toHaveLength(3);
    expect(res.body.distanceM).toBeGreaterThan(2500);
  });

  it('validates the points', async () => {
    expect((await me.call('POST', '/routes/plan', { points: [[77.59, 12.97]] })).status).toBe(400);
    expect((await me.call('POST', '/routes/plan', { points: [[200, 12.97], [77, 12]] })).status).toBe(400);
  });
});

describe('personal heatmap', () => {
  it('draws your own recent routes only, trimmed by your privacy zones', async () => {
    const person = await caller(t.app);
    await person.call('GET', '/me');
    await addActivity(person.id, LINE, { daysAgo: 3 });
    await addActivity(person.id, LINE.map((p) => ({ lat: p.lat + 0.01, lng: p.lng })), { daysAgo: 40 });
    await addActivity(person.id, LINE, { daysAgo: 400 }); // older than 12 months
    await addActivity(person.id, LINE, { deleted: true });
    await addActivity(other.id, LINE);

    const res = await person.call<PersonalHeatmap>('GET', '/me/heatmap');
    expect(res.status, res.raw).toBe(200);
    expect(res.body.activities).toBe(2);
    expect(res.body.polylines).toHaveLength(2);
    expect(res.body.distanceM).toBe(2200);
    expect(res.body.since).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const month = await person.call<PersonalHeatmap>('GET', '/me/heatmap?months=1');
    expect(month.body.activities).toBe(1);
    expect((await person.call('GET', '/me/heatmap?months=0')).status).toBe(400);

    // A zone around the whole first line hides it.
    await t.db.insert(privacyZones).values({ ownerId: person.id, label: 'Park', lat: 12.97, lng: 77.595, radiusM: 1000 });
    expect((await person.call<PersonalHeatmap>('GET', '/me/heatmap')).body.activities).toBe(1);
  });
});
