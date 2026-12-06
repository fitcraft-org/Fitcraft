import type { FoodEstimate, PreciseFoodEstimate, UsualMeal } from '@fitcraft/shared';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { aiUsage, userFoodPortions } from '../../db/schema';
import { caller, createTestApp, type Caller, type TestApp } from '../../test-utils/app';
import { seedTestFoods } from '../../test-utils/foods';
import type { MealItemSeen, MealRecognition } from './meal-prompt';
import type { AiProvider } from './provider';

/**
 * Precise meal photos end to end with a scripted AI: the model only
 * describes; grams, matches, questions, answers, leftovers and personal
 * portions are FitCraft's. No network.
 */

const item = (over: Partial<MealItemSeen>): MealItemSeen => ({
  names: ['Food'],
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
  grams: { low: 0, likely: 0, high: 0 },
  confidence: 'medium',
  ...over,
});

const THALI: MealRecognition = {
  notFood: false,
  photo: { issues: [], plateCm: null },
  items: [
    item({ names: ['Roti', 'Chapati'], localName: 'Phulka', kind: 'bread', count: { low: 2, likely: 2, high: 2 }, diameterCm: 18, grams: { low: 60, likely: 75, high: 90 }, confidence: 'high' }),
    item({ names: ['Dal tadka', 'Toor dal'], localName: 'Arhar dal', kind: 'curry', vessel: 'katori', fill: 1, grams: { low: 130, likely: 150, high: 170 } }),
    item({ names: ['White rice', 'Steamed rice'], localName: 'Chawal', kind: 'rice', vessel: 'plate', sizeVsPlate: 0.45, heightCm: 3, grams: { low: 150, likely: 200, high: 250 }, confidence: 'low' }),
    item({ names: ['Masala chai'], localName: 'Chai', kind: 'drink', vessel: 'cup', fill: 0.8, grams: { low: 140, likely: 160, high: 180 } }),
  ],
};
/** A dal the model can hardly see: the member's usual portion should win. */
const HAZY_DAL: MealRecognition = {
  notFood: false,
  photo: { issues: ['dark'], plateCm: null },
  items: [item({ names: ['Dal tadka'], localName: 'Dal', kind: 'curry', grams: { low: 60, likely: 120, high: 240 }, confidence: 'low' })],
};
const NOT_FOOD: MealRecognition = { notFood: true, photo: { issues: [], plateCm: null }, items: [] };

const scripts: Record<string, MealRecognition> = { thali: THALI, hazy: HAZY_DAL, shoe: NOT_FOOD };
const usage = { model: 'fake-vl', inputTokens: 10, outputTokens: 5 };
const provider: AiProvider = {
  id: 'fake',
  recognizeFood: vi.fn(async () => ({
    result: { notFood: false, items: [{ name: 'Chapati', localName: 'Roti', preparation: null, estQuantity: 2, estUnit: 'roti', estGrams: 80, confidence: 'high' as const }], clarifyingQuestions: [] },
    usage,
  })),
  recognizeMeal: vi.fn(async (input) => ({ result: structuredClone(scripts[input.note ?? 'thali'] ?? THALI), usage })),
  compareLeftovers: vi.fn(async () => ({ result: { notFood: false, left: [{ index: 1, fraction: 0.5 }] }, usage })),
  chat: async function* () {},
  complete: async () => ({ text: '', usage }),
};

// A 1024×768 JPEG header is enough for the photo checks; the fake AI never looks at pixels.
const jpeg = () => {
  const sof = Buffer.alloc(19);
  sof.set([0xff, 0xc0, 0x00, 0x11, 0x08]);
  sof.writeUInt16BE(768, 5);
  sof.writeUInt16BE(1024, 7);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.alloc(200, 7)]).toString('base64');
};
const photo = (note = 'thali', meal = 'lunch') => ({ images: [{ base64: jpeg(), mediaType: 'image/jpeg', angle: 'top' }], note, meal });

let t: TestApp;
let me: Caller;

beforeAll(async () => {
  t = await createTestApp({ provider });
  await seedTestFoods(t.db);
  me = await caller(t.app);
  await me.call('GET', '/me');
}, 90_000);
afterAll(async () => t?.close());

