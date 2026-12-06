/**
 * The sample Marketplace for the demo: the FitCraft Sneakers collection card,
 * seven sneaker models, ten Fitness Shop products and a few sample winners
 * (sample members only) so Winners & Earners isn't empty on a fresh demo:
 * last finished TGIF and Mandala editions, personal challenge badges and this
 * week's movement earnings. Models, products and the collection are `isDemo`
 * and upserted by slug, so re-running keeps what members already bought
 * (`minted`) and their orders. Media comes from demo-market-media.ts
 * (placeholders until it is filled in; anything not https is missing media).
 *
 * Called by seedDemoCommunity inside its transaction, after the demo members
 * exist again (their earlier sample results went with them).
 */
import { addDays, localDateOf, type Equipment, type MarathonFormat, type MarathonTier, type ShopCategory, type SneakerClass, type SneakerRarity, type SneakerStats } from '@fitcraft/shared';
import { inArray, like } from 'drizzle-orm';
import * as E from '../../modules/vault/economy';
import type { Database } from '../db.module';
import { activities, shopProducts, sneakerCollections, sneakerModels, web3Earnings, web3MarathonEntries, web3Marathons, wins } from '../schema';
import { MARKET_MEDIA } from './demo-market-media';
import { demoId } from './demo-util';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const TZ = 'Asia/Kolkata';
const MIN_MS = 60_000;

/** Only absolute https URLs from the media file; anything else (the placeholders) is missing media. */
const https = (url: string | null | undefined): string | null => (url && /^https:\/\/\S+$/.test(url) ? url : null);

// ---------------------------------------------------------------- collection and models

export const DEMO_COLLECTION = { slug: 'fitcraft-sneakers', title: 'FitCraft Sneakers', subtitle: 'Sneaker NFTs for FitCraft marathons' } as const;

export interface DemoSneakerModel {
  slug: string;
  name: string;
  class: SneakerClass;
  rarity: SneakerRarity;
  /** Inside the rarity's range (economy.ts STAT_RANGE). */
  stats: SneakerStats;
  priceFtc: number;
  supply: number;
  /** Key in MARKET_MEDIA.sneaker. */
  photo: string;
  blurb: string;
}

export const DEMO_SNEAKER_MODELS: DemoSneakerModel[] = [
  { slug: 'graphite-runner', name: 'Graphite Runner', class: 'runner', rarity: 'rare', stats: { efficiency: 24, luck: 16, comfort: 19, resilience: 21 }, priceFtc: 120, supply: 500, photo: 'sneaker-graphite', blurb: 'A light runner for daily miles' },
  { slug: 'ivory-runner', name: 'Ivory Runner', class: 'runner', rarity: 'rare', stats: { efficiency: 22, luck: 25, comfort: 23, resilience: 17 }, priceFtc: 140, supply: 300, photo: 'sneaker-ivory', blurb: 'A softer runner for long, easy runs' },
  { slug: 'slate-jogger', name: 'Slate Jogger', class: 'jogger', rarity: 'uncommon', stats: { efficiency: 13, luck: 11, comfort: 16, resilience: 14 }, priceFtc: 80, supply: 800, photo: 'sneaker-slate', blurb: 'An easy jogger for steady runs and brisk walks' },
  { slug: 'frost-walker', name: 'Frost Walker', class: 'walker', rarity: 'common', stats: { efficiency: 7, luck: 6, comfort: 9, resilience: 8 }, priceFtc: 45, supply: 1500, photo: 'sneaker-frost', blurb: 'A comfortable walker for daily steps and hikes' },
  { slug: 'ridge-trail', name: 'Ridge Trail', class: 'runner', rarity: 'epic', stats: { efficiency: 34, luck: 27, comfort: 30, resilience: 38 }, priceFtc: 260, supply: 150, photo: 'sneaker-trail', blurb: 'A grippy trail runner built for rough ground' },
  { slug: 'court-trainer', name: 'Court Trainer', class: 'trainer', rarity: 'uncommon', stats: { efficiency: 15, luck: 12, comfort: 13, resilience: 17 }, priceFtc: 95, supply: 800, photo: 'sneaker-court', blurb: 'A stable trainer for the gym, courts and HIIT' },
  { slug: 'studio-yogi', name: 'Studio Yogi', class: 'yogi', rarity: 'uncommon', stats: { efficiency: 12, luck: 14, comfort: 17, resilience: 10 }, priceFtc: 70, supply: 800, photo: 'sneaker-studio', blurb: 'A light, flexible pair for yoga, pilates and dance' },
];

/** Every model's gallery: the knit upper and sole close-ups. */
export const DEMO_MODEL_GALLERY = ['knit', 'sole'] as const;

// ---------------------------------------------------------------- Fitness Shop

