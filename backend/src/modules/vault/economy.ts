/**
 * Vault economy rules for the investor demo. Pure functions and constants, so
 * every number the app shows can be traced to one place and tested.
 *
 * The values are placeholders for the FitCraft Demo Chain, not tokenomics.
 */
import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  addDays,
  daysBetween,
  BURN_GRADE_INFO,
  KCAL_PER_BURN_CREDIT,
  profitRatePerMinute,
  type BurnGrade,
  MARATHON_FORMATS,
  SNEAKER_CLASSES,
  SNEAKER_RARITIES,
  type ItemKind,
  type MarathonFormat,
  type MarathonTier,
  type ShopItem,
  type SneakerClass,
  type SneakerRarity,
  type SneakerStats,
  type Sport,
  type StakeTier,
} from '@fitcraft/shared';

export const NETWORK = 'FitCraft Demo Chain';
export const RULES_VERSION = 'demo-2 (BurnCredit Standard v1)';
export const TREASURY = '0xF17C000000000000000000000000000000C0FFEE';
export const BURN_ADDRESS = '0x000000000000000000000000000000000000dEaD';
export const GENESIS_BLOCK = 18_500_000;

export const STARTER_AIRDROP = { FTC: 1000, PROFIT: 100 } as const;
export const FAUCET = { FTC: 500, PROFIT: 50, everyHours: 24 } as const;

// ------------------------------------------------------------------ sneakers

/** Stat range per rarity (each of efficiency, luck, comfort, resilience). */
export const STAT_RANGE: Record<SneakerRarity, [number, number]> = {
  common: [2, 10],
  uncommon: [8, 18],
  rare: [15, 28],
  epic: [25, 40],
  legendary: [35, 55],
};

const RARITY_INDEX = Object.fromEntries(SNEAKER_RARITIES.map((r, i) => [r, i])) as Record<SneakerRarity, number>;

export function rarityIndex(r: SneakerRarity): number {
  return RARITY_INDEX[r];
}

export function rollStats(rarity: SneakerRarity, rand: (n: number) => number = randomInt): SneakerStats {
  const [lo, hi] = STAT_RANGE[rarity];
  const roll = () => Math.round((lo + (rand(1001) / 1000) * (hi - lo)) * 10) / 10;
  return { efficiency: roll(), luck: roll(), comfort: roll(), resilience: roll() };
}

export { classFits } from '@fitcraft/shared';

// ------------------------------------------------------------------ earning

export { BASE_PROFIT_PER_MIN, BOOSTER_MULTIPLIER } from '@fitcraft/shared';
export const BURN_DAILY_CAP = 10;
export const BOOSTER_HOURS = 24;

/** Daily ProFit cap ("energy"): grows with the equipped sneaker's rarity and the size of the collection. */
export function profitCap(equippedRarity: SneakerRarity | null, ownedHatched: number): number {
  const r = equippedRarity ? rarityIndex(equippedRarity) : 0;
  return 25 + 15 * r + 5 * Math.min(Math.max(ownedHatched - 1, 0), 6);
}

export interface EarnInput {
  minutes: number;
  sport: Sport;
  sneaker: { class: SneakerClass; rarity: SneakerRarity; level: number; stats: SneakerStats; durability: number } | null;
  boosted: boolean;
  stakeMultiplier: number;
  /** A timed workout with no GPS or sensor evidence: reduced $ProFit. */
  timed: boolean;
  /** Active kcal after the evidence grade's discount (0 when the activity has no grade). */
  creditedKcal: number;
  /** Credited kcal carried over from earlier activities. */
  kcalBank: number;
  /** Already earned today, for the caps. */
  todayProfit: number;
  todayBurn: number;
  cap: number;
}

