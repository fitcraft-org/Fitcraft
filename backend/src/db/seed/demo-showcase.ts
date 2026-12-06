/**
 * The last part of the demo seed: what makes the sample members' own screens
 * look lived-in, and the investor showcase member.
 *
 * - Saved routes: every sample member with GPS activities keeps one to three
 *   routes, each copied from one of their own activities exactly as
 *   `POST /routes` with `source: activity` does it (the stored line, trimmed
 *   again with their privacy zones, then simplified). Karan also has a
 *   planned route on real Delhi paths (demo-paths.ts).
 * - Food diaries and water (demo-food.ts).
 * - Reel collections ("Form tips", "Morning mobility") for Karan and Lucía:
 *   sample reels they saved, each also in their saved reels (`post_saves`).
 * - The showcase member (DEMO_SHOWCASE): Karan, whose seeded history is the
 *   richest and most coherent: a streak of 60+ active days (demo-history.ts),
 *   the 40-Day Transformation cohort in progress (demo-clubs.ts), first place
 *   in the last TGIF Ambition marathon (demo-market.ts), a Legendary Runner
 *   sneaker (demo.ts), food and water today, saved routes and a published
 *   real story (demo-explore.ts). His Vault ledger is written here from those
 *   same rows: the starter airdrop, the movement rewards the Marketplace seed
 *   recorded for his activities, and his marathon entry fee, reward and prize,
 *   so the balances add up. No sign-in credentials are created.
 *
 * Runs after Explore (the reels and Lucía exist by then). Every row belongs
 * to a sample member (`isDemo`); ids are stable (`demoId`).
 */
import { decodePolyline, trimPrivacyZones } from '@fitcraft/geo';
import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import { toPolyline } from '../../modules/routes/routing';
import type { Database } from '../db.module';
import {
  activities,
  postSaves,
  posts,
  privacyZones,
  reelCollectionItems,
  reelCollections,
  routes,
  web3Earnings,
  web3Ledger,
  web3MarathonEntries,
  web3Marathons,
  web3Wallets,
} from '../schema';
import { demoExploreMemberIds, DEMO_EXPLORE_MEMBERS } from './demo-explore';
import { seedDemoFood, type DemoFoodMade } from './demo-food';
import { DEMO_PATHS } from './demo-paths';
import { demoId } from './demo-util';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const MIN_MS = 60_000;

/** The member an investor walkthrough follows. */
export const DEMO_SHOWCASE = {
  handle: 'karan.marathon',
  /** DEMO_LIFE_STORIES key of the published real story. */
  story: 'karan',
  /** The 40-day club with the cohort in progress. */
  club: '40-day-transformation',
} as const;

export interface DemoRoute {
  who: string;
  name: string;
  /** The member's most recent activity with this title (and a GPS line). */
  activityTitle: string;
}

export const DEMO_ROUTES: DemoRoute[] = [
  { who: 'ananya.runs', name: 'Cubbon Park tempo loop', activityTitle: 'Sunday tempo in Cubbon Park' },
  { who: 'ananya.runs', name: 'Lalbagh tempo', activityTitle: 'Tempo at Lalbagh' },
  { who: 'ananya.runs', name: '10K: Cubbon Park to Ulsoor Lake', activityTitle: '10K time trial' },
  { who: 'rohan.rides', name: 'Marine Drive loops', activityTitle: 'Queen’s Necklace loops' },
  { who: 'karan.marathon', name: 'Half marathon loop', activityTitle: 'Long run: half marathon distance' },
  { who: 'karan.marathon', name: 'Warm-up loop, JLN Stadium', activityTitle: 'Track: 6 × 800 m' },
  { who: 'vikram.walks', name: 'Lodhi Garden evening walk', activityTitle: 'Evening walk, Lodhi Garden' },
  { who: 'kavya.trails', name: 'Besant Nagar beach run', activityTitle: 'Beach run at Bessie' },
  { who: 'divya.eats', name: 'After-dinner walk, Fort Kochi', activityTitle: 'Post-dinner walk, Fort Kochi' },
  { who: 'lucia.walks', name: 'Pram loop, old riverbed', activityTitle: 'Pram walk, old riverbed' },
  { who: 'lucia.walks', name: 'My first 5 km', activityTitle: 'First 5 km without walking' },
];

/** Planned on real paths (demo-paths.ts), not run yet. */
export const DEMO_PLANNED_ROUTES = [
  { who: 'karan.marathon', name: 'Lodhi Garden, India Gate and Nehru Park', path: 'delhi-planned-long', daysAgo: 2 },
] as const;