export interface DemoShopProduct {
  /** Key in MARKET_MEDIA.shop. */
  slug: string;
  name: string;
  category: ShopCategory;
  priceInr: number;
  blurb: string;
  details: [string, string, string];
  /** The course equipment it is for ("Used in …"); null when no course needs it. */
  equipment: Equipment | null;
}

export const DEMO_SHOP_PRODUCTS: DemoShopProduct[] = [
  { slug: 'yoga-mat', name: 'Yoga mat', category: 'yoga', priceInr: 1299, equipment: 'mat', blurb: 'A 6 mm non-slip mat that stays put in standing poses', details: ['6 mm thick, 183 × 61 cm', 'Non-slip on both sides; wipes clean with a damp cloth', 'Carry strap included'] },
  { slug: 'yoga-blocks', name: 'Yoga blocks (pair)', category: 'yoga', priceInr: 699, equipment: 'blocks', blurb: 'Two firm foam blocks that bring the floor closer', details: ['Firm EVA foam, 23 × 15 × 7.5 cm', 'Rounded edges and a grippy surface', 'Light to carry: 200 g each'] },
  { slug: 'resistance-bands', name: 'Resistance bands (set of 5)', category: 'strength', priceInr: 899, equipment: 'bands', blurb: 'Five loop bands, light to extra heavy, for warm-ups and strength', details: ['Five colour-coded resistance levels', 'Natural latex loops, 30 cm', 'Mesh carry bag included'] },
  { slug: 'dumbbells', name: 'Dumbbells (pair, 5 kg)', category: 'strength', priceInr: 2499, equipment: 'dumbbells', blurb: 'A pair of 5 kg hex dumbbells that stay where you put them', details: ['Two 5 kg dumbbells, rubber-coated', 'Hex heads that do not roll', 'Knurled steel handles for a firm grip'] },
  { slug: 'kettlebell', name: 'Kettlebell (8 kg)', category: 'strength', priceInr: 1999, equipment: 'kettlebell', blurb: 'An 8 kg cast-iron kettlebell for swings, squats and carries', details: ['Cast iron with a powder-coat finish', 'Wide handle for two-hand swings', 'Flat base that sits steady'] },
  { slug: 'foam-roller', name: 'Foam roller', category: 'recovery', priceInr: 999, equipment: null, blurb: 'A firm roller for calves, quads and upper back after training', details: ['33 × 14 cm, firm EVA foam', 'Textured surface for deeper rolling', 'Holds up to 150 kg'] },
  { slug: 'water-bottle', name: 'Steel water bottle (750 ml)', category: 'everyday', priceInr: 599, equipment: null, blurb: 'An insulated bottle that keeps water cold all day', details: ['Double-wall stainless steel', 'Cold for 24 hours, hot for 12', 'Leak-proof lid with a carry loop'] },
  { slug: 'jump-rope', name: 'Speed jump rope', category: 'running', priceInr: 449, equipment: null, blurb: 'An adjustable speed rope for warm-ups and quick cardio', details: ['Adjustable steel cable, up to 3 m', 'Ball-bearing handles for smooth turns', 'Fits in a jacket pocket'] },
  { slug: 'gym-bag', name: 'Gym duffel bag', category: 'everyday', priceInr: 1499, equipment: null, blurb: 'A 35-litre duffel with a separate shoe pocket', details: ['35 litres, water-resistant fabric', 'Ventilated shoe compartment', 'Padded shoulder strap'] },
  { slug: 'running-socks', name: 'Running socks (3 pairs)', category: 'running', priceInr: 499, equipment: null, blurb: 'Cushioned, breathable socks for blister-free long runs', details: ['Three pairs, ankle length', 'Cushioned heel and toe, mesh top', 'Sizes UK 6–11'] },
];

// ---------------------------------------------------------------- sample winners

/** Sample editions are kept apart from real ones by their slug (`sample-tgif-mission-2026-11-13`). */
export const SAMPLE_MARATHON_PREFIX = 'sample-';

interface SampleEntry {
  who: string;
  /** TGIF: accepted km; Mandala: qualifying days. */
  score: number;
  completed: boolean;
}

/**
 * Both TGIF tiers are the same Friday, so a member in both has the same
 * accepted km in each. Karan's and Ananya's Friday runs are in their seeded
 * history (demo-history.ts writes their Friday to match these scores), so
 * their results are what `scoreTgif` gives on their own rows.
 */
export const SAMPLE_TGIF_KM: Record<string, number> = { 'karan.marathon': 16.3, 'ananya.runs': 14.2 };

const TGIF_MISSION: SampleEntry[] = [
  { who: 'karan.marathon', score: SAMPLE_TGIF_KM['karan.marathon']!, completed: true },
  { who: 'ananya.runs', score: SAMPLE_TGIF_KM['ananya.runs']!, completed: true },
  { who: 'kavya.trails', score: 6.1, completed: true },
  { who: 'vikram.walks', score: 5.2, completed: true },
  { who: 'divya.eats', score: 3.6, completed: false },
];

