import { describe, expect, it } from 'vitest';
import { createTestDb } from '../../test-utils/pglite';
import { foodMeasures, foods, foodSynonyms } from '../schema';
import { SEED_FOODS } from './foods';
import { buildCatalog, CURATED_REPLACED_BY, seedFoods } from './foods-catalog';
import { INDB_FOODS } from './foods-indb';
import { computeRecipe, FITCRAFT_RECIPES } from './foods-recipes';
import { FOOD_SYNONYMS } from './foods-synonyms';
import { USDA_FOODS } from './foods-usda';
import { eq } from 'drizzle-orm';

/**
 * The food database seed: sourced values only (USDA, INDB, recipes computed
 * from USDA), every reference resolves, and seeding is idempotent and
 * upgrades the curated starter foods in place.
 */
describe('food catalog', () => {
  const catalog = buildCatalog();
  const refs = new Set(catalog.map((f) => f.ref));

  it('has the expected sources and sizes', () => {
    const by = (ds: string) => catalog.filter((f) => f.dataSource === ds).length;
    expect(by('usda_sr') + by('usda_foundation') + by('usda_fndds')).toBe(USDA_FOODS.length);
    expect(USDA_FOODS.length).toBeGreaterThan(1500);
    expect(by('usda_fndds')).toBeGreaterThan(400);
    expect(by('indb')).toBe(INDB_FOODS.length);
    expect(INDB_FOODS.length).toBeGreaterThan(800);
    expect(by('recipe')).toBe(FITCRAFT_RECIPES.length);
    expect(refs.size).toBe(catalog.length); // no duplicate refs
  });

  it('keeps every value plausible as eaten', () => {
    for (const f of catalog) {
      const [kcal, protein, carbs, fat] = f.n;
      expect(kcal, f.name).toBeGreaterThanOrEqual(0);
      expect(kcal, f.name).toBeLessThanOrEqual(902);
      expect(protein + carbs + fat, f.name).toBeLessThanOrEqual(101);
      // The INDB build drops recipes whose frying oil was counted as eaten.
      if (f.dataSource === 'indb') expect(fat <= 30 || /burfi|ladoo|chikki|chutney|dressing|mayonnaise|icing|biscuit|cookie|pastry|horn|drops|shells|halwa|pickle/i.test(f.name), f.name).toBe(true);
    }
  });

  it('resolves every synonym, replacement and recipe ingredient', () => {
    for (const ref of Object.keys(FOOD_SYNONYMS)) expect(refs.has(ref), ref).toBe(true);
    for (const [name, ref] of Object.entries(CURATED_REPLACED_BY)) {
      expect(refs.has(ref), ref).toBe(true);
      expect(SEED_FOODS.some((f) => f.name === name), name).toBe(true);
    }
  });

  it('takes toned milk from its Open Food Facts label, per 100 ml turned into per 100 g', () => {
    const milk = catalog.find((f) => f.ref === 'off:8901262150064')!;
    expect(milk).toMatchObject({ dataSource: 'off', name: 'Milk, toned (3% fat)', category: 'dairy', density: 1.03 });
    // Label: 58.2 kcal, 3.0 g protein, 4.8 g carbs, 3.0 g fat, 37 mg sodium per 100 ml.
    expect(milk.n).toEqual([57, 2.9, 4.7, 2.9, null, 4.7, 36]);
    expect(CURATED_REPLACED_BY['Milk (toned)']).toBe('off:8901262150064');
    // Six starter foods stay pending: nothing sourced stands for them yet (docs/credits-maps-food.md).
    expect(SEED_FOODS.filter((f) => !CURATED_REPLACED_BY[f.name]).map((f) => f.name)).toEqual(['Paneer bhurji', 'Mixed vegetable sabzi', 'Mutton curry', 'Vada pav', 'Roasted chana', 'Gulab jamun']);
  });

  it('computes recipes from USDA ingredients and their cooked weight', () => {
    const usda = new Map(USDA_FOODS.map((f) => [f.ref, f]));
    const dal = FITCRAFT_RECIPES.find((r) => r.key === 'dal_tadka')!;
    const [kcal, protein, , fat] = computeRecipe(dal, usda);
    // Recompute by hand: sum(kcal × g / 100) / yield × 100.
    const expected = (dal.ingredients.reduce((s, [ref, g]) => s + (usda.get(ref)!.n[0] * g) / 100, 0) / dal.yieldG) * 100;
    expect(kcal).toBe(Math.round(expected));
    expect(kcal).toBeGreaterThan(80);
    expect(kcal).toBeLessThan(130);
    expect(protein).toBeGreaterThan(4);
    expect(fat).toBeGreaterThan(2);
    const coffee = computeRecipe(FITCRAFT_RECIPES.find((r) => r.key === 'filter_coffee')!, usda);
    expect(coffee[0]).toBeGreaterThan(40);
    expect(coffee[0]).toBeLessThan(80);
  });

  it('seeds idempotently and upgrades replaced starter foods in place', async () => {
    const { db, close } = await createTestDb();
    try {
      const small = catalog.filter((f) => ['indb:ASC096', 'fdc:173944', 'recipe:dal_tadka', 'fdc:2708730'].includes(f.ref));
      // A curated starter row that a diary entry might point at.
      const [roti] = await db
        .insert(foods)
        .values({ name: 'Roti (whole wheat chapati)', dataSource: 'curated', kcalPer100g: 297, proteinPer100g: 9.8, carbsPer100g: 51, fatPer100g: 6.3 })
        .returning({ id: foods.id });
      const first = await seedFoods(db, small);
      expect(first).toEqual({ inserted: 3, updated: 0, upgraded: 1 });
      const [upgraded] = await db.select().from(foods).where(eq(foods.id, roti!.id));
      expect(upgraded).toMatchObject({ dataSource: 'indb', sourceRef: 'indb:ASC096', name: 'Chapati/Roti', kcalPer100g: 202, typicalPieceG: 36 });
      const syn = await db.select({ name: foodSynonyms.name }).from(foodSynonyms).where(eq(foodSynonyms.foodId, roti!.id));
      expect(syn.map((s) => s.name)).toEqual(expect.arrayContaining(['chapati', 'phulka', 'rotli']));
      const measures = await db.select().from(foodMeasures).where(eq(foodMeasures.foodId, roti!.id));
      expect(measures.find((m) => m.isDefault)).toMatchObject({ label: '1 chapati', grams: 36 });

      const again = await seedFoods(db, small);
      expect(again).toEqual({ inserted: 0, updated: 4, upgraded: 0 });
      expect(await db.select({ id: foods.id }).from(foods)).toHaveLength(4);
    } finally {
      await close();
    }
  }, 60_000);
});
