import { describe, expect, it } from 'vitest';
import { composeEstimate, compositionSpread, COMPOSITION_SPREAD, FAT_UNSURE_G, type EstimateFood, type StoredItem, type StoredMeal } from './meal-estimate';
import type { RefFoodKey } from './questions';

/**
 * Composing an estimate: cooking fat only where it belongs, and kcal ranges
 * that combine the portion, the food's composition and unknown cooking fat.
 * Regressions from the first live food eval (2026-11-22).
 */

const food = (id: string, name: string, kcal: number, fatG: number, over: Partial<EstimateFood> = {}): EstimateFood => ({
  id,
  name,
  localNames: [],
  cuisine: null,
  dataSource: 'usda_sr',
  isVegetarian: true,
  per100g: { kcal, proteinG: 0, carbsG: 0, fatG, fiberG: null, sugarG: null, sodiumMg: null },
  measures: [],
  ...over,
});
const oil = food('oil', 'Oil, soybean, salad or cooking', 884, 100);
const refs = new Map<RefFoodKey, EstimateFood>([['oil', oil], ['ghee', food('ghee', 'Butter oil, anhydrous', 876, 99.5)]]);

const stored = (it: Partial<StoredItem> & { foodId: string; grams: StoredItem['grams'] }, ...more: (Partial<StoredItem> & { foodId: string; grams: StoredItem['grams'] })[]): StoredMeal => ({
  v: 2,
  input: 'text',
  meal: 'lunch',
  notFood: false,
  items: [it, ...more].map((x) => ({
    name: 'Food',
    localName: null,
    preparation: null,
    kind: 'other',
    names: ['Food'],
    matchScore: 1,
    alternativeIds: [],
    basis: '',
    household: null,
    personalDefault: false,
    fatLevel: 'unknown',
    confidence: 'high',
    ...x,
  })),
  photoIssues: [],
  questions: [],
  answers: {},
  eaten: null,
  recognition: null,
});
const exact = (g: number) => ({ low: g, likely: g, high: g });

describe('composeEstimate: cooking fat', () => {
  const egg = food('egg', 'Egg, whole, cooked, hard-boiled', 155, 10.6, { category: 'egg' });
  const milk = food('milk', 'Milk, whole, 3.25% milkfat', 60, 3.2, { dataSource: 'usda_foundation', category: 'dairy' });
  const samosa = food('samosa', 'Samosa', 310, 17.5, { dataSource: 'usda_fndds', category: 'dish' });
  const raita = food('raita', 'Cucumber raita (Kheere ka raita)', 59, 2.1, { dataSource: 'indb', category: 'sweet' });
  const byId = new Map([egg, milk, samosa, raita].map((f) => [f.id, f]));
  const kcal = (m: StoredMeal) => composeEstimate('e', m, byId, refs).items[0]!.nutrients!.kcal;

  it('adds no oil to a hard-boiled egg, whatever fat the model reports (t07: 217 → 155 kcal)', () => {
    expect(kcal(stored({ foodId: 'egg', kind: 'protein', preparation: 'hard-boiled', fatLevel: 'normal', grams: exact(100) }))).toBe(155);
  });

  it('adds no oil to a glass of milk (t17: 217 → 150 kcal)', () => {
    expect(kcal(stored({ foodId: 'milk', kind: 'drink', fatLevel: 'normal', grams: exact(250) }))).toBe(150);
  });

  it('counts a deep-fried samosa’s fat once: the record has it, "a lot" adds only the extra (t15: 912 → 620 kcal at "normal")', () => {
    expect(kcal(stored({ foodId: 'samosa', kind: 'snack', preparation: 'deep-fried', fatLevel: 'normal', grams: exact(200) }))).toBe(620);
    expect(kcal(stored({ foodId: 'samosa', kind: 'snack', preparation: 'deep-fried', fatLevel: 'lot', grams: exact(200) }))).toBe(Math.round(620 + 5 * 8.84));
  });

  it('keeps the milk fat in a raita when the model says no cooking fat (t14: raita lost 19 kcal)', () => {
    expect(kcal(stored({ foodId: 'raita', kind: 'condiment', fatLevel: 'none', grams: exact(100) }))).toBe(59);
  });
});

describe('composeEstimate: kcal ranges', () => {
  const dal = food('dal', 'Dal tadka (toor dal)', 103, 3.5, { dataSource: 'recipe', category: 'dish' });
  const banana = food('banana', 'Bananas, raw', 89, 0.3, { category: 'fruit' });
  const byId = new Map([dal, banana].map((f) => [f.id, f]));

  it('widens a known portion by the food’s composition: less for a banana than for a dish', () => {
    expect(compositionSpread(banana, 1)).toBe(COMPOSITION_SPREAD.plain);
    expect(compositionSpread(dal, 1)).toBe(COMPOSITION_SPREAD.dish);
    expect(compositionSpread(banana, 0.7)).toBe(COMPOSITION_SPREAD.plain + COMPOSITION_SPREAD.weakMatch);
    const b = composeEstimate('e', stored({ foodId: 'banana', kind: 'fruit', grams: exact(118) }), byId, refs).items[0]!;
    expect(b.kcalRange).toEqual({ low: Math.round(105 - 0.06 * 105.02), high: Math.round(105 + 0.06 * 105.02) });
  });

  it('adds unknown cooking fat until the member answers', () => {
    const meal = stored({ foodId: 'dal', kind: 'curry', grams: exact(150) });
    const before = composeEstimate('e', meal, byId, refs).items[0]!;
    const k = before.nutrients!.kcal;
    const fat = (884 * FAT_UNSURE_G) / 100;
    // ±12% of 154.5 kcal (a dish) and ±3 g of oil, in quadrature.
    expect(Math.abs(before.kcalRange!.high - 154.5 - Math.hypot(0.12 * 154.5, fat))).toBeLessThanOrEqual(1);
    const answered = composeEstimate('e', { ...meal, answers: { fat_0: 'normal' } }, byId, refs).items[0]!;
    expect(answered.kcalRange!.high - answered.nutrients!.kcal).toBeLessThan(before.kcalRange!.high - k);
  });

  it('adds portion errors up but composition errors in quadrature, so a meal’s range is narrower than the sum of its items’', () => {
    const est = composeEstimate(
      'e',
      stored({ foodId: 'dal', kind: 'curry', grams: { low: 135, likely: 150, high: 165 } }, { foodId: 'banana', kind: 'fruit', grams: { low: 106, likely: 118, high: 130 } }),
      byId,
      refs,
    );
    const items = est.items.map((i) => i.kcalRange!);
    const sumWidth = items.reduce((s, r) => s + r.high - r.low, 0);
    const total = est.totals!;
    expect(total.kcalRange.low).toBeLessThan(total.kcal);
    expect(total.kcalRange.high).toBeGreaterThan(total.kcal);
    expect(total.kcalRange.high - total.kcalRange.low).toBeLessThan(sumWidth);
    // …but never narrower than the portion error alone.
    const portionOnly = (154.5 - 139.05) + (105.02 - 94.34);
    expect(total.kcal - total.kcalRange.low).toBeGreaterThanOrEqual(Math.floor(portionOnly));
  });
});
