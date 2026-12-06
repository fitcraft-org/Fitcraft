import type { PreciseFoodEstimate } from '@fitcraft/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { foods } from '../../../db/schema';
import { buildCatalog, seedFoods } from '../../../db/seed/foods-catalog';
import { createTestDb, type TestDb } from '../../../test-utils/pglite';
import { FoodService } from '../../food/food.service';
import { FoodMatcher } from '../../food/match';
import { MealPhotoService } from '../meal-photo.service';
import type { MealRecognition } from '../meal-prompt';
import { loadCases, scoreCase, summarize, truthKcal } from './eval';
import { LIVE_TEXT_REPLIES, PAV_BHAJI } from './regressions';

/**
 * The eval harness itself: the cases are well formed and point at real
 * foods, and an "oracle" model (one that reads the truth back) scores
 * full recall and a small kcal error through the real pipeline.
 */

const catalog = buildCatalog();
const byRef = new Map(catalog.map((f) => [f.ref, f]));
const cases = loadCases();

describe('eval cases', () => {
  it('has text cases whose truth foods are all in the database', () => {
    expect(cases.filter((c) => c.kind === 'text').length).toBeGreaterThanOrEqual(23);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const c of cases) {
      expect(c.text, c.id).toBeTruthy();
      for (const t of c.truth) {
        expect(byRef.has(t.ref), `${c.id} ${t.ref}`).toBe(true);
        for (const a of t.accept ?? []) expect(byRef.has(a), `${c.id} ${a}`).toBe(true);
        expect(t.grams).toBeGreaterThan(0);
        expect(truthKcal(t, byRef)).toBeGreaterThan(0);
      }
    }
  });
});

