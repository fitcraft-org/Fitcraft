import type { Sport } from './enums';

/**
 * FitCraft Vault: the Web3 layer for the investor demo. Everything runs on the
 * FitCraft Demo Chain, a simulated ledger inside the API. No real tokens,
 * contracts or wallets exist.
 */

export const WEB3_ASSETS = ['FTC', 'PROFIT', 'BURN', 'FP'] as const;
export type Web3Asset = (typeof WEB3_ASSETS)[number];

/** Tokens a member may send to another member (FitPoints stay in the app). */
export const TRANSFERABLE_ASSETS = ['FTC', 'PROFIT', 'BURN'] as const satisfies readonly Web3Asset[];
export type TransferableAsset = (typeof TRANSFERABLE_ASSETS)[number];

export const ASSET_LABELS: Record<Web3Asset, string> = {
  FTC: '$FTC',
  PROFIT: '$ProFit',
  BURN: 'BurnCredits',
  FP: 'FitPoints',
};

export const SNEAKER_CLASSES = ['walker', 'jogger', 'runner', 'trainer', 'yogi'] as const;
export type SneakerClass = (typeof SNEAKER_CLASSES)[number];

export const SNEAKER_RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
export type SneakerRarity = (typeof SNEAKER_RARITIES)[number];

export const SNEAKER_CLASS_INFO: Record<SneakerClass, { label: string; blurb: string }> = {
  walker: { label: 'Walker', blurb: 'Walks, hikes, stairs and wheelchair sessions' },
  jogger: { label: 'Jogger', blurb: 'Easy runs, treadmill and brisk walks' },
  runner: { label: 'Runner', blurb: 'Runs, trail runs and treadmill' },
  trainer: { label: 'Trainer', blurb: 'Gym, HIIT, cycling, swimming and sports' },
  yogi: { label: 'Yogi', blurb: 'Yoga, pilates, stretching and breathwork' },
};

export const MAX_SNEAKER_LEVEL = 30;
export const MAX_PROJENATIONS = 7;
/** The Oxygen stage of Projenation lasts 108 seconds. */
export const PROJENATION_SECONDS = 108;

