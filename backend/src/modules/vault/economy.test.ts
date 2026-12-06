import { describe, expect, it } from 'vitest';
import * as E from './economy';

const sneaker = { class: 'runner' as const, rarity: 'common' as const, level: 1, stats: { efficiency: 10, luck: 5, comfort: 10, resilience: 5 }, durability: 100 };

describe('vault economy', () => {
  const base = { sneaker, boosted: false, stakeMultiplier: 1, timed: false, creditedKcal: 0, kcalBank: 0, todayProfit: 0, todayBurn: 0, cap: 100 };

  it('pays verified minutes, scaled by the sneaker', () => {
    const r = E.computeEarning({ ...base, minutes: 30, sport: 'run', creditedKcal: 320 });
    // 30 min × 0.25 × efficiency (0.5 + 10/20) × comfort (1 + 10/200) × level (1 + 0.06)
    expect(r.profit).toBe(8.35);
    // Exactly one credit per 100 credited kcal; the remaining 20 kcal is banked.
    expect(r.burn).toBe(3);
    expect(r.bankAfter).toBe(20);
    expect(r.durabilityLoss).toBe(18);
  });

  it('mints from the bank once it reaches 100 kcal', () => {
    const r = E.computeEarning({ ...base, minutes: 10, sport: 'run', creditedKcal: 85, kcalBank: 20 });
    expect(r.burn).toBe(1);
    expect(r.bankAfter).toBe(5);
  });

  it('halves earning when the sport does not fit the class', () => {
    const fit = E.computeEarning({ ...base, minutes: 30, sport: 'run' });
    const off = E.computeEarning({ ...base, minutes: 30, sport: 'yoga' });
    expect(off.profit).toBeCloseTo(fit.profit / 2, 1);
  });

  it('pays timed workouts without a sensor at a reduced rate', () => {
    const live = E.computeEarning({ ...base, minutes: 30, sport: 'run' });
    const timed = E.computeEarning({ ...base, minutes: 30, sport: 'run', timed: true });
    expect(timed.profit).toBeCloseTo(live.profit * 0.6, 1);
  });

  it('respects the daily caps and banks what it cannot mint', () => {
    const r = E.computeEarning({ ...base, minutes: 600, sport: 'run', boosted: true, stakeMultiplier: 1.3, creditedKcal: 5000, todayProfit: 20, todayBurn: 8, cap: 25 });
    expect(r.profit).toBe(5);
    expect(r.burn).toBe(2);
    expect(r.bankAfter).toBe(E.KCAL_BANK_MAX);
  });

  it('earns at the base rate without a sneaker and wears nothing', () => {
    const r = E.computeEarning({ ...base, minutes: 20, sport: 'walk', sneaker: null, cap: 25 });
    expect(r.profit).toBe(2.5);
    expect(r.durabilityLoss).toBe(0);
  });

  it('grades energy evidence and credits weaker evidence conservatively', () => {
    expect(E.burnGrade({ source: 'healthkit', kcalMethod: 'device', kcal: 400, avgHr: 140 }).grade).toBe('A');
    expect(E.burnGrade({ source: 'healthkit', kcalMethod: 'device', kcal: 400, avgHr: null }).grade).toBe('B');
    expect(E.burnGrade({ source: 'ble_device', kcalMethod: 'heart_rate', kcal: 400, avgHr: 140 }).grade).toBe('B');
    expect(E.burnGrade({ source: 'recorded', kcalMethod: 'met_speed', kcal: 400, avgHr: null }).grade).toBe('C');
    expect(E.burnGrade({ source: 'session', kcalMethod: 'met', kcal: 400, avgHr: null }).grade).toBe('D');
    expect(E.burnGrade({ source: 'recorded', kcalMethod: null, kcal: null, avgHr: null }).grade).toBeNull();
    expect(E.burnGrade({ source: 'timer', kcalMethod: 'met', kcal: 300, avgHr: null }).grade).toBeNull();
    expect(E.creditedKcal(400, 'C')).toBe(360);
    expect(E.creditedKcal(400, 'D')).toBe(280);
    expect(E.creditedKcal(400, null)).toBe(0);
  });

  it('keeps Projenation odds at 100%', () => {
    for (const [a, b] of [['common', 'common'], ['common', 'legendary'], ['legendary', 'legendary']] as const) {
      expect(E.rarityOdds(a, b).reduce((s, o) => s + o.pct, 0)).toBe(100);
    }
    expect(E.classOdds('runner', 'yogi').reduce((s, o) => s + o.pct, 0)).toBe(100);
    expect(E.projenationCost(0, 0)).toEqual({ ftc: 100, profit: 20 });
  });

  it('rolls stats inside the rarity range', () => {
    const s = E.rollStats('rare', () => 500);
    expect(s.efficiency).toBeGreaterThanOrEqual(15);
    expect(s.efficiency).toBeLessThanOrEqual(28);
  });

  it('maps stake to tiers', () => {
    expect(E.stakeTier(0).tier).toBe('none');
    expect(E.stakeTier(500).tier).toBe('silver');
    expect(E.stakeTier(5000).multiplier).toBe(1.3);
  });

  it('derives stable addresses and changes hashes with the activity', () => {
    expect(E.addressFor('a')).toBe(E.addressFor('a'));
    expect(E.addressFor('a')).toMatch(/^0x[0-9a-f]{40}$/);
    const base = { activityId: 'x', trust: 'gps', sport: 'run', minutes: 30, kcal: 300 };
    expect(E.attestationHash(base)).not.toBe(E.attestationHash({ ...base, activityId: 'y' }));
  });
});