describe('eval pipeline with an oracle model', () => {
  let t: TestDb;
  beforeAll(async () => {
    t = await createTestDb();
    await seedFoods(t.db, catalog);
  }, 120_000);
  afterAll(async () => t?.close());

  it('scores recall 1 and near-zero kcal error when the model reads the truth back', async () => {
    const refs = new Map((await t.db.select({ id: foods.id, ref: foods.sourceRef }).from(foods)).map((r) => [r.id, r.ref]));
    const service = new MealPhotoService(t.db, null, null as never, new FoodService(t.db), new FoodMatcher(t.db));
    const scores = [];
    for (const c of cases.slice(0, 6)) {
      // The oracle names each food exactly as the database does and states the weighed grams.
      const recognition: MealRecognition = {
        notFood: false,
        photo: { issues: [], plateCm: null },
        items: c.truth.map((tr) => ({
          names: [byRef.get(tr.ref)!.name],
          localName: null,
          kind: 'other',
          preparation: null,
          fat: 'unknown',
          vessel: 'none',
          fill: null,
          sizeVsPlate: null,
          heightCm: null,
          count: null,
          pieceSize: null,
          diameterCm: null,
          volumeMl: null,
          grams: { low: tr.grams, likely: tr.grams, high: tr.grams },
          confidence: 'high',
        })),
      };
      const stored = await service.build(recognition, { userId: null, meal: c.meal ?? null, input: 'text' });
      const est: PreciseFoodEstimate = await service.compose(`eval-${c.id}`, stored);
      scores.push(scoreCase(c, est, (id) => refs.get(id) ?? null, byRef));
    }
    const s = summarize(scores);
    expect(s.itemRecall).toBe(1);
    expect(s.kcalMape).toBeLessThan(0.03);
    expect(s.rangeCoverage).toBe(1);
    expect(s.failures).toBe(0);
  }, 60_000);

  it('scores the live text replies of 2026-11-22 right: every item found, kcal within 2%, inside the range', async () => {
    const refs = new Map((await t.db.select({ id: foods.id, ref: foods.sourceRef }).from(foods)).map((r) => [r.id, r.ref]));
    const service = new MealPhotoService(t.db, null, null as never, new FoodService(t.db), new FoodMatcher(t.db));
    const scores = [];
    for (const [id, reply] of Object.entries(LIVE_TEXT_REPLIES)) {
      const c = cases.find((x) => x.id === id)!;
      const est = await service.compose(id, await service.build(structuredClone(reply), { userId: null, meal: c.meal ?? null, input: 'text' }));
      const s = scoreCase(c, est, (fid) => refs.get(fid) ?? null, byRef);
      expect(s.missed, id).toEqual([]);
      expect(s.kcalError!, id).toBeLessThan(0.02);
      expect(s.inRange, id).toBe(true);
      scores.push(s);
    }
    const sum = summarize(scores);
    expect(sum.rangeWidth).toBeGreaterThan(0.1);
    expect(sum.rangeWidth).toBeLessThan(0.4);
    // Pav from a description that names no fat gets none ("soft bread roll" was given 7 g of oil).
    const pav = await service.compose('pav', await service.build(structuredClone(LIVE_TEXT_REPLIES['t21-pav-bhaji']!), { userId: null, meal: 'dinner', input: 'text' }));
    expect(pav.items[1]!.nutrients!.kcal).toBe(Math.round(2.79 * 160));
  }, 60_000);

  it('without a stated weight, a glass of milk is the model’s 250 g, not a glass 80% full (t17)', async () => {
    const service = new MealPhotoService(t.db, null, null as never, new FoodService(t.db), new FoodMatcher(t.db));
    const reply = structuredClone(LIVE_TEXT_REPLIES['t17-milk']!);
    reply.items[0]!.statedGrams = null;
    const est = await service.compose('milk', await service.build(reply, { userId: null, meal: 'snack', input: 'text' }));
    expect(est.items[0]!.estGrams).toBe(250);
    expect(est.items[0]!.nutrients!.kcal).toBe(150);
  }, 60_000);

  it('gets the pav bhaji plate right on the full database (regression)', async () => {
    const service = new MealPhotoService(t.db, null, null as never, new FoodService(t.db), new FoodMatcher(t.db));
    const est = await service.compose('pav-bhaji', await service.build(structuredClone(PAV_BHAJI), { userId: null, meal: 'dinner', input: 'photo' }));
    const [bhaji, pav, onion, lemon] = est.items;
    // Bread is bread: "Pav" is a soft roll, not the pav bhaji dish.
    expect(bhaji!.match?.name).toBe('Pav bhaji');
    expect(pav!.match?.name).toBe('Roll, white, soft');
    expect(pav!.household).toMatchObject({ quantity: 4, unit: 'roll' });
    expect(pav!.estGrams).toBe(172); // 4 × 43 g medium soft roll
    expect(pav!.nutrients!.kcal).toBeGreaterThan(430);
    expect(pav!.nutrients!.kcal).toBeLessThan(530); // 480 kcal of roll plus a little butter
    // A lemon is the fresh fruit, not a pickle; counted in wedges.
    expect(lemon!.match?.name).toMatch(/^Lemons?, raw/);
    expect(lemon!.household).toMatchObject({ quantity: 2, unit: 'wedge' });
    // A small heap 7 cm across, 1.5 cm high: about 19 g of onion.
    expect(onion!.match?.name).toBe('Onions, raw');
    expect(onion!.estGrams).toBeGreaterThanOrEqual(15);
    expect(onion!.estGrams).toBeLessThanOrEqual(25);
    // Clean words for people; database names only on the match.
    expect(est.summary).toBe('Dinner: pav bhaji, 4 pav, onion and 2 lemon wedges');
    expect(onion!.name).toBe('Onion');
    for (const q of est.questions) expect(q.text).not.toMatch(/, raw|pavs/);
    expect(Math.abs(est.totals!.kcal - est.items.reduce((sum, i) => sum + i.nutrients!.kcal, 0))).toBeLessThanOrEqual(2);
  }, 60_000);
});
