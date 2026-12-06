import { readFileSync } from 'node:fs';
import path from 'node:path';
import { nutrientsForGrams } from '@fitcraft/nutrition';
import { localDateOf, type DaySummary, type Journey, type LifeStory, type PersonalHeatmap, type ReelCollection, type SavedRoute, type UsualMeal, type VaultSummary, type Win } from '@fitcraft/shared';
import { and, eq, inArray, isNotNull, ne } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  activities,
  aiFoodEstimates,
  challenges,
  foodEntries,
  foods,
  lifeStories,
  postSaves,
  posts,
  reelCollectionItems,
  reelCollections,
  routes,
  stories,
  userFoodPortions,
  users,
  waterLogs,
  web3Ledger,
  web3MarathonEntries,
  web3Marathons,
} from '../../db/schema';
import { seedDemoCommunity } from '../../db/seed/demo';
import { scoreTgif } from '../vault/economy';
import { DEMO_DIARIES, DEMO_FOOD_REFS, learnPortions } from '../../db/seed/demo-food';
import { DEMO_HISTORY } from '../../db/seed/demo-history';
import { DEMO_PHOTOS } from '../../db/seed/demo-media';
import { DEMO_PLANNED_ROUTES, DEMO_REEL_COLLECTIONS, DEMO_ROUTES, DEMO_SHOWCASE } from '../../db/seed/demo-showcase';
import { demoId } from '../../db/seed/demo-util';
import { buildCatalog } from '../../db/seed/foods-catalog';
import { caller, createTestApp, type Caller, type TestApp } from '../../test-utils/app';
import { addFortyDayProgram } from '../../test-utils/clubs';
import { seedTestFoods } from '../../test-utils/foods';

/**
 * The demo seed's lived-in screens: https photos credited in
 * docs/credits-demo.json, a year of history for two members, saved and
 * planned routes, food diaries with water, reel collections and the investor
 * showcase member. Run twice against the in-memory database (as re-running
 * the seed would), then read through the API as each member.
 */

let t: TestApp;
let first: Record<string, string[]>;

interface CreditItem {
  key: string;
  group: string;
  url: string | null;
  pageUrl: string;
  creator: string;
  licence: string;
  alt: string;
}
const credits = JSON.parse(readFileSync(path.resolve(__dirname, '../../../../docs/credits-demo.json'), 'utf8')) as { items: CreditItem[]; licences: Record<string, string> };
const creditUrls = new Set(credits.items.flatMap((i) => (i.url ? [i.url] : [])));
const https = (u: string | null | undefined) => !!u && /^https:\/\/\S+$/.test(u);

const idOf = async (handle: string) => (await t.db.select({ id: users.id }).from(users).where(eq(users.handle, handle)))[0]!.id;
const as = async (handle: string): Promise<Caller> => caller(t.app, await idOf(handle));
function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}

/** The ids (or keys) of everything this part of the seed writes, sorted. */
async function snapshot(): Promise<Record<string, string[]>> {
  const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();
  const demoUsers = t.db.select({ id: users.id }).from(users).where(eq(users.isDemo, true));
  return {
    routes: ids(await t.db.select({ id: routes.id }).from(routes)),
    entries: ids(await t.db.select({ id: foodEntries.id }).from(foodEntries)),
    estimates: ids(await t.db.select({ id: aiFoodEstimates.id }).from(aiFoodEstimates)),
    water: ids(await t.db.select({ id: waterLogs.id }).from(waterLogs)),
    portions: (await t.db.select().from(userFoodPortions)).map((p) => `${p.userId}:${p.foodId}:${p.grams}:${p.times}`).sort(),
    collections: ids(await t.db.select({ id: reelCollections.id }).from(reelCollections)),
    collectionItems: (await t.db.select().from(reelCollectionItems)).map((i) => `${i.collectionId}:${i.postId}`).sort(),
    ledger: ids(await t.db.select({ id: web3Ledger.id }).from(web3Ledger).where(inArray(web3Ledger.userId, demoUsers))),
    activities: ids(await t.db.select({ id: activities.id }).from(activities)),
    stories: ids(await t.db.select({ id: stories.id }).from(stories)),
  };
}

