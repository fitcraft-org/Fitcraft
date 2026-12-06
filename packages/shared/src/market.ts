import { z } from 'zod';

import type { Sport } from './enums';
import { idempotencyKeySchema } from './schemas';
import { SNEAKER_CLASSES, type MarathonFormat, type MarathonTier, type MarketListing, type Sneaker, type SneakerClass, type SneakerRarity, type SneakerStats } from './web3';

/**
 * The Marketplace (Home → third dot), from the FitCraft 2.0 Marketplace
 * handoff slides. Everything runs on the FitCraft Demo Chain: no real money,
 * tokens or deliveries. Tabs: NFTs (opens first) · Buy $FTC · Winners &
 * Earners · Fitness Shop.
 */

export const MARKET_TABS = ['nfts', 'ftc', 'winners', 'shop'] as const;
export type MarketTab = (typeof MARKET_TABS)[number];

export const MARKET_TAB_LABEL: Record<MarketTab, string> = { nfts: 'NFTs', ftc: 'Buy $FTC', winners: 'Winners & Earners', shop: 'Fitness Shop' };

/** The demo network fee, shown at review: 2% of the price, at least 1 FTC. */
export const MARKET_FEE_PCT = 2;
export const MARKET_FEE_MIN_FTC = 1;

export function marketFee(priceFtc: number): number {
  return Math.max(MARKET_FEE_MIN_FTC, Math.round(priceFtc * MARKET_FEE_PCT) / 100);
}

/** Sneaker stats run up to 55 (legendary); shown as a share of that. */
export const SNEAKER_STAT_MAX = 55;

export const SNEAKER_STAT_INFO: Record<keyof SneakerStats | 'durability', { label: string; body: string }> = {
  efficiency: { label: 'Efficiency', body: 'How much $ProFit each verified minute earns. The biggest single factor in what a sneaker pays.' },
  luck: { label: 'Luck', body: 'The chance of a drop after a session: boosters, repair kits and passes.' },
  comfort: { label: 'Comfort', body: 'A small extra on every minute you earn, and slower wear on long sessions.' },
  resilience: { label: 'Resilience', body: 'How slowly the sneaker wears. Higher resilience means fewer repairs.' },
  durability: { label: 'Durability', body: 'Wear right now, out of 100. Below 20 it earns less; a repair kit restores it.' },
};

// ---------------------------------------------------------------- the FitCraft collection

/** A sneaker model FitCraft sells. Buying one mints a sneaker of this model to your Vault. */
export interface SneakerModel {
  id: string;
  slug: string;
  name: string;
  /** "FitCraft Sneakers". */
  collection: string;
  class: SneakerClass;
  rarity: SneakerRarity;
  stats: SneakerStats;
  priceFtc: number;
  supply: number;
  minted: number;
  soldOut: boolean;
  /** How many of this model you own. */
  owned: number;
  imageUrl: string | null;
  /** Close-ups: knit upper, sole. */
  gallery: string[];
  /** One line: "A light runner for daily miles". */
  blurb: string;
  sample: boolean;
}

export interface SneakerModelDetail extends SneakerModel {
  /** Sports that earn at the full rate with this class. */
  fullRateSports: Sport[];
  /** $ProFit a verified minute at level 1, full wear and a fitting sport, before caps. */
  profitPerMinute: number;
  /** Marathons this sneaker can enter (each offers Mission and Ambition). */
  marathons: { format: MarathonFormat; title: string; line: string; tiers: MarathonTier[]; nextId: string | null }[];
}

export interface MarketCollection {
  title: string;
  subtitle: string;
  heroUrl: string | null;
  models: number;
}

export interface MarketHome {
  balances: { FTC: number; PROFIT: number };
  collection: MarketCollection;
  /** Available now, in display order. */
  models: SneakerModel[];
  /** Other members' listings (newest first). */
  fromMembers: MarketListing[];
  mine: { equipped: Sneaker | null; count: number };
}

export const modelsQuerySchema = z.object({
  class: z.enum(SNEAKER_CLASSES).optional(),
  sort: z.enum(['featured', 'price_asc', 'price_desc']).default('featured'),
});
export type ModelsQuery = z.infer<typeof modelsQuerySchema>;

// ---------------------------------------------------------------- review and buy

export const PURCHASE_KINDS = ['model', 'listing', 'pack', 'product'] as const;
export type PurchaseKind = (typeof PURCHASE_KINDS)[number];

