import { eq, inArray } from 'drizzle-orm';
import type { Database } from '../client';
import { foodMeasures, foods, foodSynonyms } from '../schema';
import { SEED_FOODS } from './foods';
import { INDB_FOODS } from './foods-indb';
import { OFF_FOODS, offPer100g } from './foods-off';
import { computeRecipe, FITCRAFT_RECIPES } from './foods-recipes';
import { FOOD_SYNONYMS } from './foods-synonyms';
import type { CatalogFood, FoodCategory, UsdaFoodSeed } from './foods-types';
import { USDA_FOODS } from './foods-usda';

/**
 * The FitCraft food database: USDA FoodData Central (SR Legacy, Foundation,
 * FNDDS), the Indian Nutrient Databank (INDB), a few FitCraft standard
 * recipes computed from USDA ingredients and a few Open Food Facts products
 * that stand for a standardised food (toned milk). Built once from the seed lists and
 * written idempotently by `seedFoods` (keyed by `foods.source_ref`).
 */

const NON_VEG = /\b(chicken|beef|pork|lamb|mutton|goat|veal|fish|salmon|tuna|cod|tilapia|sardine|mackerel|anchov|shrimp|prawn|crab|lobster|clam|oyster|mussel|scallop|squid|octopus|bacon|ham|sausage|salami|pepperoni|turkey|duck|meat|keema|kheema|gosht|murgh|seafood|lard|tallow|suet|gelatin|frankfurter|hot dog|bologna|jerky|liver|venison|bison|rabbit|egg|eggs|omelette|omelet|anda|nargisi|scotch)\b/i;

function vegFor(name: string, cat: FoodCategory): boolean | null {
  if (cat === 'meat' || cat === 'fish' || cat === 'egg') return false;
  if (NON_VEG.test(name)) return false;
  if (cat === 'other') return null;
  return true;
}

const DATA_SOURCE: Record<UsdaFoodSeed['ds'], string> = { sr: 'usda_sr', foundation: 'usda_foundation', fndds: 'usda_fndds' };

/** Curated starter foods (the first food list) that a sourced food now replaces, by name → ref. */
export const CURATED_REPLACED_BY: Record<string, string> = {
  'Roti (whole wheat chapati)': 'indb:ASC096',
  'Paratha (plain)': 'indb:ASC097',
  'Aloo paratha': 'indb:ASC098',
  Naan: 'indb:ASC142',
  Puri: 'fdc:2707714',
  'White rice (cooked)': 'indb:ASC113',
  'Brown rice (cooked)': 'fdc:169704',
  'Jeera rice': 'indb:BFP134',
  'Vegetable biryani': 'indb:ASC123',
  'Chicken biryani': 'fdc:2706538',
  Poha: 'indb:BFP045',
  'Upma (rava)': 'indb:BFP039',
  'Khichdi (moong dal)': 'indb:BFP144',
  'Oats porridge (with milk)': 'indb:ASC050',
  Idli: 'indb:ASC144',
  'Plain dosa': 'fdc:2708347',
  'Masala dosa': 'indb:ASC146',
  'Medu vada': 'fdc:2709130',
  Uttapam: 'indb:BFP152',
  Sambar: 'indb:ASC167',
  Rasam: 'indb:BFP176',
  'Coconut chutney': 'indb:ASC386',
  'Curd rice': 'indb:ASC126',
  'Dal tadka (toor dal)': 'recipe:dal_tadka',
  'Moong dal (cooked)': 'indb:ASC151',
  'Dal makhani': 'indb:OSR139',
  'Rajma curry': 'indb:ASC165',
  'Chole (chickpea curry)': 'indb:ASC162',
  'Palak paneer': 'indb:ASC215',
  'Paneer butter masala': 'indb:ASC222',
  'Aloo gobi': 'indb:ASC171',
  'Bhindi masala': 'indb:BFP269',
  'Baingan bharta': 'indb:ASC177',
  'Chicken curry': 'indb:ASC240',
  'Butter chicken': 'indb:ASC242',
  'Fish curry': 'indb:ASC246',
  'Egg curry': 'indb:BFP240',
  'Boiled egg': 'fdc:173424',
  'Omelette (2 eggs, little oil)': 'fdc:172185',
  'Chicken breast (grilled)': 'fdc:171477',
  'Paneer (raw)': 'fdc:2705740',
  'Curd / dahi (whole milk)': 'fdc:2259793',
  'Buttermilk (chaas)': 'indb:ASC022',
  'Sprouts salad (moong)': 'indb:ASC259',
  Samosa: 'fdc:2708730',
  'Pav bhaji': 'indb:OSR112',
  Dhokla: 'indb:ASC474',
  'Masala chai (with milk & sugar)': 'indb:ASC001',
  'Milk (toned)': 'off:8901262150064',
  'Filter coffee (with milk & sugar)': 'recipe:filter_coffee',
  Banana: 'fdc:173944',
  Apple: 'fdc:171688',
  Mango: 'fdc:169910',
  Papaya: 'fdc:169926',
  'Cucumber salad': 'fdc:2346406',
  Almonds: 'fdc:170567',
  'Peanuts (roasted)': 'fdc:173806',
  Ghee: 'fdc:173412',
};

