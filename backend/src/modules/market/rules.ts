/**
 * Marketplace rules: quote math and the plain lines the app shows. Pure, so
 * every number on Review purchase can be traced and tested. Everything runs
 * on the FitCraft Demo Chain: nothing is charged and nothing is shipped.
 */
import { addDays, marketFee, MARKET_FEE_PCT, type Equipment, type FtcPack, type MarathonFormat, type MarathonTier, type PurchaseKind, type PurchaseQuote, type ShopCategory } from '@fitcraft/shared';
import { isoWeekday, MANDALA, MARATHON_RULES, MARKET_FEE, TGIF } from '../vault/economy';

const round2 = (n: number) => Math.round(n * 100) / 100;

export const COLLECTION_SLUG = 'fitcraft-sneakers';
export const COLLECTION = { title: 'FitCraft Sneakers', subtitle: 'Sneaker NFTs for FitCraft marathons' } as const;

export const FEE_LINE = {
  model: `${MARKET_FEE_PCT}% demo network fee`,
  /** Member listings keep the Vault marketplace rule: the buyer pays the price, the seller pays the fee. */
  listing: `No buyer fee: the seller pays the ${Math.round(MARKET_FEE * 100)}% marketplace fee`,
  /** A Genesis listing sold by FitCraft itself: no fee at all. */
  genesis: 'No fee',
  pack: 'No fee: demo purchase, nothing is charged',
  product: 'Demo order: nothing is charged or shipped',
} as const;

/** At most this many $FTC packs per member and local day (demo abuse guard). */
export const PACK_DAILY_LIMIT = 5;

/** An FTC purchase: price, fee and total against the member's FTC balance. */
export function ftcQuote(i: { kind: PurchaseKind; item: string; price: number; fee: number; balance: number; feeLine: string }): PurchaseQuote {
  const price = round2(i.price);
  const fee = round2(i.fee);
  const total = round2(price + fee);
  const balance = round2(i.balance);
  return { kind: i.kind, item: i.item, currency: 'FTC', price, fee, total, balance, balanceAfter: round2(balance - total), enough: balance + 1e-9 >= total, feeLine: i.feeLine };
}

/** A sneaker model from FitCraft: its price plus the 2% demo network fee (at least 1 FTC). */
export function modelQuote(item: string, priceFtc: number, balance: number): PurchaseQuote {
  return ftcQuote({ kind: 'model', item, price: priceFtc, fee: marketFee(priceFtc), balance, feeLine: FEE_LINE.model });
}

/** A demo purchase shown in INR (packs and shop items): no fee, nothing charged, no FTC balance involved. */
export function inrQuote(kind: Extract<PurchaseKind, 'pack' | 'product'>, item: string, price: number): PurchaseQuote {
  return { kind, item, currency: 'INR', price, fee: 0, total: price, balance: null, balanceAfter: null, enough: true, feeLine: FEE_LINE[kind] };
}

/** "250 $FTC + 10 bonus", "100 $FTC". */
export function packItem(p: FtcPack): string {
  return p.bonus ? `${p.ftc} $FTC + ${p.bonus} bonus` : `${p.ftc} $FTC`;
}

/** "Yoga mat", "Dumbbells × 2". */
export function productItem(name: string, qty: number): string {
  return qty > 1 ? `${name} × ${qty}` : name;
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st. */
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
}

/** "TGIF Mission", "Mandala Ambition". */
export function marathonEvent(format: MarathonFormat, tier: MarathonTier): string {
  return `${MARATHON_RULES[format].label} ${tier === 'mission' ? 'Mission' : 'Ambition'}`;
}

/** A marathon winner's line: Ambition places as "2nd of 48"; otherwise the target met, "5 km done" or "16 of 24 days done". */
export function marathonResult(e: { format: MarathonFormat; tier: MarathonTier; rank: number | null; entrants: number }): string {
  if (e.tier === 'ambition' && e.rank != null) return `${ordinal(e.rank)} of ${e.entrants}`;
  return e.format === 'tgif' ? `${TGIF.targetKm} km done` : `${MANDALA.requiredDays} of ${MANDALA.cycleDays} days done`;
}

/** The model page's marathon rows: what each format is, in a few words. */
export const MARATHON_LINES: Record<MarathonFormat, { title: string; line: string }> = {
  tgif: { title: 'TGIF Marathon', line: 'Weekly' },
  mandala: { title: 'Mandala Marathon', line: `${MANDALA.cycleDays} days` },
};

/** "25 Push-Ups Challenge Winner" → "25 Push-Ups"; other titles are kept. */
export function challengeEvent(title: string): string {
  return title.replace(/ Challenge Winner$/, '');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
/** "16 Nov". */
export const shortDay = (localDate: string) => `${Number(localDate.slice(8, 10))} ${MONTHS[Number(localDate.slice(5, 7)) - 1] ?? ''}`.trim();

/** The Monday of a local date's week (weeks run Monday to Sunday). */
export function weekStart(localDate: string): string {
  return addDays(localDate, 1 - isoWeekday(localDate));
}

/** "Week of 16 Nov". */
export function weekLabel(monday: string): string {
  return `Week of ${shortDay(monday)}`;
}

/** "312 $ProFit this week". */
export function earnerResult(profit: number): string {
  const n = Math.round(profit * 10) / 10;
  return `${Number.isInteger(n) ? n : n.toFixed(1)} $ProFit this week`;
}

/** Which craft a shop category's products are taught in first ("Used in …"). */
export function preferredCraft(category: ShopCategory): 'yoga' | 'gym' {
  return category === 'yoga' ? 'yoga' : 'gym';
}

/** Equipment that a course can need (the `none` tag never links a product). */
export function linksToCourse(tag: Equipment | null): tag is Exclude<Equipment, 'none'> {
  return !!tag && tag !== 'none';
}
