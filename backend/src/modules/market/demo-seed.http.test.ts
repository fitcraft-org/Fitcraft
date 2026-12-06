import { SHOP_CATEGORIES, type MarketHome, type PurchaseReceipt, type ShopProduct, type ShopProductDetail, type SneakerModel, type SneakerRarity, type WinnersFeed } from '@fitcraft/shared';
import { eq, inArray, like } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { shopProducts, sneakerCollections, sneakerModels, users, web3Marathons, web3Sneakers } from '../../db/schema';
import { seedDemoCommunity } from '../../db/seed/demo';
import { DEMO_SHOP_PRODUCTS, DEMO_SNEAKER_MODELS, SAMPLE_MARATHON_PREFIX } from '../../db/seed/demo-market';
import { MARKET_MEDIA } from '../../db/seed/demo-market-media';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { addFortyDayProgram, member, type Member } from '../../test-utils/clubs';
import { STAT_RANGE } from '../vault/economy';

/**
 * The demo seed's Marketplace, run twice against the in-memory database (as
 * re-running the seed would), with a real member's purchase in between, then
 * read through the API like the app does. Media may still be placeholders, so
 * expectations come from the media file.
 */

let t: TestApp;
let buyer: Member;
let bought: PurchaseReceipt;
let firstRun: Record<string, number>;

const https = (url: string | null | undefined) => (url && /^https:\/\/\S+$/.test(url) ? url : null);

async function counts(): Promise<Record<string, number>> {
  const n = async (rows: Promise<unknown[]>) => (await rows).length;
  return {
    collections: await n(t.db.select().from(sneakerCollections)),
    models: await n(t.db.select().from(sneakerModels)),
    products: await n(t.db.select().from(shopProducts)),
    sampleMarathons: await n(t.db.select().from(web3Marathons).where(like(web3Marathons.slug, `${SAMPLE_MARATHON_PREFIX}%`))),
  };
}

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}

beforeAll(async () => {
  t = await createTestApp();
  await addFortyDayProgram(t.db);
  // Never upload photos from a test.
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await seedDemoCommunity(t.db);
  firstRun = await counts();
  // A real member buys a model between the runs.
  buyer = await member(t);
  ok(await buyer.call('POST', '/vault/starter', { class: 'runner' }), 201);
  bought = ok(await buyer.call<PurchaseReceipt>('POST', '/market/models/graphite-runner/buy', { idempotencyKey: randomUUID() }), 201);
  await seedDemoCommunity(t.db);
  log.mockRestore();
}, 180_000);
afterAll(async () => t?.close());