/** Reel collections: DEMO_REELS keys (and the sample expert's form check), oldest saved first. */
export const DEMO_REEL_COLLECTIONS: { who: string; name: string; reels: string[] }[] = [
  { who: 'karan.marathon', name: 'Form tips', reels: ['arjun-squat-depth', 'aditi-form-check', 'farhan-lunges', 'arjun-press-rows'] },
  { who: 'karan.marathon', name: 'Morning mobility', reels: ['meera-cat-cow', 'maggie-shoulders', 'sneha-class-warmup'] },
  { who: 'lucia.walks', name: 'Morning mobility', reels: ['meera-cat-cow', 'divya-cobra', 'maggie-shoulders'] },
  { who: 'lucia.walks', name: 'Form tips', reels: ['arjun-squat-depth', 'aditi-form-check', 'farhan-lunges'] },
];

export interface DemoShowcaseMade {
  routes: number;
  planned: number;
  collections: number;
  saved: number;
  ledger: number;
  food: DemoFoodMade;
}

export async function seedDemoShowcase(tx: Tx, people: { ids: Record<string, string> }, now: number): Promise<DemoShowcaseMade> {
  const ids: Record<string, string> = { ...people.ids, ...Object.fromEntries(DEMO_EXPLORE_MEMBERS.map((m, i) => [m.handle, demoExploreMemberIds()[i]!])) };

  // ------------------------------------------------------------ saved routes
  let routeCount = 0;
  const routeRows: (typeof routes.$inferInsert)[] = [];
  for (const [i, r] of DEMO_ROUTES.entries()) {
    const ownerId = ids[r.who];
    if (!ownerId) continue;
    const [a] = await tx
      .select({ id: activities.id, polyline: activities.polyline, sport: activities.sport, gain: activities.elevationGainM, createdAt: activities.createdAt })
      .from(activities)
      .where(and(eq(activities.ownerId, ownerId), eq(activities.title, r.activityTitle), isNotNull(activities.polyline)))
      .orderBy(desc(activities.startedAt))
      .limit(1);
    if (!a?.polyline) continue;
    // As `RoutesService.create` does: the stored (privacy-trimmed) line, trimmed again with the member's zones.
    const zones = await tx.select({ lat: privacyZones.lat, lng: privacyZones.lng, radiusM: privacyZones.radiusM }).from(privacyZones).where(eq(privacyZones.ownerId, ownerId));
    const points = trimPrivacyZones(decodePolyline(a.polyline, 5), zones);
    if (points.length < 2) continue;
    const line = toPolyline(points);
    const saved = new Date(Math.min(a.createdAt.getTime() + 2 * HOUR_MS, now - (i + 1) * MIN_MS));
    routeRows.push({
      id: demoId(`route:${r.who}:${r.name}`),
      ownerId,
      name: r.name,
      polyline: line.polyline,
      distanceM: line.distanceM,
      climbM: a.gain != null ? Math.round(a.gain) : null,
      sport: a.sport,
      source: 'activity',
      activityId: a.id,
      elevation: null,
      createdAt: saved,
      updatedAt: saved,
    });
    routeCount++;
  }
  let planned = 0;
  for (const p of DEMO_PLANNED_ROUTES) {
    const ownerId = ids[p.who];
    if (!ownerId) continue;
    const line = toPolyline(decodePolyline(DEMO_PATHS[p.path], 5));
    const at = new Date(now - p.daysAgo * DAY_MS);
    routeRows.push({
      id: demoId(`route:${p.who}:${p.name}`),
      ownerId,
      name: p.name,
      polyline: line.polyline,
      distanceM: line.distanceM,
      climbM: null,
      sport: 'run',
      source: 'planned',
      activityId: null,
      elevation: null,
      createdAt: at,
      updatedAt: at,
    });
    planned++;
  }
  if (routeRows.length) await tx.insert(routes).values(routeRows);

  // ------------------------------------------------------------ food diaries and water
  const food = await seedDemoFood(tx, ids, now, DEMO_SHOWCASE.handle);

  // ------------------------------------------------------------ reel collections
  let collections = 0;
  const saves = new Map<string, { postId: string; userId: string; createdAt: Date }>();
  for (const c of DEMO_REEL_COLLECTIONS) {
    const ownerId = ids[c.who];
    if (!ownerId) continue;
    const postIds = c.reels.map((k) => demoId(`explore-reel:${k}`));
    const reelPosts = await tx.select({ id: posts.id, authorId: posts.authorId, createdAt: posts.createdAt }).from(posts).where(inArray(posts.id, postIds));
    const found = postIds.map((id) => reelPosts.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p && p.authorId !== ownerId);
    if (!found.length) continue;
    const collectionId = demoId(`reel-collection:${c.who}:${c.name}`);
    // Saved a while after each reel was posted, never in the future.
    const addedAt = found.map((p, i) => new Date(Math.min(p.createdAt.getTime() + (i + 1) * 47 * MIN_MS, now - (i + 1) * 3 * MIN_MS)));
    const created = new Date(Math.min(...addedAt.map((d) => d.getTime())) - MIN_MS);
    const updated = new Date(Math.max(...addedAt.map((d) => d.getTime())));
    await tx.insert(reelCollections).values({ id: collectionId, ownerId, name: c.name, createdAt: created, updatedAt: updated });
    await tx.insert(reelCollectionItems).values(found.map((p, i) => ({ collectionId, postId: p.id, addedAt: addedAt[i]! })));
    found.forEach((p, i) => {
      const key = `${p.id}:${ownerId}`;
      const prev = saves.get(key);
      if (!prev || addedAt[i]! < prev.createdAt) saves.set(key, { postId: p.id, userId: ownerId, createdAt: addedAt[i]! });
    });
    collections++;
  }
  if (saves.size) await tx.insert(postSaves).values([...saves.values()]).onConflictDoNothing();

  // ------------------------------------------------------------ the showcase member's Vault
  const ledger = await showcaseLedger(tx, ids[DEMO_SHOWCASE.handle], now);

  const made = { routes: routeCount, planned, collections, saved: saves.size, ledger, food };
  console.log(
    `Sample routes and diaries: ${made.routes} saved routes and ${made.planned} planned, ${food.entries} food entries (${food.photoMeals} photo meals) and ${food.water} water logs for ${food.members} members, ${made.collections} reel collections. Showcase member: ${DEMO_SHOWCASE.handle}.`,
  );
  return made;
}