describe('POST /ai/food/photo', () => {
  let est: PreciseFoodEstimate;

  it('estimates a thali: matched foods, grams from the plate and katori, nutrients from the database', async () => {
    const res = await me.call<PreciseFoodEstimate>('POST', '/ai/food/photo', photo());
    expect(res.status, res.raw).toBe(200);
    est = res.body;
    // Stable order of the response.
    expect(Object.keys(est)).toEqual(['estimateId', 'summary', 'notFood', 'items', 'totals', 'questions', 'answers', 'photoCheck', 'confidence', 'method', 'sources', 'eatenFraction']);
    expect(est.summary).toBe('Lunch: 2 rotis, dal tadka, white rice and masala chai');
    const [roti, dal, rice, chai] = est.items;
    expect(roti).toMatchObject({ estGrams: 72, estQuantity: 2, estUnit: 'chapati', source: 'Indian Nutrient Databank (INDB)', sourceId: 'ASC096', household: { quantity: 2, unit: 'chapati', grams: 72 } });
    expect(roti!.match?.name).toBe('Chapati/Roti');
    // 36 g per INDB chapati at 202 kcal per 100 g.
    expect(roti!.nutrients).toMatchObject({ kcal: Math.round(2.02 * 72) });
    expect(dal).toMatchObject({ source: 'Standard recipe (FitCraft)', sourceId: 'recipe:dal_tadka', household: { quantity: 1, unit: 'katori' } });
    expect(dal!.portionBasis).toBe('a full katori, about 150 ml');
    expect(rice!.match?.name).toMatch(/rice/i);
    expect(rice!.match?.name).not.toMatch(/kheer/i);
    expect(chai!.match?.name).toBe('Hot tea (Garam Chai)');
    for (const i of est.items) {
      for (const k of ['fibreG', 'sugarG', 'sodiumMg']) expect(i.nutrients).toHaveProperty(k);
      expect(i.kcalRange!.low).toBeLessThanOrEqual(i.nutrients!.kcal);
      expect(i.kcalRange!.high).toBeGreaterThanOrEqual(i.nutrients!.kcal);
    }
    expect(Math.abs(est.totals!.kcal - est.items.reduce((s, i) => s + i.nutrients!.kcal, 0))).toBeLessThanOrEqual(2);
    expect(est.sources!.map((s) => s.name)).toEqual(expect.arrayContaining(['Indian Nutrient Databank (INDB)', 'Standard recipe (FitCraft)']));
    expect(est.sources!.every((s) => s.licence && s.url)).toBe(true);
    expect(est.questions.length).toBeLessThanOrEqual(3);
    expect(est.photoCheck).toEqual({ ok: true, issues: [], tip: null });
    expect(est.method).toMatch(/FitCraft worked out the grams and nutrients/);
  });

  it('refines with answers, without a new AI call, keeping the items in order', async () => {
    const calls = (provider.recognizeMeal as ReturnType<typeof vi.fn>).mock.calls.length;
    const fat = est.questions.find((q) => q.id.startsWith('fat_'))!;
    expect(fat).toBeDefined();
    const i = fat.itemIndex!;
    const lot = await me.call<PreciseFoodEstimate>('POST', `/ai/food/photo/${est.estimateId}/answers`, { answers: { [fat.id]: 'lot' } });
    expect(lot.status, lot.raw).toBe(200);
    expect(lot.body.items.map((x) => x.name)).toEqual(est.items.map((x) => x.name));
    // From the default to "a lot": (12 − default) g of soybean oil at 884 kcal per 100 g.
    const extraG = 12 - { none: 0, little: 3, normal: 7, lot: 12 }[fat.defaultOptionId as 'normal'];
    expect(lot.body.items[i]!.nutrients!.kcal - est.items[i]!.nutrients!.kcal).toBeCloseTo(extraG * 8.84, -1);
    expect(lot.body.answers).toEqual({ [fat.id]: 'lot' });

    const portion = est.questions.find((q) => q.id.startsWith('portion_'));
    if (portion) {
      const bigger = await me.call<PreciseFoodEstimate>('POST', `/ai/food/photo/${est.estimateId}/answers`, { answers: { [portion.id]: 'bigger' } });
      const j = portion.itemIndex!;
      expect(bigger.body.items[j]!.estGrams).toBe(Math.round(est.items[j]!.estGrams * 1.3));
      expect(bigger.body.answers).toEqual({ [fat.id]: 'lot', [portion.id]: 'bigger' });
    }
    expect((provider.recognizeMeal as ReturnType<typeof vi.fn>).mock.calls.length).toBe(calls);
    // Answers to questions that weren't asked are ignored.
    const odd = await me.call<PreciseFoodEstimate>('POST', `/ai/food/photo/${est.estimateId}/answers`, { answers: { nonsense: 'yes' } });
    expect(Object.keys(odd.body.answers)).not.toContain('nonsense');
  });

  it('scales to what was eaten from a leftovers photo', async () => {
    const before = await me.call<PreciseFoodEstimate>('POST', `/ai/food/photo/${est.estimateId}/answers`, { answers: {} });
    const res = await me.call<PreciseFoodEstimate>('POST', `/ai/food/photo/${est.estimateId}/leftovers`, { image: { base64: jpeg(), mediaType: 'image/jpeg' } });
    expect(res.status, res.raw).toBe(200);
    expect(res.body.items.map((x) => x.name)).toEqual(before.body.items.map((x) => x.name));
    // Half the dal was left; everything else eaten.
    expect(res.body.items[1]!.estGrams).toBe(Math.round(before.body.items[1]!.estGrams * 0.5));
    expect(res.body.items[0]!.estGrams).toBe(before.body.items[0]!.estGrams);
    expect(res.body.eatenFraction).toBeGreaterThan(0.6);
    expect(res.body.eatenFraction).toBeLessThan(1);
    expect(res.body.method).toMatch(/Scaled to what you ate/);
  });

  it('keeps estimates private', async () => {
    const other = await caller(t.app);
    expect((await other.call('POST', `/ai/food/photo/${est.estimateId}/answers`, { answers: {} })).status).toBe(404);
    expect((await other.call('POST', `/ai/food/photo/${randomUUID()}/leftovers`, { image: { base64: jpeg(), mediaType: 'image/jpeg' } })).status).toBe(404);
  });

  it('says when there is no food, and flags poor photos', async () => {
    const res = await me.call<PreciseFoodEstimate>('POST', '/ai/food/photo', photo('shoe'));
    expect(res.body).toMatchObject({ notFood: true, items: [], totals: null, questions: [], summary: 'No food found in this photo', confidence: 'low' });
    expect(res.body.photoCheck.issues).toContain('not_food');
    const hazy = await me.call<PreciseFoodEstimate>('POST', '/ai/food/photo', photo('hazy'));
    expect(hazy.body.photoCheck).toMatchObject({ ok: false, issues: ['dark'] });
    expect(hazy.body.confidence).toBe('low');
  });

  it('validates the photo input', async () => {
    expect((await me.call('POST', '/ai/food/photo', { images: [] })).status).toBe(400);
    expect((await me.call('POST', '/ai/food/photo', { images: [{ base64: 'short' }] })).status).toBe(400);
  });
});

