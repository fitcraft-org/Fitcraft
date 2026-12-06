import { HttpStatus, Injectable } from '@nestjs/common';
import {
  FTC_PACKS,
  localDateOf,
  MARATHON_FORMATS,
  MARATHON_TIERS,
  profitRatePerMinute,
  SNEAKER_CLASS_INFO,
  SNEAKER_CLASS_SPORTS,
  type FtcHome,
  type FtcPack,
  type MarketCollection,
  type MarketHome,
  type ModelsQuery,
  type PurchaseKind,
  type PurchaseQuote,
  type PurchaseReceipt,
  type SneakerClass,
  type SneakerModel,
  type SneakerModelDetail,
  type SneakerRarity,
} from '@fitcraft/shared';
import { and, asc, count, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import { AppError, badRequest, conflict, notFound } from '../../common/errors';
import { FITCRAFT_ACCOUNT_ID } from '../../common/fitcraft';
import { mediaUrl } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { marketPurchases, sneakerCollections, sneakerModels, users, web3Ledger, web3Listings, web3Sneakers } from '../../db/schema';
import * as E from '../vault/economy';
import { Chain, type Tx, VaultService } from '../vault/vault.service';
import { COLLECTION, COLLECTION_SLUG, FEE_LINE, ftcQuote, inrQuote, MARATHON_LINES, modelQuote, PACK_DAILY_LIMIT, packItem } from './rules';

type ModelRow = typeof sneakerModels.$inferSelect;
type PurchaseRow = typeof marketPurchases.$inferSelect;
type SneakerRow = typeof web3Sneakers.$inferSelect;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** "Graphite Runner #1043" for a model's sneaker; "Rare Runner #1042" otherwise. */
export function sneakerItem(s: Pick<SneakerRow, 'tokenId' | 'rarity' | 'sneakerClass'>, modelName: string | null): string {
  if (modelName) return `${modelName} #${s.tokenId}`;
  const cls = SNEAKER_CLASS_INFO[s.sneakerClass as SneakerClass]?.label ?? s.sneakerClass;
  return `${s.rarity[0]!.toUpperCase()}${s.rarity.slice(1)} ${cls} #${s.tokenId}`;
}

/**
 * The Marketplace (Home → third dot): the FitCraft Sneakers collection,
 * other members' listings and Buy $FTC (demo). Every FTC movement goes
 * through the Vault's ledger and demo-chain transactions; purchases are
 * idempotent per member and key (`market_purchases`).
 */
@Injectable()
export class MarketService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly vault: VaultService,
  ) {}

  private async balancesOf(userId: string): Promise<{ FTC: number; PROFIT: number }> {
    const b = await this.vault.balances(this.db, userId);
    return { FTC: b.FTC, PROFIT: b.PROFIT };
  }

  // ================================================================ home and models

  async home(userId: string): Promise<MarketHome> {
    // The listings first: the Vault market may mint Genesis listings on first use.
    const fromMembers = await this.vault.market(userId, { notMine: true });
    const [balances, collection, models, mine] = await Promise.all([this.balancesOf(userId), this.collection(), this.models(userId, { sort: 'featured' }), this.vault.equippedAndCount(userId)]);
    return {
      balances,
      collection: { ...collection, heroUrl: collection.heroUrl ?? models.find((m) => m.imageUrl)?.imageUrl ?? null, models: models.length },
      models: models.filter((m) => !m.soldOut),
      fromMembers,
      mine,
    };
  }

  private async collection(): Promise<Omit<MarketCollection, 'models'>> {
    const [c] = await this.db.select().from(sneakerCollections).where(eq(sneakerCollections.slug, COLLECTION_SLUG));
    return { title: c?.title ?? COLLECTION.title, subtitle: c?.subtitle ?? COLLECTION.subtitle, heroUrl: mediaUrl(c?.heroKey) };
  }

  private toModel(m: ModelRow, owned: number): SneakerModel {
    return {
      id: m.id,
      slug: m.slug,
      name: m.name,
      collection: m.collection,
      class: m.sneakerClass as SneakerClass,
      rarity: m.rarity as SneakerRarity,
      stats: { efficiency: m.efficiency, luck: m.luck, comfort: m.comfort, resilience: m.resilience },
      priceFtc: m.priceFtc,
      supply: m.supply,
      minted: m.minted,
      soldOut: m.minted >= m.supply,
      owned,
      imageUrl: mediaUrl(m.imageKey),
      gallery: m.galleryKeys.map((k) => mediaUrl(k)).filter((u): u is string => !!u),
      blurb: m.blurb,
      sample: m.isDemo,
    };
  }

  /** How many sneakers of each model the member owns, by model id. */
  private async ownedByModel(userId: string): Promise<Map<string, number>> {
    const rows = await this.db
      .select({ modelId: web3Sneakers.modelId, n: count() })
      .from(web3Sneakers)
      .where(and(eq(web3Sneakers.ownerId, userId), isNotNull(web3Sneakers.modelId)))
      .groupBy(web3Sneakers.modelId);
    return new Map(rows.map((r) => [r.modelId!, r.n]));
  }

  /** GET /market/models: every model (sold out ones flagged), by class; featured = display order. */
  async models(userId: string, q: Partial<ModelsQuery>): Promise<SneakerModel[]> {
    const order =
      q.sort === 'price_asc'
        ? [asc(sneakerModels.priceFtc), asc(sneakerModels.position)]
        : q.sort === 'price_desc'
          ? [desc(sneakerModels.priceFtc), asc(sneakerModels.position)]
          : [asc(sneakerModels.position), asc(sneakerModels.name)];
    const [rows, owned] = await Promise.all([
      this.db
        .select()
        .from(sneakerModels)
        .where(q.class ? eq(sneakerModels.sneakerClass, q.class) : undefined)
        .orderBy(...order),
      this.ownedByModel(userId),
    ]);
    return rows.map((m) => this.toModel(m, owned.get(m.id) ?? 0));
  }

  private async modelRow(slug: string): Promise<ModelRow> {
    const [m] = await this.db.select().from(sneakerModels).where(eq(sneakerModels.slug, slug));
    if (!m) throw notFound('Sneaker model');
    return m;
  }

  /** GET /market/models/:slug: the model, the sports it earns full rate on, its rate at level 1 and the marathons it enters. */
  async model(userId: string, slug: string): Promise<SneakerModelDetail> {
    const m = await this.modelRow(slug);
    const [[owned], next] = await Promise.all([
      this.db.select({ n: count() }).from(web3Sneakers).where(and(eq(web3Sneakers.modelId, m.id), eq(web3Sneakers.ownerId, userId))),
      this.vault.nextMarathonIds(userId),
    ]);
    const cls = m.sneakerClass as SneakerClass;
    const fullRateSports = [...SNEAKER_CLASS_SPORTS[cls]];
    const { rate } = profitRatePerMinute({
      sport: fullRateSports[0]!,
      sneaker: { class: cls, level: 1, stats: { efficiency: m.efficiency, comfort: m.comfort }, durability: 100 },
      boosted: false,
      stakeMultiplier: 1,
    });
    return {
      ...this.toModel(m, owned?.n ?? 0),
      fullRateSports,
      profitPerMinute: round2(rate),
      marathons: MARATHON_FORMATS.map((format) => ({ format, ...MARATHON_LINES[format], tiers: [...MARATHON_TIERS], nextId: next[format] })),
    };
  }

  // ================================================================ quotes

  async modelQuote(userId: string, slug: string): Promise<PurchaseQuote> {
    const m = await this.modelRow(slug);
    const b = await this.balancesOf(userId);
    return modelQuote(m.name, m.priceFtc, b.FTC);
  }

  /** A member listing as Review purchase shows it: the Vault rule (the buyer pays the price; the seller pays the fee). */
  async listingQuote(userId: string, listingId: string): Promise<PurchaseQuote> {
    const l = await this.listing(this.db, listingId);
    if (l.sellerId === userId) throw ownListing();
    if (l.status !== 'active') throw conflict('not_available', 'This sneaker has already been sold');
    const b = await this.balancesOf(userId);
    return ftcQuote({ kind: 'listing', item: l.item, price: l.priceFtc, fee: 0, balance: b.FTC, feeLine: l.sellerId === FITCRAFT_ACCOUNT_ID ? FEE_LINE.genesis : FEE_LINE.listing });
  }

  packQuote(packId: string): PurchaseQuote {
    const p = this.pack(packId);
    return inrQuote('pack', packItem(p), p.priceInr);
  }

  private pack(packId: string): FtcPack {
    const p = FTC_PACKS.find((x) => x.id === packId);
    if (!p) throw notFound('Pack');
    return p;
  }

  private async listing(db: Database | Tx, listingId: string) {
    const [r] = await db
      .select({ l: web3Listings, s: web3Sneakers, modelName: sneakerModels.name })
      .from(web3Listings)
      .innerJoin(web3Sneakers, eq(web3Sneakers.id, web3Listings.sneakerId))
      .leftJoin(sneakerModels, eq(sneakerModels.id, web3Sneakers.modelId))
      .where(eq(web3Listings.id, listingId));
    if (!r) throw notFound('Listing');
    return { ...r.l, item: sneakerItem(r.s, r.modelName) };
  }

  // ================================================================ buying

  /** A key already used by this member: the same purchase replays; anything else is 409. */
  private async prior(tx: Tx, userId: string, key: string, kind: PurchaseKind, refId: string): Promise<PurchaseRow | null> {
    const [p] = await tx
      .select()
      .from(marketPurchases)
      .where(and(eq(marketPurchases.userId, userId), eq(marketPurchases.idempotencyKey, key)));
    if (!p) return null;
    if (p.kind !== kind || p.refId !== refId) throw conflict('idempotency_key_reused', 'This key was already used for a different purchase');
    return p;
  }

  private async receipt(userId: string, p: PurchaseRow): Promise<PurchaseReceipt> {
    const [sneaker, balances] = await Promise.all([p.sneakerId ? this.vault.sneakerOf(p.sneakerId) : Promise.resolve(null), this.balancesOf(userId)]);
    return { kind: p.kind, item: p.item, total: p.total, currency: p.currency, txHash: p.txHash, sneaker, balances, at: p.createdAt.toISOString() };
  }

  /**
   * POST /market/models/:slug/buy: mints a new sneaker of the model (its
   * class, rarity and stats; hatched, full durability, level 1; equipped when
   * you have none equipped) and debits price + fee in FTC. 409 `sold_out`
   * once `minted` reaches `supply`; 400 `insufficient_balance`.
   */
  async buyModel(userId: string, slug: string, key: string): Promise<{ receipt: PurchaseReceipt; created: boolean }> {
    const model = await this.modelRow(slug);
    const out = await this.db.transaction(async (tx) => {
      await this.vault.lock(tx, userId);
      const prior = await this.prior(tx, userId, key, 'model', model.id);
      if (prior) return { row: prior, created: false };
      const [m] = await tx.select().from(sneakerModels).where(eq(sneakerModels.id, model.id)).for('update');
      if (!m) throw notFound('Sneaker model');
      if (m.minted >= m.supply) throw conflict('sold_out', `${m.name} is sold out`);
      const b = await this.vault.balances(tx, userId);
      const { price, fee, total, enough } = modelQuote(m.name, m.priceFtc, b.FTC);
      if (!enough) throw insufficient(total, b.FTC);

      const chain = new Chain(tx);
      const [equipped] = await tx
        .select({ id: web3Sneakers.id })
        .from(web3Sneakers)
        .where(and(eq(web3Sneakers.ownerId, userId), eq(web3Sneakers.equipped, true)))
        .limit(1);
      const s = await this.vault.mintSneaker(tx, chain, userId, {
        class: m.sneakerClass as SneakerClass,
        rarity: m.rarity as SneakerRarity,
        stats: { efficiency: m.efficiency, luck: m.luck, comfort: m.comfort, resilience: m.resilience },
        modelId: m.id,
        equipped: !equipped,
        summary: `${m.name} minted`,
      });
      const hash = await chain.record({
        kind: 'purchase',
        summary: `${m.name} #${s.tokenId} bought for ${price} $FTC + ${fee} $FTC network fee`,
        from: E.addressFor(userId),
        to: E.TREASURY,
        asset: 'FTC',
        amount: total,
        tokenId: s.tokenId,
        userId,
      });
      await this.vault.entry(tx, { userId, asset: 'FTC', amount: -total, reason: 'market_buy', refType: 'sneaker_model', refId: m.id, key: `market:${userId}:${key}`, txHash: hash });
      await this.vault.entry(tx, { userId: null, asset: 'FTC', amount: price, reason: 'market_sale', refType: 'sneaker_model', refId: m.id });
      await this.vault.entry(tx, { userId: null, asset: 'FTC', amount: fee, reason: 'market_fee', refType: 'sneaker_model', refId: m.id });
      await tx
        .update(sneakerModels)
        .set({ minted: sql`${sneakerModels.minted} + 1` })
        .where(eq(sneakerModels.id, m.id));
      const [row] = await tx
        .insert(marketPurchases)
        .values({ userId, kind: 'model', refId: m.id, item: m.name, currency: 'FTC', total, txHash: hash, sneakerId: s.id, idempotencyKey: key })
        .returning();
      return { row: row!, created: true };
    });
    return { receipt: await this.receipt(userId, out.row), created: out.created };
  }

  /**
   * POST /market/listings/:id/buy: the Vault marketplace buy (its rules and
   * fee, and its feed post), idempotent on the key. 400 `own_listing`,
   * 400 `insufficient_balance`, 409 `not_available` once sold or cancelled.
   */
  async buyListing(userId: string, listingId: string, key: string): Promise<{ receipt: PurchaseReceipt; created: boolean }> {
    const out = await this.db.transaction(async (tx) => {
      await this.vault.lock(tx, userId);
      const prior = await this.prior(tx, userId, key, 'listing', listingId);
      if (prior) return { row: prior, created: false, label: null };
      const l = await this.listing(tx, listingId);
      if (l.sellerId === userId) throw ownListing();
      if (l.status === 'active') {
        const b = await this.vault.balances(tx, userId);
        if (b.FTC + 1e-9 < l.priceFtc) throw insufficient(l.priceFtc, b.FTC);
      }
      const bought = await this.vault.buyListingIn(tx, userId, listingId);
      const [row] = await tx
        .insert(marketPurchases)
        .values({ userId, kind: 'listing', refId: listingId, item: l.item, currency: 'FTC', total: bought.priceFtc, txHash: bought.txHash, sneakerId: bought.sneakerId, idempotencyKey: key })
        .returning();
      return { row: row!, created: true, label: bought.tokenLabel };
    });
    if (out.created && out.label && out.row.sneakerId) await this.vault.announceMarketBuy(userId, out.row.sneakerId, out.label);
    return { receipt: await this.receipt(userId, out.row), created: out.created };
  }

  /**
   * POST /market/ftc/:packId/buy: credits `ftc + bonus` FTC from the demo
   * treasury (nothing is charged). At most `PACK_DAILY_LIMIT` packs per member
   * and local day (429 `too_many`).
   */
  async buyPack(userId: string, packId: string, key: string): Promise<{ receipt: PurchaseReceipt; created: boolean }> {
    const pack = this.pack(packId);
    const out = await this.db.transaction(async (tx) => {
      const w = await this.vault.lock(tx, userId);
      const prior = await this.prior(tx, userId, key, 'pack', pack.id);
      if (prior) return { row: prior, created: false };
      const since = await this.localDayStart(tx, userId);
      const [today] = await tx
        .select({ n: count() })
        .from(marketPurchases)
        .where(and(eq(marketPurchases.userId, userId), eq(marketPurchases.kind, 'pack'), gte(marketPurchases.createdAt, since)));
      if ((today?.n ?? 0) >= PACK_DAILY_LIMIT) {
        throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'too_many', `This demo allows ${PACK_DAILY_LIMIT} $FTC packs a day. Try again tomorrow.`);
      }
      const amount = pack.ftc + pack.bonus;
      const hash = await new Chain(tx).record({ kind: 'ftc_pack', summary: `Demo $FTC pack: ${amount} $FTC (nothing charged)`, from: E.TREASURY, to: w.address, asset: 'FTC', amount, userId });
      await this.vault.entry(tx, { userId, asset: 'FTC', amount, reason: 'ftc_pack_demo', refType: 'ftc_pack', refId: pack.id, key: `ftc_pack:${userId}:${key}`, txHash: hash });
      await this.vault.entry(tx, { userId: null, asset: 'FTC', amount: -amount, reason: 'ftc_pack_demo', refType: 'user', refId: userId });
      const [row] = await tx
        .insert(marketPurchases)
        .values({ userId, kind: 'pack', refId: pack.id, item: packItem(pack), currency: 'INR', total: pack.priceInr, txHash: hash, idempotencyKey: key })
        .returning();
      return { row: row!, created: true };
    });
    return { receipt: await this.receipt(userId, out.row), created: out.created };
  }

  /** Midnight of the member's own today (their stored time zone; UTC when it is unknown). */
  private async localDayStart(db: Database | Tx, userId: string, now = new Date()): Promise<Date> {
    const [u] = await db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId));
    const tz = u?.tz ?? 'UTC';
    try {
      return E.zonedMidnight(localDateOf(now, tz), tz);
    } catch {
      return E.zonedMidnight(localDateOf(now, 'UTC'), 'UTC');
    }
  }

  // ================================================================ Buy $FTC

  /** GET /market/ftc: balances, the packs and your latest $FTC purchases and Marketplace payments. */
  async ftcHome(userId: string): Promise<FtcHome> {
    const [balances, entries] = await Promise.all([
      this.balancesOf(userId),
      this.db
        .select()
        .from(web3Ledger)
        .where(and(eq(web3Ledger.userId, userId), eq(web3Ledger.asset, 'FTC'), inArray(web3Ledger.reason, ['ftc_pack_demo', 'market_buy'])))
        .orderBy(desc(web3Ledger.createdAt), desc(web3Ledger.id))
        .limit(10),
    ]);
    const modelIds = entries.filter((e) => e.refType === 'sneaker_model' && e.refId).map((e) => e.refId!);
    const sneakerIds = entries.filter((e) => e.refType === 'sneaker' && e.refId).map((e) => e.refId!);
    const [models, sneakers] = await Promise.all([
      modelIds.length ? this.db.select({ id: sneakerModels.id, name: sneakerModels.name }).from(sneakerModels).where(inArray(sneakerModels.id, modelIds)) : [],
      sneakerIds.length
        ? this.db
            .select({ id: web3Sneakers.id, tokenId: web3Sneakers.tokenId, rarity: web3Sneakers.rarity, sneakerClass: web3Sneakers.sneakerClass, modelName: sneakerModels.name })
            .from(web3Sneakers)
            .leftJoin(sneakerModels, eq(sneakerModels.id, web3Sneakers.modelId))
            .where(inArray(web3Sneakers.id, sneakerIds))
        : [],
    ]);
    const label = (e: (typeof entries)[number]): string => {
      if (e.reason === 'ftc_pack_demo') {
        const p = FTC_PACKS.find((x) => x.id === e.refId);
        return p ? `Bought ${packItem(p)} (demo)` : 'Bought $FTC (demo)';
      }
      const model = models.find((m) => m.id === e.refId);
      if (model) return `Bought ${model.name}`;
      const s = sneakers.find((x) => x.id === e.refId);
      return s ? `Bought ${sneakerItem(s, s.modelName)}` : 'Marketplace purchase';
    };
    return {
      balances,
      packs: FTC_PACKS.map((p) => ({ ...p })),
      recent: entries.map((e) => ({ id: e.id, label: label(e), amount: e.amount, createdAt: e.createdAt.toISOString() })),
    };
  }
}

const ownListing = () => badRequest('own_listing', 'You cannot buy your own listing');
const insufficient = (need: number, have: number) => badRequest('insufficient_balance', `Not enough $FTC: you need ${round2(need)} and have ${round2(have)}`);