/**
 * The showcase member's Vault ledger, from rows the seed already wrote: the
 * starter airdrop (when the wallet says it was claimed), one movement reward
 * per Marketplace earning, and each sample marathon's entry fee and reward or
 * prize. Only the member's side of the ledger: the treasury is not touched.
 */
async function showcaseLedger(tx: Tx, userId: string | undefined, now: number): Promise<number> {
  if (!userId) return 0;
  const rows: (typeof web3Ledger.$inferInsert)[] = [];
  const [w] = await tx.select().from(web3Wallets).where(eq(web3Wallets.userId, userId));
  if (w?.starterClaimedAt) {
    rows.push(
      { id: demoId(`ledger:${userId}:starter:FTC`), userId, asset: 'FTC', amount: 1000, reason: 'starter_airdrop', idempotencyKey: `starter:FTC:${userId}`, createdAt: w.starterClaimedAt },
      { id: demoId(`ledger:${userId}:starter:PROFIT`), userId, asset: 'PROFIT', amount: 100, reason: 'starter_airdrop', idempotencyKey: `starter:PROFIT:${userId}`, createdAt: w.starterClaimedAt },
    );
  }
  const earnings = await tx.select().from(web3Earnings).where(eq(web3Earnings.userId, userId));
  for (const e of earnings) {
    if (e.profit > 0) {
      rows.push({ id: demoId(`ledger:${userId}:earn:${e.activityId}`), userId, asset: 'PROFIT', amount: e.profit, reason: 'earn', refType: 'activity', refId: e.activityId, idempotencyKey: `earn:PROFIT:${e.activityId}`, createdAt: e.createdAt });
    }
  }
  const entries = await tx
    .select({ e: web3MarathonEntries, m: web3Marathons })
    .from(web3MarathonEntries)
    .innerJoin(web3Marathons, eq(web3Marathons.id, web3MarathonEntries.marathonId))
    .where(eq(web3MarathonEntries.userId, userId));
  for (const { e, m } of entries) {
    if (m.entryFee > 0) {
      rows.push({ id: demoId(`ledger:${userId}:entry:${m.id}`), userId, asset: 'FTC', amount: -m.entryFee, reason: 'marathon_entry', refType: 'marathon', refId: m.id, createdAt: e.joinedAt });
    }
    if (e.payout && e.payout > 0) {
      const ambition = m.tier === 'ambition';
      rows.push({
        id: demoId(`ledger:${userId}:payout:${m.id}`),
        userId,
        asset: ambition ? 'FTC' : 'PROFIT',
        amount: e.payout,
        reason: ambition ? 'marathon_payout' : 'marathon_reward',
        refType: 'marathon',
        refId: m.id,
        idempotencyKey: `marathon:${m.id}:${userId}`,
        createdAt: new Date(Math.min(m.endsAt.getTime(), now)),
      });
    }
  }
  if (rows.length) await tx.insert(web3Ledger).values(rows).onConflictDoNothing();
  return rows.length;
}