/** In ranking order. */
const TGIF_AMBITION: SampleEntry[] = [
  { who: 'karan.marathon', score: SAMPLE_TGIF_KM['karan.marathon']!, completed: true },
  { who: 'ananya.runs', score: SAMPLE_TGIF_KM['ananya.runs']!, completed: true },
  { who: 'kavya.trails', score: 10.4, completed: true },
  { who: 'rohan.rides', score: 5.3, completed: true },
  { who: 'sneha.moves', score: 2.1, completed: false },
];

const MANDALA_MISSION: SampleEntry[] = [
  { who: 'meera.yoga', score: 21, completed: true },
  { who: 'vikram.walks', score: 18, completed: true },
  { who: 'sneha.moves', score: 16, completed: true },
  { who: 'farhan.plays', score: 11, completed: false },
];

/** Personal challenge badges (no body data), days ago. */
const SAMPLE_WINS: { who: string; title: string; result: string; daysAgo: number }[] = [
  { who: 'arjun.lifts', title: '25 Push-Ups Challenge Winner', result: 'Started at 12. Completed 25 in one set.', daysAgo: 1 },
  { who: 'meera.yoga', title: 'YogaCraft Weekly Challenge Winner', result: '3 yoga sessions a week for 6 weeks.', daysAgo: 2 },
  { who: 'vikram.walks', title: 'Daily Walk Challenge Winner', result: 'Walked 30 minutes on all 28 days.', daysAgo: 3 },
  { who: 'farhan.plays', title: '10 Pull-Ups Challenge Winner', result: 'Started at 4. Completed 10 in one set.', daysAgo: 5 },
  { who: 'sneha.moves', title: 'GymCraft Weekly Challenge Winner', result: '4 GymCraft sessions a week for 4 weeks.', daysAgo: 6 },
];

/** The latest edition of a format that has finished in every time zone. */
function lastFinished(format: MarathonFormat, today: string, now: number): E.Edition {
  let e = E.currentEdition(format, today);
  const step = format === 'tgif' ? 7 : E.MANDALA.cycleDays;
  while (e.endsAt.getTime() > now) e = E.editionOf(format, addDays(e.key, -step));
  return e;
}

export interface DemoMarketMade {
  models: number;
  products: number;
  winners: { marathon: number; challenge: number; earners: number };
}

/**
 * Upserts the collection, models and products, and replaces the sample
 * results. `ids` maps the demo members' handles to their ids.
 */
