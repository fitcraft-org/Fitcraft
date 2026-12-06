import { randomInt } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  ASSET_LABELS,
  daysBetween,
  ITEM_KINDS,
  localDateOf,
  MARATHON_TIERS,
  MAX_PROJENATIONS,
  MAX_SNEAKER_LEVEL,
  PROJENATION_SECONDS,
  SNEAKER_CLASS_INFO,
  SNEAKER_CLASSES,
  SNEAKER_RARITIES,
  type ActivityEarning,
  type BurnGrade,
  type ChainTx,
  type CraftianStatus,
  type CreateProposalInput,
  type ItemKind,
  type LedgerEntry,
  type Marathon,
  type MarathonFormat,
  type MarathonProgress,
  type MarathonResult,
  type MarathonStanding,
  type MarathonTier,
  type MarketListing,
  type Page,
  type ProjenateInput,
  type ProjenationQuote,
  type Proposal,
  type SendTokensInput,
  type ShopItem,
  type Sneaker,
  type SneakerClass,
  type SneakerRarity,
  type SneakerStats,
  type Sport,
  type TrustLevel,
  type VaultSummary,
  type Web3Asset,
  type Web3Balances,
} from '@fitcraft/shared';
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors';
import { beforeCursor, decodeCursor, toPage } from '../../common/cursor';
import { mediaUrl } from '../../common/views';
import { notBlocked } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import {
  activities,
  posts,
  sneakerModels,
  users,
  web3Boosts,
  web3Earnings,
  web3Items,
  web3Ledger,
  web3Listings,
  web3MarathonEntries,
  web3Marathons,
  web3Proposals,
  web3Sneakers,
  web3Stakes,
  web3Txs,
  web3Votes,
  web3Wallets,
} from '../../db/schema';
import { rewardEligible } from '../activities/proof';
import { WinsService } from '../challenges/wins.service';
import * as E from './economy';

export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
export type Db = Database | Tx;
type SneakerRow = typeof web3Sneakers.$inferSelect;
type ActivityRow = typeof activities.$inferSelect;
type MarathonRow = typeof web3Marathons.$inferSelect;
type EntryRow = typeof web3MarathonEntries.$inferSelect;
/** Who is looking at a marathon: their own time zone and local today. */
interface Viewer {
  id: string;
  timeZone: string;
  today: string;
}

/** The official FitCraft account (from the seed). It sells Genesis sneakers and opens proposals. */
const FITCRAFT_ID = '00000000-0000-4000-8000-00000000f17c';

