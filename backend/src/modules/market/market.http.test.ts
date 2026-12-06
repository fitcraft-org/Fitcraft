import {
  FTC_PACKS,
  profitRatePerMinute,
  SNEAKER_CLASS_SPORTS,
  type FtcHome,
  type Marathon,
  type MarketHome,
  type PurchaseQuote,
  type PurchaseReceipt,
  type Sneaker,
  type SneakerModel,
  type SneakerModelDetail,
  type WinnersFeed,
} from '@fitcraft/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { activities, blocks, courses, follows, marketPurchases, posts, shopOrders, shopProducts, sneakerModels, users, web3Earnings, web3Ledger, web3MarathonEntries, web3Marathons, web3Sneakers, wins } from '../../db/schema';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { member, type Member } from '../../test-utils/clubs';
import { addCourse } from '../../test-utils/crafts';
import * as E from '../vault/economy';

/**
 * The Marketplace over HTTP on the whole app with an in-memory PGlite
 * database: the collection, quotes and buys (models, members' listings, $FTC
 * packs), Winners & Earners privacy and the Fitness Shop.
 */

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
}, 90_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}
const code = (res: { body: { error?: { code: string } } }) => res.body.error?.code;
const key = () => randomUUID();

let modelSeq = 0;
async function addModel(over: Partial<typeof sneakerModels.$inferInsert> = {}) {
  modelSeq += 1;
  const [m] = await t.db
    .insert(sneakerModels)
    .values({
      slug: `model-${modelSeq}-${randomUUID().slice(0, 6)}`,
      name: `Test Runner ${modelSeq}`,
      sneakerClass: 'runner',
      rarity: 'rare',
      efficiency: 24,
      luck: 16,
      comfort: 19,
      resilience: 21,
      priceFtc: 120,
      supply: 500,
      imageKey: `https://images.fitcraft-test.invalid/model-${modelSeq}.jpg`,
      galleryKeys: ['https://images.fitcraft-test.invalid/knit.jpg', 'https://images.fitcraft-test.invalid/sole.jpg'],
      blurb: 'A light runner for daily miles',
      position: 100 + modelSeq,
      ...over,
    })
    .returning();
  return m!;
}

/** A member with the 1000 $FTC starter airdrop (and the soulbound starter sneaker, equipped). */
async function funded(o: Parameters<typeof member>[1] = {}): Promise<Member> {
  const m = await member(t, o);
  ok(await m.call('POST', '/vault/starter', { class: 'runner' }), 201);
  return m;
}

const ftc = async (m: Member) => (await m.call('GET', '/vault')).body.balances.FTC as number;