describe('personal portions', () => {
  it('learns from saved AI items only, then uses the usual portion when the photo is ambiguous', async () => {
    const member = await caller(t.app);
    await member.call('GET', '/me');
    const save = async (grams: number, o: { source?: string; withEstimate?: boolean } = {}) => {
      const est = (await member.call<PreciseFoodEstimate>('POST', '/ai/food/photo', photo('hazy', 'dinner'))).body;
      const dal = est.items[0]!;
      const res = await member.call('POST', '/food-entries', {
        idempotencyKey: `meal-${randomUUID()}`,
        localDate: '2026-11-20',
        meal: 'dinner',
        foodId: dal.match!.id,
        quantity: grams,
        unit: 'g',
        grams,
        nutrients: { kcal: 0, proteinG: null, carbsG: null, fatG: null },
        source: o.source ?? 'photo_ai',
        isEstimate: true,
        ...(o.withEstimate === false ? {} : { aiEstimateId: est.estimateId }),
      });
      expect(res.status, res.raw).toBe(201);
      return est;
    };
    const first = await save(200);
    expect(first.items[0]!.personalDefault).toBe(false);
    // Added by search: never trains portions.
    await save(500, { source: 'search', withEstimate: false });
    await save(200);
    const [learned] = await t.db.select().from(userFoodPortions).where(eq(userFoodPortions.userId, member.id));
    expect(learned).toMatchObject({ grams: 200, times: 2 });

    const next = (await member.call<PreciseFoodEstimate>('POST', '/ai/food/photo', photo('hazy', 'dinner'))).body;
    expect(next.items[0]).toMatchObject({ personalDefault: true, estGrams: 200, gramsRange: { low: 160, high: 240 }, portionBasis: 'your usual portion, about 200 g' });
    expect(next.method).toMatch(/Used your usual portion for dal tadka/);
  });
});