function synonymsFor(ref: string, own: string[]): { name: string; lang: string | null }[] {
  const out = new Map<string, string | null>();
  for (const n of own) out.set(n.toLowerCase().trim(), null);
  for (const [lang, names] of Object.entries(FOOD_SYNONYMS[ref] ?? {})) {
    for (const n of names ?? []) {
      const key = n.toLowerCase().trim();
      if (key && (!out.has(key) || out.get(key) == null)) out.set(key, lang === 'variant' ? null : lang);
    }
  }
  return [...out].filter(([n]) => n.length >= 2).map(([name, lang]) => ({ name, lang }));
}

let cached: CatalogFood[] | null = null;

/** Every seeded food, in a stable order: USDA, INDB, FitCraft recipes, Open Food Facts. */
export function buildCatalog(): CatalogFood[] {
  if (cached) return cached;
  const usdaByRef = new Map(USDA_FOODS.map((f) => [f.ref, f]));
  const out: CatalogFood[] = [];
  for (const f of USDA_FOODS) {
    out.push({
      ref: f.ref,
      dataSource: DATA_SOURCE[f.ds],
      name: f.name,
      localNames: [],
      cuisine: null,
      category: f.cat,
      veg: vegFor(f.usda, f.cat),
      n: f.n,
      density: f.density ?? null,
      piece: f.piece ?? null,
      serving: f.serving ?? null,
      measures: f.m,
      synonyms: synonymsFor(f.ref, []),
    });
  }
  for (const f of INDB_FOODS) {
    const ref = `indb:${f.code}`;
    out.push({
      ref,
      dataSource: 'indb',
      name: f.name,
      localNames: f.local.filter((l) => l !== f.name.toLowerCase()).slice(0, 8),
      cuisine: 'Indian',
      category: f.cat,
      veg: vegFor(f.name, f.cat),
      n: f.n,
      density: null,
      piece: f.piece ?? null,
      serving: f.serving?.[1] ?? null,
      measures: f.serving ? [f.serving] : [],
      synonyms: synonymsFor(ref, f.local),
    });
  }
  for (const r of FITCRAFT_RECIPES) {
    const ref = `recipe:${r.key}`;
    out.push({
      ref,
      dataSource: 'recipe',
      name: r.name,
      localNames: r.local.slice(0, 8),
      cuisine: r.cuisine,
      category: r.cat,
      veg: r.veg,
      n: computeRecipe(r, usdaByRef),
      density: r.density ?? null,
      piece: r.piece ?? null,
      serving: r.measures[0]?.[1] ?? null,
      measures: r.measures,
      synonyms: synonymsFor(ref, r.local),
    });
  }
  for (const f of OFF_FOODS) {
    const ref = `off:${f.code}`;
    out.push({
      ref,
      dataSource: 'off',
      name: f.name,
      localNames: f.local.slice(0, 8),
      cuisine: 'Indian',
      category: f.cat,
      veg: f.veg,
      n: offPer100g(f),
      density: f.density ?? null,
      piece: null,
      serving: f.measures[0]?.[1] ?? null,
      measures: f.measures,
      synonyms: synonymsFor(ref, f.local),
    });
  }
  cached = out;
  return out;
}

const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