const REASON_LABELS: Record<string, string> = {
  earn: 'Movement reward',
  starter_airdrop: 'Starter airdrop',
  faucet: 'Demo top-up',
  fitpoints: 'FitPoints from holding $ProFit',
  level_up: 'Sneaker level up',
  repair: 'Sneaker repair',
  projenation: 'Projenation',
  market_buy: 'Marketplace purchase',
  market_sale: 'Marketplace sale',
  ftc_pack_demo: '$FTC pack (demo)',
  shop: 'Vault shop',
  stake: 'Staked',
  unstake: 'Unstaked',
  send: 'Sent',
  receive: 'Received',
  marathon_entry: 'Marathon entry',
  marathon_reward: 'Marathon reward',
  marathon_payout: 'Marathon prize',
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Simulated chain context: one block per operation, created on first use. */
export class Chain {
  private block: number | null = null;
  constructor(private readonly db: Db) {}

  async record(t: {
    kind: string;
    summary: string;
    from: string;
    to: string;
    asset?: Web3Asset | null;
    amount?: number | null;
    tokenId?: number | null;
    userId?: string | null;
    counterpartyId?: string | null;
  }): Promise<string> {
    if (this.block == null) {
      const [r] = await this.db.select({ b: sql<number>`coalesce(max(${web3Txs.block}), ${E.GENESIS_BLOCK})::int` }).from(web3Txs);
      this.block = (r?.b ?? E.GENESIS_BLOCK) + 1;
    }
    const hash = E.newTxHash();
    await this.db.insert(web3Txs).values({
      hash,
      block: this.block,
      kind: t.kind,
      summary: t.summary,
      fromAddr: t.from,
      toAddr: t.to,
      asset: t.asset ?? null,
      amount: t.amount ?? null,
      tokenId: t.tokenId ?? null,
      userId: t.userId ?? null,
      counterpartyId: t.counterpartyId ?? null,
    });
    return hash;
  }
}

@Injectable()
export class VaultService {
  private readonly log = new Logger(VaultService.name);

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly wins: WinsService,
  ) {}

  // ================================================================ wallet

  private async wallet(db: Db, userId: string) {
    const [w] = await db.select().from(web3Wallets).where(eq(web3Wallets.userId, userId));
    if (w) return w;
    await db.insert(web3Wallets).values({ userId, address: E.addressFor(userId) }).onConflictDoNothing();
    const [created] = await db.select().from(web3Wallets).where(eq(web3Wallets.userId, userId));
    return created!;
  }

  /** Serialises spending for one member inside a transaction (the Marketplace uses it too). */
  async lock(tx: Tx, userId: string) {
    await this.wallet(tx, userId);
    const [w] = await tx.select().from(web3Wallets).where(eq(web3Wallets.userId, userId)).for('update');
    return w!;
  }

  async balances(db: Db, userId: string): Promise<Web3Balances> {
    const rows = await db
      .select({ asset: web3Ledger.asset, total: sql<number>`coalesce(sum(${web3Ledger.amount}), 0)::float8` })
      .from(web3Ledger)
      .where(eq(web3Ledger.userId, userId))
      .groupBy(web3Ledger.asset);
    const [stake] = await db.select({ amount: web3Stakes.amount }).from(web3Stakes).where(eq(web3Stakes.userId, userId));
    const b: Web3Balances = { FTC: 0, PROFIT: 0, BURN: 0, FP: 0, staked: round2(stake?.amount ?? 0) };
    for (const r of rows) if (r.asset in b) b[r.asset as Web3Asset] = round2(Number(r.total));
    return b;
  }

  /** Adds a ledger entry. Returns false if the idempotency key was already used. */
  async entry(
    db: Db,
    e: { userId: string | null; asset: Web3Asset; amount: number; reason: string; refType?: string; refId?: string; key?: string; txHash?: string },
  ): Promise<boolean> {
    if (e.amount === 0) return true;
    const rows = await db
      .insert(web3Ledger)
      .values({
        userId: e.userId,
        asset: e.asset,
        amount: round2(e.amount),
        reason: e.reason,
        refType: e.refType ?? null,
        refId: e.refId ?? null,
        idempotencyKey: e.key ?? null,
        txHash: e.txHash ?? null,
      })
      .onConflictDoNothing({ target: web3Ledger.idempotencyKey })
      .returning({ id: web3Ledger.id });
    return rows.length > 0;
  }

  private async debit(tx: Tx, userId: string, asset: Web3Asset, amount: number, reason: string, ref?: { type: string; id: string }, txHash?: string) {
    if (amount <= 0) return;
    const b = await this.balances(tx, userId);
    if (b[asset] + 1e-9 < amount) {
      throw badRequest('insufficient_funds', `Not enough ${ASSET_LABELS[asset]}: you need ${round2(amount)} and have ${b[asset]}`);
    }
    await this.entry(tx, { userId, asset, amount: -amount, reason, refType: ref?.type, refId: ref?.id, txHash });
  }

  /** FitPoints accrue from held $ProFit since the last accrual. */
  private async accrueFitPoints(userId: string) {
    await this.db.transaction(async (tx) => {
      const w = await this.lock(tx, userId);
      const now = Date.now();
      const days = (now - w.fitpointsAccruedAt.getTime()) / 86_400_000;
      if (days < 1 / 24) return; // at most hourly
      const b = await this.balances(tx, userId);
      const fp = round2(b.PROFIT * E.FITPOINTS_PER_PROFIT_DAY * days);
      await tx.update(web3Wallets).set({ fitpointsAccruedAt: new Date(now) }).where(eq(web3Wallets.userId, userId));
      if (fp >= 0.01) await this.entry(tx, { userId, asset: 'FP', amount: fp, reason: 'fitpoints' });
    });
  }

  private async stakeInfo(db: Db, userId: string) {
    const [s] = await db.select({ amount: web3Stakes.amount }).from(web3Stakes).where(eq(web3Stakes.userId, userId));
    const staked = s?.amount ?? 0;
    const { tier, multiplier } = E.stakeTier(staked);
    const [pass] = await db
      .select({ qty: web3Items.qty })
      .from(web3Items)
      .where(and(eq(web3Items.userId, userId), eq(web3Items.kind, 'pass_craftian')));
    return { staked, tier, multiplier, isCraftian: tier === 'gold' || (pass?.qty ?? 0) > 0 };
  }

  private todayStart(): Date {
    const ist = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    return new Date(`${ist}T00:00:00+05:30`);
  }

  private async earnedToday(db: Db, userId: string) {
    const rows = await db
      .select({ asset: web3Ledger.asset, total: sql<number>`coalesce(sum(${web3Ledger.amount}), 0)::float8` })
      .from(web3Ledger)
      .where(and(eq(web3Ledger.userId, userId), eq(web3Ledger.reason, 'earn'), gte(web3Ledger.createdAt, this.todayStart())))
      .groupBy(web3Ledger.asset);
    const get = (a: string) => round2(Number(rows.find((r) => r.asset === a)?.total ?? 0));
    return { profit: get('PROFIT'), burn: get('BURN') };
  }

  async summary(userId: string): Promise<VaultSummary> {
    const w = await this.wallet(this.db, userId);
    await this.accrueFitPoints(userId);
    const [balances, mine, stake, today, boosts, items] = await Promise.all([
      this.balances(this.db, userId),
      this.db.select().from(web3Sneakers).where(eq(web3Sneakers.ownerId, userId)),
      this.stakeInfo(this.db, userId),
      this.earnedToday(this.db, userId),
      this.db
        .select({ kind: web3Boosts.kind, expiresAt: web3Boosts.expiresAt })
        .from(web3Boosts)
        .where(and(eq(web3Boosts.userId, userId), gt(web3Boosts.expiresAt, new Date()))),
      this.db.select({ kind: web3Items.kind, qty: web3Items.qty }).from(web3Items).where(and(eq(web3Items.userId, userId), gt(web3Items.qty, 0))),
    ]);
    const equipped = mine.find((s) => s.equipped && this.hatched(s)) ?? null;
    const hatchedCount = mine.filter((s) => this.hatched(s)).length;
    const listings = await this.activeListingsFor(mine.map((s) => s.id));
    const images = await this.modelImages(equipped ? [equipped] : []);
    const faucetAt = w.faucetAt ? new Date(w.faucetAt.getTime() + E.FAUCET.everyHours * 3600_000) : null;
    return {
      address: w.address,
      network: E.NETWORK,
      starterClaimed: !!w.starterClaimedAt,
      balances,
      equipped: equipped ? this.toSneaker(equipped, listings, images) : null,
      sneakerCount: mine.length,
      today: {
        profit: today.profit,
        profitCap: E.profitCap(equipped ? (equipped.rarity as SneakerRarity) : null, hatchedCount),
        burn: today.burn,
        burnCap: E.BURN_DAILY_CAP,
      },
      tier: stake.tier,
      isCraftian: stake.isCraftian,
      multiplier: stake.multiplier,
      boosts: boosts.map((b) => ({ kind: b.kind as ItemKind, expiresAt: b.expiresAt.toISOString() })),
      items: items.map((i) => ({ kind: i.kind as ItemKind, qty: i.qty })),
      faucetAvailableAt: faucetAt && faucetAt.getTime() > Date.now() ? faucetAt.toISOString() : null,
    };
  }

  async claimStarter(userId: string, cls: SneakerClass, postToFeed = true): Promise<VaultSummary> {
    let sneakerId: string | null = null;
    await this.db.transaction(async (tx) => {
      const w = await this.lock(tx, userId);
      if (w.starterClaimedAt) throw conflict('already_claimed', 'You have already claimed your starter pack');
      const chain = new Chain(tx);
      const s = await this.mintSneaker(tx, chain, userId, { class: cls, rarity: 'common', soulbound: true, equipped: true, summary: 'Starter sneaker minted' });
      sneakerId = s.id;
      for (const asset of ['FTC', 'PROFIT'] as const) {
        const amount = E.STARTER_AIRDROP[asset];
        const hash = await chain.record({ kind: 'airdrop', summary: `Starter airdrop: ${amount} ${ASSET_LABELS[asset]}`, from: E.TREASURY, to: w.address, asset, amount, userId });
        await this.entry(tx, { userId, asset, amount, reason: 'starter_airdrop', key: `starter:${asset}:${userId}`, txHash: hash });
        await this.entry(tx, { userId: null, asset, amount: -amount, reason: 'starter_airdrop', refType: 'user', refId: userId });
      }
      await tx.update(web3Wallets).set({ starterClaimedAt: new Date() }).where(eq(web3Wallets.userId, userId));
    });
    if (postToFeed && sneakerId) await this.post(userId, sneakerId, `Joined the FitCraft Vault with a ${SNEAKER_CLASS_INFO[cls].label} starter sneaker.`);
    return this.summary(userId);
  }

  async faucet(userId: string): Promise<VaultSummary> {
    await this.db.transaction(async (tx) => {
      const w = await this.lock(tx, userId);
      if (w.faucetAt && Date.now() - w.faucetAt.getTime() < E.FAUCET.everyHours * 3600_000) {
        throw conflict('faucet_cooldown', 'The demo top-up is available once a day');
      }
      const chain = new Chain(tx);
      for (const asset of ['FTC', 'PROFIT'] as const) {
        const amount = E.FAUCET[asset];
        const hash = await chain.record({ kind: 'faucet', summary: `Demo top-up: ${amount} ${ASSET_LABELS[asset]}`, from: E.TREASURY, to: w.address, asset, amount, userId });
        await this.entry(tx, { userId, asset, amount, reason: 'faucet', txHash: hash });
      }
      await tx.update(web3Wallets).set({ faucetAt: new Date() }).where(eq(web3Wallets.userId, userId));
    });
    return this.summary(userId);
  }

  // ================================================================ sneakers

  private hatched(s: SneakerRow): boolean {
    return !s.hatchAt || s.hatchAt.getTime() <= Date.now();
  }

  /** The photo key of each sneaker's Marketplace model, by model id. */
  private async modelImages(rows: readonly SneakerRow[]): Promise<Map<string, string | null>> {
    const ids = [...new Set(rows.map((r) => r.modelId).filter((x): x is string => !!x))];
    if (!ids.length) return new Map();
    const models = await this.db.select({ id: sneakerModels.id, imageKey: sneakerModels.imageKey }).from(sneakerModels).where(inArray(sneakerModels.id, ids));
    return new Map(models.map((m) => [m.id, m.imageKey]));
  }

  /** `images`: model photo keys by model id (see `modelImages`); a sneaker without a model has no photo. */
  private toSneaker(s: SneakerRow, listings: Map<string, { id: string; priceFtc: number }>, images: ReadonlyMap<string, string | null> = new Map()): Sneaker {
    const hatched = this.hatched(s);
    return {
      id: s.id,
      tokenId: s.tokenId,
      ownerId: s.ownerId,
      class: hatched ? (s.sneakerClass as SneakerClass) : null,
      rarity: hatched ? (s.rarity as SneakerRarity) : null,
      level: s.level,
      stats: hatched ? { efficiency: s.efficiency, luck: s.luck, comfort: s.comfort, resilience: s.resilience } : null,
      durability: round2(s.durability),
      projenations: s.projenations,
      soulbound: s.soulbound,
      equipped: s.equipped,
      hatchAt: s.hatchAt?.toISOString() ?? null,
      hatched,
      parents: s.parentA != null && s.parentB != null ? [s.parentA, s.parentB] : null,
      listing: listings.get(s.id) ?? null,
      seed: s.seed,
      imageUrl: s.modelId ? mediaUrl(images.get(s.modelId)) : null,
      createdAt: s.createdAt.toISOString(),
    };
  }

  private async activeListingsFor(ids: string[]) {
    const map = new Map<string, { id: string; priceFtc: number }>();
    if (!ids.length) return map;
    const rows = await this.db
      .select({ id: web3Listings.id, sneakerId: web3Listings.sneakerId, price: web3Listings.priceFtc })
      .from(web3Listings)
      .where(and(inArray(web3Listings.sneakerId, ids), eq(web3Listings.status, 'active')));
    for (const r of rows) map.set(r.sneakerId, { id: r.id, priceFtc: r.price });
    return map;
  }

  /** Mints a sneaker on the demo chain. Stats are rolled for the rarity unless given (a Marketplace model's fixed stats, with `modelId`). */
  async mintSneaker(
    tx: Db,
    chain: Chain,
    ownerId: string,
    o: {
      class: SneakerClass;
      rarity: SneakerRarity;
      stats?: SneakerStats;
      modelId?: string;
      soulbound?: boolean;
      equipped?: boolean;
      parents?: [number, number];
      hatchAt?: Date;
      summary: string;
    },
  ): Promise<SneakerRow> {
    const stats = o.stats ?? E.rollStats(o.rarity);
    for (let attempt = 0; attempt < 3; attempt++) {
      const [m] = await tx.select({ n: sql<number>`coalesce(max(${web3Sneakers.tokenId}), 1000)::int` }).from(web3Sneakers);
      const tokenId = (m?.n ?? 1000) + 1 + attempt;
      const [row] = await tx
        .insert(web3Sneakers)
        .values({
          tokenId,
          ownerId,
          sneakerClass: o.class,
          rarity: o.rarity,
          efficiency: stats.efficiency,
          luck: stats.luck,
          comfort: stats.comfort,
          resilience: stats.resilience,
          modelId: o.modelId ?? null,
          soulbound: !!o.soulbound,
          equipped: !!o.equipped,
          parentA: o.parents?.[0] ?? null,
          parentB: o.parents?.[1] ?? null,
          hatchAt: o.hatchAt ?? null,
          seed: randomInt(1, 2_000_000_000),
        })
        .onConflictDoNothing({ target: web3Sneakers.tokenId })
        .returning();
      if (!row) continue;
      const to = ownerId === FITCRAFT_ID ? E.TREASURY : E.addressFor(ownerId);
      await chain.record({ kind: 'mint', summary: `${o.summary}: Sneaker #${tokenId}`, from: '0x0000000000000000000000000000000000000000', to, tokenId, userId: ownerId === FITCRAFT_ID ? null : ownerId });
      return row;
    }
    throw new Error('Could not allocate a token id');
  }

  private async ownedSneaker(db: Db, userId: string, id: string): Promise<SneakerRow> {
    const [s] = await db.select().from(web3Sneakers).where(eq(web3Sneakers.id, id));
    if (!s) throw notFound('Sneaker');
    if (s.ownerId !== userId) throw forbidden('This sneaker is not yours');
    return s;
  }

  private async assertNotListed(db: Db, sneakerId: string) {
    const [l] = await db.select({ id: web3Listings.id }).from(web3Listings).where(and(eq(web3Listings.sneakerId, sneakerId), eq(web3Listings.status, 'active')));
    if (l) throw conflict('listed', 'Cancel the marketplace listing first');
  }

  async sneakers(userId: string): Promise<Sneaker[]> {
    const rows = await this.db.select().from(web3Sneakers).where(eq(web3Sneakers.ownerId, userId)).orderBy(desc(web3Sneakers.equipped), desc(web3Sneakers.tokenId));
    const [listings, images] = await Promise.all([this.activeListingsFor(rows.map((r) => r.id)), this.modelImages(rows)]);
    return rows.map((r) => this.toSneaker(r, listings, images));
  }

  async sneaker(id: string): Promise<Sneaker & { history: ChainTx[]; owner: { handle: string; displayName: string } }> {
    const [s] = await this.db.select().from(web3Sneakers).where(eq(web3Sneakers.id, id));
    if (!s) throw notFound('Sneaker');
    const [owner] = await this.db.select({ handle: users.handle, displayName: users.displayName }).from(users).where(eq(users.id, s.ownerId));
    const [listings, images] = await Promise.all([this.activeListingsFor([s.id]), this.modelImages([s])]);
    const history = await this.db.select().from(web3Txs).where(eq(web3Txs.tokenId, s.tokenId)).orderBy(desc(web3Txs.createdAt)).limit(30);
    return { ...this.toSneaker(s, listings, images), history: history.map((h) => this.toTx(h)), owner: owner ?? { handle: 'unknown', displayName: 'Unknown' } };
  }

  /** One sneaker as `Sneaker` (no history), or null when it no longer exists. */
  async sneakerOf(id: string): Promise<Sneaker | null> {
    const [s] = await this.db.select().from(web3Sneakers).where(eq(web3Sneakers.id, id));
    if (!s) return null;
    const [listings, images] = await Promise.all([this.activeListingsFor([s.id]), this.modelImages([s])]);
    return this.toSneaker(s, listings, images);
  }

  /** The member's equipped (hatched) sneaker and how many they own. */
  async equippedAndCount(userId: string): Promise<{ equipped: Sneaker | null; count: number }> {
    const mine = await this.db.select().from(web3Sneakers).where(eq(web3Sneakers.ownerId, userId));
    const equipped = mine.find((s) => s.equipped && this.hatched(s)) ?? null;
    if (!equipped) return { equipped: null, count: mine.length };
    const [listings, images] = await Promise.all([this.activeListingsFor([equipped.id]), this.modelImages([equipped])]);
    return { equipped: this.toSneaker(equipped, listings, images), count: mine.length };
  }

  async equip(userId: string, id: string): Promise<Sneaker[]> {
    await this.db.transaction(async (tx) => {
      const s = await this.ownedSneaker(tx, userId, id);
      if (!this.hatched(s)) throw conflict('incubating', 'This sneaker is still in Oxygen');
      await tx.update(web3Sneakers).set({ equipped: false }).where(eq(web3Sneakers.ownerId, userId));
      await tx.update(web3Sneakers).set({ equipped: true }).where(eq(web3Sneakers.id, id));
    });
    return this.sneakers(userId);
  }

  async levelUp(userId: string, id: string): Promise<Sneaker> {
    await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      const s = await this.ownedSneaker(tx, userId, id);
      if (!this.hatched(s)) throw conflict('incubating', 'This sneaker is still in Oxygen');
      if (s.level >= MAX_SNEAKER_LEVEL) throw conflict('max_level', `Level ${MAX_SNEAKER_LEVEL} is the maximum`);
      const cost = E.levelUpCost(s.level);
      const chain = new Chain(tx);
      const hash = await chain.record({
        kind: 'level_up',
        summary: `Sneaker #${s.tokenId} levelled up to ${s.level + 1}`,
        from: E.addressFor(userId),
        to: E.BURN_ADDRESS,
        asset: 'PROFIT',
        amount: cost.profit,
        tokenId: s.tokenId,
        userId,
      });
      await this.debit(tx, userId, 'PROFIT', cost.profit, 'level_up', { type: 'sneaker', id }, hash);
      if (cost.ftc) await this.debit(tx, userId, 'FTC', cost.ftc, 'level_up', { type: 'sneaker', id }, hash);
      await tx.update(web3Sneakers).set({ level: s.level + 1 }).where(eq(web3Sneakers.id, id));
    });
    return this.sneaker(id);
  }

  async repair(userId: string, id: string, useKit: boolean): Promise<Sneaker> {
    await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      const s = await this.ownedSneaker(tx, userId, id);
      if (s.durability >= 100) throw conflict('not_needed', 'This sneaker is already at 100%');
      const chain = new Chain(tx);
      if (useKit) {
        const [kit] = await tx.select().from(web3Items).where(and(eq(web3Items.userId, userId), eq(web3Items.kind, 'repair_kit')));
        if (!kit || kit.qty < 1) throw badRequest('no_kit', 'You have no repair kits');
        await tx.update(web3Items).set({ qty: kit.qty - 1 }).where(and(eq(web3Items.userId, userId), eq(web3Items.kind, 'repair_kit')));
        await chain.record({ kind: 'repair', summary: `Sneaker #${s.tokenId} repaired with a kit`, from: E.addressFor(userId), to: E.BURN_ADDRESS, tokenId: s.tokenId, userId });
      } else {
        const cost = E.repairCost(s.durability, s.rarity as SneakerRarity);
        const hash = await chain.record({ kind: 'repair', summary: `Sneaker #${s.tokenId} repaired`, from: E.addressFor(userId), to: E.BURN_ADDRESS, asset: 'PROFIT', amount: cost, tokenId: s.tokenId, userId });
        await this.debit(tx, userId, 'PROFIT', cost, 'repair', { type: 'sneaker', id }, hash);
      }
      await tx.update(web3Sneakers).set({ durability: 100 }).where(eq(web3Sneakers.id, id));
    });
    return this.sneaker(id);
  }

  // ================================================================ Projenation

  async projenationQuote(userId: string, a: string, b: string): Promise<ProjenationQuote> {
    const [sa, sb] = await Promise.all([this.ownedSneaker(this.db, userId, a), this.ownedSneaker(this.db, userId, b)]);
    const cost = E.projenationCost(sa.projenations, sb.projenations);
    return {
      costFtc: cost.ftc,
      costProfit: cost.profit,
      rarityOdds: E.rarityOdds(sa.rarity as SneakerRarity, sb.rarity as SneakerRarity),
      classOdds: E.classOdds(sa.sneakerClass as SneakerClass, sb.sneakerClass as SneakerClass),
    };
  }

  async projenate(userId: string, input: ProjenateInput): Promise<Sneaker> {
    if (input.parentA === input.parentB) throw badRequest('same_parent', 'Choose two different sneakers');
    let childId = '';
    await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      const parents = await Promise.all([this.ownedSneaker(tx, userId, input.parentA), this.ownedSneaker(tx, userId, input.parentB)]);
      for (const p of parents) {
        if (!this.hatched(p)) throw conflict('incubating', `Sneaker #${p.tokenId} is still in Oxygen`);
        if (p.projenations >= MAX_PROJENATIONS) throw conflict('max_projenations', `Sneaker #${p.tokenId} has reached ${MAX_PROJENATIONS} Projenations`);
        await this.assertNotListed(tx, p.id);
      }
      const [a, b] = parents as [SneakerRow, SneakerRow];
      const cost = E.projenationCost(a.projenations, b.projenations);
      const rOdds = E.rarityOdds(a.rarity as SneakerRarity, b.rarity as SneakerRarity);
      const cOdds = E.classOdds(a.sneakerClass as SneakerClass, b.sneakerClass as SneakerClass);
      const rarity = E.pick(rOdds, rOdds.map((o) => o.rarity));
      const cls = E.pick(cOdds, cOdds.map((o) => o.class));
      const chain = new Chain(tx);
      const hash = await chain.record({
        kind: 'projenation',
        summary: `Projenation: #${a.tokenId} + #${b.tokenId}`,
        from: E.addressFor(userId),
        to: E.TREASURY,
        asset: 'FTC',
        amount: cost.ftc,
        userId,
      });
      await this.debit(tx, userId, 'FTC', cost.ftc, 'projenation', undefined, hash);
      await this.entry(tx, { userId: null, asset: 'FTC', amount: cost.ftc, reason: 'projenation', refType: 'user', refId: userId });
      await this.debit(tx, userId, 'PROFIT', cost.profit, 'projenation', undefined, hash);
      await tx.update(web3Sneakers).set({ projenations: sql`${web3Sneakers.projenations} + 1` }).where(inArray(web3Sneakers.id, [a.id, b.id]));
      const child = await this.mintSneaker(tx, chain, userId, {
        class: cls,
        rarity,
        parents: [a.tokenId, b.tokenId],
        hatchAt: new Date(Date.now() + PROJENATION_SECONDS * 1000),
        summary: 'Born from Projenation',
      });
      childId = child.id;
    });
    if (input.postToFeed) await this.post(userId, childId, 'A new sneaker is being born: 108 seconds of Oxygen.');
    return this.sneaker(childId);
  }

  // ================================================================ marketplace

  private async ensureGenesis() {
    const [{ n } = { n: 0 }] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(web3Listings)
      .where(and(eq(web3Listings.sellerId, FITCRAFT_ID), eq(web3Listings.status, 'active')));
    if (n >= 6) return;
    const [official] = await this.db.select({ id: users.id }).from(users).where(eq(users.id, FITCRAFT_ID));
    if (!official) return;
    const drops: SneakerRarity[] = ['common', 'common', 'common', 'uncommon', 'uncommon', 'uncommon', 'rare', 'rare', 'epic', 'legendary'];
    const price: Record<SneakerRarity, [number, number]> = { common: [120, 180], uncommon: [250, 350], rare: [500, 700], epic: [1200, 1500], legendary: [3000, 4000] };
    await this.db.transaction(async (tx) => {
      const chain = new Chain(tx);
      for (const rarity of drops.slice(0, 10 - n)) {
        const cls = SNEAKER_CLASSES[randomInt(SNEAKER_CLASSES.length)]!;
        const s = await this.mintSneaker(tx, chain, FITCRAFT_ID, { class: cls, rarity, summary: 'Genesis drop' });
        const [lo, hi] = price[rarity];
        const p = Math.round((lo + randomInt(hi - lo + 1)) / 5) * 5;
        await tx.insert(web3Listings).values({ sneakerId: s.id, sellerId: FITCRAFT_ID, priceFtc: p });
        await chain.record({ kind: 'list', summary: `Genesis #${s.tokenId} listed for ${p} $FTC`, from: E.TREASURY, to: E.TREASURY, tokenId: s.tokenId, asset: 'FTC', amount: p });
      }
    });
  }

  /** Active listings. `mine`: only the viewer's; `notMine`: everyone else's (the Marketplace's "From members"). */
  async market(viewerId: string, f: { rarity?: string; class?: string; sort?: string; mine?: boolean; notMine?: boolean }): Promise<MarketListing[]> {
    await this.ensureGenesis();
    const where: SQL[] = [eq(web3Listings.status, 'active')];
    if (f.mine) where.push(eq(web3Listings.sellerId, viewerId));
    if (f.notMine) where.push(ne(web3Listings.sellerId, viewerId));
    if (f.rarity && (SNEAKER_RARITIES as readonly string[]).includes(f.rarity)) where.push(eq(web3Sneakers.rarity, f.rarity));
    if (f.class && (SNEAKER_CLASSES as readonly string[]).includes(f.class)) where.push(eq(web3Sneakers.sneakerClass, f.class));
    const order =
      f.sort === 'price_asc' ? asc(web3Listings.priceFtc) : f.sort === 'price_desc' ? desc(web3Listings.priceFtc) : desc(web3Listings.createdAt);
    const rows = await this.db
      .select({
        l: web3Listings,
        s: web3Sneakers,
        imageKey: sneakerModels.imageKey,
        seller: { id: users.id, handle: users.handle, displayName: users.displayName, avatarKey: users.avatarKey },
      })
      .from(web3Listings)
      .innerJoin(web3Sneakers, eq(web3Sneakers.id, web3Listings.sneakerId))
      .innerJoin(users, eq(users.id, web3Listings.sellerId))
      .leftJoin(sneakerModels, eq(sneakerModels.id, web3Sneakers.modelId))
      .where(and(...where))
      .orderBy(order)
      .limit(60);
    return rows.map((r) => ({
      id: r.l.id,
      sneaker: this.toSneaker(r.s, new Map([[r.s.id, { id: r.l.id, priceFtc: r.l.priceFtc }]]), new Map(r.s.modelId ? [[r.s.modelId, r.imageKey]] : [])),
      seller: { id: r.seller.id, handle: r.seller.handle, displayName: r.seller.displayName, avatarUrl: mediaUrl(r.seller.avatarKey) },
      priceFtc: r.l.priceFtc,
      isMine: r.l.sellerId === viewerId,
      createdAt: r.l.createdAt.toISOString(),
    }));
  }

  async list(userId: string, sneakerId: string, priceFtc: number): Promise<Sneaker> {
    await this.db.transaction(async (tx) => {
      const s = await this.ownedSneaker(tx, userId, sneakerId);
      if (s.soulbound) throw conflict('soulbound', 'Starter sneakers are soulbound and cannot be sold');
      if (!this.hatched(s)) throw conflict('incubating', 'This sneaker is still in Oxygen');
      await this.assertNotListed(tx, sneakerId);
      await tx.insert(web3Listings).values({ sneakerId, sellerId: userId, priceFtc: round2(priceFtc) });
      if (s.equipped) await tx.update(web3Sneakers).set({ equipped: false }).where(eq(web3Sneakers.id, sneakerId));
      await new Chain(tx).record({ kind: 'list', summary: `Sneaker #${s.tokenId} listed for ${round2(priceFtc)} $FTC`, from: E.addressFor(userId), to: E.addressFor(userId), tokenId: s.tokenId, asset: 'FTC', amount: priceFtc, userId });
    });
    return this.sneaker(sneakerId);
  }

  async cancelListing(userId: string, listingId: string): Promise<void> {
    const [l] = await this.db.select().from(web3Listings).where(eq(web3Listings.id, listingId));
    if (!l || l.status !== 'active') throw notFound('Listing');
    if (l.sellerId !== userId) throw forbidden('This listing is not yours');
    await this.db.update(web3Listings).set({ status: 'cancelled', closedAt: new Date() }).where(eq(web3Listings.id, listingId));
  }

  async buy(userId: string, listingId: string, postToFeed = true): Promise<Sneaker> {
    const bought = await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      return this.buyListingIn(tx, userId, listingId);
    });
    if (postToFeed) await this.announceMarketBuy(userId, bought.sneakerId, bought.tokenLabel);
    return this.sneaker(bought.sneakerId);
  }

  /** The feed post after a marketplace buy (`POST /vault/market/:id/buy` and the Marketplace). */
  async announceMarketBuy(userId: string, sneakerId: string, tokenLabel: string): Promise<void> {
    await this.post(userId, sneakerId, `Picked up a ${tokenLabel} on the FitCraft marketplace.`);
  }

  /**
   * Buys a listing inside the caller's transaction (lock the buyer's wallet
   * first). The buyer pays the price; a member seller receives it less the
   * 5% marketplace fee (`E.MARKET_FEE`), which goes to the treasury; a Genesis
   * sale from FitCraft goes to the treasury in full.
   */
  async buyListingIn(tx: Tx, userId: string, listingId: string): Promise<{ sneakerId: string; tokenId: number; tokenLabel: string; priceFtc: number; txHash: string }> {
    const [l] = await tx.select().from(web3Listings).where(eq(web3Listings.id, listingId)).for('update');
    if (!l || l.status !== 'active') throw conflict('not_available', 'This sneaker has already been sold');
    if (l.sellerId === userId) throw conflict('own_listing', 'You cannot buy your own listing');
    const [s] = await tx.select().from(web3Sneakers).where(eq(web3Sneakers.id, l.sneakerId));
    if (!s) throw notFound('Sneaker');
    const fee = round2(l.priceFtc * E.MARKET_FEE);
    const chain = new Chain(tx);
    const hash = await chain.record({
      kind: 'sale',
      summary: `Sneaker #${s.tokenId} bought for ${l.priceFtc} $FTC`,
      from: E.addressFor(userId),
      to: l.sellerId === FITCRAFT_ID ? E.TREASURY : E.addressFor(l.sellerId),
      asset: 'FTC',
      amount: l.priceFtc,
      tokenId: s.tokenId,
      userId,
      counterpartyId: l.sellerId === FITCRAFT_ID ? null : l.sellerId,
    });
    await this.debit(tx, userId, 'FTC', l.priceFtc, 'market_buy', { type: 'sneaker', id: s.id }, hash);
    if (l.sellerId === FITCRAFT_ID) {
      await this.entry(tx, { userId: null, asset: 'FTC', amount: l.priceFtc, reason: 'market_sale', refType: 'sneaker', refId: s.id });
    } else {
      await this.entry(tx, { userId: l.sellerId, asset: 'FTC', amount: l.priceFtc - fee, reason: 'market_sale', refType: 'sneaker', refId: s.id, txHash: hash });
      await this.entry(tx, { userId: null, asset: 'FTC', amount: fee, reason: 'market_fee', refType: 'sneaker', refId: s.id });
    }
    const hasEquipped = await tx.select({ id: web3Sneakers.id }).from(web3Sneakers).where(and(eq(web3Sneakers.ownerId, userId), eq(web3Sneakers.equipped, true)));
    await tx.update(web3Sneakers).set({ ownerId: userId, equipped: hasEquipped.length === 0 }).where(eq(web3Sneakers.id, s.id));
    await tx.update(web3Listings).set({ status: 'sold', buyerId: userId, closedAt: new Date() }).where(eq(web3Listings.id, l.id));
    return {
      sneakerId: s.id,
      tokenId: s.tokenId,
      tokenLabel: `${s.rarity[0]!.toUpperCase()}${s.rarity.slice(1)} ${SNEAKER_CLASS_INFO[s.sneakerClass as SneakerClass].label} #${s.tokenId}`,
      priceFtc: l.priceFtc,
      txHash: hash,
    };
  }

  // ================================================================ shop, boosters, transfers

  shop(): ShopItem[] {
    return E.SHOP;
  }

  async buyItem(userId: string, kind: ItemKind, qty: number): Promise<VaultSummary> {
    const item = E.SHOP.find((i) => i.kind === kind);
    if (!item) throw notFound('Item');
    await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      const total = item.price * qty;
      const hash = await new Chain(tx).record({ kind: 'shop', summary: `Bought ${qty} × ${item.name}`, from: E.addressFor(userId), to: E.TREASURY, asset: item.asset, amount: total, userId });
      await this.debit(tx, userId, item.asset, total, 'shop', { type: 'item', id: kind }, hash);
      if (item.asset !== 'FP') await this.entry(tx, { userId: null, asset: item.asset, amount: total, reason: 'shop', refType: 'user', refId: userId });
      await this.addItem(tx, userId, kind, qty);
    });
    return this.summary(userId);
  }

  private async addItem(db: Db, userId: string, kind: ItemKind, qty: number) {
    await db
      .insert(web3Items)
      .values({ userId, kind, qty })
      .onConflictDoUpdate({ target: [web3Items.userId, web3Items.kind], set: { qty: sql`${web3Items.qty} + ${qty}` } });
  }

  async useItem(userId: string, kind: ItemKind, sneakerId?: string): Promise<VaultSummary> {
    if (kind === 'repair_kit') {
      if (!sneakerId) throw badRequest('sneaker_required', 'Choose a sneaker to repair');
      await this.repair(userId, sneakerId, true);
      return this.summary(userId);
    }
    if (kind !== 'booster') throw badRequest('not_usable', 'Passes are active while you hold them');
    await this.db.transaction(async (tx) => {
      const [it] = await tx.select().from(web3Items).where(and(eq(web3Items.userId, userId), eq(web3Items.kind, 'booster'))).for('update');
      if (!it || it.qty < 1) throw badRequest('no_booster', 'You have no boosters');
      const [active] = await tx
        .select({ id: web3Boosts.id })
        .from(web3Boosts)
        .where(and(eq(web3Boosts.userId, userId), gt(web3Boosts.expiresAt, new Date())));
      if (active) throw conflict('boost_active', 'A booster is already active');
      await tx.update(web3Items).set({ qty: it.qty - 1 }).where(and(eq(web3Items.userId, userId), eq(web3Items.kind, 'booster')));
      await tx.insert(web3Boosts).values({ userId, kind: 'booster', expiresAt: new Date(Date.now() + E.BOOSTER_HOURS * 3600_000) });
      await new Chain(tx).record({ kind: 'boost', summary: 'Earning booster activated: ×1.5 for 24 hours', from: E.addressFor(userId), to: E.BURN_ADDRESS, userId });
    });
    return this.summary(userId);
  }

  async send(userId: string, input: SendTokensInput): Promise<VaultSummary> {
    const handle = input.handle.replace(/^@/, '').toLowerCase();
    const [to] = await this.db.select({ id: users.id, handle: users.handle }).from(users).where(eq(sql`lower(${users.handle})`, handle));
    if (!to) throw notFound('Member');
    if (to.id === userId) throw badRequest('self_send', 'You cannot send tokens to yourself');
    await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      await this.wallet(tx, to.id);
      const hash = await new Chain(tx).record({
        kind: 'transfer',
        summary: `Sent ${input.amount} ${ASSET_LABELS[input.asset]} to @${to.handle}`,
        from: E.addressFor(userId),
        to: E.addressFor(to.id),
        asset: input.asset,
        amount: input.amount,
        userId,
        counterpartyId: to.id,
      });
      await this.debit(tx, userId, input.asset, input.amount, 'send', { type: 'user', id: to.id }, hash);
      await this.entry(tx, { userId: to.id, asset: input.asset, amount: input.amount, reason: 'receive', refType: 'user', refId: userId, txHash: hash });
    });
    return this.summary(userId);
  }

  // ================================================================ staking and Craftians

  async stake(userId: string, amount: number): Promise<CraftianStatus> {
    await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      const hash = await new Chain(tx).record({ kind: 'stake', summary: `Staked ${amount} $FTC`, from: E.addressFor(userId), to: E.TREASURY, asset: 'FTC', amount, userId });
      await this.debit(tx, userId, 'FTC', amount, 'stake', undefined, hash);
      await tx
        .insert(web3Stakes)
        .values({ userId, amount })
        .onConflictDoUpdate({ target: web3Stakes.userId, set: { amount: sql`${web3Stakes.amount} + ${amount}` } });
    });
    return this.craftian(userId);
  }

  async unstake(userId: string, amount: number): Promise<CraftianStatus> {
    await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      const [s] = await tx.select().from(web3Stakes).where(eq(web3Stakes.userId, userId));
      if (!s || s.amount + 1e-9 < amount) throw badRequest('insufficient_stake', 'You have not staked that much');
      const hash = await new Chain(tx).record({ kind: 'unstake', summary: `Unstaked ${amount} $FTC`, from: E.TREASURY, to: E.addressFor(userId), asset: 'FTC', amount, userId });
      await tx.update(web3Stakes).set({ amount: round2(s.amount - amount) }).where(eq(web3Stakes.userId, userId));
      await this.entry(tx, { userId, asset: 'FTC', amount, reason: 'unstake', txHash: hash });
    });
    return this.craftian(userId);
  }

  async craftian(userId: string): Promise<CraftianStatus> {
    const s = await this.stakeInfo(this.db, userId);
    const perk = (title: string, body: string) => ({ title, body, unlocked: s.isCraftian });
    return {
      tier: s.tier,
      isCraftian: s.isCraftian,
      staked: round2(s.staked),
      multiplier: s.multiplier,
      tiers: E.STAKE_LEVELS,
      perks: [
        perk('Upgraded profile', 'An animated Craftian halo and badge on your profile'),
        perk('Enhanced profile sharing', 'Share cards with your sneaker showcase and earnings'),
        perk('Exclusive dietician access', 'Priority requests to verified dieticians'),
        perk('Live wellness sessions', 'Live yoga and strength classes with certified coaches'),
        perk('Premium podcasts', 'FitCraft Studio episodes before anyone else'),
        perk('Governance', 'Create proposals and vote on how FitCraft grows'),
        perk('Early marathon access', 'Join Ambition marathons before they open'),
      ],
    };
  }

  // ================================================================ governance

  private async ensureProposals() {
    const [{ n } = { n: 0 }] = await this.db.select({ n: sql<number>`count(*)::int` }).from(web3Proposals);
    if (n > 0) return;
    const [official] = await this.db.select({ id: users.id }).from(users).where(eq(users.id, FITCRAFT_ID));
    if (!official) return;
    const days = (d: number) => new Date(Date.now() + d * 86_400_000);
    await this.db.insert(web3Proposals).values([
      {
        title: 'Add kabaddi and kho kho to Ambition marathons',
        body: 'Count verified kabaddi and kho kho sessions towards Ambition marathon scores, with the same daily cap as other sports.',
        options: ['For', 'Against', 'Abstain'],
        endsAt: days(6),
        createdBy: FITCRAFT_ID,
      },
      {
        title: 'Raise the Mandala Mission reward to 400 $ProFit',
        body: 'Completing 16 of 24 days is a real habit. Raise the Mission reward from 300 to 400 $ProFit from the next cycle.',
        options: ['For', 'Against', 'Abstain'],
        endsAt: days(4),
        createdBy: FITCRAFT_ID,
      },
      {
        title: 'Where should the first FitCraft community yoga day be?',
        body: 'The treasury will fund a free community yoga morning. Vote for the city.',
        options: ['Bengaluru', 'Mumbai', 'Delhi', 'Chennai'],
        endsAt: days(9),
        createdBy: FITCRAFT_ID,
      },
    ]);
  }

  private async voteWeight(db: Db, userId: string): Promise<number> {
    const b = await this.balances(db, userId);
    return round2(b.FTC + b.staked);
  }

  async proposals(userId: string): Promise<Proposal[]> {
    await this.ensureProposals();
    const rows = await this.db
      .select({ p: web3Proposals, author: users.displayName })
      .from(web3Proposals)
      .innerJoin(users, eq(users.id, web3Proposals.createdBy))
      .orderBy(desc(web3Proposals.createdAt))
      .limit(30);
    if (!rows.length) return [];
    const votes = await this.db.select().from(web3Votes).where(inArray(web3Votes.proposalId, rows.map((r) => r.p.id)));
    return rows.map(({ p, author }) => {
      const tallies = p.options.map((_, i) => round2(votes.filter((v) => v.proposalId === p.id && v.choice === i).reduce((s, v) => s + v.weight, 0)));
      const mine = votes.find((v) => v.proposalId === p.id && v.userId === userId);
      return {
        id: p.id,
        title: p.title,
        body: p.body,
        options: p.options,
        tallies,
        myVote: mine?.choice ?? null,
        endsAt: p.endsAt.toISOString(),
        status: p.endsAt.getTime() > Date.now() ? 'open' : 'closed',
        author,
      };
    });
  }

  async vote(userId: string, proposalId: string, choice: number): Promise<Proposal[]> {
    const [p] = await this.db.select().from(web3Proposals).where(eq(web3Proposals.id, proposalId));
    if (!p) throw notFound('Proposal');
    if (p.endsAt.getTime() <= Date.now()) throw conflict('closed', 'Voting has closed');
    if (choice >= p.options.length) throw badRequest('bad_choice', 'Unknown option');
    const weight = await this.voteWeight(this.db, userId);
    if (weight <= 0) throw badRequest('no_weight', 'Hold or stake $FTC to vote');
    await this.db.transaction(async (tx) => {
      await tx
        .insert(web3Votes)
        .values({ proposalId, userId, choice, weight })
        .onConflictDoUpdate({ target: [web3Votes.proposalId, web3Votes.userId], set: { choice, weight } });
      await new Chain(tx).record({ kind: 'vote', summary: `Voted "${p.options[choice]}" on "${p.title}" with ${weight} $FTC`, from: E.addressFor(userId), to: E.TREASURY, userId });
    });
    return this.proposals(userId);
  }

  async createProposal(userId: string, input: CreateProposalInput): Promise<Proposal[]> {
    const s = await this.stakeInfo(this.db, userId);
    if (!s.isCraftian) throw forbidden('Only Craftians can create proposals');
    await this.db.insert(web3Proposals).values({
      title: input.title,
      body: input.body,
      options: ['For', 'Against', 'Abstain'],
      endsAt: new Date(Date.now() + input.days * 86_400_000),
      createdBy: userId,
    });
    return this.proposals(userId);
  }

  // ================================================================ earning engine

  /** Rewards a newly saved activity. Idempotent per activity; never throws into the caller's flow. */
  async earnForActivity(userId: string, a: ActivityRow): Promise<void> {
    try {
      await this.earn(userId, a);
    } catch (err) {
      this.log.warn(`Vault earning failed for activity ${a.id}: ${String(err)}`);
    }
  }

  private async earn(userId: string, a: ActivityRow) {
    const [done] = await this.db.select({ id: web3Earnings.activityId }).from(web3Earnings).where(eq(web3Earnings.activityId, a.id));
    if (done) return;
    const minutes = a.movingSeconds / 60;
    const trust = a.trustLevel as TrustLevel;
    const eligible = rewardEligible(trust, a.proofFlags ?? []);
    if (!eligible || minutes < 1) {
      await this.db
        .insert(web3Earnings)
        .values({
          activityId: a.id,
          userId,
          eligible: false,
          reason: trust === 'self_reported' ? 'Self-reported activities never earn rewards' : minutes < 1 ? 'Under a minute of movement' : 'Flagged by the movement checks',
        })
        .onConflictDoNothing();
      return;
    }

    // BurnCredit Standard v1: grade the energy evidence; weaker evidence is credited conservatively.
    const graded = E.burnGrade({ source: a.source, kcalMethod: a.kcalMethod, kcal: a.kcalEstimate, avgHr: a.avgHr });
    const credited = E.creditedKcal(a.kcalEstimate, graded.grade);
    await this.db.transaction(async (tx) => {
      const w = await this.lock(tx, userId);
      const mine = await tx.select().from(web3Sneakers).where(eq(web3Sneakers.ownerId, userId));
      const equipped = mine.find((s) => s.equipped && this.hatched(s)) ?? null;
      const stake = await this.stakeInfo(tx, userId);
      const [boost] = await tx
        .select({ id: web3Boosts.id })
        .from(web3Boosts)
        .where(and(eq(web3Boosts.userId, userId), gt(web3Boosts.expiresAt, new Date())));
      const today = await this.earnedToday(tx, userId);
      const cap = E.profitCap(equipped ? (equipped.rarity as SneakerRarity) : null, mine.filter((s) => this.hatched(s)).length);
      const r = E.computeEarning({
        minutes,
        timed: a.source === 'timer',
        creditedKcal: credited,
        kcalBank: w.kcalBank,
        sport: a.sport as Sport,
        sneaker: equipped
          ? {
              class: equipped.sneakerClass as SneakerClass,
              rarity: equipped.rarity as SneakerRarity,
              level: equipped.level,
              stats: { efficiency: equipped.efficiency, luck: equipped.luck, comfort: equipped.comfort, resilience: equipped.resilience },
              durability: equipped.durability,
            }
          : null,
        boosted: !!boost,
        stakeMultiplier: stake.multiplier,
        todayProfit: today.profit,
        todayBurn: today.burn,
        cap,
      });

      const chain = new Chain(tx);
      const att = E.attestationHash({ activityId: a.id, trust, sport: a.sport, minutes, kcal: a.kcalEstimate, method: a.kcalMethod, grade: graded.grade });
      const attTx = await chain.record({ kind: 'attest', summary: `Proof of Movement attested (${Math.round(minutes)} min ${a.sport.replace(/_/g, ' ')}, ${trust})`, from: E.TREASURY, to: w.address, userId });
      let mintTx: string | null = null;
      if (r.profit > 0) {
        mintTx = await chain.record({ kind: 'reward', summary: `Movement reward: ${r.profit} $ProFit`, from: E.TREASURY, to: w.address, asset: 'PROFIT', amount: r.profit, userId });
        await this.entry(tx, { userId, asset: 'PROFIT', amount: r.profit, reason: 'earn', refType: 'activity', refId: a.id, key: `earn:PROFIT:${a.id}`, txHash: mintTx });
      }
      if (r.burn > 0) {
        const h = await chain.record({ kind: 'reward', summary: `BurnCredits minted: ${r.burn} (100 active kcal each, grade ${graded.grade})`, from: E.TREASURY, to: w.address, asset: 'BURN', amount: r.burn, userId });
        await this.entry(tx, { userId, asset: 'BURN', amount: r.burn, reason: 'earn', refType: 'activity', refId: a.id, key: `earn:BURN:${a.id}`, txHash: h });
        mintTx ??= h;
      }
      await tx.update(web3Wallets).set({ kcalBank: r.bankAfter }).where(eq(web3Wallets.userId, userId));
      if (equipped && r.durabilityLoss > 0) {
        await tx.update(web3Sneakers).set({ durability: Math.max(0, round2(equipped.durability - r.durabilityLoss)) }).where(eq(web3Sneakers.id, equipped.id));
      }
      const drop = equipped ? E.rollDrop(equipped.luck) : null;
      if (drop) {
        await this.addItem(tx, userId, drop, 1);
        await chain.record({ kind: 'drop', summary: `Mystery drop: ${drop === 'booster' ? 'earning booster' : 'repair kit'}`, from: E.TREASURY, to: w.address, userId });
      }
      await tx
        .insert(web3Earnings)
        .values({
          activityId: a.id,
          userId,
          eligible: true,
          reason: r.profit === 0 && today.profit >= cap ? "Today's $ProFit cap is reached; BurnCredits still count" : null,
          profit: r.profit,
          burn: r.burn,
          durabilityLoss: r.durabilityLoss,
          sneakerTokenId: equipped?.tokenId ?? null,
          drop,
          burnGrade: graded.grade,
          activeKcal: a.kcalEstimate,
          creditedKcal: credited,
          kcalBankAfter: r.bankAfter,
          burnNote: graded.note ?? (credited > 0 && r.burn === 0 && today.burn >= E.BURN_DAILY_CAP ? "Today's BurnCredit cap is reached; the energy is banked" : null),
          attestationHash: att,
          txHash: mintTx ?? attTx,
        })
        .onConflictDoNothing();
    });
  }

  async earning(userId: string, activityId: string): Promise<ActivityEarning | null> {
    const [e] = await this.db.select().from(web3Earnings).where(and(eq(web3Earnings.activityId, activityId), eq(web3Earnings.userId, userId)));
    if (!e) return null;
    return {
      activityId: e.activityId,
      eligible: e.eligible,
      reason: e.reason,
      profit: e.profit,
      burn: e.burn,
      burnGrade: (e.burnGrade as BurnGrade | null) ?? null,
      activeKcal: e.activeKcal,
      creditedKcal: e.creditedKcal,
      kcalBank: e.kcalBankAfter,
      burnNote: e.burnNote,
      durabilityLoss: e.durabilityLoss,
      sneakerTokenId: e.sneakerTokenId,
      drop: (e.drop as ItemKind | null) ?? null,
      attestationHash: e.attestationHash,
      txHash: e.txHash,
      createdAt: e.createdAt.toISOString(),
    };
  }

  // ================================================================ history

  private toTx(t: typeof web3Txs.$inferSelect): ChainTx {
    return {
      hash: t.hash,
      block: t.block,
      kind: t.kind,
      summary: t.summary,
      from: t.fromAddr,
      to: t.toAddr,
      asset: (t.asset as Web3Asset | null) ?? null,
      amount: t.amount,
      tokenId: t.tokenId,
      createdAt: t.createdAt.toISOString(),
    };
  }

  async ledger(userId: string, cursorRaw: string | undefined, limit: number, asset?: Web3Asset): Promise<Page<LedgerEntry>> {
    const cursor = decodeCursor(cursorRaw);
    const rows = await this.db
      .select()
      .from(web3Ledger)
      .where(and(eq(web3Ledger.userId, userId), asset ? eq(web3Ledger.asset, asset) : undefined, beforeCursor(web3Ledger.createdAt, web3Ledger.id, cursor)))
      .orderBy(desc(web3Ledger.createdAt), desc(web3Ledger.id))
      .limit(limit + 1);
    return toPage(rows, limit, (r) => ({
      id: r.id,
      asset: r.asset as Web3Asset,
      amount: r.amount,
      reason: r.reason,
      label: REASON_LABELS[r.reason] ?? r.reason,
      refType: r.refType,
      refId: r.refId,
      txHash: r.txHash,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async txs(userId: string, cursorRaw: string | undefined, limit: number): Promise<Page<ChainTx>> {
    const cursor = decodeCursor(cursorRaw);
    const rows = await this.db
      .select()
      .from(web3Txs)
      .where(and(or(eq(web3Txs.userId, userId), eq(web3Txs.counterpartyId, userId)), beforeCursor(web3Txs.createdAt, web3Txs.id, cursor)))
      .orderBy(desc(web3Txs.createdAt), desc(web3Txs.id))
      .limit(limit + 1);
    return toPage(rows, limit, (r) => this.toTx(r));
  }

  async tx(hash: string): Promise<ChainTx> {
    const [t] = await this.db.select().from(web3Txs).where(eq(web3Txs.hash, hash));
    if (!t) throw notFound('Transaction');
    return this.toTx(t);
  }

  // ================================================================ marathons
  //
  // Scheduled FitCraft events, in each member's own time zone (see economy.ts).
  // Entry fees, Mission rewards and Ambition prizes stay on the ledger above.

  /** The viewer's time zone and local today. */
  private async viewer(userId: string, now = new Date()): Promise<Viewer> {
    const [u] = await this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId));
    const timeZone = u?.tz ?? 'UTC';
    let today: string;
    try {
      today = localDateOf(now, timeZone);
    } catch {
      today = localDateOf(now, 'UTC');
    }
    return { id: userId, timeZone, today };
  }

  private editionOfRow(m: MarathonRow): E.Edition {
    const format = m.format as MarathonFormat;
    // Rows made before editions were keyed by local date fall back to their start.
    return E.editionFromSlug(format, m.slug) ?? E.editionOf(format, m.startsAt.toISOString().slice(0, 10));
  }

  /**
   * The viewer's current editions: both tiers of their own TGIF Friday and of
   * the Mandala cycle their today falls in. Created on first use; an
   * unsettled row from before editions followed time zones takes their window.
   */
  private async ensureEditions(today: string): Promise<MarathonRow[]> {
    const slugs: string[] = [];
    for (const format of E.ALL_FORMATS) {
      const e = E.currentEdition(format, today);
      for (const tier of MARATHON_TIERS) {
        const slug = E.marathonSlug(format, tier, e.key);
        slugs.push(slug);
        await this.db
          .insert(web3Marathons)
          .values({
            slug,
            tier,
            format,
            title: E.marathonTitle(format, tier),
            startsAt: e.startsAt,
            endsAt: e.endsAt,
            entryFee: tier === 'ambition' ? E.AMBITION.entryFee : 0,
            sponsorPool: tier === 'ambition' ? E.AMBITION.sponsorPool : 0,
          })
          .onConflictDoUpdate({
            target: web3Marathons.slug,
            set: { startsAt: e.startsAt, endsAt: e.endsAt },
            setWhere: and(isNull(web3Marathons.settledAt), or(ne(web3Marathons.startsAt, e.startsAt), ne(web3Marathons.endsAt, e.endsAt))),
          });
      }
    }
    const rows = await this.db.select().from(web3Marathons).where(inArray(web3Marathons.slug, slugs));
    return slugs.map((s) => rows.find((r) => r.slug === s)!).filter(Boolean);
  }

  /** Each entrant's score in an edition, from their sessions on its local dates. */
  private async editionScores(e: E.Edition, userIds: readonly string[]): Promise<Map<string, E.EditionScore>> {
    const out = new Map<string, E.EditionScore>();
    if (!userIds.length) return out;
    const rows = await this.db
      .select({
        ownerId: activities.ownerId,
        id: activities.id,
        sport: activities.sport,
        localDate: activities.localDate,
        timeZone: activities.timeZone,
        startedAt: activities.startedAt,
        elapsedSeconds: activities.elapsedSeconds,
        movingSeconds: activities.movingSeconds,
        distanceM: activities.distanceM,
        trustLevel: activities.trustLevel,
        proofFlags: activities.proofFlags,
        verification: activities.verification,
      })
      .from(activities)
      .where(
        and(
          inArray(activities.ownerId, [...userIds]),
          isNull(activities.deletedAt),
          gte(activities.localDate, e.localStart),
          lte(activities.localDate, e.localEnd),
        ),
      );
    for (const id of userIds) {
      out.set(id, E.scoreEdition(e, rows.filter((r) => r.ownerId === id).map((r) => ({ ...r, proofFlags: r.proofFlags ?? [] }))));
    }
    return out;
  }

  private standingInputs(entries: EntryRow[], scores: Map<string, E.EditionScore>, zero: E.EditionScore) {
    return entries.map((en) => {
      const s = scores.get(en.userId) ?? zero;
      return { userId: en.userId, joinedAt: en.joinedAt, primary: s.primary, secondary: s.secondary, reachedAfterSec: s.reachedAfterSec, entry: en, score: s };
    });
  }

  /** Unsettled editions whose last time zone has finished. Settled on any read, so nobody has to open them. */
  private async settleDue(now = new Date()) {
    const due = await this.db
      .select()
      .from(web3Marathons)
      .where(and(isNull(web3Marathons.settledAt), lte(web3Marathons.endsAt, now), gte(web3Marathons.endsAt, new Date(now.getTime() - 60 * 86_400_000))))
      .limit(20);
    for (const m of due) await this.settle(m, now);
  }

  /**
   * As soon as an entrant meets the target: the completion badge in My Wins
   * (and, for a Mission, its reward). Once the edition has finished in every
   * time zone: Ambition places and prizes (finishers in places 1–3), each
   * entry's result for Marathon History, and the final numbers on the badges.
   */
  private async settle(m: MarathonRow, now = new Date()) {
    const e = this.editionOfRow(m);
    const entries = await this.db.select().from(web3MarathonEntries).where(eq(web3MarathonEntries.marathonId, m.id));
    const scores = await this.editionScores(e, entries.map((x) => x.userId));
    const zero = E.scoreEdition(e, []);
    const rules = E.MARATHON_RULES[m.format as MarathonFormat];
    const tier = m.tier as MarathonTier;
    const format = m.format as MarathonFormat;

    for (const en of entries) {
      const s = scores.get(en.userId) ?? zero;
      if (en.completed || !s.completed) continue;
      await this.db.transaction(async (tx) => {
        const [fresh] = await tx
          .update(web3MarathonEntries)
          .set({ completed: true, result: E.editionResult(e, s) })
          .where(and(eq(web3MarathonEntries.marathonId, m.id), eq(web3MarathonEntries.userId, en.userId), eq(web3MarathonEntries.completed, false)))
          .returning({ userId: web3MarathonEntries.userId });
        if (!fresh) return;
        if (tier === 'mission') {
          const paid = await this.entry(tx, {
            userId: en.userId,
            asset: 'PROFIT',
            amount: rules.missionReward,
            reason: 'marathon_reward',
            refType: 'marathon',
            refId: m.id,
            key: `marathon:${m.id}:${en.userId}`,
          });
          if (paid) {
            await new Chain(tx).record({ kind: 'reward', summary: `${m.title} completed: ${rules.missionReward} $ProFit`, from: E.TREASURY, to: E.addressFor(en.userId), asset: 'PROFIT', amount: rules.missionReward, userId: en.userId });
            await tx.update(web3MarathonEntries).set({ payout: rules.missionReward }).where(and(eq(web3MarathonEntries.marathonId, m.id), eq(web3MarathonEntries.userId, en.userId)));
          }
        }
        await this.wins.award(tx, {
          userId: en.userId,
          kind: 'marathon',
          title: `${m.title} Challenge Winner`,
          result: E.marathonWinResult(e, s),
          completedOn: s.completedOn ?? e.localEnd,
          refId: m.id,
          marathon: { format, tier, rank: null, entrants: entries.length },
          bodyData: false,
          target: { type: 'marathon', id: m.id },
        });
      });
    }

    if (now.getTime() < m.endsAt.getTime() || m.settledAt) return;
    await this.db.transaction(async (tx) => {
      const [locked] = await tx.select().from(web3Marathons).where(eq(web3Marathons.id, m.id)).for('update');
      if (!locked || locked.settledAt) return;
      const current = await tx.select().from(web3MarathonEntries).where(eq(web3MarathonEntries.marathonId, m.id));
      const ranked = E.rankStandings(format, this.standingInputs(current, scores, zero));
      const pool = m.entryFee * current.length + m.sponsorPool;
      const chain = new Chain(tx);
      let paid = 0;
      for (let i = 0; i < ranked.length; i++) {
        const r = ranked[i]!;
        const completed = r.entry.completed || r.score.completed;
        // Mission is not a competition: no places, only completion.
        const rank = tier === 'ambition' ? i + 1 : null;
        const prize = tier === 'ambition' ? E.ambitionPrize(i + 1, pool, completed) : null;
        if (prize) {
          paid += prize;
          const h = await chain.record({ kind: 'payout', summary: `${m.title}: place ${i + 1} prize ${prize} $FTC`, from: E.TREASURY, to: E.addressFor(r.userId), asset: 'FTC', amount: prize, userId: r.userId });
          await this.entry(tx, { userId: r.userId, asset: 'FTC', amount: prize, reason: 'marathon_payout', refType: 'marathon', refId: m.id, key: `marathon:${m.id}:${r.userId}`, txHash: h });
        }
        await tx
          .update(web3MarathonEntries)
          .set({ rank, score: r.score.score, completed, result: E.editionResult(e, r.score), ...(prize ? { payout: prize } : {}) })
          .where(and(eq(web3MarathonEntries.marathonId, m.id), eq(web3MarathonEntries.userId, r.userId)));
        if (completed) await this.wins.placeMarathon(tx, r.userId, m.id, { rank, entrants: current.length, result: E.marathonWinResult(e, r.score) });
      }
      if (tier === 'ambition') await this.entry(tx, { userId: null, asset: 'FTC', amount: -paid, reason: 'marathon_payout', refType: 'marathon', refId: m.id });
      await tx.update(web3Marathons).set({ settledAt: new Date() }).where(eq(web3Marathons.id, m.id));
    });
  }

  /** The viewer's live progress in an edition they joined, in their own time zone. */
  private progressOf(e: E.Edition, s: E.EditionScore, viewer: Viewer): MarathonProgress {
    if (e.format === 'tgif') {
      return {
        kind: 'tgif',
        localDate: e.key,
        closesAt: E.memberWindow(e, viewer.timeZone).end.toISOString(),
        unit: 'km',
        accepted: s.acceptedKm,
        target: E.TGIF.targetKm,
        remaining: round2(Math.max(0, E.TGIF.targetKm - s.acceptedKm)),
        pending: s.pending,
        acceptedSports: [...E.TGIF.sports],
      };
    }
    const status = E.windowStatus(e, viewer.today);
    const day = status === 'upcoming' ? 0 : Math.min(E.MANDALA.cycleDays, daysBetween(e.localStart, viewer.today) + 1);
    return {
      kind: 'mandala',
      cycleStart: e.localStart,
      cycleEnd: e.localEnd,
      cycleDay: day,
      cycleDays: E.MANDALA.cycleDays,
      qualifyingDays: s.qualifyingDays,
      requiredDays: E.MANDALA.requiredDays,
      minMinutes: E.MANDALA.minMinutes,
      today: status === 'ended' ? 'ended' : (s.minutesByDay.get(viewer.today) ?? 0) >= E.MANDALA.minMinutes ? 'qualified' : 'not_yet',
      pending: s.pending,
    };
  }

  /**
   * An edition as the viewer sees it: `startsAt`, `endsAt` and `status` are
   * their own window (their time zone); `settled` once every time zone has finished.
   */
  private async toMarathon(m: MarathonRow, viewer: Viewer): Promise<Marathon & { standings: MarathonStanding[] }> {
    const e = this.editionOfRow(m);
    const format = m.format as MarathonFormat;
    const tier = m.tier as MarathonTier;
    const entries = await this.db
      .select({ entry: web3MarathonEntries, u: { id: users.id, handle: users.handle, displayName: users.displayName, avatarKey: users.avatarKey }, hidden: sql<boolean>`not ${notBlocked(viewer.id, users.id)}` })
      .from(web3MarathonEntries)
      .innerJoin(users, eq(users.id, web3MarathonEntries.userId))
      .where(eq(web3MarathonEntries.marathonId, m.id));
    const scores = await this.editionScores(e, entries.map((x) => x.entry.userId));
    const zero = E.scoreEdition(e, []);
    const settled = !!m.settledAt;
    const ranked = settled
      ? [...entries].sort((a, b) => (a.entry.rank ?? 1e9) - (b.entry.rank ?? 1e9) || (b.entry.score ?? 0) - (a.entry.score ?? 0) || a.entry.joinedAt.getTime() - b.entry.joinedAt.getTime())
      : E.rankStandings(format, this.standingInputs(entries.map((x) => x.entry), scores, zero)).map((r) => entries.find((x) => x.entry.userId === r.userId)!);
    const standings: MarathonStanding[] = [];
    ranked.forEach((x, i) => {
      const s = scores.get(x.entry.userId) ?? zero;
      if (x.hidden) return; // a block either way: left out, places unchanged
      standings.push({
        rank: settled && x.entry.rank != null ? x.entry.rank : i + 1,
        user: { id: x.u.id, handle: x.u.handle, displayName: x.u.displayName, avatarUrl: mediaUrl(x.u.avatarKey) },
        score: settled && x.entry.score != null ? x.entry.score : s.score,
        completed: x.entry.completed || s.completed,
        payout: x.entry.payout,
        isMe: x.u.id === viewer.id,
      });
    });
    const mineIndex = ranked.findIndex((x) => x.entry.userId === viewer.id);
    const mine = mineIndex >= 0 ? ranked[mineIndex]!.entry : null;
    const s = mine ? (scores.get(viewer.id) ?? zero) : null;
    const window = E.memberWindow(e, viewer.timeZone);
    const copy = E.marathonCopy(format, tier, m.entryFee);
    const ambition = tier === 'ambition';
    return {
      id: m.id,
      slug: m.slug,
      tier,
      format,
      title: m.title,
      description: copy.description,
      rules: copy.rules,
      startsAt: window.start.toISOString(),
      endsAt: window.end.toISOString(),
      status: E.windowStatus(e, viewer.today),
      entryFee: m.entryFee,
      pool: round2(m.entryFee * entries.length + m.sponsorPool),
      reward: ambition ? { payoutPct: [...E.AMBITION.payoutPct] } : { profit: E.MARATHON_RULES[format].missionReward },
      target: E.MARATHON_RULES[format].target,
      entrants: entries.length,
      joined: !!mine,
      me:
        mine && s
          ? {
              score: settled && mine.score != null ? mine.score : s.score,
              rank: ambition ? (settled ? mine.rank : mineIndex + 1) : null,
              completed: mine.completed || s.completed,
              payout: mine.payout,
            }
          : null,
      settled,
      edition: E.editionLabel(e),
      progress: mine && s ? this.progressOf(e, s, viewer) : null,
      acceptedActivity: E.MARATHON_RULES[format].acceptedActivity,
      standings,
    };
  }

  /** GET /marathons (and /vault/marathons): the viewer's four current editions, TGIF then Mandala, Mission then Ambition. */
  async marathons(userId: string): Promise<Marathon[]> {
    const viewer = await this.viewer(userId);
    await this.settleDue();
    const rows = await this.ensureEditions(viewer.today);
    for (const m of rows) await this.settle(m);
    const fresh = await this.db.select().from(web3Marathons).where(inArray(web3Marathons.id, rows.map((r) => r.id)));
    const out: Marathon[] = [];
    for (const r of rows) {
      const { standings: _standings, ...m } = await this.toMarathon(fresh.find((f) => f.id === r.id) ?? r, viewer);
      out.push(m);
    }
    return out;
  }

  /** GET /marathons/:id: any edition, with its standings (people you blocked, or who blocked you, are left out). */
  async marathon(userId: string, id: string): Promise<Marathon & { standings: MarathonStanding[] }> {
    const [m0] = await this.db.select().from(web3Marathons).where(eq(web3Marathons.id, id));
    if (!m0) throw notFound('Marathon');
    await this.settle(m0);
    const [m] = await this.db.select().from(web3Marathons).where(eq(web3Marathons.id, id));
    return this.toMarathon(m!, await this.viewer(userId));
  }

  /**
   * Per format, the id of the viewer's next open or upcoming edition (their
   * own window, not settled), Mission before Ambition; null when there is none.
   * Makes the current editions on first use, like `GET /marathons`.
   */
  async nextMarathonIds(userId: string): Promise<Record<MarathonFormat, string | null>> {
    const viewer = await this.viewer(userId);
    const rows = await this.ensureEditions(viewer.today);
    const now = Date.now();
    const next = (format: MarathonFormat) =>
      MARATHON_TIERS.map((tier) => rows.find((m) => m.format === format && m.tier === tier)).find(
        (m) => m && !m.settledAt && m.endsAt.getTime() > now && E.windowStatus(this.editionOfRow(m), viewer.today) !== 'ended',
      )?.id ?? null;
    return { tgif: next('tgif'), mandala: next('mandala') };
  }

  /** Whether the member owns at least one FitCraft Sneakers NFT. */
  async hasSneaker(userId: string): Promise<boolean> {
    const [s] = await this.db.select({ id: web3Sneakers.id }).from(web3Sneakers).where(eq(web3Sneakers.ownerId, userId)).limit(1);
    return !!s;
  }

  /**
   * Enters an edition while the viewer's own window is open. Every tier needs a
   * FitCraft Sneakers NFT (400 `no_sneaker`); Ambition also needs the terms
   * accepted (400 `terms_required`) and the entry fee, held in escrow on the ledger.
   */
  async join(userId: string, id: string, acceptTerms = false): Promise<Marathon> {
    const [m] = await this.db.select().from(web3Marathons).where(eq(web3Marathons.id, id));
    if (!m) throw notFound('Marathon');
    const viewer = await this.viewer(userId);
    const e = this.editionOfRow(m);
    if (E.windowStatus(e, viewer.today) === 'ended' || Date.now() >= m.endsAt.getTime() || m.settledAt) throw conflict('ended', 'This marathon has ended');
    await this.db.transaction(async (tx) => {
      await this.lock(tx, userId);
      const [already] = await tx.select().from(web3MarathonEntries).where(and(eq(web3MarathonEntries.marathonId, id), eq(web3MarathonEntries.userId, userId)));
      if (already) return;
      const owned = await tx.select({ id: web3Sneakers.id }).from(web3Sneakers).where(eq(web3Sneakers.ownerId, userId)).limit(1);
      if (!owned.length) throw badRequest('no_sneaker', 'Claim your starter sneaker in the Vault first');
      const ambition = m.tier === 'ambition';
      if (ambition && !acceptTerms) throw badRequest('terms_required', 'Confirm you have read the entry fee, ranking and prize terms to enter');
      const chain = new Chain(tx);
      if (m.entryFee > 0) {
        const h = await chain.record({ kind: 'escrow', summary: `${m.title}: ${m.entryFee} $FTC entry held in escrow`, from: E.addressFor(userId), to: E.TREASURY, asset: 'FTC', amount: m.entryFee, userId });
        await this.debit(tx, userId, 'FTC', m.entryFee, 'marathon_entry', { type: 'marathon', id }, h);
        await this.entry(tx, { userId: null, asset: 'FTC', amount: m.entryFee, reason: 'marathon_entry', refType: 'marathon', refId: id });
      } else {
        await chain.record({ kind: 'join', summary: `Joined ${m.title}`, from: E.addressFor(userId), to: E.TREASURY, userId });
      }
      await tx.insert(web3MarathonEntries).values({ marathonId: id, userId, termsAcceptedAt: ambition ? new Date() : null });
    });
    // Sessions already recorded in the window count at once (a Mission may complete straight away).
    await this.settle(m);
    const { standings: _standings, ...out } = await this.toMarathon(m, viewer);
    return out;
  }

  /**
   * GET /me/marathon-history: editions you entered that are over for you,
   * newest first. Once settled, the stored result and (Ambition) final rank;
   * before that, the result so far and no rank.
   */
  async marathonHistory(userId: string): Promise<MarathonResult[]> {
    const viewer = await this.viewer(userId);
    await this.settleDue();
    const rows = await this.db
      .select({ m: web3Marathons, en: web3MarathonEntries })
      .from(web3MarathonEntries)
      .innerJoin(web3Marathons, eq(web3Marathons.id, web3MarathonEntries.marathonId))
      .where(eq(web3MarathonEntries.userId, userId))
      .orderBy(desc(web3Marathons.endsAt))
      .limit(100);
    const over = rows.filter((r) => r.m.settledAt || E.windowStatus(this.editionOfRow(r.m), viewer.today) === 'ended');
    if (!over.length) return [];
    const counts = await this.db
      .select({ id: web3MarathonEntries.marathonId, n: sql<number>`count(*)::int` })
      .from(web3MarathonEntries)
      .where(inArray(web3MarathonEntries.marathonId, over.map((r) => r.m.id)))
      .groupBy(web3MarathonEntries.marathonId);
    const out: MarathonResult[] = [];
    for (const { m, en } of over) {
      const e = this.editionOfRow(m);
      let completed = en.completed;
      let result = en.result;
      if (!m.settledAt || !result) {
        const s = (await this.editionScores(e, [userId])).get(userId)!;
        completed = completed || s.completed;
        result = E.editionResult(e, s);
      }
      out.push({
        marathonId: m.id,
        title: m.title,
        format: m.format as MarathonFormat,
        tier: m.tier as MarathonTier,
        edition: E.editionLabel(e),
        completed,
        rank: m.settledAt && m.tier === 'ambition' ? en.rank : null,
        entrants: counts.find((c) => c.id === m.id)?.n ?? 0,
        result,
        endedOn: e.localEnd,
      });
    }
    return out.sort((a, b) => (a.endedOn < b.endedOn ? 1 : a.endedOn > b.endedOn ? -1 : 0));
  }

  // ================================================================ feed

  /** A Vault moment shared to the member's followers, linked to the sneaker. */
  private async post(userId: string, sneakerId: string, body: string) {
    try {
      await this.db.insert(posts).values({ authorId: userId, type: 'progress', body, visibility: 'followers', linkedType: 'sneaker', linkedId: sneakerId });
    } catch (err) {
      this.log.warn(`Vault feed post failed: ${String(err)}`);
    }
  }

  static readonly ITEM_KINDS = ITEM_KINDS;
}