beforeAll(async () => {
  t = await createTestApp();
  await addFortyDayProgram(t.db);
  // The base seed's foods the diaries use (real catalog values) and its Move 20 challenge.
  await seedTestFoods(t.db, DEMO_FOOD_REFS);
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  await t.db.insert(challenges).values({
    slug: 'move-20',
    title: 'Move 20',
    description: 'Be active on 20 days within 30 days.',
    kind: 'consistency',
    organiser: 'FitCraft',
    startsAt: start,
    endsAt: new Date(start.getTime() + 30 * 86_400_000),
    timeZone: 'Asia/Kolkata',
    rules: { qualifyingSports: ['run', 'walk'], qualifyingSources: ['recorded'], minMinutes: 20, dailyCap: 1, targetDays: 20 },
    rulesVersion: '2026-10-v1',
    state: 'published',
  } as typeof challenges.$inferInsert);
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await seedDemoCommunity(t.db);
  first = await snapshot();
  await seedDemoCommunity(t.db);
  log.mockRestore();
}, 300_000);
afterAll(async () => t?.close());

describe('demo seed: photos, history, routes, food and the showcase member', () => {
  it('writes the same rows with the same ids on every run', async () => {
    const second = await snapshot();
    expect(second).toEqual(first);
    for (const [k, v] of Object.entries(first)) if (k !== 'ledger') expect(v.length, k).toBeGreaterThan(0);
    expect(first.ledger!.length).toBeGreaterThan(0);
  });

  it('everything belongs to sample members and is labelled sample', async () => {
    const owners = async (rows: Promise<{ ownerId: string }[]>) => [...new Set((await rows).map((r) => r.ownerId))];
    const all = [
      ...(await owners(t.db.select({ ownerId: routes.ownerId }).from(routes))),
      ...(await owners(t.db.select({ ownerId: foodEntries.ownerId }).from(foodEntries))),
      ...(await owners(t.db.select({ ownerId: aiFoodEstimates.ownerId }).from(aiFoodEstimates))),
      ...(await owners(t.db.select({ ownerId: waterLogs.ownerId }).from(waterLogs))),
      ...(await owners(t.db.select({ ownerId: userFoodPortions.userId }).from(userFoodPortions))),
      ...(await owners(t.db.select({ ownerId: reelCollections.ownerId }).from(reelCollections))),
      ...(await owners(t.db.select({ ownerId: postSaves.userId }).from(postSaves))),
      ...(await owners(t.db.select({ ownerId: activities.ownerId }).from(activities))),
    ];
    const rows = await t.db.select({ id: users.id, isDemo: users.isDemo, avatarKey: users.avatarKey }).from(users).where(inArray(users.id, [...new Set(all)]));
    expect(rows.length).toBe(new Set(all).size);
    expect(rows.every((u) => u.isDemo)).toBe(true);
    // Every post and story of a sample member is sample content; avatars stay initials.
    const demoIds = (await t.db.select({ id: users.id, avatarKey: users.avatarKey }).from(users).where(eq(users.isDemo, true)));
    expect(demoIds.every((u) => u.avatarKey == null)).toBe(true);
    const ids = demoIds.map((u) => u.id);
    expect((await t.db.select({ isDemo: posts.isDemo }).from(posts).where(inArray(posts.authorId, ids))).every((p) => p.isDemo)).toBe(true);
    expect((await t.db.select({ isDemo: stories.isDemo }).from(stories).where(inArray(stories.authorId, ids))).every((s) => s.isDemo)).toBe(true);
    // The estimates say they are samples: no model call, no photo kept.
    expect((await t.db.select().from(aiFoodEstimates)).every((e) => e.model === 'sample' && e.photoKey == null && e.confirmed)).toBe(true);
  });

  it('photos are https stock media, each one credited in docs/credits-demo.json', async () => {
    // The media file and the credits agree, and every credit has its creator, page, licence and alt text.
    const community = credits.items.filter((i) => i.group === 'community');
    expect(community.map((i) => i.key).sort()).toEqual(Object.keys(DEMO_PHOTOS).sort());
    for (const [file, url] of Object.entries(DEMO_PHOTOS)) {
      expect(https(url), file).toBe(true);
      expect(community.find((i) => i.key === file)?.url, file).toBe(url);
    }
    for (const i of credits.items) {
      expect(i.creator && i.pageUrl.startsWith('https://') && i.alt, i.key).toBeTruthy();
      expect(credits.licences[i.licence], i.key).toBeDefined();
    }
    // In the database: covers, photo posts and photo stories use only those URLs.
    const demo = t.db.select({ id: users.id }).from(users).where(eq(users.isDemo, true));
    const covers = (await t.db.select({ coverKey: users.coverKey }).from(users).where(and(eq(users.isDemo, true), isNotNull(users.coverKey)))).map((u) => u.coverKey!);
    const postMedia = (await t.db.select({ mediaKeys: posts.mediaKeys }).from(posts).where(and(inArray(posts.authorId, demo), ne(posts.type, 'reel')))).flatMap((p) => p.mediaKeys);
    const storyMedia = (await t.db.select({ mediaKey: stories.mediaKey }).from(stories).where(isNotNull(stories.mediaKey))).map((s) => s.mediaKey!);
    expect(covers.length).toBeGreaterThanOrEqual(9);
    expect(postMedia.length).toBeGreaterThanOrEqual(9);
    expect(storyMedia.length).toBeGreaterThanOrEqual(5);
    for (const u of [...covers, ...postMedia, ...storyMedia]) expect(creditUrls.has(u), u).toBe(true);
    // No photo post fell back to text: the photo stories are photo stories.
    expect((await t.db.select({ kind: stories.kind }).from(stories).where(isNotNull(stories.mediaKey))).every((s) => s.kind === 'photo')).toBe(true);
  });

  it('two members have a year of GPS history in their city, and a heatmap that shows it', async () => {
    for (const h of DEMO_HISTORY) {
      const me = await as(h.handle);
      const map = ok(await me.call<PersonalHeatmap>('GET', '/me/heatmap?months=12'));
      expect(map.activities, h.handle).toBeGreaterThanOrEqual(30);
      expect(map.polylines.length).toBe(map.activities);
      expect(map.distanceM).toBeGreaterThan(500_000);
      const acts = await t.db.select().from(activities).where(eq(activities.ownerId, await idOf(h.handle)));
      const startedDays = acts.map((a) => (Date.now() - a.startedAt.getTime()) / 86_400_000);
      expect(Math.max(...startedDays), h.handle).toBeGreaterThan(300);
      // Nothing in the future, and each GPS run at a running pace (4:30 to 7:30 per km).
      for (const a of acts) {
        expect(a.startedAt.getTime() + a.elapsedSeconds * 1000).toBeLessThanOrEqual(Date.now());
        if (a.sport === 'run' && a.distanceM > 0) {
          const pace = a.movingSeconds / (a.distanceM / 1000);
          expect(pace, a.title).toBeGreaterThan(270);
          expect(pace, a.title).toBeLessThan(450);
        }
      }
    }
    // Karan's first half marathon distance is still the 21.2 km run his story tells.
    const karanRuns = await t.db.select().from(activities).where(and(eq(activities.ownerId, await idOf('karan.marathon')), eq(activities.sport, 'run')));
    expect(karanRuns.filter((a) => a.distanceM >= 21_097).map((a) => a.id)).toEqual([demoId('activity:4')]);
    // Their sample TGIF results are what the marathon's own rule gives on their own rows (both tiers, same Friday).
    for (const h of DEMO_HISTORY) {
      const userId = await idOf(h.handle);
      const acts = await t.db.select().from(activities).where(eq(activities.ownerId, userId));
      const results = await t.db.select({ slug: web3Marathons.slug, score: web3MarathonEntries.score }).from(web3MarathonEntries).innerJoin(web3Marathons, eq(web3Marathons.id, web3MarathonEntries.marathonId)).where(and(eq(web3MarathonEntries.userId, userId), eq(web3Marathons.format, 'tgif')));
      expect(results.length, h.handle).toBeGreaterThan(0);
      for (const r of results) expect(scoreTgif(acts, r.slug.slice(-10)).score, `${h.handle} ${r.slug}`).toBe(r.score);
    }
    // Lucía's history draws a heatmap too.
    expect(ok(await (await as('lucia.walks')).call<PersonalHeatmap>('GET', '/me/heatmap?months=12')).activities).toBeGreaterThanOrEqual(30);
  });

  it('saved routes are copied from their owners’ own activities; one planned route on real paths', async () => {
    const rows = await t.db.select().from(routes);
    expect(rows).toHaveLength(DEMO_ROUTES.length + DEMO_PLANNED_ROUTES.length);
    for (const r of rows.filter((x) => x.source === 'activity')) {
      const [a] = await t.db.select().from(activities).where(eq(activities.id, r.activityId!));
      expect(a!.ownerId, r.name).toBe(r.ownerId);
      expect(r.sport, r.name).toBe(a!.sport);
      // Copied from the line: about the activity's length.
      expect(Math.abs(r.distanceM - a!.distanceM) / a!.distanceM, r.name).toBeLessThan(0.05);
      expect(r.createdAt.getTime()).toBeGreaterThanOrEqual(a!.createdAt.getTime() - 60_000);
    }
    // Every sample member with a GPS activity keeps one to three routes from them.
    const gpsOwners = [...new Set((await t.db.select({ ownerId: activities.ownerId }).from(activities).where(isNotNull(activities.polyline))).map((a) => a.ownerId))];
    for (const ownerId of gpsOwners) {
      const n = rows.filter((r) => r.ownerId === ownerId && r.source === 'activity').length;
      expect(n, ownerId).toBeGreaterThanOrEqual(1);
      expect(n, ownerId).toBeLessThanOrEqual(3);
    }
    // Private: the owner sees them; another member gets 404.
    const karan = await as(DEMO_SHOWCASE.handle);
    const mine = ok(await karan.call<SavedRoute[]>('GET', '/routes'));
    expect(mine.map((r) => r.name).sort()).toEqual([...DEMO_ROUTES.filter((r) => r.who === 'karan.marathon').map((r) => r.name), ...DEMO_PLANNED_ROUTES.map((p) => p.name)].sort());
    const planned = mine.find((r) => r.source === 'planned')!;
    expect(planned).toMatchObject({ sport: 'run', activityId: null });
    expect(planned.distanceM).toBeGreaterThan(10_000);
    const lucia = await as('lucia.walks');
    expect((await lucia.call('GET', `/routes/${planned.id}`)).status).toBe(404);
  });

  it('food diaries: real catalog foods, nutrients from the catalog, photo estimates, usual meals and portions', async () => {
    const catalogRefs = new Set(buildCatalog().map((f) => f.ref));
    for (const ref of DEMO_FOOD_REFS) expect(catalogRefs.has(ref), ref).toBe(true);
    const entries = await t.db.select({ e: foodEntries, f: foods }).from(foodEntries).innerJoin(foods, eq(foods.id, foodEntries.foodId));
    expect(entries.length).toBe((await t.db.select().from(foodEntries)).length);
    for (const { e, f } of entries) {
      expect(DEMO_FOOD_REFS).toContain(f.sourceRef);
      expect(e.name).toBe(f.name);
      const n = nutrientsForGrams({ kcal: f.kcalPer100g, proteinG: f.proteinPer100g, carbsG: f.carbsPer100g, fatG: f.fatPer100g, fiberG: f.fiberPer100g }, e.grams);
      expect({ kcal: e.kcal, proteinG: e.proteinG, carbsG: e.carbsG, fatG: e.fatG }).toEqual({ kcal: n.kcal, proteinG: n.proteinG, carbsG: n.carbsG, fatG: n.fatG });
      expect(e.createdAt.getTime()).toBeLessThanOrEqual(Date.now());
      if (e.source === 'photo_ai') {
        expect(e.isEstimate).toBe(true);
        const [est] = await t.db.select().from(aiFoodEstimates).where(eq(aiFoodEstimates.id, e.aiEstimateId!));
        expect(est!.ownerId).toBe(e.ownerId);
        expect((est!.output as { items: { foodId: string }[] }).items.map((i) => i.foodId)).toContain(e.foodId);
      } else {
        expect(e.aiEstimateId).toBeNull();
        expect(e.isEstimate).toBe(false);
        expect(['search', 'barcode']).toContain(e.source);
      }
      // Only the packed toned milk is scanned.
      if (e.source === 'barcode') expect(f.sourceRef).toBe('off:8901262150064');
    }
    expect(entries.some(({ e }) => e.source === 'photo_ai')).toBe(true);
    expect(entries.some(({ e }) => e.source === 'barcode')).toBe(true);

    // India, Spain and the UK, two weeks each, with water.
    expect(new Set(DEMO_DIARIES.map((d) => d.timeZone))).toEqual(new Set(['Asia/Kolkata', 'Europe/Madrid', 'Europe/London']));
    for (const d of DEMO_DIARIES) {
      const ownerId = await idOf(d.handle);
      const days = new Set(entries.filter(({ e }) => e.ownerId === ownerId).map(({ e }) => e.localDate));
      expect(days.size, d.handle).toBeGreaterThanOrEqual(13);
      expect(new Set((await t.db.select().from(waterLogs).where(eq(waterLogs.ownerId, ownerId))).map((w) => w.localDate)).size, d.handle).toBeGreaterThanOrEqual(13);

      // Two or three usual meals each.
      const me = await as(d.handle);
      const usual = ok(await me.call<UsualMeal[]>('GET', '/food/usual-meals'));
      expect(usual.length, d.handle).toBeGreaterThanOrEqual(2);
      expect(usual.length, d.handle).toBeLessThanOrEqual(3);
      expect(usual.every((u) => u.times >= 3)).toBe(true);

      // Usual portions are exactly what the confirmed photo estimates taught, in order.
      const photos = entries.filter(({ e }) => e.ownerId === ownerId && e.source === 'photo_ai').sort((a, b) => a.e.createdAt.getTime() - b.e.createdAt.getTime());
      const want = learnPortions(photos.map(({ e }) => ({ foodId: e.foodId!, grams: e.grams })));
      const have = await t.db.select().from(userFoodPortions).where(eq(userFoodPortions.userId, ownerId));
      expect(new Map(have.map((p) => [p.foodId, { grams: p.grams, times: p.times }]))).toEqual(want);
      // A usual photo meal's foods have been confirmed at least three times.
      expect(have.some((p) => p.times >= 3), d.handle).toBe(true);
    }
  });

  it('reel collections: saved sample reels, also in the member’s saved reels', async () => {
    for (const who of [...new Set(DEMO_REEL_COLLECTIONS.map((c) => c.who))]) {
      const me = await as(who);
      const list = ok(await me.call<ReelCollection[]>('GET', '/me/collections'));
      const want = DEMO_REEL_COLLECTIONS.filter((c) => c.who === who);
      expect(list.map((c) => c.name).sort()).toEqual(want.map((c) => c.name).sort());
      for (const c of want) expect(list.find((x) => x.name === c.name)!.count, `${who}: ${c.name}`).toBe(c.reels.length);
      expect(list.every((c) => c.coverUrl?.startsWith('https://'))).toBe(true);
      const userId = await idOf(who);
      const items = await t.db.select({ postId: reelCollectionItems.postId }).from(reelCollectionItems).innerJoin(reelCollections, eq(reelCollections.id, reelCollectionItems.collectionId)).where(eq(reelCollections.ownerId, userId));
      const saved = new Set((await t.db.select().from(postSaves).where(eq(postSaves.userId, userId))).map((s) => s.postId));
      for (const i of items) expect(saved.has(i.postId)).toBe(true);
    }
  });

  it('the showcase member has the whole story: streak, 40-day club, a win, Vault, food and water today, routes and a real story', async () => {
    const karanId = await idOf(DEMO_SHOWCASE.handle);
    const karan = await as(DEMO_SHOWCASE.handle);
    const today = localDateOf(new Date(), 'Asia/Kolkata');

    const journey = ok(await karan.call<Journey>('GET', '/me/journey'));
    expect(journey.streak.current).toBeGreaterThanOrEqual(60);
    const cohort = journey.enrolments.find((e) => e.clubName === '40-Day Transformation');
    expect(cohort).toBeDefined();
    expect(cohort!.dayIndex).toBeGreaterThan(0);
    expect(cohort!.dayIndex).toBeLessThan(40);

    const wins = ok(await karan.call<Win[]>('GET', '/me/wins'));
    expect(wins.some((w) => w.marathon?.tier === 'ambition' && w.marathon.rank === 1)).toBe(true);

    // Vault: balances add up from the ledger the seed wrote from his own results.
    const vault = ok(await karan.call<VaultSummary>('GET', '/vault'));
    expect(vault.sneakerCount).toBeGreaterThanOrEqual(1);
    const results = await t.db.select({ e: web3MarathonEntries, m: web3Marathons }).from(web3MarathonEntries).innerJoin(web3Marathons, eq(web3Marathons.id, web3MarathonEntries.marathonId)).where(eq(web3MarathonEntries.userId, karanId));
    const ftc = 1000 + results.reduce((s, { e, m }) => s - m.entryFee + (m.tier === 'ambition' ? (e.payout ?? 0) : 0), 0);
    expect(vault.balances.FTC).toBe(ftc);
    expect(vault.balances.FTC).toBeGreaterThan(1000);
    expect(vault.balances.PROFIT).toBeGreaterThan(100);

    const day = ok(await karan.call<DaySummary>('GET', `/days/${today}`));
    expect(day.food.isEmpty).toBe(false);
    expect(day.water.totalMl).toBeGreaterThan(0);
    expect(ok(await karan.call<UsualMeal[]>('GET', '/food/usual-meals')).length).toBeGreaterThan(0);
    expect(ok(await karan.call<PersonalHeatmap>('GET', '/me/heatmap?months=12')).activities).toBeGreaterThanOrEqual(30);
    expect(ok(await karan.call<SavedRoute[]>('GET', '/routes')).length).toBeGreaterThan(0);

    const [story] = await t.db.select().from(lifeStories).where(eq(lifeStories.id, demoId(`life-story:${DEMO_SHOWCASE.story}`)));
    expect(story).toMatchObject({ authorId: karanId, state: 'published', isDemo: true });
    const read = ok(await karan.call<LifeStory>('GET', `/life-stories/${story!.id}`));
    expect(read.isDemo).toBe(true);
  });
});