/** What the member sees on Review purchase before confirming. */
export interface PurchaseQuote {
  kind: PurchaseKind;
  /** "Graphite Runner", "250 $FTC", "Yoga mat". */
  item: string;
  /** What is paid in: FTC for sneakers; INR (demo, nothing charged) for packs and shop items. */
  currency: 'FTC' | 'INR';
  price: number;
  fee: number;
  total: number;
  /** FTC purchases only: your balance before and after. */
  balance: number | null;
  balanceAfter: number | null;
  enough: boolean;
  /** "2% demo network fee", "No fee: demo purchase, nothing is charged". */
  feeLine: string;
}

export const buySchema = z.object({ idempotencyKey: idempotencyKeySchema });
export type BuyInput = z.infer<typeof buySchema>;

export interface PurchaseReceipt {
  kind: PurchaseKind;
  item: string;
  total: number;
  currency: 'FTC' | 'INR';
  /** Demo chain transaction. */
  txHash: string | null;
  /** The sneaker you now own (sneaker purchases). */
  sneaker: Sneaker | null;
  balances: { FTC: number; PROFIT: number };
  at: string;
}

// ---------------------------------------------------------------- Buy $FTC (demo)

export interface FtcPack {
  id: string;
  ftc: number;
  /** Extra FTC included. */
  bonus: number;
  /** Shown as the price; nothing is charged in this demo. */
  priceInr: number;
  popular: boolean;
}

export const FTC_PACKS: readonly FtcPack[] = [
  { id: 'ftc-100', ftc: 100, bonus: 0, priceInr: 99, popular: false },
  { id: 'ftc-250', ftc: 250, bonus: 10, priceInr: 239, popular: true },
  { id: 'ftc-500', ftc: 500, bonus: 30, priceInr: 469, popular: false },
  { id: 'ftc-1000', ftc: 1000, bonus: 80, priceInr: 899, popular: false },
];

export interface FtcHome {
  balances: { FTC: number; PROFIT: number };
  packs: FtcPack[];
  /** Recent $FTC purchases and payments (from the ledger). */
  recent: { id: string; label: string; amount: number; createdAt: string }[];
}

// ---------------------------------------------------------------- winners and earners

export const WINNER_KINDS = ['marathons', 'challenges', 'earners'] as const;
export type WinnerKind = (typeof WINNER_KINDS)[number];

export interface WinnerRow {
  id: string;
  user: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  kind: 'marathon' | 'challenge' | 'earner';
  /** "TGIF Mission", "24-Day Mandala", "Week of 16 Nov". */
  event: string;
  /** "Fri 20 Nov", "Cycle 14 Nov – 7 Dec". */
  edition: string | null;
  /** "5 km done", "2nd of 48", "312 $ProFit this week". */
  result: string;
  reward: { asset: 'FTC' | 'PROFIT'; amount: number } | null;
  /** Rank where there is one. */
  rank: number | null;
  at: string;
  isMe: boolean;
}

export interface WinnersFeed {
  kind: WinnerKind;
  mine: WinnerRow[];
  rows: WinnerRow[];
}

// ---------------------------------------------------------------- Fitness Shop (demo)

export const SHOP_CATEGORIES = ['yoga', 'strength', 'recovery', 'running', 'everyday'] as const;
export type ShopCategory = (typeof SHOP_CATEGORIES)[number];

export const SHOP_CATEGORY_LABEL: Record<ShopCategory, string> = { yoga: 'Yoga', strength: 'Strength', recovery: 'Recovery', running: 'Running', everyday: 'Everyday' };

export interface ShopProduct {
  id: string;
  slug: string;
  name: string;
  category: ShopCategory;
  /** Shown as the price; nothing is charged in this demo. */
  priceInr: number;
  imageUrl: string | null;
  blurb: string;
  sample: boolean;
}

export interface ShopProductDetail extends ShopProduct {
  gallery: string[];
  details: string[];
  /** A course that uses it ("Used in Yoga Foundations"). */
  usedIn: { craft: 'yoga' | 'gym'; slug: string; title: string } | null;
}

export const orderSchema = z.object({ idempotencyKey: idempotencyKeySchema, qty: z.number().int().min(1).max(5).default(1) });
export type OrderInput = z.infer<typeof orderSchema>;