describe('demo seed: the Marketplace', () => {
  it('makes the same content on every run, all of it sample; what members bought stays', async () => {
    expect(firstRun).toEqual({ collections: 1, models: 7, products: 10, sampleMarathons: 3 });
    expect(await counts()).toEqual(firstRun);
    expect((await t.db.select().from(sneakerModels)).every((m) => m.isDemo)).toBe(true);
    expect((await t.db.select().from(shopProducts)).every((p) => p.isDemo)).toBe(true);
    expect((await t.db.select().from(sneakerCollections)).every((c) => c.isDemo)).toBe(true);

    const [graphite] = await t.db.select().from(sneakerModels).where(eq(sneakerModels.slug, 'graphite-runner'));
    expect(graphite!.minted).toBe(1);
    const [mine] = await t.db.select().from(web3Sneakers).where(eq(web3Sneakers.id, bought.sneaker!.id));
    expect(mine).toMatchObject({ ownerId: buyer.id, modelId: graphite!.id });
  });

  it('seven models from the slides, stats inside their rarity range, in display order', async () => {
    const models = ok(await buyer.call<SneakerModel[]>('GET', '/market/models'));
    expect(models.map((m) => [m.name, m.class, m.rarity, m.priceFtc])).toEqual([
      ['Graphite Runner', 'runner', 'rare', 120],
      ['Ivory Runner', 'runner', 'rare', 140],
      ['Slate Jogger', 'jogger', 'uncommon', 80],
      ['Frost Walker', 'walker', 'common', 45],
      ['Ridge Trail', 'runner', 'epic', 260],
      ['Court Trainer', 'trainer', 'uncommon', 95],
      ['Studio Yogi', 'yogi', 'uncommon', 70],
    ]);
    expect(models[0]).toMatchObject({ supply: 500, collection: 'FitCraft Sneakers', sample: true, owned: 1 });
    for (const m of models) {
      const [lo, hi] = STAT_RANGE[m.rarity as SneakerRarity];
      for (const v of Object.values(m.stats)) expect(v >= lo && v <= hi, `${m.name} ${v} in [${lo}, ${hi}]`).toBe(true);
      const seed = DEMO_SNEAKER_MODELS.find((x) => x.slug === m.slug)!;
      expect(m.imageUrl).toBe(https(MARKET_MEDIA.sneaker[seed.photo]));
      expect(m.gallery).toEqual([https(MARKET_MEDIA.closeup.knit), https(MARKET_MEDIA.closeup.sole)].filter(Boolean));
      expect(m.blurb.length).toBeGreaterThan(10);
    }

    const home = ok(await buyer.call<MarketHome>('GET', '/market/home'));
    expect(home.collection).toEqual({
      title: 'FitCraft Sneakers',
      subtitle: 'Sneaker NFTs for FitCraft marathons',
      heroUrl: https(MARKET_MEDIA.hero) ?? models.find((m) => m.imageUrl)?.imageUrl ?? null,
      models: 7,
    });
    expect(home.models.map((m) => m.slug)).toEqual(models.map((m) => m.slug));
  });

  it('ten shop products, keyed by the media file, each with a line and three details; equipment links a course', async () => {
    const products = ok(await buyer.call<ShopProduct[]>('GET', '/market/products'));
    expect(products.map((p) => p.slug).sort()).toEqual(Object.keys(MARKET_MEDIA.shop).sort());
    for (const p of products) {
      expect(SHOP_CATEGORIES).toContain(p.category);
      expect(p.priceInr).toBeGreaterThan(0);
      expect(p.imageUrl).toBe(https(MARKET_MEDIA.shop[p.slug]));
      expect(p.sample).toBe(true);
    }
    const detail = async (slug: string) => ok(await buyer.call<ShopProductDetail>('GET', `/market/products/${slug}`));
    const mat = await detail('yoga-mat');
    expect(mat.details).toHaveLength(3);
    expect(mat.usedIn).toEqual({ craft: 'yoga', slug: 'yoga-foundations', title: 'Yoga Foundations' });
    expect((await detail('dumbbells')).usedIn).toMatchObject({ craft: 'gym' });
    expect((await detail('foam-roller')).usedIn).toBeNull();
    expect(DEMO_SHOP_PRODUCTS.every((p) => p.details.length === 3 && p.blurb.length > 10)).toBe(true);
  });

  it('sample winners on a fresh demo: marathons, challenges and earners, sample members only', async () => {
    const viewer = await member(t);
    const sampleIds = new Set((await t.db.select({ id: users.id }).from(users).where(eq(users.isDemo, true))).map((r) => r.id));
    for (const kind of ['marathons', 'challenges', 'earners'] as const) {
      const f = ok(await viewer.call<WinnersFeed>('GET', `/market/winners?kind=${kind}`));
      expect(f.mine, kind).toEqual([]);
      expect(f.rows.length, kind).toBeGreaterThan(0);
      expect(f.rows.every((r) => sampleIds.has(r.user.id)), kind).toBe(true);
    }
    const marathons = ok(await viewer.call<WinnersFeed>('GET', '/market/winners?kind=marathons')).rows;
    expect(marathons.find((r) => r.event === 'TGIF Ambition' && r.rank === 1)).toMatchObject({ result: '1st of 5', reward: { asset: 'FTC', amount: 400 } });
    expect(marathons.find((r) => r.event === 'TGIF Mission')).toMatchObject({ result: '5 km done', reward: { asset: 'PROFIT', amount: 50 } });
    expect(marathons.find((r) => r.event === 'Mandala Mission')).toMatchObject({ result: '16 of 24 days done', reward: { asset: 'PROFIT', amount: 300 } });
    const earners = ok(await viewer.call<WinnersFeed>('GET', '/market/winners?kind=earners')).rows;
    expect(earners.map((r) => r.rank)).toEqual(earners.map((_, i) => i + 1));

    // Sample editions are settled and never shown as current editions.
    const sample = await t.db.select().from(web3Marathons).where(like(web3Marathons.slug, `${SAMPLE_MARATHON_PREFIX}%`));
    expect(sample.every((m) => m.settledAt && m.endsAt.getTime() <= Date.now())).toBe(true);
    const current = ok(await viewer.call<{ id: string }[]>('GET', '/marathons'));
    expect(current.some((m) => sample.some((s) => s.id === m.id))).toBe(false);
    expect((await t.db.select().from(web3Marathons).where(inArray(web3Marathons.id, sample.map((s) => s.id)))).length).toBe(3);
  });
});
