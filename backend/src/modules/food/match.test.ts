import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { foods } from '../../db/schema';
import { seedTestFoods } from '../../test-utils/foods';
import { createTestDb, type TestDb } from '../../test-utils/pglite';
import { coreTerm, FoodMatcher, isCondimentFood, pickBest, rankScore, sameFood, scoreCandidate, type MatchCandidate, type MatchContext } from './match';

/**
 * Matching what the AI saw to the food database: names, local names in
 * Indian languages and synonyms (pg_trgm), food-group sanity, and dishes
 * as eaten over raw ingredients.
 */

let t: TestDb;
let matcher: FoodMatcher;
const nameOf = async (id: string | null) => (id ? (await t.db.select({ name: foods.name }).from(foods).where(eq(foods.id, id)))[0]?.name : null);

beforeAll(async () => {
  t = await createTestDb();
  await seedTestFoods(t.db);
  matcher = new FoodMatcher(t.db);
}, 60_000);
afterAll(async () => t?.close());

describe('FoodMatcher', () => {
  it('finds Indian dishes by their local names', async () => {
    expect(await nameOf((await matcher.match(['Flatbread'], 'Phulka', 'bread')).foodId)).toBe('Chapati/Roti');
    expect(await nameOf((await matcher.match(['Lentil curry'], 'Paruppu', 'curry')).foodId)).toBe('Dal tadka (toor dal)');
    expect(await nameOf((await matcher.match(['Sambar'], null, 'curry')).foodId)).toBe('Sambar');
    expect(await nameOf((await matcher.match(['Medu vada'], 'Uzhunnu vada', 'snack')).foodId)).toBe('Vada');
  });

  it('keeps the food group sensible: rice is not rice pudding', async () => {
    const m = await matcher.match(['White rice', 'Steamed rice'], 'Chawal', 'rice');
    expect(await nameOf(m.foodId)).toMatch(/^(Boiled rice|Rice, white)/);
    expect(m.score).toBeGreaterThan(0.8);
    const kheer = await matcher.match(['Rice pudding'], 'Kheer', 'sweet');
    expect(await nameOf(kheer.foodId)).toMatch(/kheer/i);
  });

  it('prefers the cooked dish over a raw ingredient', async () => {
    const m = await matcher.match(['Bhindi fry', 'Okra stir fry'], 'Bhindi', 'dry_dish');
    expect(await nameOf(m.foodId)).toMatch(/Bhindi sabzi|Okra\/Lady's fingers fry/);
    const raw = await matcher.match(['Okra'], null, 'vegetable');
    expect(await nameOf(raw.foodId)).toMatch(/^Okra/);
  });

  it('leaves unknown foods unmatched', async () => {
    const m = await matcher.match(['Quantum soufflé of the gods'], null, 'other');
    expect(m.foodId).toBeNull();
  });
});

describe('precision regressions (pav bhaji photo)', () => {
  it('matches "Pav" to a bread roll, never to the pav bhaji dish', async () => {
    const m = await matcher.match(['Pav', 'Dinner roll', 'Bread roll'], null, 'bread');
    expect(await nameOf(m.foodId)).toBe('Roll, white, soft');
    const local = await matcher.match(['Bread roll'], 'Pav', 'bread');
    expect(await nameOf(local.foodId)).toMatch(/^Rolls?, /);
    // The dish itself still matches the dish.
    expect(await nameOf((await matcher.match(['Pav bhaji', 'Bhaji'], null, 'curry')).foodId)).toBe('Pav bhaji');
  });

  it('matches a lemon to the fresh fruit unless the item says pickle', async () => {
    const lemon = await matcher.match(['Lemon', 'Lemon juice'], null, 'other');
    expect(await nameOf(lemon.foodId)).toMatch(/^Lemons?, raw/);
    const wedge = await matcher.match(['Lemon wedge'], 'Nimbu', 'fruit');
    expect(await nameOf(wedge.foodId)).toMatch(/^Lemons?, raw/);
    const pickle = await matcher.match(['Lemon pickle', 'Nimbu achaar'], null, 'condiment');
    expect(await nameOf(pickle.foodId)).toMatch(/pickle/i);
  });

  it('finds raw onion for chopped onion', async () => {
    const m = await matcher.match(['Onion, raw', 'Chopped onion'], 'Kanda', 'vegetable');
    expect(await nameOf(m.foodId)).toBe('Onions, raw');
  });
});

describe('scoring', () => {
  const ctx = (kind: MatchContext['kind'] = 'curry', itemText = 'dal') => ({ kind, hasLocalName: false, itemText });
  const c = (over: Partial<MatchCandidate>): MatchCandidate => ({ foodId: 'a', name: 'Dal tadka', category: 'dish', dataSource: 'indb', term: 'dal', candidateIndex: 0, full: 0.8, partial: 0.8, exact: false, ...over });

  it('weighs the candidate’s rank and food group, and counts containment for less', () => {
    expect(scoreCandidate(c({ exact: true }), ctx())).toBe(1);
    expect(scoreCandidate(c({ candidateIndex: 2 }), ctx())).toBeLessThan(scoreCandidate(c({}), ctx()));
    expect(scoreCandidate(c({ category: 'drink' }), ctx())).toBeCloseTo(0.8 * 0.6, 5);
    expect(scoreCandidate(c({ name: 'Lentils, raw', category: 'legume', term: 'lentil curry' }), ctx())).toBeLessThan(0.65);
    // "pav" inside "Pav bhaji": containment only, and the wrong food group for bread.
    expect(scoreCandidate(c({ name: 'Pav bhaji', term: 'pav', full: 0.4, partial: 1 }), ctx('bread', 'pav'))).toBeLessThan(0.45);
  });

  it('treats a database name headed by the word as exact ("Lemons, raw" for lemon)', () => {
    expect(scoreCandidate(c({ name: 'Lemons, raw, without peel', category: 'fruit', term: 'lemon', full: 0.3, partial: 0.8 }), ctx('other', 'lemon'))).toBeGreaterThan(0.9);
  });

  it('needs the item to say pickle before matching a condiment', () => {
    const pickle = c({ name: 'Sweet lemon pickle (Neembu ka meetha achaar)', category: 'condiment', term: 'lemon', full: 0.35, partial: 1 });
    expect(scoreCandidate(pickle, ctx('other', 'Lemon Lemon juice'))).toBeLessThan(0.3);
    expect(scoreCandidate({ ...pickle, term: 'lemon pickle', full: 0.6 }, ctx('other', 'Lemon pickle'))).toBeGreaterThan(0.6);
    expect(isCondimentFood({ name: 'Lemon squash (Nimbu ka squash)', category: 'sweet' })).toBe(true);
    expect(isCondimentFood({ name: 'Rice kheer', category: 'sweet' })).toBe(false);
  });

  it('prefers a dish to a raw ingredient only for cooked kinds and never over an exact match', () => {
    const raw = c({ name: 'Okra, raw', category: 'vegetable', term: 'okra fry', full: 0.5, partial: 0.9 });
    expect(scoreCandidate(raw, ctx('dry_dish', 'okra fry'))).toBeLessThan(scoreCandidate(raw, ctx('vegetable', 'okra')));
    expect(scoreCandidate({ ...raw, exact: true }, ctx('dry_dish', 'okra'))).toBe(1);
  });

  it('picks the best food above the threshold and lists alternatives', () => {
    const r = pickBest([c({ foodId: 'a', full: 0.9 }), c({ foodId: 'b', full: 0.5, partial: 0.5 }), c({ foodId: 'a', full: 0.4, candidateIndex: 1 })], ctx());
    expect(r.foodId).toBe('a');
    expect(r.alternatives).toEqual(['b']);
    expect(pickBest([c({ full: 0.3, partial: 0.3 })], ctx()).foodId).toBeNull();
  });
});

/**
 * Regressions from the first live food eval (2026-11-22): t10 rajma, t12
 * cheese pizza, t16 oatmeal, t20 chicken breast and t22 tilapia were missed;
 * in the next run t02 rice found a Chinese-restaurant record and t13 a fast
 * food one. Real records, same names the model used.
 */
describe('precision regressions (live eval)', () => {
  let db: TestDb;
  let m: FoodMatcher;
  const name = async (id: string | null) => (id ? (await db.db.select({ name: foods.name }).from(foods).where(eq(foods.id, id)))[0]?.name : null);
  beforeAll(async () => {
    db = await createTestDb();
    await seedTestFoods(db.db, [
      'indb:ASC165', 'fdc:173740', // rajma curry, boiled kidney beans (both called "rajma")
      'indb:ASC376', 'fdc:2708616', 'fdc:2708618', // cheese pizzas
      'fdc:2708380', 'fdc:2708381', 'indb:ASC050', // oatmeal
      'fdc:171477', 'fdc:174608', 'fdc:172963', 'fdc:2727569', 'fdc:331960', // chicken breast and deli records
      'fdc:175177', 'fdc:175176', 'fdc:2684442', 'fdc:2706089', // tilapia, breaded chicken fillet
      'indb:ASC113', 'fdc:168878', 'fdc:169712', // rice, and a Chinese-restaurant rice
      'fdc:2706920', 'fdc:170693', // hamburger, fast-food hamburger
      'fdc:170440', 'fdc:2709383', 'fdc:2709554', // boiled, baked, stewed potatoes
    ]);
    m = new FoodMatcher(db.db);
  }, 60_000);
  afterAll(async () => db?.close());

  it('t10: "Rajma" in a katori is the rajma curry, not boiled kidney beans (a tie broken by the curry kind)', async () => {
    expect(await name((await m.match(['Rajma', 'Kidney bean curry'], 'Rajma', 'curry')).foodId)).toBe('Kidney bean curry (Rajmah curry)');
    expect(await name((await m.match(['Rajma curry', 'Rajma'], null, 'curry')).foodId)).toBe('Kidney bean curry (Rajmah curry)');
  });

  it('t12: a restaurant cheese pizza, medium crust, is that USDA record (even when the model calls it bread)', async () => {
    const r = await m.match(['Cheese pizza', 'Pizza, cheese'], null, 'other', 'restaurant, medium crust');
    expect(await name(r.foodId)).toBe('Pizza, cheese, from restaurant or fast food, medium crust');
    const bread = await m.match(['Cheese pizza slice', 'Pizza'], null, 'bread', 'restaurant, medium crust');
    expect(await name(bread.foodId)).toMatch(/pizza/i);
  });

  it('t16: oatmeal cooked in water is the water record', async () => {
    expect(await name((await m.match(['Oatmeal', 'Oat porridge'], null, 'cereal', 'cooked in water')).foodId)).toBe('Oatmeal, regular or quick, made with water, no added fat');
  });

  it('t20: grilled chicken breast is the roasted breast, not deli chicken or raw chicken', async () => {
    const r = await m.match(['Grilled chicken breast', 'Chicken breast', 'Skinless chicken breast'], null, 'protein', 'grilled without skin');
    expect(await name(r.foodId)).toBe('Chicken, broilers or fryers, breast, meat only, cooked, roasted');
  });

  it('t22: grilled tilapia is cooked tilapia (dry heat), not raw fish or a chicken fillet', async () => {
    expect(await name((await m.match(['Grilled tilapia', 'Tilapia fillet', 'Fish fillet'], null, 'protein', 'grilled')).foodId)).toBe('Fish, tilapia, cooked, dry heat');
  });

  it('t02/t13: a record for a particular setting (Chinese restaurant, fast food) only when the item says so', async () => {
    const rice = await name((await m.match(['Steamed white rice', 'White rice', 'Steamed rice'], null, 'rice', 'steamed')).foodId);
    expect(rice).not.toMatch(/Chinese/);
    expect(rice).toMatch(/^(Boiled rice|Rice, white)/);
    expect(await name((await m.match(['Plain hamburger', 'Hamburger'], null, 'other', 'plain hamburger')).foodId)).toBe('Hamburger');
    expect(await name((await m.match(['Hamburger'], null, 'other', 'from a fast food restaurant')).foodId)).toMatch(/hamburger/i);
  });

  it('boiled potatoes are the boiled record, not baked or stewed', async () => {
    expect(await name((await m.match(['Boiled potatoes', 'Potatoes'], null, 'vegetable', 'boiled')).foodId)).toBe('Potatoes, boiled, cooked without skin, flesh');
  });
});

describe('same food in any order', () => {
  it('reads USDA names, which put the food first ("Pizza, cheese") and a group word before some ("Fish, tilapia")', () => {
    expect(sameFood('cheese pizza', 'Pizza, cheese, from restaurant or fast food, medium crust')).toBe(true);
    expect(sameFood('grilled tilapia', 'Fish, tilapia, cooked, dry heat')).toBe(true);
    expect(sameFood('grilled chicken breast', 'Chicken, broilers or fryers, breast, meat only, cooked, roasted')).toBe(true);
    expect(sameFood('boiled potatoes', 'Potatoes, boiled, cooked without skin, flesh')).toBe(true);
    expect(sameFood('kidney beans', 'Beans, kidney, all types, mature seeds, cooked, boiled')).toBe(true);
    // Not the same food.
    expect(sameFood('pav', 'Pav bhaji')).toBe(false);
    expect(sameFood('rice', 'Rice, white, long-grain, cooked')).toBe(false);
    expect(sameFood('chicken breast', 'Chicken, broilers or fryers, thigh, meat only, cooked, roasted')).toBe(false);
    expect(sameFood('grilled fish', 'Fish, tilapia, cooked, dry heat')).toBe(false);
    expect(coreTerm('steamed white rice')).toBe('white rice');
    expect(coreTerm('hard-boiled eggs')).toBe('eggs');
  });

  it('ranks on the unclamped score, so two exact matches still break their tie', () => {
    const ctx: MatchContext = { kind: 'curry', hasLocalName: true, itemText: 'Rajma' };
    const beans: MatchCandidate = { foodId: 'beans', name: 'Beans, kidney, all types, mature seeds, cooked, boiled', category: 'legume', dataSource: 'usda_sr', term: 'rajma', candidateIndex: 0, full: 1, partial: 1, exact: true };
    const curry: MatchCandidate = { ...beans, foodId: 'curry', name: 'Kidney bean curry (Rajmah curry)', category: 'dish', dataSource: 'indb' };
    expect(scoreCandidate(beans, ctx)).toBe(1);
    expect(scoreCandidate(curry, ctx)).toBe(1);
    expect(rankScore(curry, ctx)).toBeGreaterThan(rankScore(beans, ctx));
    // Whatever order the candidates come in.
    expect(pickBest([beans, curry], ctx).foodId).toBe('curry');
    expect(pickBest([curry, beans], ctx).foodId).toBe('curry');
  });

  it('wants the cooking method to agree: cooked over raw, the same method over another', () => {
    const ctx: MatchContext = { kind: 'protein', hasLocalName: false, itemText: 'Grilled tilapia grilled' };
    const base: MatchCandidate = { foodId: 'x', name: '', category: 'fish', dataSource: 'usda_sr', term: 'grilled tilapia', candidateIndex: 0, full: 0.4, partial: 0.6, exact: false };
    expect(rankScore({ ...base, name: 'Fish, tilapia, cooked, dry heat' }, ctx)).toBeGreaterThan(rankScore({ ...base, name: 'Fish, tilapia, raw' }, ctx));
    const boiled: MatchContext = { kind: 'vegetable', hasLocalName: false, itemText: 'Boiled potatoes boiled' };
    const pot: MatchCandidate = { ...base, category: 'vegetable', term: 'boiled potatoes' };
    expect(rankScore({ ...pot, name: 'Potatoes, boiled, cooked without skin, flesh' }, boiled)).toBeGreaterThan(rankScore({ ...pot, name: 'Potato, baked' }, boiled));
  });
});