// ------------------------------------------------------------------ marathons

const FRIDAY = '2026-11-20';
let seq = 0;
const sess = (over: Partial<E.MarathonSession> = {}): E.MarathonSession => ({
  id: `s${String(++seq).padStart(3, '0')}`,
  sport: 'run',
  localDate: FRIDAY,
  timeZone: 'America/New_York',
  startedAt: new Date('2026-11-20T12:00:00Z'),
  elapsedSeconds: 1800,
  movingSeconds: 1800,
  distanceM: 3000,
  trustLevel: 'gps',
  proofFlags: [],
  verification: 'unverified',
  ...over,
});
const localDate = (at: Date, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
const dayNumber = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
const keys = (s: E.EditionScore) => ({ primary: s.primary, secondary: s.secondary, reachedAfterSec: s.reachedAfterSec });

describe("marathon editions, in each member's own time zone", () => {
  // The same instant: Friday 16:00 in Auckland, Thursday 22:00 in New York.
  const instant = new Date('2026-11-20T03:00:00Z');
  const auckland = localDate(instant, 'Pacific/Auckland');
  const newYork = localDate(instant, 'America/New_York');

  it("decides the Friday by the member's local date", () => {
    expect(auckland).toBe('2026-11-20');
    expect(newYork).toBe('2026-11-19');
    const a = E.currentEdition('tgif', auckland);
    const n = E.currentEdition('tgif', newYork);
    expect(a.key).toBe(FRIDAY);
    expect(n.key).toBe(FRIDAY);
    expect(E.windowStatus(a, auckland)).toBe('live');
    expect(E.windowStatus(n, newYork)).toBe('upcoming');
    // Saturday in Auckland: their Friday is over and the next one is theirs, while New York's is still to come.
    const saturday = localDate(new Date('2026-11-20T12:00:00Z'), 'Pacific/Auckland');
    expect(saturday).toBe('2026-11-21');
    expect(E.windowStatus(a, saturday)).toBe('ended');
    expect(E.currentEdition('tgif', saturday).key).toBe('2026-11-27');
  });

  it('opens when the first time zone reaches the Friday and settles after the last one finishes it', () => {
    const e = E.editionOf('tgif', FRIDAY);
    expect(e.startsAt.toISOString()).toBe('2026-11-19T10:00:00.000Z');
    expect(e.endsAt.toISOString()).toBe('2026-11-21T12:00:00.000Z');
    expect(E.editionLabel(e)).toBe('Friday 20 Nov');
    expect(E.memberWindow(e, 'Pacific/Auckland')).toEqual({ start: new Date('2026-11-19T11:00:00Z'), end: new Date('2026-11-20T11:00:00Z') });
    expect(E.memberWindow(e, 'America/New_York')).toEqual({ start: new Date('2026-11-20T05:00:00Z'), end: new Date('2026-11-21T05:00:00Z') });
    expect(E.editionFromSlug('tgif', E.marathonSlug('tgif', 'mission', FRIDAY))?.key).toBe(FRIDAY);
  });

  it('counts Mandala cycle days from the fixed epoch, per member', () => {
    expect(E.mandalaCycleStart(auckland)).toBe('2026-11-09');
    expect(E.mandalaCycleStart(newYork)).toBe('2026-11-09');
    expect(dayNumber('2026-11-09', auckland)).toBe(12);
    expect(dayNumber('2026-11-09', newYork)).toBe(11);
    const m = E.editionOf('mandala', '2026-11-09');
    expect(m.localEnd).toBe('2026-12-02');
    expect(E.editionLabel(m)).toBe('Cycle 9 Nov – 2 Dec');
    expect(m.startsAt.toISOString()).toBe('2026-11-08T10:00:00.000Z');
    expect(m.endsAt.toISOString()).toBe('2026-12-03T12:00:00.000Z');
    // At the cycle boundary the same instant is day 1 of the next cycle in Auckland and day 24 in New York.
    const edge = new Date('2026-12-02T12:00:00Z');
    expect(E.mandalaCycleStart(localDate(edge, 'Pacific/Auckland'))).toBe('2026-12-03');
    expect(E.mandalaCycleStart(localDate(edge, 'America/New_York'))).toBe('2026-11-09');
    expect(dayNumber('2026-11-09', localDate(edge, 'America/New_York'))).toBe(24);
    expect(E.windowStatus(m, localDate(edge, 'Pacific/Auckland'))).toBe('ended');
    expect(E.windowStatus(m, localDate(edge, 'America/New_York'))).toBe('live');
  });

  it('finds local midnight across daylight-saving changes', () => {
    expect(E.zonedMidnight('2026-03-08', 'America/New_York').toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(E.zonedMidnight('2026-03-09', 'America/New_York').toISOString()).toBe('2026-03-09T04:00:00.000Z');
    expect(E.zonedMidnight('2026-11-20', 'Asia/Kolkata').toISOString()).toBe('2026-11-19T18:30:00.000Z');
  });
});

describe('TGIF scoring', () => {
  it('counts accepted run, walk and hike distance on the Friday; flagged sessions wait as pending', () => {
    const s = E.scoreTgif([sess({ distanceM: 3200 }), sess({ distanceM: 2000, proofFlags: ['speed_implausible'] })], FRIDAY);
    expect(s.acceptedKm).toBe(3.2);
    expect(s.pending).toBe(1);
    expect(s.completed).toBe(false);
  });

  it('never counts self-reported, rejected or typed-in distance, other sports or other days', () => {
    const s = E.scoreTgif(
      [
        sess({ trustLevel: 'self_reported', distanceM: 10_000 }),
        sess({ verification: 'rejected', distanceM: 10_000 }),
        sess({ trustLevel: 'in_app', sport: 'walk', distanceM: 10_000 }),
        sess({ sport: 'ride', distanceM: 40_000 }),
        sess({ localDate: '2026-11-19', distanceM: 10_000 }),
        sess({ trustLevel: 'device', sport: 'walk', distanceM: 2000 }),
        sess({ sport: 'hike', distanceM: 3200 }),
      ],
      FRIDAY,
    );
    expect(s.acceptedKm).toBe(5.2);
    expect(s.completed).toBe(true);
    expect(s.completedOn).toBe(FRIDAY);
    expect(s.pending).toBe(0);
    expect(E.acceptanceOf({ trustLevel: 'in_app', proofFlags: [], verification: 'unverified' })).toBe('accepted');
    expect(E.acceptanceOf({ trustLevel: 'in_app', proofFlags: [], verification: 'unverified' }, { measured: true })).toBe('never');
  });

  it('ranks by accepted distance counted up to 21.1 km', () => {
    const big = E.scoreTgif([sess({ distanceM: 25_000 })], FRIDAY);
    expect(big.acceptedKm).toBe(25);
    expect(big.primary).toBe(21.1);
    expect(big.score).toBe(21.1);
    const rows = [
      { userId: 'a', joinedAt: new Date('2026-11-01'), ...keys(big) },
      { userId: 'b', joinedAt: new Date('2026-11-02'), ...keys(E.scoreTgif([sess({ distanceM: 21_100 })], FRIDAY)) },
      { userId: 'c', joinedAt: new Date('2026-10-01'), ...keys(E.scoreTgif([sess({ distanceM: 9000 })], FRIDAY)) },
    ];
    // a and b are both at the cap and reached 5 km at the same local time: whoever joined first.
    expect(E.rankStandings('tgif', rows).map((r) => r.userId)).toEqual(['a', 'b', 'c']);
    expect(E.editionResult(E.editionOf('tgif', FRIDAY), big)).toBe('25.0 km accepted');
    expect(E.marathonWinResult(E.editionOf('tgif', FRIDAY), E.scoreTgif([sess({ distanceM: 5400 })], FRIDAY))).toBe('5.4 km accepted on Friday 20 Nov');
  });

  it('breaks ties by whoever reached 5 km first in their own day, so no time zone is favoured', () => {
    // Auckland finishes at 07:30 local (earlier in UTC); New York at 06:00 local.
    const auckland = E.scoreTgif([sess({ timeZone: 'Pacific/Auckland', startedAt: new Date('2026-11-19T18:00:00Z'), distanceM: 21_100 })], FRIDAY);
    const newYork = E.scoreTgif([sess({ timeZone: 'America/New_York', startedAt: new Date('2026-11-20T10:30:00Z'), distanceM: 21_100 })], FRIDAY);
    expect(auckland.reachedAfterSec).toBe(7.5 * 3600);
    expect(newYork.reachedAfterSec).toBe(6 * 3600);
    const ranked = E.rankStandings('tgif', [
      { userId: 'akl', joinedAt: new Date('2026-11-01'), ...keys(auckland) },
      { userId: 'nyc', joinedAt: new Date('2026-11-05'), ...keys(newYork) },
    ]);
    expect(ranked.map((r) => r.userId)).toEqual(['nyc', 'akl']);
  });

  it('finds the moment 5 km was reached across several sessions', () => {
    const s = E.scoreTgif(
      [
        sess({ startedAt: new Date('2026-11-20T11:00:00Z'), distanceM: 3000 }), // ends 06:30 in New York
        sess({ startedAt: new Date('2026-11-20T22:00:00Z'), distanceM: 2500 }), // ends 17:30
      ],
      FRIDAY,
    );
    expect(s.reachedAfterSec).toBe(17.5 * 3600);
  });
});

describe('Mandala scoring', () => {
  const START = '2026-11-09';
  const on = (d: number, minutes: number, over: Partial<E.MarathonSession> = {}) =>
    sess({ sport: 'yoga', localDate: `2026-11-${String(9 + d).padStart(2, '0')}`, movingSeconds: minutes * 60, elapsedSeconds: minutes * 60, distanceM: 0, trustLevel: 'in_app', ...over });

  it('counts a local day with 20+ accepted minutes once; sessions on one day add up', () => {
    const s = E.scoreMandala(
      [
        on(0, 15),
        on(0, 10), // 25 minutes on day 1: qualifies, once
        on(1, 19), // not enough
        on(2, 120), // qualifies; ranks as 90
        on(3, 30, { proofFlags: ['overlaps_other_activity'] }), // pending
        on(4, 30, { trustLevel: 'self_reported' }), // never
        sess({ sport: 'walk', localDate: '2026-11-08', movingSeconds: 3600 }), // before the cycle
      ],
      START,
    );
    expect(s.qualifyingDays).toBe(2);
    expect(s.pending).toBe(1);
    expect(s.secondary).toBe(25 + 19 + 90);
    expect(s.completed).toBe(false);
  });

  it('completes on the 16th qualifying day of 24', () => {
    const days = Array.from({ length: 17 }, (_, i) => on(i, 25));
    const s = E.scoreMandala(days, START);
    expect(s.qualifyingDays).toBe(17);
    expect(s.completed).toBe(true);
    expect(s.completedOn).toBe('2026-11-24');
    expect(E.scoreMandala(days.slice(0, 15), START).completed).toBe(false);
    expect(E.editionResult(E.editionOf('mandala', START), s)).toBe('17 qualifying days');
    expect(E.marathonWinResult(E.editionOf('mandala', START), s)).toBe('17 qualifying days in the cycle 9 Nov – 2 Dec');
  });

  it('ranks Ambition by qualifying days, then minutes capped at 90 a day', () => {
    const a = E.scoreMandala(Array.from({ length: 16 }, (_, i) => on(i, 25)), START);
    const b = E.scoreMandala(Array.from({ length: 16 }, (_, i) => on(i, 200)), START);
    const c = E.scoreMandala(Array.from({ length: 17 }, (_, i) => on(i, 20)), START);
    expect(b.secondary).toBe(16 * 90);
    const ranked = E.rankStandings('mandala', [
      { userId: 'a', joinedAt: new Date('2026-11-01'), ...keys(a) },
      { userId: 'b', joinedAt: new Date('2026-11-02'), ...keys(b) },
      { userId: 'c', joinedAt: new Date('2026-11-03'), ...keys(c) },
    ]);
    expect(ranked.map((r) => r.userId)).toEqual(['c', 'b', 'a']);
  });

  it('pays Ambition prizes only to finishers in places 1–3', () => {
    expect(E.ambitionPrize(1, 1000, true)).toBe(400);
    expect(E.ambitionPrize(3, 1000, true)).toBe(160);
    expect(E.ambitionPrize(2, 1000, false)).toBeNull();
    expect(E.ambitionPrize(4, 1000, true)).toBeNull();
  });

  it('writes the rules in plain words, Mission free and Ambition paid', () => {
    expect(E.marathonCopy('tgif', 'mission', 0).description).toContain('Free entry');
    expect(E.marathonCopy('tgif', 'ambition', 100).rules.join(' ')).toContain('21.1 km');
    expect(E.marathonCopy('mandala', 'ambition', 100).rules.join(' ')).toContain('90 a day');
    expect(E.MARATHON_RULES.tgif.acceptedActivity).toBe('Run or walk, 5 km');
  });
});