export interface EarnResult {
  profit: number;
  burn: number;
  /** Credited kcal left in the bank after minting whole credits. */
  bankAfter: number;
  durabilityLoss: number;
  factors: ReturnType<typeof profitRatePerMinute>['factors'];
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The bank holds at most this much credited energy, so the daily cap can't be stored up indefinitely. */
export const KCAL_BANK_MAX = 1000;

export function computeEarning(i: EarnInput): EarnResult {
  const s = i.sneaker;
  const { rate, factors } = profitRatePerMinute({ sport: i.sport, sneaker: s, boosted: i.boosted, stakeMultiplier: i.stakeMultiplier, timed: i.timed });
  const profit = round2(Math.max(0, Math.min(i.minutes * rate, i.cap - i.todayProfit)));

  // BurnCredit Standard v1: exactly one credit per 100 credited active kcal; remainders carry over.
  const total = i.kcalBank + i.creditedKcal;
  const burn = Math.max(0, Math.min(Math.floor(total / KCAL_PER_BURN_CREDIT), BURN_DAILY_CAP - i.todayBurn));
  const bankAfter = round2(Math.min(KCAL_BANK_MAX, total - burn * KCAL_PER_BURN_CREDIT));

  const durabilityLoss = s ? round2(Math.min(s.durability, (i.minutes * 0.6 * 10) / (s.stats.resilience + 5))) : 0;
  return { profit, burn, bankAfter, durabilityLoss, factors };
}

/**
 * The evidence grade for an activity's energy (BurnCredit Standard v1). No grade
 * means no BurnCredits: no weight on file, or a timed workout without a sensor.
 */
export function burnGrade(a: { source: string; kcalMethod: string | null; kcal: number | null; avgHr: number | null }): { grade: BurnGrade | null; note: string | null } {
  if (a.source === 'timer') return { grade: null, note: 'Timed workouts without a sensor earn no BurnCredits. Connect a heart-rate strap or watch.' };
  if (a.kcal == null || a.kcalMethod == null) return { grade: null, note: 'Add your weight in Body metrics to earn BurnCredits.' };
  if (a.kcalMethod === 'device') return { grade: a.avgHr != null ? 'A' : 'B', note: null };
  if (a.kcalMethod === 'heart_rate') return { grade: 'B', note: null };
  if (a.kcalMethod === 'met_speed') return { grade: 'C', note: null };
  return { grade: 'D', note: null };
}

export function creditedKcal(activeKcal: number | null, grade: BurnGrade | null): number {
  return grade && activeKcal ? round2(activeKcal * BURN_GRADE_INFO[grade].factor) : 0;
}

/** Chance of a mystery drop after an earning activity, from the equipped sneaker's Luck. */
export function dropChance(luck: number): number {
  return Math.min(0.3, luck / 180);
}

export function rollDrop(luck: number, rand: (n: number) => number = randomInt): ItemKind | null {
  if (rand(10_000) / 10_000 >= dropChance(luck)) return null;
  return rand(3) === 0 ? 'booster' : 'repair_kit';
}

// ------------------------------------------------------------------ upkeep

export function levelUpCost(level: number): { profit: number; ftc: number } {
  const next = level + 1;
  return { profit: 10 * next, ftc: next % 5 === 0 ? 25 * (next / 5) : 0 };
}

const RARITY_REPAIR: Record<SneakerRarity, number> = { common: 1, uncommon: 1.5, rare: 2, epic: 3, legendary: 4 };

export function repairCost(durability: number, rarity: SneakerRarity): number {
  return round2((100 - durability) * 0.2 * RARITY_REPAIR[rarity]);
}

// ------------------------------------------------------------------ Projenation

export function projenationCost(countA: number, countB: number): { ftc: number; profit: number } {
  const n = countA + countB;
  return { ftc: 100 + 50 * n, profit: 20 + 10 * n };
}

/** Child rarity odds: mostly the parents' average, sometimes a step up or down. */
export function rarityOdds(a: SneakerRarity, b: SneakerRarity): { rarity: SneakerRarity; pct: number }[] {
  const mid = Math.round((rarityIndex(a) + rarityIndex(b)) / 2);
  const steps: [number, number][] = [
    [-1, 10],
    [0, 65],
    [1, 20],
    [2, 5],
  ];
  const acc = new Map<number, number>();
  for (const [d, pct] of steps) {
    const i = Math.min(SNEAKER_RARITIES.length - 1, Math.max(0, mid + d));
    acc.set(i, (acc.get(i) ?? 0) + pct);
  }
  return [...acc.entries()].sort((x, y) => x[0] - y[0]).map(([i, pct]) => ({ rarity: SNEAKER_RARITIES[i]!, pct }));
}

export function classOdds(a: SneakerClass, b: SneakerClass): { class: SneakerClass; pct: number }[] {
  const acc = new Map<SneakerClass, number>();
  const add = (c: SneakerClass, pct: number) => acc.set(c, (acc.get(c) ?? 0) + pct);
  add(a, 45);
  add(b, 45);
  for (const c of SNEAKER_CLASSES) add(c, 2);
  return [...acc.entries()].map(([c, pct]) => ({ class: c, pct })).sort((x, y) => y.pct - x.pct);
}

export function pick<T>(odds: { pct: number }[], values: T[], rand: (n: number) => number = randomInt): T {
  const total = odds.reduce((s, o) => s + o.pct, 0);
  let r = rand(Math.round(total * 100)) / 100;
  for (let i = 0; i < odds.length; i++) {
    r -= odds[i]!.pct;
    if (r < 0) return values[i]!;
  }
  return values[values.length - 1]!;
}

// ------------------------------------------------------------------ staking and Craftians

export const STAKE_LEVELS: { tier: StakeTier; minStake: number; multiplier: number }[] = [
  { tier: 'none', minStake: 0, multiplier: 1 },
  { tier: 'bronze', minStake: 100, multiplier: 1.05 },
  { tier: 'silver', minStake: 500, multiplier: 1.15 },
  { tier: 'gold', minStake: 1000, multiplier: 1.3 },
];

export function stakeTier(staked: number): { tier: StakeTier; multiplier: number } {
  let level = STAKE_LEVELS[0]!;
  for (const l of STAKE_LEVELS) if (staked >= l.minStake) level = l;
  return { tier: level.tier, multiplier: level.multiplier };
}

/** FitPoints accrue from held $ProFit: 5% of the balance per day, pro rata. */
export const FITPOINTS_PER_PROFIT_DAY = 0.05;

// ------------------------------------------------------------------ shop

export const SHOP: ShopItem[] = [
  { kind: 'booster', name: 'Earning booster', description: '×1.5 $ProFit for 24 hours', price: 60, asset: 'FP' },
  { kind: 'repair_kit', name: 'Repair kit', description: 'Restores one sneaker to 100% durability', price: 40, asset: 'FP' },
  { kind: 'pass_yogacraft', name: 'YogaCraft+ pass', description: 'Premium yoga, kriyas and pranayama programmes', price: 300, asset: 'FTC' },
  { kind: 'pass_gymcraft', name: 'GymCraft+ pass', description: 'Technique videos and structured strength plans', price: 300, asset: 'FTC' },
  { kind: 'pass_dietician', name: 'Dietician access pass', description: 'Priority requests to verified dieticians', price: 500, asset: 'FTC' },
  { kind: 'pass_craftian', name: 'Craftian pass', description: 'Craftian status without staking: upgraded profile, early marathons, governance', price: 1500, asset: 'FTC' },
];

export const MARKET_FEE = 0.05;

// ------------------------------------------------------------------ marathons
//
// Members are worldwide, so every window is the member's own (their
// `users.time_zone`; a session counts on its own `local_date`).
// - TGIF: an edition is keyed by its Friday. It opens when the first time zone
//   (UTC+14) reaches that Friday and settles once the last (UTC−12) has
//   finished it. Each member's window is their own Friday, midnight to midnight.
// - Mandala: cycles of 24 local days counted from a fixed epoch date.
// Only accepted sessions count (Proof of movement: not self-reported, no failed
// check); flagged sessions wait as `pending` and never count until accepted.

/** The first and last time zones on Earth. */
export const FIRST_ZONE_OFFSET = '+14:00';
export const LAST_ZONE_OFFSET = '-12:00';
export const MANDALA_EPOCH = '2026-01-01';

export const TGIF = {
  targetKm: 5,
  /** Ambition ranks by accepted distance counted up to a half marathon: a safety cap. */
  capKm: 21.1,
  /** Run, walk or hike. */
  sports: ['run', 'trail_run', 'treadmill', 'walk', 'hike'] as Sport[],
  /** Distance counts only when it was measured: GPS or a connected device. */
  distanceTrust: ['gps', 'device'] as string[],
} as const;

export const MANDALA = {
  cycleDays: 24,
  requiredDays: 16,
  /** Accepted minutes that make a local day a qualifying day. */
  minMinutes: 20,
  /** Ambition's second ranking key counts accepted minutes up to this many a day. */
  dailyCapMinutes: 90,
} as const;

export const MARATHON_RULES: Record<MarathonFormat, { label: string; missionReward: number; target: string; acceptedActivity: string }> = {
  tgif: { label: 'TGIF', missionReward: 50, target: '5 km accepted on your Friday', acceptedActivity: 'Run or walk, 5 km' },
  mandala: { label: 'Mandala', missionReward: 300, target: '16 of 24 qualifying days', acceptedActivity: 'Any activity, 20 accepted minutes a day' },
};

export const AMBITION = { entryFee: 100, sponsorPool: 500, payoutPct: [50, 30, 20], prizeShare: 0.8 } as const;

export function marathonSlug(format: MarathonFormat, tier: MarathonTier, key: string): string {
  return `${format}-${tier}-${key}`;
}

export function marathonTitle(format: MarathonFormat, tier: MarathonTier): string {
  return `${MARATHON_RULES[format].label} ${tier === 'mission' ? 'Mission' : 'Ambition'} Marathon`;
}

export const ALL_FORMATS = MARATHON_FORMATS;

export interface Edition {
  format: MarathonFormat;
  /** The Friday (TGIF) or the cycle's first day (Mandala); the end of the slug. */
  key: string;
  /** First and last local dates that count, in each member's own time zone. */
  localStart: string;
  localEnd: string;
  /** Opens when the first time zone reaches `localStart`; settles once the last has finished `localEnd`. */
  startsAt: Date;
  endsAt: Date;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
/** "20 Nov". */
const shortDay = (localDate: string) => `${Number(localDate.slice(8, 10))} ${MONTHS[Number(localDate.slice(5, 7)) - 1] ?? ''}`.trim();

/** ISO weekday (1 = Monday … 7 = Sunday) of a local date. */
export function isoWeekday(localDate: string): number {
  const dow = new Date(Date.UTC(+localDate.slice(0, 4), +localDate.slice(5, 7) - 1, +localDate.slice(8, 10))).getUTCDay();
  return dow === 0 ? 7 : dow;
}

/** The Friday on or after a local date. */
export function fridayOnOrAfter(localDate: string): string {
  return addDays(localDate, (5 - isoWeekday(localDate) + 7) % 7);
}

/** First day of the Mandala cycle a local date falls in. */
export function mandalaCycleStart(localDate: string): string {
  const cycle = Math.floor(daysBetween(MANDALA_EPOCH, localDate) / MANDALA.cycleDays);
  return addDays(MANDALA_EPOCH, cycle * MANDALA.cycleDays);
}

export function editionOf(format: MarathonFormat, key: string): Edition {
  const localEnd = format === 'tgif' ? key : addDays(key, MANDALA.cycleDays - 1);
  return {
    format,
    key,
    localStart: key,
    localEnd,
    startsAt: new Date(`${key}T00:00:00${FIRST_ZONE_OFFSET}`),
    endsAt: new Date(`${addDays(localEnd, 1)}T00:00:00${LAST_ZONE_OFFSET}`),
  };
}

/** A member's current edition: the Friday on or after their today, or the cycle their today falls in. */
export function currentEdition(format: MarathonFormat, localToday: string): Edition {
  return editionOf(format, format === 'tgif' ? fridayOnOrAfter(localToday) : mandalaCycleStart(localToday));
}

/** The edition a stored marathon belongs to, from its slug (`tgif-mission-2026-11-20`). */
export function editionFromSlug(format: MarathonFormat, slug: string): Edition | null {
  const key = slug.slice(-10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? editionOf(format, key) : null;
}

/** "Friday 20 Nov", "Cycle 9 Nov – 2 Dec". */
export function editionLabel(e: Edition): string {
  return e.format === 'tgif' ? `Friday ${shortDay(e.key)}` : `Cycle ${shortDay(e.localStart)} – ${shortDay(e.localEnd)}`;
}

/** Where a member is, by their own local today: before their window, inside it or after it. */
export function windowStatus(e: Edition, localToday: string): 'upcoming' | 'live' | 'ended' {
  return localToday < e.localStart ? 'upcoming' : localToday > e.localEnd ? 'ended' : 'live';
}

/** Offset of a time zone from UTC at an instant, in milliseconds; UTC when the zone is unknown. */
function zoneOffsetMs(at: Date, timeZone: string): number {
  let parts: Intl.DateTimeFormatPart[];
  const opts: Intl.DateTimeFormatOptions = { hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' };
  try {
    parts = new Intl.DateTimeFormat('en-US', { ...opts, timeZone }).formatToParts(at);
  } catch {
    return 0;
  }
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** 00:00 on a local date in a time zone, as an instant. */
export function zonedMidnight(localDate: string, timeZone: string): Date {
  const utc = Date.UTC(+localDate.slice(0, 4), +localDate.slice(5, 7) - 1, +localDate.slice(8, 10));
  let t = utc - zoneOffsetMs(new Date(utc), timeZone);
  // A second pass settles days where the offset changes (daylight saving) around midnight.
  t = utc - zoneOffsetMs(new Date(t), timeZone);
  return new Date(t);
}

/** A member's own window as instants: midnight starting `localStart` to midnight after `localEnd`, in their zone. */
export function memberWindow(e: Edition, timeZone: string): { start: Date; end: Date } {
  return { start: zonedMidnight(e.localStart, timeZone), end: zonedMidnight(addDays(e.localEnd, 1), timeZone) };
}

/** A session as the scoring reads it. */
export interface MarathonSession {
  id: string;
  sport: Sport;
  /** Local date in the session's own time zone. */
  localDate: string;
  timeZone: string;
  startedAt: Date;
  elapsedSeconds: number;
  movingSeconds: number;
  distanceM: number;
  trustLevel: string;
  proofFlags: readonly string[];
  verification: string;
}

export type Acceptance = 'accepted' | 'pending' | 'never';

/**
 * The verification rule (Proof of movement): accepted when the session is not
 * self-reported and no movement check failed. A flagged session from a trusted
 * source waits for review (`pending`) and never counts until it is accepted;
 * self-reported or rejected sessions never count. Distance (`measured`) counts
 * only from GPS or a connected device, never from a typed-in number.
 */
export function acceptanceOf(s: Pick<MarathonSession, 'trustLevel' | 'proofFlags' | 'verification'>, opts: { measured?: boolean } = {}): Acceptance {
  if (s.verification === 'rejected' || s.trustLevel === 'self_reported') return 'never';
  if (opts.measured && !TGIF.distanceTrust.includes(s.trustLevel)) return 'never';
  return s.proofFlags.length === 0 ? 'accepted' : 'pending';
}

/** One entrant's score in an edition. */
export interface EditionScore {
  completed: boolean;
  /** Local date the target was met (TGIF: the Friday; Mandala: the 16th qualifying day). */
  completedOn: string | null;
  /** Ranking keys. TGIF: counted km (capped). Mandala: qualifying days, then counted minutes. */
  primary: number;
  secondary: number;
  /** TGIF tie-break: seconds from the member's own midnight to the end of the session that reached 5 km. */
  reachedAfterSec: number | null;
  /** Sessions in the window still waiting for verification. */
  pending: number;
  /** TGIF: accepted km (uncapped). */
  acceptedKm: number;
  /** Mandala: qualifying days and accepted minutes per local date. */
  qualifyingDays: number;
  minutesByDay: Map<string, number>;
  /** What the standings show: TGIF counted km; Mandala qualifying days. */
  score: number;
}

const endOf = (s: MarathonSession) => s.startedAt.getTime() + s.elapsedSeconds * 1000;

/** TGIF: accepted run, walk and hike distance on the member's Friday. */
export function scoreTgif(sessions: readonly MarathonSession[], friday: string): EditionScore {
  const mine = sessions
    .filter((s) => s.localDate === friday && TGIF.sports.includes(s.sport))
    .sort((a, b) => endOf(a) - endOf(b) || (a.id < b.id ? -1 : 1));
  let metres = 0;
  let pending = 0;
  let reachedAfterSec: number | null = null;
  for (const s of mine) {
    const a = acceptanceOf(s, { measured: true });
    if (a === 'pending') pending++;
    if (a !== 'accepted') continue;
    metres += s.distanceM;
    if (reachedAfterSec == null && metres >= TGIF.targetKm * 1000) {
      reachedAfterSec = Math.round((endOf(s) - zonedMidnight(friday, s.timeZone).getTime()) / 1000);
    }
  }
  const acceptedKm = round2(metres / 1000);
  const counted = round2(Math.min(acceptedKm, TGIF.capKm));
  const completed = metres >= TGIF.targetKm * 1000;
  return {
    completed,
    completedOn: completed ? friday : null,
    primary: counted,
    secondary: 0,
    reachedAfterSec,
    pending,
    acceptedKm,
    qualifyingDays: 0,
    minutesByDay: new Map(),
    score: counted,
  };
}

/** Mandala: local days in the cycle with 20+ accepted minutes (any activity); each day counts once. */
export function scoreMandala(sessions: readonly MarathonSession[], cycleStart: string): EditionScore {
  const end = addDays(cycleStart, MANDALA.cycleDays - 1);
  const byDay = new Map<string, number>();
  let pending = 0;
  for (const s of sessions) {
    if (s.localDate < cycleStart || s.localDate > end) continue;
    const a = acceptanceOf(s);
    if (a === 'pending') pending++;
    if (a !== 'accepted') continue;
    byDay.set(s.localDate, (byDay.get(s.localDate) ?? 0) + s.movingSeconds / 60);
  }
  const qualifying = [...byDay.entries()]
    .filter(([, minutes]) => minutes >= MANDALA.minMinutes)
    .map(([d]) => d)
    .sort();
  const counted = Math.round([...byDay.values()].reduce((sum, m) => sum + Math.min(m, MANDALA.dailyCapMinutes), 0));
  const completedOn = qualifying[MANDALA.requiredDays - 1] ?? null;
  return {
    completed: completedOn != null,
    completedOn,
    primary: qualifying.length,
    secondary: counted,
    reachedAfterSec: null,
    pending,
    acceptedKm: 0,
    qualifyingDays: qualifying.length,
    minutesByDay: byDay,
    score: qualifying.length,
  };
}

export function scoreEdition(e: Edition, sessions: readonly MarathonSession[]): EditionScore {
  return e.format === 'tgif' ? scoreTgif(sessions, e.key) : scoreMandala(sessions, e.localStart);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Marathon History: "5.4 km accepted", "17 qualifying days". */
export function editionResult(e: Edition, s: EditionScore): string {
  return e.format === 'tgif' ? `${s.acceptedKm.toFixed(1)} km accepted` : plural(s.qualifyingDays, 'qualifying day');
}

/** The badge's result line: "5.4 km accepted on Friday 20 Nov", "16 qualifying days in the cycle 9 Nov – 2 Dec". */
export function marathonWinResult(e: Edition, s: EditionScore): string {
  return e.format === 'tgif'
    ? `${s.acceptedKm.toFixed(1)} km accepted on ${editionLabel(e)}`
    : `${plural(s.qualifyingDays, 'qualifying day')} in the cycle ${shortDay(e.localStart)} – ${shortDay(e.localEnd)}`;
}

export interface StandingInput {
  userId: string;
  joinedAt: Date;
  primary: number;
  secondary: number;
  reachedAfterSec: number | null;
}

/**
 * The ranking. TGIF: counted km, then whoever reached 5 km first in their own
 * day (time since their local midnight, so no time zone is favoured). Mandala:
 * qualifying days, then counted minutes. Then whoever joined first.
 */
export function rankStandings<T extends StandingInput>(format: MarathonFormat, rows: readonly T[]): T[] {
  const reached = (x: number | null, y: number | null) => (x == null && y == null ? 0 : x == null ? 1 : y == null ? -1 : x - y);
  return [...rows].sort(
    (a, b) =>
      b.primary - a.primary ||
      (format === 'tgif' ? reached(a.reachedAfterSec, b.reachedAfterSec) : b.secondary - a.secondary) ||
      a.joinedAt.getTime() - b.joinedAt.getTime() ||
      (a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0),
  );
}

/** Ambition prize for a place (1-based); only finishers in places 1–3 are paid. */
export function ambitionPrize(place: number, pool: number, completed: boolean): number | null {
  const pct = AMBITION.payoutPct[place - 1];
  if (!completed || pct == null) return null;
  return round2((pool * AMBITION.prizeShare * pct) / 100);
}

/** What an edition shows: its description and rules, in plain words. */
export function marathonCopy(format: MarathonFormat, tier: MarathonTier, entryFee: number): { description: string; rules: string[] } {
  const ambition = tier === 'ambition';
  const reward = MARATHON_RULES[format].missionReward;
  const prizes = `Prizes: ${AMBITION.payoutPct.join(' / ')}% of ${AMBITION.prizeShare * 100}% of the pool, to finishers in places 1, 2 and 3`;
  const sneaker = 'Needs a FitCraft Sneakers NFT in your Vault';
  if (format === 'tgif') {
    return {
      description: ambition
        ? `Paid entry: ${entryFee} $FTC. Complete 5 km on your Friday and compete for rank by accepted distance, counted up to ${TGIF.capKm} km.`
        : `Free entry. Run or walk 5 km on your Friday to earn the TGIF Mission Marathon Challenge Winner badge and ${reward} $ProFit.`,
      rules: [
        'Your Friday, midnight to midnight in your own time zone',
        'Accepted: runs, walks and hikes measured by GPS or a connected device, with no failed movement checks',
        "Sessions waiting for verification don't count until they're accepted",
        ambition
          ? `Complete 5 km, then rank by accepted distance counted up to ${TGIF.capKm} km; ties go to whoever reached 5 km first in their day`
          : 'Target: 5 km accepted',
        ...(ambition ? [prizes] : []),
        sneaker,
      ],
    };
  }
  return {
    description: ambition
      ? `Paid entry: ${entryFee} $FTC. Qualify on ${MANDALA.requiredDays} of ${MANDALA.cycleDays} days and compete for rank by qualifying days, then accepted minutes.`
      : `Free entry. Qualify on ${MANDALA.requiredDays} of the ${MANDALA.cycleDays} days of this cycle to earn the Mandala Mission Marathon Challenge Winner badge and ${reward} $ProFit.`,
    rules: [
      `${MANDALA.cycleDays} days in your own time zone; a new cycle starts when this one ends`,
      `A qualifying day has ${MANDALA.minMinutes}+ accepted minutes; each day counts once`,
      'Accepted: sessions with no failed movement checks that are not self-reported',
      `Target: ${MANDALA.requiredDays} of ${MANDALA.cycleDays} qualifying days`,
      ...(ambition ? [`Ranked by qualifying days, then accepted minutes counted up to ${MANDALA.dailyCapMinutes} a day`, prizes] : []),
      sneaker,
    ],
  };
}

// ------------------------------------------------------------------ chain helpers

export function newTxHash(): string {
  return `0x${randomBytes(32).toString('hex')}`;
}

/** A stable demo address for a member: derived from their id, checksum-free. */
export function addressFor(userId: string): string {
  return `0x${createHash('sha256').update(`fitcraft-demo:${userId}`).digest('hex').slice(0, 40)}`;
}

export function attestationHash(input: { activityId: string; trust: string; sport: string; minutes: number; kcal: number | null; method?: string | null; grade?: string | null }): string {
  const kcalBucket = input.kcal == null ? 'none' : String(Math.floor(input.kcal / 50) * 50);
  return `0x${createHash('sha256')
    .update(JSON.stringify({ a: input.activityId, t: input.trust, s: input.sport, m: Math.round(input.minutes), k: kcalBucket, km: input.method ?? null, g: input.grade ?? null, v: RULES_VERSION }))
    .digest('hex')}`;
}

export function shortAddr(a: string): string {
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}