export const ITEM_KINDS = ['booster', 'repair_kit', 'pass_yogacraft', 'pass_gymcraft', 'pass_dietician', 'pass_craftian'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

export const MARATHON_TIERS = ['mission', 'ambition'] as const;
export type MarathonTier = (typeof MARATHON_TIERS)[number];
export const MARATHON_FORMATS = ['tgif', 'mandala'] as const;
export type MarathonFormat = (typeof MARATHON_FORMATS)[number];

export const STAKE_TIERS = ['none', 'bronze', 'silver', 'gold'] as const;
export type StakeTier = (typeof STAKE_TIERS)[number];

export interface SneakerStats {
  efficiency: number;
  luck: number;
  comfort: number;
  resilience: number;
}

export interface Sneaker {
  id: string;
  tokenId: number;
  ownerId: string;
  /** Hidden (null) while the sneaker is still in its 108-second Oxygen stage. */
  class: SneakerClass | null;
  rarity: SneakerRarity | null;
  level: number;
  stats: SneakerStats | null;
  durability: number;
  projenations: number;
  soulbound: boolean;
  equipped: boolean;
  /** Set while the sneaker is incubating; it can't be used until this time. */
  hatchAt: string | null;
  hatched: boolean;
  parents: [number, number] | null;
  listing: { id: string; priceFtc: number } | null;
  /** Deterministic seed for the generated artwork. */
  seed: number;
  /** The model's photo, for sneakers bought from the FitCraft Sneakers collection (Marketplace); null otherwise. */
  imageUrl?: string | null;
  createdAt: string;
}

export interface Web3Balances {
  FTC: number;
  PROFIT: number;
  BURN: number;
  FP: number;
  staked: number;
}

export interface VaultItem {
  kind: ItemKind;
  qty: number;
}

export interface VaultSummary {
  address: string;
  network: string;
  starterClaimed: boolean;
  balances: Web3Balances;
  equipped: Sneaker | null;
  sneakerCount: number;
  today: { profit: number; profitCap: number; burn: number; burnCap: number };
  tier: StakeTier;
  isCraftian: boolean;
  multiplier: number;
  boosts: { kind: ItemKind; expiresAt: string }[];
  items: VaultItem[];
  faucetAvailableAt: string | null;
}

export interface LedgerEntry {
  id: string;
  asset: Web3Asset;
  amount: number;
  reason: string;
  label: string;
  refType: string | null;
  refId: string | null;
  txHash: string | null;
  createdAt: string;
}

export interface ChainTx {
  hash: string;
  block: number;
  kind: string;
  summary: string;
  from: string;
  to: string;
  asset: Web3Asset | null;
  amount: number | null;
  tokenId: number | null;
  createdAt: string;
}

/** What one activity earned (or why it earned nothing). */
export interface ActivityEarning {
  activityId: string;
  eligible: boolean;
  reason: string | null;
  profit: number;
  burn: number;
  /** BurnCredit Standard v1: the evidence grade and the energy behind the credits. */
  burnGrade: BurnGrade | null;
  activeKcal: number | null;
  creditedKcal: number;
  kcalBank: number | null;
  burnNote: string | null;
  durabilityLoss: number;
  sneakerTokenId: number | null;
  drop: ItemKind | null;
  attestationHash: string | null;
  txHash: string | null;
  createdAt: string;
}

export interface MarketListing {
  id: string;
  sneaker: Sneaker;
  seller: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  priceFtc: number;
  isMine: boolean;
  createdAt: string;
}

export interface ProjenationQuote {
  costFtc: number;
  costProfit: number;
  rarityOdds: { rarity: SneakerRarity; pct: number }[];
  classOdds: { class: SneakerClass; pct: number }[];
}

export interface Marathon {
  id: string;
  slug: string;
  tier: MarathonTier;
  format: MarathonFormat;
  title: string;
  description: string;
  rules: string[];
  startsAt: string;
  endsAt: string;
  status: 'upcoming' | 'live' | 'ended';
  entryFee: number;
  pool: number;
  /** Mission: the reward for completing; Ambition: share of the pool for places 1, 2, 3. */
  reward: { profit?: number; payoutPct?: number[] };
  target: string;
  entrants: number;
  joined: boolean;
  me: { score: number; rank: number | null; completed: boolean; payout: number | null } | null;
  settled: boolean;
  /** "Friday 20 Nov", "Cycle 14 Nov – 7 Dec". */
  edition?: string;
  /** Your live progress in your own time zone, once you've joined. */
  progress?: import('./challenges').MarathonProgress | null;
  /** The accepted activity, e.g. "Run or walk, 5 km". */
  acceptedActivity?: string;
}

export interface MarathonStanding {
  rank: number;
  user: { id: string; handle: string; displayName: string; avatarUrl: string | null };
  score: number;
  completed: boolean;
  payout: number | null;
  isMe: boolean;
}

export interface Proposal {
  id: string;
  title: string;
  body: string;
  options: string[];
  tallies: number[];
  myVote: number | null;
  endsAt: string;
  status: 'open' | 'closed';
  author: string;
}

export interface ShopItem {
  kind: ItemKind;
  name: string;
  description: string;
  price: number;
  asset: Web3Asset;
}

export interface CraftianStatus {
  tier: StakeTier;
  isCraftian: boolean;
  staked: number;
  multiplier: number;
  tiers: { tier: StakeTier; minStake: number; multiplier: number }[];
  perks: { title: string; body: string; unlocked: boolean }[];
}

// ------------------------------------------------------------------ earning rate (shared by app and API)

/** Sports each class earns full rate on. Anything else earns half. */
export const SNEAKER_CLASS_SPORTS: Record<SneakerClass, readonly Sport[]> = {
  walker: ['walk', 'hike', 'wheelchair', 'stair_climb', 'treadmill'],
  jogger: ['run', 'walk', 'treadmill', 'trail_run', 'hike'],
  runner: ['run', 'trail_run', 'treadmill'],
  trainer: [
    'gym', 'strength', 'hiit', 'circuit', 'calisthenics', 'ride', 'indoor_ride', 'elliptical', 'rowing', 'skipping', 'swim',
    'open_water_swim', 'badminton', 'cricket', 'football', 'tennis', 'table_tennis', 'squash', 'basketball', 'volleyball',
    'hockey', 'kabaddi', 'kho_kho', 'boxing', 'martial_arts', 'skating', 'other',
  ],
  yogi: ['yoga', 'pilates', 'stretching', 'meditation', 'breathwork', 'dance', 'aerobics'],
};

export const BASE_PROFIT_PER_MIN = 0.25;
export const BOOSTER_MULTIPLIER = 1.5;
/** Timed workouts with no GPS or sensor evidence earn at this share of the rate. */
export const TIMED_PROFIT_FACTOR = 0.6;

export function classFits(cls: SneakerClass, sport: Sport): boolean {
  return SNEAKER_CLASS_SPORTS[cls].includes(sport);
}

/**
 * $ProFit per verified minute before the daily cap: base rate × the equipped
 * sneaker's efficiency, comfort and level × class fit × wear × booster × stake
 * bonus × evidence (timed workouts without a sensor earn less).
 */
export function profitRatePerMinute(i: {
  sport: Sport;
  sneaker: { class: SneakerClass; level: number; stats: Pick<SneakerStats, 'efficiency' | 'comfort'>; durability: number } | null;
  boosted: boolean;
  stakeMultiplier: number;
  /** A timed workout with no GPS or sensor evidence. */
  timed?: boolean;
}): { rate: number; factors: { efficiency: number; comfort: number; level: number; classFit: number; durability: number; booster: number; stake: number; evidence: number } } {
  const s = i.sneaker;
  const factors = {
    efficiency: s ? 0.5 + s.stats.efficiency / 20 : 0.5,
    comfort: s ? 1 + s.stats.comfort / 200 : 1,
    level: s ? 1 + s.level * 0.06 : 1,
    classFit: s ? (classFits(s.class, i.sport) ? 1 : 0.5) : 1,
    durability: !s ? 1 : s.durability <= 0 ? 0.1 : s.durability < 20 ? 0.6 : 1,
    booster: i.boosted ? BOOSTER_MULTIPLIER : 1,
    stake: i.stakeMultiplier,
    evidence: i.timed ? TIMED_PROFIT_FACTOR : 1,
  };
  const rate = BASE_PROFIT_PER_MIN * factors.efficiency * factors.comfort * factors.level * factors.classFit * factors.durability * factors.booster * factors.stake * factors.evidence;
  return { rate, factors };
}

// ------------------------------------------------------------------ BurnCredit Standard v1

/** 1 BurnCredit = 100 kcal of verified active energy (calories above resting). */
export const KCAL_PER_BURN_CREDIT = 100;

export const BURN_GRADES = ['A', 'B', 'C', 'D'] as const;
export type BurnGrade = (typeof BURN_GRADES)[number];

/** Evidence grades: weaker evidence is credited conservatively, so credits never overstate effort. */
export const BURN_GRADE_INFO: Record<BurnGrade, { factor: number; label: string; evidence: string }> = {
  A: { factor: 1, label: 'Grade A', evidence: 'Energy measured by a device, with heart rate' },
  B: { factor: 1, label: 'Grade B', evidence: 'Device energy, or live heart rate with your body metrics' },
  C: { factor: 0.9, label: 'Grade C', evidence: 'GPS speed with your weight' },
  D: { factor: 0.7, label: 'Grade D', evidence: 'Sport intensity table with your weight' },
};