function columns(f: CatalogFood) {
  const [kcal, protein, carbs, fat, fibre, sugar, sodium] = f.n;
  return {
    name: f.name,
    localNames: f.localNames,
    cuisine: f.cuisine,
    dataSource: f.dataSource,
    sourceRef: f.ref,
    isVegetarian: f.veg,
    kcalPer100g: kcal,
    proteinPer100g: protein,
    carbsPer100g: carbs,
    fatPer100g: fat,
    fiberPer100g: fibre,
    sugarPer100g: sugar,
    sodiumMgPer100g: sodium,
    category: f.category,
    densityGPerMl: f.density,
    typicalPieceG: f.piece,
    servingG: f.serving,
  };
}

/**
 * Writes the catalog. New foods are inserted in batches; foods already
 * seeded (same `source_ref`) are refreshed; curated starter foods that a
 * sourced food replaces are upgraded in place (diary entries keep their own
 * nutrient snapshot, so history doesn't change). Measures and synonyms are
 * rewritten for every food touched. Returns counts.
 */
export async function seedFoods(db: Database, catalog: CatalogFood[] = buildCatalog()): Promise<{ inserted: number; updated: number; upgraded: number }> {
  const existing = new Map<string, string>();
  for (const part of chunks(catalog.map((f) => f.ref), 500)) {
    const rows = await db.select({ id: foods.id, ref: foods.sourceRef }).from(foods).where(inArray(foods.sourceRef, part));
    rows.forEach((r) => r.ref && existing.set(r.ref, r.id));
  }
  const curated = await db.select({ id: foods.id, name: foods.name }).from(foods).where(eq(foods.dataSource, 'curated'));
  const curatedByName = new Map(curated.map((c) => [c.name, c.id]));
  const upgradeFor = new Map<string, string>();
  for (const [name, ref] of Object.entries(CURATED_REPLACED_BY)) {
    const id = curatedByName.get(name);
    if (id && !existing.has(ref)) upgradeFor.set(ref, id);
  }

  let inserted = 0;
  let updated = 0;
  let upgraded = 0;
  const touched: { id: string; food: CatalogFood }[] = [];

  for (const f of catalog) {
    const id = existing.get(f.ref) ?? upgradeFor.get(f.ref);
    if (!id) continue;
    await db.update(foods).set({ ...columns(f), reviewedBy: null }).where(eq(foods.id, id));
    touched.push({ id, food: f });
    if (existing.has(f.ref)) updated++;
    else upgraded++;
  }
  const fresh = catalog.filter((f) => !existing.has(f.ref) && !upgradeFor.has(f.ref));
  for (const part of chunks(fresh, 200)) {
    const rows = await db
      .insert(foods)
      .values(part.map(columns))
      .returning({ id: foods.id, ref: foods.sourceRef });
    const byRef = new Map(rows.map((r) => [r.ref, r.id]));
    for (const f of part) touched.push({ id: byRef.get(f.ref)!, food: f });
    inserted += rows.length;
  }

  for (const part of chunks(touched, 300)) {
    const ids = part.map((t) => t.id);
    await db.delete(foodMeasures).where(inArray(foodMeasures.foodId, ids));
    await db.delete(foodSynonyms).where(inArray(foodSynonyms.foodId, ids));
    const measures = part.flatMap(({ id, food }) => [
      ...food.measures.map(([label, grams], i) => ({ foodId: id, label, grams, isDefault: i === 0 })),
      { foodId: id, label: 'grams', grams: 1, isDefault: food.measures.length === 0 },
    ]);
    const synonyms = part.flatMap(({ id, food }) => {
      const own = food.name.toLowerCase();
      return food.synonyms.filter((s) => s.name !== own).map((s) => ({ foodId: id, name: s.name, lang: s.lang }));
    });
    for (const m of chunks(measures, 1000)) await db.insert(foodMeasures).values(m);
    for (const s of chunks(synonyms, 1000)) await db.insert(foodSynonyms).values(s).onConflictDoNothing();
  }
  return { inserted, updated, upgraded };
}

/** Curated starter foods that nothing replaces yet; still seeded (marked curated, pending review). */
export const CURATED_STILL_SEEDED = SEED_FOODS.filter((f) => !CURATED_REPLACED_BY[f.name]);