describe('sneaker models', () => {
  it('quote: price, 2% fee (at least 1 FTC), total and your balance before and after', async () => {
    const m = await funded();
    const graphite = await addModel({ priceFtc: 120 });
    const frost = await addModel({ name: 'Frost Walker', sneakerClass: 'walker', rarity: 'common', priceFtc: 45, efficiency: 7, luck: 6, comfort: 9, resilience: 8 });
    expect(ok(await m.call<PurchaseQuote>('GET', `/market/models/${graphite.slug}/quote`))).toEqual({
      kind: 'model',
      item: graphite.name,
      currency: 'FTC',
      price: 120,
      fee: 2.4,
      total: 122.4,
      balance: 1000,
      balanceAfter: 877.6,
      enough: true,
      feeLine: '2% demo network fee',
    });
    expect(ok(await m.call<PurchaseQuote>('GET', `/market/models/${frost.slug}/quote`))).toMatchObject({ price: 45, fee: 1, total: 46, balanceAfter: 954 });
    expect(code(await m.call('GET', '/market/models/no-such-model/quote'))).toBe('not_found');
  });

  it('buy: mints the model to you and debits price + fee through the ledger; a replay returns the same receipt', async () => {
    const m = await funded();
    const model = await addModel();
    const k = key();
    const receipt = ok(await m.call<PurchaseReceipt>('POST', `/market/models/${model.slug}/buy`, { idempotencyKey: k }), 201);
    expect(receipt).toMatchObject({ kind: 'model', item: model.name, total: 122.4, currency: 'FTC', balances: { FTC: 877.6, PROFIT: 100 } });
    expect(receipt.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(receipt.sneaker).toMatchObject({
      ownerId: m.id,
      class: 'runner',
      rarity: 'rare',
      stats: { efficiency: 24, luck: 16, comfort: 19, resilience: 21 },
      level: 1,
      durability: 100,
      hatched: true,
      soulbound: false,
      // The starter is still equipped.
      equipped: false,
      imageUrl: model.imageKey,
    });

    // The ledger and the demo chain.
    const [debit] = await t.db.select().from(web3Ledger).where(and(eq(web3Ledger.userId, m.id), eq(web3Ledger.reason, 'market_buy')));
    expect(debit).toMatchObject({ asset: 'FTC', amount: -122.4, refType: 'sneaker_model', refId: model.id, txHash: receipt.txHash });
    const tx = ok(await m.call<{ kind: string; amount: number; tokenId: number }>('GET', `/vault/txs/${receipt.txHash}`));
    expect(tx).toMatchObject({ kind: 'purchase', amount: 122.4, tokenId: receipt.sneaker!.tokenId });

    // The same key again: the same receipt, nothing minted or charged twice.
    const again = ok(await m.call<PurchaseReceipt>('POST', `/market/models/${model.slug}/buy`, { idempotencyKey: k }), 200);
    expect(again).toMatchObject({ txHash: receipt.txHash, total: 122.4, at: receipt.at });
    expect(again.sneaker!.id).toBe(receipt.sneaker!.id);
    expect(await ftc(m)).toBe(877.6);
    const [row] = await t.db.select().from(sneakerModels).where(eq(sneakerModels.id, model.id));
    expect(row!.minted).toBe(1);

    // The model shows you own one; the Vault shows the model's photo.
    expect(ok(await m.call<SneakerModel[]>('GET', '/market/models')).find((x) => x.id === model.id)).toMatchObject({ owned: 1, minted: 1, soldOut: false });
    const mine = ok(await m.call<Sneaker[]>('GET', '/vault/sneakers'));
    expect(mine.find((s) => s.id === receipt.sneaker!.id)?.imageUrl).toBe(model.imageKey);
    expect(mine.find((s) => s.soulbound)?.imageUrl).toBeNull();

    // A key already used for another purchase is refused.
    const other = await addModel();
    expect(code(await m.call('POST', `/market/models/${other.slug}/buy`, { idempotencyKey: k }))).toBe('idempotency_key_reused');
  });

  it('your first sneaker is equipped', async () => {
    const m = await member(t);
    await t.db.insert(web3Ledger).values({ userId: m.id, asset: 'FTC', amount: 500, reason: 'faucet' });
    const model = await addModel();
    const r = ok(await m.call<PurchaseReceipt>('POST', `/market/models/${model.slug}/buy`, { idempotencyKey: key() }), 201);
    expect(r.sneaker).toMatchObject({ equipped: true });
    expect(ok(await m.call<MarketHome>('GET', '/market/home')).mine).toMatchObject({ equipped: { id: r.sneaker!.id, imageUrl: model.imageKey }, count: 1 });
  });

  it('409 sold_out once minted reaches supply; 400 insufficient_balance without enough FTC', async () => {
    const model = await addModel({ supply: 1 });
    const a = await funded();
    const b = await funded();
    ok(await a.call('POST', `/market/models/${model.slug}/buy`, { idempotencyKey: key() }), 201);
    const sold = await b.call('POST', `/market/models/${model.slug}/buy`, { idempotencyKey: key() });
    expect(sold.status).toBe(409);
    expect(code(sold)).toBe('sold_out');
    expect(ok(await b.call<SneakerModel[]>('GET', '/market/models')).find((x) => x.id === model.id)).toMatchObject({ soldOut: true, minted: 1 });
    expect(ok(await b.call<MarketHome>('GET', '/market/home')).models.some((x) => x.id === model.id)).toBe(false);

    const poor = await member(t);
    const pricey = await addModel({ priceFtc: 260, rarity: 'epic', efficiency: 34, luck: 27, comfort: 30, resilience: 38 });
    expect(ok(await poor.call<PurchaseQuote>('GET', `/market/models/${pricey.slug}/quote`))).toMatchObject({ total: 265.2, balance: 0, enough: false });
    const res = await poor.call('POST', `/market/models/${pricey.slug}/buy`, { idempotencyKey: key() });
    expect(res.status).toBe(400);
    expect(code(res)).toBe('insufficient_balance');
    expect((await t.db.select().from(web3Sneakers).where(eq(web3Sneakers.ownerId, poor.id))).length).toBe(0);
    const [row] = await t.db.select().from(sneakerModels).where(eq(sneakerModels.id, pricey.id));
    expect(row!.minted).toBe(0);
  });

  it('the model page: full-rate sports, $ProFit a minute at level 1, and both marathon formats with the next edition', async () => {
    const m = await funded();
    const model = await addModel();
    const d = ok(await m.call<SneakerModelDetail>('GET', `/market/models/${model.slug}`));
    expect(d.fullRateSports).toEqual([...SNEAKER_CLASS_SPORTS.runner]);
    const { rate } = profitRatePerMinute({ sport: 'run', sneaker: { class: 'runner', level: 1, stats: { efficiency: 24, comfort: 19 }, durability: 100 }, boosted: false, stakeMultiplier: 1 });
    expect(d.profitPerMinute).toBe(Math.round(rate * 100) / 100);
    expect(d.gallery).toEqual(model.galleryKeys);
    const current = ok(await m.call<Marathon[]>('GET', '/marathons'));
    const missionOf = (format: string) => current.find((x) => x.format === format && x.tier === 'mission')!.id;
    expect(d.marathons).toEqual([
      { format: 'tgif', title: 'TGIF Marathon', line: 'Weekly', tiers: ['mission', 'ambition'], nextId: missionOf('tgif') },
      { format: 'mandala', title: 'Mandala Marathon', line: '24 days', tiers: ['mission', 'ambition'], nextId: missionOf('mandala') },
    ]);
    expect((await m.call('GET', '/market/models/no-such-model')).status).toBe(404);
  });

  it('models: by class and price', async () => {
    const m = await member(t);
    const yogi = await addModel({ sneakerClass: 'yogi', rarity: 'uncommon', priceFtc: 70 });
    const all = ok(await m.call<SneakerModel[]>('GET', '/market/models?sort=price_desc'));
    expect(all.map((x) => x.priceFtc)).toEqual([...all.map((x) => x.priceFtc)].sort((a, b) => b - a));
    expect(ok(await m.call<SneakerModel[]>('GET', '/market/models?class=yogi')).map((x) => x.id)).toEqual([yogi.id]);
    expect((await m.call('GET', '/market/models?class=rocket')).status).toBe(400);
  });
});

describe("members' listings", () => {
  it('wraps the Vault marketplace buy: quote with no buyer fee, the seller gets the price less 5%, idempotent', async () => {
    const seller = await funded();
    const buyer = await funded();
    const model = await addModel();
    const bought = ok(await seller.call<PurchaseReceipt>('POST', `/market/models/${model.slug}/buy`, { idempotencyKey: key() }), 201);
    ok(await seller.call('POST', `/vault/sneakers/${bought.sneaker!.id}/list`, { priceFtc: 200 }), 201);
    const listing = ok(await buyer.call<MarketHome>('GET', '/market/home')).fromMembers.find((l) => l.sneaker.id === bought.sneaker!.id)!;
    expect(listing).toMatchObject({ priceFtc: 200, isMine: false, seller: { id: seller.id } });
    expect(listing.sneaker.imageUrl).toBe(model.imageKey);
    // Your own listings are not "from members".
    expect(ok(await seller.call<MarketHome>('GET', '/market/home')).fromMembers.some((l) => l.id === listing.id)).toBe(false);

    // Buying your own listing is 400.
    expect((await seller.call('GET', `/market/listings/${listing.id}/quote`)).status).toBe(400);
    const own = await seller.call('POST', `/market/listings/${listing.id}/buy`, { idempotencyKey: key() });
    expect([own.status, code(own)]).toEqual([400, 'own_listing']);

    expect(ok(await buyer.call<PurchaseQuote>('GET', `/market/listings/${listing.id}/quote`))).toEqual({
      kind: 'listing',
      item: `${model.name} #${bought.sneaker!.tokenId}`,
      currency: 'FTC',
      price: 200,
      fee: 0,
      total: 200,
      balance: 1000,
      balanceAfter: 800,
      enough: true,
      feeLine: 'No buyer fee: the seller pays the 5% marketplace fee',
    });
    const sellerBefore = await ftc(seller);
    const k = key();
    const r = ok(await buyer.call<PurchaseReceipt>('POST', `/market/listings/${listing.id}/buy`, { idempotencyKey: k }), 201);
    expect(r).toMatchObject({ kind: 'listing', total: 200, currency: 'FTC', balances: { FTC: 800 }, sneaker: { id: bought.sneaker!.id, ownerId: buyer.id } });
    expect(await ftc(seller)).toBe(sellerBefore + 190);
    expect(ok(await buyer.call<PurchaseReceipt>('POST', `/market/listings/${listing.id}/buy`, { idempotencyKey: k }), 200)).toMatchObject({ txHash: r.txHash, total: 200 });
    expect(await ftc(buyer)).toBe(800);
    // The Vault rule: a feed post for the buy, once (not again on the replay).
    const announced = await t.db.select({ body: posts.body }).from(posts).where(and(eq(posts.authorId, buyer.id), eq(posts.linkedId, bought.sneaker!.id)));
    expect(announced).toEqual([{ body: `Picked up a Rare Runner #${bought.sneaker!.tokenId} on the FitCraft marketplace.` }]);

    // Sold: another buyer gets 409.
    const late = await funded();
    const gone = await late.call('POST', `/market/listings/${listing.id}/buy`, { idempotencyKey: key() });
    expect([gone.status, code(gone)]).toEqual([409, 'not_available']);
    expect((await late.call('GET', `/market/listings/${randomUUID()}/quote`)).status).toBe(404);
  });

  it('400 insufficient_balance for a listing you cannot afford', async () => {
    const seller = await funded();
    const model = await addModel();
    const bought = ok(await seller.call<PurchaseReceipt>('POST', `/market/models/${model.slug}/buy`, { idempotencyKey: key() }), 201);
    ok(await seller.call('POST', `/vault/sneakers/${bought.sneaker!.id}/list`, { priceFtc: 5000 }), 201);
    const [l] = await t.db.select().from(web3Sneakers).where(eq(web3Sneakers.id, bought.sneaker!.id));
    const buyer = await funded();
    const listingId = ok(await buyer.call<MarketHome>('GET', '/market/home')).fromMembers.find((x) => x.sneaker.id === l!.id)!.id;
    const res = await buyer.call('POST', `/market/listings/${listingId}/buy`, { idempotencyKey: key() });
    expect([res.status, code(res)]).toEqual([400, 'insufficient_balance']);
  });

  it('the home: the collection card, models in display order, and your equipped sneaker and count', async () => {
    const m = await funded();
    const h = ok(await m.call<MarketHome>('GET', '/market/home'));
    expect(h.collection).toMatchObject({ title: 'FitCraft Sneakers', subtitle: 'Sneaker NFTs for FitCraft marathons' });
    expect(h.collection.models).toBe((await t.db.select().from(sneakerModels)).length);
    const positions = (await t.db.select().from(sneakerModels)).filter((x) => x.minted < x.supply).sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
    expect(h.models.map((x) => x.id)).toEqual(positions.map((x) => x.id));
    expect(h.balances).toEqual({ FTC: 1000, PROFIT: 100 });
    expect(h.mine).toMatchObject({ count: 1, equipped: { soulbound: true, class: 'runner' } });
    expect(h.fromMembers.every((l) => !l.isMine)).toBe(true);
  });
});

describe('Buy $FTC (demo)', () => {
  it('packs, a quote in INR with no fee, a credit of ftc + bonus, idempotent, recent purchases', async () => {
    const m = await member(t);
    const home = ok(await m.call<FtcHome>('GET', '/market/ftc'));
    expect(home.packs).toEqual(FTC_PACKS);
    expect(home.balances).toEqual({ FTC: 0, PROFIT: 0 });
    expect(home.recent).toEqual([]);

    expect(ok(await m.call<PurchaseQuote>('GET', '/market/ftc/ftc-250/quote'))).toEqual({
      kind: 'pack',
      item: '250 $FTC + 10 bonus',
      currency: 'INR',
      price: 239,
      fee: 0,
      total: 239,
      balance: null,
      balanceAfter: null,
      enough: true,
      feeLine: 'No fee: demo purchase, nothing is charged',
    });
    const k = key();
    const r = ok(await m.call<PurchaseReceipt>('POST', '/market/ftc/ftc-250/buy', { idempotencyKey: k }), 201);
    expect(r).toMatchObject({ kind: 'pack', item: '250 $FTC + 10 bonus', total: 239, currency: 'INR', sneaker: null, balances: { FTC: 260 } });
    expect(r.txHash).toMatch(/^0x/);
    expect(ok(await m.call<PurchaseReceipt>('POST', '/market/ftc/ftc-250/buy', { idempotencyKey: k }), 200)).toMatchObject({ txHash: r.txHash, balances: { FTC: 260 } });
    expect(await ftc(m)).toBe(260);
    const [credit] = await t.db.select().from(web3Ledger).where(and(eq(web3Ledger.userId, m.id), eq(web3Ledger.reason, 'ftc_pack_demo')));
    expect(credit).toMatchObject({ asset: 'FTC', amount: 260, refType: 'ftc_pack', refId: 'ftc-250', txHash: r.txHash });

    // Spend some in the Marketplace: both show in Recent, newest first.
    const model = await addModel({ priceFtc: 45, rarity: 'common', sneakerClass: 'walker', efficiency: 7, luck: 6, comfort: 9, resilience: 8 });
    ok(await m.call('POST', `/market/models/${model.slug}/buy`, { idempotencyKey: key() }), 201);
    const after = ok(await m.call<FtcHome>('GET', '/market/ftc'));
    expect(after.balances.FTC).toBe(214);
    expect(after.recent.map((x) => [x.label, x.amount])).toEqual([
      [`Bought ${model.name}`, -46],
      ['Bought 250 $FTC + 10 bonus (demo)', 260],
    ]);

    expect((await m.call('GET', '/market/ftc/ftc-999/quote')).status).toBe(404);
    expect((await m.call('POST', '/market/ftc/ftc-999/buy', { idempotencyKey: key() })).status).toBe(404);
    expect((await m.call('POST', '/market/ftc/ftc-100/buy', { idempotencyKey: 'short' })).status).toBe(400);
  });

  it('at most 5 packs a day (your own day), else 429 too_many; replays still answer', async () => {
    const m = await member(t, { timeZone: 'America/New_York' });
    const keys = Array.from({ length: 5 }, key);
    for (const k of keys) ok(await m.call('POST', '/market/ftc/ftc-100/buy', { idempotencyKey: k }), 201);
    const sixth = await m.call('POST', '/market/ftc/ftc-100/buy', { idempotencyKey: key() });
    expect([sixth.status, code(sixth)]).toEqual([429, 'too_many']);
    expect(ok(await m.call<PurchaseReceipt>('POST', '/market/ftc/ftc-100/buy', { idempotencyKey: keys[0]! }), 200).balances.FTC).toBe(500);
    // Yesterday's packs don't count towards today.
    await t.db.update(marketPurchases).set({ createdAt: new Date(Date.now() - 2 * 86_400_000) }).where(eq(marketPurchases.userId, m.id));
    ok(await m.call('POST', '/market/ftc/ftc-100/buy', { idempotencyKey: key() }), 201);
  });
});

// ---------------------------------------------------------------- Winners & Earners

async function addActivity(ownerId: string) {
  const [a] = await t.db
    .insert(activities)
    .values({
      ownerId,
      idempotencyKey: randomUUID(),
      sport: 'run',
      source: 'recorded',
      title: 'Run',
      startedAt: new Date(Date.now() - 3600_000),
      timeZone: 'Asia/Kolkata',
      localDate: '2026-01-01',
      elapsedSeconds: 1900,
      movingSeconds: 1800,
      distanceM: 5000,
      trustLevel: 'gps',
    })
    .returning();
  return a!;
}

describe('Winners & Earners', () => {
  let viewer: Member;
  let pub: Member;
  let priv: Member;
  let blocker: Member;
  let blockedByViewer: Member;
  let hiddenRecords: Member;
  let marathonId: string;

  beforeAll(async () => {
    viewer = await member(t, { name: 'Viewer' });
    pub = await member(t, { name: 'Public' });
    priv = await member(t, { name: 'Private' });
    blocker = await member(t, { name: 'Blocker' });
    blockedByViewer = await member(t, { name: 'Blocked' });
    hiddenRecords = await member(t, { name: 'Hidden records' });
    await t.db.update(users).set({ isPrivate: true }).where(eq(users.id, priv.id));
    await t.db.update(users).set({ profilePrivacy: { orbit: 'everyone', insights: 'everyone', records: 'only_me' } }).where(eq(users.id, hiddenRecords.id));
    // The viewer follows the private account: still never listed to them.
    await t.db.insert(follows).values({ followerId: viewer.id, followeeId: priv.id, status: 'accepted' });
    await t.db.insert(blocks).values([
      { blockerId: blocker.id, blockedId: viewer.id },
      { blockerId: viewer.id, blockedId: blockedByViewer.id },
    ]);
    const everyone = [viewer, pub, priv, blocker, blockedByViewer, hiddenRecords];

    // A settled TGIF Ambition edition: places 1–6 in this order, all finished.
    const e = E.editionOf('tgif', '2026-01-02');
    const [m] = await t.db
      .insert(web3Marathons)
      .values({ slug: `test-${E.marathonSlug('tgif', 'ambition', e.key)}`, tier: 'ambition', format: 'tgif', title: 'TGIF Ambition Marathon', startsAt: e.startsAt, endsAt: e.endsAt, entryFee: 100, sponsorPool: 500, settledAt: e.endsAt })
      .returning();
    marathonId = m!.id;
    await t.db.insert(web3MarathonEntries).values(
      everyone.map((x, i) => ({ marathonId, userId: x.id, rank: i + 1, score: 20 - i, completed: true, payout: i < 3 ? [440, 264, 176][i]! : null, result: `${20 - i}.0 km accepted` })),
    );

    // Challenge wins, and a body-data win of the public member that is not shared.
    await t.db.insert(wins).values([
      ...everyone.map((x) => ({ userId: x.id, kind: 'personal' as const, title: '25 Push-Ups Challenge Winner', result: 'Started at 8. Completed 25 in one set.', completedOn: '2026-11-10', refId: randomUUID(), bodyData: false })),
      { userId: pub.id, kind: 'personal' as const, title: 'Lose 5 kg Challenge Winner', result: 'Started at 82 kg. Reached 77 kg.', completedOn: '2026-11-12', refId: randomUUID(), bodyData: true },
    ]);

    // This week's earnings: the private member earned the most.
    const amounts = [40, 30, 90, 60, 50, 70];
    for (const [i, x] of everyone.entries()) {
      const a = await addActivity(x.id);
      await t.db.insert(web3Earnings).values({ activityId: a.id, userId: x.id, eligible: true, profit: amounts[i]!, createdAt: new Date(Date.now() - 60_000) });
    }
    // Last month's earnings never count.
    const old = await addActivity(pub.id);
    await t.db.insert(web3Earnings).values({ activityId: old.id, userId: pub.id, eligible: true, profit: 500, createdAt: new Date(Date.now() - 30 * 86_400_000) });
  });

  const ids = (rows: { user: { id: string } }[]) => rows.map((r) => r.user.id);

  it('marathons: finished and placed entries, with the place and the prize; private, blocked and hidden members are left out', async () => {
    const f = ok(await viewer.call<WinnersFeed>('GET', '/market/winners?kind=marathons'));
    const rows = f.rows.filter((r) => r.id.startsWith(`marathon:${marathonId}:`));
    expect(ids(rows)).toEqual([viewer.id, pub.id]);
    expect(rows[0]).toMatchObject({ kind: 'marathon', event: 'TGIF Ambition', edition: 'Friday 2 Jan', result: '1st of 6', reward: { asset: 'FTC', amount: 440 }, rank: 1, isMe: true });
    expect(rows[1]).toMatchObject({ result: '2nd of 6', reward: { asset: 'FTC', amount: 264 }, rank: 2, isMe: false });
    expect(f.mine.map((r) => r.id)).toEqual([`marathon:${marathonId}:${viewer.id}`]);
  });

  it('a private account sees its own rows; others never do', async () => {
    const own = ok(await priv.call<WinnersFeed>('GET', '/market/winners?kind=marathons'));
    expect(own.mine).toEqual([expect.objectContaining({ user: expect.objectContaining({ id: priv.id }), result: '3rd of 6', reward: { asset: 'FTC', amount: 176 }, isMe: true })]);
    expect(ids(own.rows.filter((r) => r.id.startsWith(`marathon:${marathonId}:`)))).toContain(priv.id);
    // Someone with no relationship to anyone.
    const stranger = await member(t);
    const seen = ok(await stranger.call<WinnersFeed>('GET', '/market/winners?kind=marathons'));
    expect(ids(seen.rows.filter((r) => r.id.startsWith(`marathon:${marathonId}:`)))).toEqual([viewer.id, pub.id, blocker.id, blockedByViewer.id]);
    expect(seen.mine).toEqual([]);
  });

  it('challenges: win badges with the same rule; body-data wins of others stay hidden until shared', async () => {
    const f = ok(await viewer.call<WinnersFeed>('GET', '/market/winners?kind=challenges'));
    const shown = new Set(ids(f.rows));
    expect(shown.has(viewer.id) && shown.has(pub.id)).toBe(true);
    for (const hidden of [priv, blocker, blockedByViewer, hiddenRecords]) expect(shown.has(hidden.id)).toBe(false);
    expect(f.rows.find((r) => r.user.id === pub.id)).toMatchObject({ kind: 'challenge', event: '25 Push-Ups', edition: '10 Nov', result: 'Started at 8. Completed 25 in one set.', reward: null, rank: null });
    expect(f.rows.some((r) => r.result.includes('kg'))).toBe(false);
    // The owner sees their own body-data win with its numbers.
    const own = ok(await pub.call<WinnersFeed>('GET', '/market/winners?kind=challenges'));
    expect(own.mine.map((r) => r.result)).toEqual(['Started at 82 kg. Reached 77 kg.', 'Started at 8. Completed 25 in one set.']);
    // Marathon badges are not challenge rows.
    await t.db.insert(wins).values({ userId: pub.id, kind: 'marathon', title: 'TGIF Ambition Marathon Challenge Winner', result: '19.0 km accepted', completedOn: '2026-01-02', refId: marathonId, bodyData: false });
    expect(ok(await pub.call<WinnersFeed>('GET', '/market/winners?kind=challenges')).mine.every((r) => r.event !== 'TGIF Ambition Marathon')).toBe(true);
  });

  it("earners: this week's top $ProFit among the people you may see, ranked; yours wherever it falls", async () => {
    const f = ok(await viewer.call<WinnersFeed>('GET', '/market/winners?kind=earners'));
    const mine = f.rows.filter((r) => [viewer.id, pub.id].includes(r.user.id));
    expect(mine.map((r) => [r.user.id, r.rank, r.result])).toEqual([
      [viewer.id, 1, '40 $ProFit this week'],
      [pub.id, 2, '30 $ProFit this week'],
    ]);
    expect(ids(f.rows).some((id) => [priv.id, blocker.id, blockedByViewer.id, hiddenRecords.id].includes(id))).toBe(false);
    expect(f.rows[0]).toMatchObject({ kind: 'earner', reward: null, edition: null });
    expect(f.rows[0]!.event).toMatch(/^Week of \d{1,2} [A-Z][a-z]{2}$/);
    expect(f.mine).toEqual([expect.objectContaining({ isMe: true, rank: 1 })]);
    // The private member sees themselves first.
    const own = ok(await priv.call<WinnersFeed>('GET', '/market/winners?kind=earners'));
    expect(own.mine).toEqual([expect.objectContaining({ user: expect.objectContaining({ id: priv.id }), rank: 1, result: '90 $ProFit this week' })]);
    expect((await viewer.call('GET', '/market/winners?kind=rocket')).status).toBe(400);
  });
});

// ---------------------------------------------------------------- Fitness Shop

describe('Fitness Shop (demo)', () => {
  it('products by category, the detail with the course that uses it, a quote per quantity', async () => {
    const m = await member(t);
    await t.db.insert(shopProducts).values([
      { slug: 'test-mat', name: 'Yoga mat', category: 'yoga', priceInr: 1299, blurb: 'Non-slip', details: ['6 mm', 'Non-slip', 'Strap'], equipment: 'mat', position: 1, isDemo: true },
      { slug: 'test-roller', name: 'Foam roller', category: 'recovery', priceInr: 999, blurb: 'Firm', details: ['33 cm', 'Firm', '150 kg'], equipment: null, position: 2 },
    ]);
    await addCourse(t.db, { craft: 'gym', teacherId: null, title: 'Mat Pilates for Lifters', position: 1, lessons: [{ minutes: 20, equipment: ['mat'] }] });
    await addCourse(t.db, { craft: 'yoga', teacherId: null, title: 'Mat Basics', position: 2, lessons: [{ minutes: 20, equipment: ['mat'] }] });
    await addCourse(t.db, { craft: 'yoga', teacherId: null, title: 'Draft Mat Course', position: 0, state: 'draft', lessons: [{ minutes: 20, equipment: ['mat'] }] });
    // The course's own equipment wins over its lessons' (the course page rule): this one needs blocks, not a mat.
    const blocksOnly = await addCourse(t.db, { craft: 'yoga', teacherId: null, title: 'Blocks Course', position: 0, lessons: [{ minutes: 20, equipment: ['mat'] }] });
    await t.db.update(courses).set({ equipment: ['blocks'] }).where(eq(courses.id, blocksOnly.course.id));

    expect(ok(await m.call<{ slug: string }[]>('GET', '/market/products?category=yoga')).map((p) => p.slug)).toContain('test-mat');
    expect(ok(await m.call<{ slug: string }[]>('GET', '/market/products?category=yoga')).map((p) => p.slug)).not.toContain('test-roller');
    expect((await m.call('GET', '/market/products?category=rocket')).status).toBe(400);
    const mat = ok(await m.call('GET', '/market/products/test-mat'));
    // A yoga product links a published yoga course first.
    expect(mat).toMatchObject({ name: 'Yoga mat', priceInr: 1299, details: ['6 mm', 'Non-slip', 'Strap'], gallery: [], sample: true, usedIn: { craft: 'yoga', title: 'Mat Basics' } });
    expect(ok(await m.call('GET', '/market/products/test-roller'))).toMatchObject({ usedIn: null, sample: false });
    expect(ok(await m.call<PurchaseQuote>('GET', '/market/products/test-mat/quote?qty=2'))).toEqual({
      kind: 'product',
      item: 'Yoga mat × 2',
      currency: 'INR',
      price: 2598,
      fee: 0,
      total: 2598,
      balance: null,
      balanceAfter: null,
      enough: true,
      feeLine: 'Demo order: nothing is charged or shipped',
    });
    expect((await m.call('GET', '/market/products/test-mat/quote?qty=9')).status).toBe(400);
    expect((await m.call('GET', '/market/products/no-such-thing')).status).toBe(404);
  });

  it('an order is recorded once per key (placed_demo, no transaction); the same key for another product is 409', async () => {
    const m = await member(t);
    const k = key();
    const r = ok(await m.call<PurchaseReceipt>('POST', '/market/products/test-mat/order', { idempotencyKey: k, qty: 2 }), 201);
    expect(r).toMatchObject({ kind: 'product', item: 'Yoga mat × 2', total: 2598, currency: 'INR', txHash: null, sneaker: null, balances: { FTC: 0, PROFIT: 0 } });
    const again = ok(await m.call<PurchaseReceipt>('POST', '/market/products/test-mat/order', { idempotencyKey: k, qty: 2 }), 200);
    expect(again).toEqual(r);
    const rows = await t.db.select().from(shopOrders).where(eq(shopOrders.userId, m.id));
    expect(rows).toEqual([expect.objectContaining({ qty: 2, totalInr: 2598, status: 'placed_demo', idempotencyKey: k })]);
    expect(code(await m.call('POST', '/market/products/test-roller/order', { idempotencyKey: k }))).toBe('idempotency_key_reused');
    // qty defaults to 1.
    expect(ok(await m.call<PurchaseReceipt>('POST', '/market/products/test-roller/order', { idempotencyKey: key() }), 201)).toMatchObject({ item: 'Foam roller', total: 999 });
    expect((await m.call('POST', '/market/products/no-such-thing/order', { idempotencyKey: key() })).status).toBe(404);
  });
});