describe('GET /food/usual-meals', () => {
  it('offers a meal logged on three days in the last 30', async () => {
    const member = await caller(t.app);
    await member.call('GET', '/me');
    const est = (await member.call<PreciseFoodEstimate>('POST', '/ai/food/photo', photo())).body;
    const [roti, dal] = est.items;
    const today = new Date();
    for (let d = 1; d <= 3; d++) {
      const localDate = new Date(today.getTime() - d * 86_400_000).toISOString().slice(0, 10);
      for (const [food, grams] of [
        [roti!.match!, 72 + d],
        [dal!.match!, 150],
      ] as const) {
        await member.call('POST', '/food-entries', {
          idempotencyKey: `usual-${randomUUID()}`,
          localDate,
          meal: 'lunch',
          foodId: food.id,
          quantity: 1,
          unit: 'serving',
          grams,
          nutrients: { kcal: 0, proteinG: null, carbsG: null, fatG: null },
          source: 'search',
          isEstimate: false,
        });
      }
    }
    const res = await member.call<UsualMeal[]>('GET', '/food/usual-meals');
    expect(res.status, res.raw).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ meal: 'lunch', times: 3, title: 'Chapati/Roti and Dal tadka (toor dal)' });
    expect(res.body[0]!.items.find((i) => i.food.name === 'Chapati/Roti')!.grams).toBe(74);
    expect(res.body[0]!.kcal).toBeGreaterThan(100);
    expect((await (await caller(t.app)).call('GET', '/food/usual-meals')).body).toEqual([]);
  });
});

describe('availability and limits', () => {
  it('answers 503 when AI is off, 501 when the adapter has no meal photos, 429 over the daily limit', async () => {
    const off = await createTestApp({ provider: null });
    try {
      const m = await caller(off.app);
      const res = await m.call('POST', '/ai/food/photo', photo());
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('ai_unavailable');
    } finally {
      await off.close();
    }
    const old = await createTestApp({ provider: { ...provider, recognizeMeal: undefined, compareLeftovers: undefined } });
    try {
      const m = await caller(old.app);
      const res = await m.call('POST', '/ai/food/photo', photo());
      expect(res.status).toBe(501);
      // The old endpoint still works.
      const legacy = await m.call<FoodEstimate>('POST', '/ai/food/estimate', { text: 'two rotis' });
      expect(legacy.status, legacy.raw).toBe(200);
      expect(legacy.body.items[0]!.name).toBe('Chapati');
    } finally {
      await old.close();
    }

    const busy = await caller(t.app);
    await busy.call('GET', '/me');
    const today = new Date().toISOString().slice(0, 10);
    for (const localDate of [today, new Date(Date.now() + 86_400_000).toISOString().slice(0, 10), new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)]) {
      await t.db.insert(aiUsage).values({ userId: busy.id, localDate, feature: 'food_photo', requests: 10 }).onConflictDoNothing();
    }
    const res = await busy.call('POST', '/ai/food/photo', photo());
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('ai_quota');
    await t.db.delete(aiUsage).where(and(eq(aiUsage.userId, busy.id)));
  }, 120_000);
});
