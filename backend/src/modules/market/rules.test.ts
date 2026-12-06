import { FTC_PACKS, marketFee } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import { challengeEvent, earnerResult, ftcQuote, inrQuote, marathonEvent, marathonResult, modelQuote, ordinal, packItem, productItem, weekLabel, weekStart } from './rules';

describe('Marketplace quote math', () => {
  it('a model costs its price plus the 2% demo network fee, at least 1 FTC', () => {
    expect(marketFee(120)).toBe(2.4);
    expect(marketFee(45)).toBe(1);
    expect(marketFee(260)).toBe(5.2);
    expect(modelQuote('Graphite Runner', 120, 1000)).toEqual({
      kind: 'model',
      item: 'Graphite Runner',
      currency: 'FTC',
      price: 120,
      fee: 2.4,
      total: 122.4,
      balance: 1000,
      balanceAfter: 877.6,
      enough: true,
      feeLine: '2% demo network fee',
    });
    // The minimum fee: 2% of 45 is 0.9, so 1 FTC.
    expect(modelQuote('Frost Walker', 45, 46)).toMatchObject({ fee: 1, total: 46, balanceAfter: 0, enough: true });
  });

  it('not enough FTC: the quote says so and shows the shortfall', () => {
    expect(modelQuote('Ridge Trail', 260, 100)).toMatchObject({ total: 265.2, balance: 100, balanceAfter: -165.2, enough: false });
    expect(modelQuote('Ridge Trail', 260, 265.19)).toMatchObject({ enough: false });
    expect(modelQuote('Ridge Trail', 260, 265.2)).toMatchObject({ enough: true, balanceAfter: 0 });
  });

  it('a member listing has no buyer fee (the seller pays it)', () => {
    expect(ftcQuote({ kind: 'listing', item: 'Rare Runner #1042', price: 200, fee: 0, balance: 150, feeLine: 'x' })).toMatchObject({ price: 200, fee: 0, total: 200, balanceAfter: -50, enough: false });
  });

  it('packs and shop items are shown in INR with no fee and no FTC balance', () => {
    const pack = FTC_PACKS.find((p) => p.id === 'ftc-250')!;
    expect(inrQuote('pack', packItem(pack), pack.priceInr)).toEqual({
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
    expect(packItem(FTC_PACKS[0]!)).toBe('100 $FTC');
    expect(inrQuote('product', productItem('Dumbbells (pair, 5 kg)', 2), 4998)).toMatchObject({ item: 'Dumbbells (pair, 5 kg) × 2', total: 4998, feeLine: 'Demo order: nothing is charged or shipped' });
    expect(productItem('Yoga mat', 1)).toBe('Yoga mat');
  });
});

describe('Winners & Earners lines', () => {
  it('ordinals', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th']);
  });

  it('marathon results: the place for Ambition, the target met for Mission', () => {
    expect(marathonEvent('tgif', 'mission')).toBe('TGIF Mission');
    expect(marathonEvent('mandala', 'ambition')).toBe('Mandala Ambition');
    expect(marathonResult({ format: 'tgif', tier: 'ambition', rank: 2, entrants: 48 })).toBe('2nd of 48');
    expect(marathonResult({ format: 'tgif', tier: 'mission', rank: null, entrants: 48 })).toBe('5 km done');
    expect(marathonResult({ format: 'mandala', tier: 'mission', rank: null, entrants: 9 })).toBe('16 of 24 days done');
  });

  it('weeks run Monday to Sunday', () => {
    expect(weekStart('2026-11-19')).toBe('2026-11-16'); // Thursday
    expect(weekStart('2026-11-16')).toBe('2026-11-16'); // Monday
    expect(weekStart('2026-11-22')).toBe('2026-11-16'); // Sunday
    expect(weekLabel('2026-11-16')).toBe('Week of 16 Nov');
    expect(earnerResult(312)).toBe('312 $ProFit this week');
    expect(earnerResult(41.26)).toBe('41.3 $ProFit this week');
  });

  it('challenge events drop the badge suffix', () => {
    expect(challengeEvent('25 Push-Ups Challenge Winner')).toBe('25 Push-Ups');
    expect(challengeEvent('Steady Steps Finisher')).toBe('Steady Steps Finisher');
  });
});