export async function seedDemoMarket(tx: Tx, people: { ids: Record<string, string> }, now: number): Promise<DemoMarketMade> {
  const media = MARKET_MEDIA;
  const id = (handle: string) => people.ids[handle]!;

  // ------------------------------------------------------------ collection, models, products
  await tx
    .insert(sneakerCollections)
    .values({ slug: DEMO_COLLECTION.slug, title: DEMO_COLLECTION.title, subtitle: DEMO_COLLECTION.subtitle, heroKey: https(media.hero), isDemo: true })
    .onConflictDoUpdate({ target: sneakerCollections.slug, set: { title: DEMO_COLLECTION.title, subtitle: DEMO_COLLECTION.subtitle, heroKey: https(media.hero), isDemo: true } });

  const gallery = DEMO_MODEL_GALLERY.map((k) => https(media.closeup[k])).filter((u): u is string => !!u);
  for (const [i, m] of DEMO_SNEAKER_MODELS.entries()) {
    const fields = {
      name: m.name,
      collection: DEMO_COLLECTION.title,
      sneakerClass: m.class,
      rarity: m.rarity,
      ...m.stats,
      priceFtc: m.priceFtc,
      supply: m.supply,
      imageKey: https(media.sneaker[m.photo]),
      galleryKeys: gallery,
      blurb: m.blurb,
      position: i + 1,
      isDemo: true,
    };
    // `minted` is left as it is: members keep what they bought.
    await tx
      .insert(sneakerModels)
      .values({ id: demoId(`sneaker-model:${m.slug}`), slug: m.slug, ...fields })
      .onConflictDoUpdate({ target: sneakerModels.slug, set: fields });
  }

  for (const [i, p] of DEMO_SHOP_PRODUCTS.entries()) {
    const fields = {
      name: p.name,
      category: p.category,
      priceInr: p.priceInr,
      imageKey: https(media.shop[p.slug]),
      gallery: [] as string[],
      blurb: p.blurb,
      details: [...p.details],
      equipment: p.equipment,
      position: i + 1,
      isDemo: true,
    };
    await tx
      .insert(shopProducts)
      .values({ id: demoId(`shop-product:${p.slug}`), slug: p.slug, ...fields })
      .onConflictDoUpdate({ target: shopProducts.slug, set: fields });
  }

  // ------------------------------------------------------------ sample marathon results
  // The demo members (and so their entries) were just replaced; their sample editions go too.
  await tx.delete(web3Marathons).where(like(web3Marathons.slug, `${SAMPLE_MARATHON_PREFIX}%`));
  const today = localDateOf(new Date(now), TZ);
  let marathonRows = 0;
  const editions: { format: MarathonFormat; tier: MarathonTier; entries: SampleEntry[] }[] = [
    { format: 'tgif', tier: 'mission', entries: TGIF_MISSION },
    { format: 'tgif', tier: 'ambition', entries: TGIF_AMBITION },
    { format: 'mandala', tier: 'mission', entries: MANDALA_MISSION },
  ];
  for (const ed of editions) {
    const e = lastFinished(ed.format, today, now);
    const ambition = ed.tier === 'ambition';
    const entryFee = ambition ? E.AMBITION.entryFee : 0;
    const sponsorPool = ambition ? E.AMBITION.sponsorPool : 0;
    const marathonId = demoId(`sample-marathon:${ed.format}:${ed.tier}:${e.key}`);
    const title = E.marathonTitle(ed.format, ed.tier);
    await tx.insert(web3Marathons).values({
      id: marathonId,
      slug: `${SAMPLE_MARATHON_PREFIX}${E.marathonSlug(ed.format, ed.tier, e.key)}`,
      tier: ed.tier,
      format: ed.format,
      title,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      entryFee,
      sponsorPool,
      settledAt: e.endsAt,
      createdAt: e.startsAt,
    });
    const pool = entryFee * ed.entries.length + sponsorPool;
    const label = E.editionLabel(e);
    for (const [i, x] of ed.entries.entries()) {
      const rank = ambition ? i + 1 : null;
      const payout = ambition ? E.ambitionPrize(i + 1, pool, x.completed) : x.completed ? E.MARATHON_RULES[ed.format].missionReward : null;
      const result = ed.format === 'tgif' ? `${x.score.toFixed(1)} km accepted` : `${x.score} qualifying days`;
      await tx.insert(web3MarathonEntries).values({
        marathonId,
        userId: id(x.who),
        rank,
        score: x.score,
        payout,
        completed: x.completed,
        result,
        joinedAt: new Date(e.startsAt.getTime() + (i + 1) * 37 * MIN_MS),
        termsAcceptedAt: ambition ? e.startsAt : null,
      });
      if (x.completed) {
        // The badge a real completion earns (My Wins), as at settlement.
        await tx.insert(wins).values({
          userId: id(x.who),
          kind: 'marathon',
          title: `${title} Challenge Winner`,
          result: ed.format === 'tgif' ? `${result} on ${label}` : `${result} in the cycle ${label.replace(/^Cycle /, '')}`,
          completedOn: e.localEnd,
          refId: marathonId,
          marathon: { format: ed.format, tier: ed.tier, rank, entrants: ed.entries.length },
          bodyData: false,
          createdAt: e.endsAt,
        });
        marathonRows++;
      }
    }
  }

  // ------------------------------------------------------------ sample challenge badges
  for (const [i, w] of SAMPLE_WINS.entries()) {
    const completedOn = addDays(today, -w.daysAgo);
    await tx.insert(wins).values({
      userId: id(w.who),
      kind: 'personal',
      title: w.title,
      result: w.result,
      completedOn,
      refId: demoId(`sample-win:${w.who}:${i}`),
      marathon: null,
      bodyData: false,
      createdAt: new Date(now - w.daysAgo * 86_400_000),
    });
  }

  // ------------------------------------------------------------ this week's movement earnings
  // One earning per sample activity, stamped minutes ago so it falls in this week.
  const acts = await tx
    .select({ id: activities.id, ownerId: activities.ownerId, movingSeconds: activities.movingSeconds })
    .from(activities)
    .where(inArray(activities.ownerId, Object.values(people.ids)))
    .orderBy(activities.startedAt);
  for (const [i, a] of acts.entries()) {
    const minutes = a.movingSeconds / 60;
    const rate = 0.9 + ((i * 37) % 50) / 100;
    await tx
      .insert(web3Earnings)
      .values({
        activityId: a.id,
        userId: a.ownerId,
        eligible: true,
        profit: Math.round(Math.min(minutes * rate, 80) * 100) / 100,
        burn: 0,
        createdAt: new Date(now - (i + 1) * 9 * MIN_MS),
      })
      .onConflictDoNothing();
  }
  const earners = new Set(acts.map((a) => a.ownerId)).size;

  return { models: DEMO_SNEAKER_MODELS.length, products: DEMO_SHOP_PRODUCTS.length, winners: { marathon: marathonRows, challenge: SAMPLE_WINS.length, earners } };
}
