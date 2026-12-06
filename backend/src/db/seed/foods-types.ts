/**
 * Shapes of the food seed data. The large lists (`foods-usda.ts`,
 * `foods-indb.ts`) are generated from the downloaded datasets; see
 * docs/credits-maps-food.md for sources, licences and the build rules.
 */

/** Food group, used to sanity-check AI matches ("a drink is not a curry"). */
export type FoodCategory =
  | 'grain'
  | 'bread'
  | 'legume'
  | 'vegetable'
  | 'fruit'
  | 'dairy'
  | 'egg'
  | 'meat'
  | 'fish'
  | 'nut'
  | 'fat'
  | 'sweet'
  | 'drink'
  | 'dish'
  | 'snack'
  | 'condiment'
  | 'soup'
  | 'other';

/** Per 100 g: [kcal, protein g, carbs g, fat g, fibre g, sugars g, sodium mg]; null = not reported by the source. */
export type Per100 = [kcal: number, protein: number, carbs: number, fat: number, fibre: number | null, sugar: number | null, sodiumMg: number | null];

export interface UsdaFoodSeed {
  /** `fdc:<FoodData Central id>`. */
  ref: string;
  /** sr = SR Legacy, foundation = Foundation Foods, fndds = Survey (FNDDS) foods as eaten. */
  ds: 'sr' | 'foundation' | 'fndds';
  /** The USDA description, tidied (noise segments like "enriched" removed). */
  name: string;
  /** The USDA description exactly as published. */
  usda: string;
  cat: FoodCategory;
  n: Per100;
  /** g/ml from the dataset's cup / tbsp portion weights. */
  density?: number;
  /** One typical piece (a "medium" or "1 item" portion). */
  piece?: number;
  serving?: number;
  /** Household measures from the dataset's portion weights: [label, grams]. */
  m: [label: string, grams: number][];
}

export interface IndbFoodSeed {
  /** INDB recipe code, e.g. ASC096. */
  code: string;
  name: string;
  /** Lower-case names to match on: the English name, local names and spelling variants from INDB. */
  local: string[];
  cat: FoodCategory;
  n: Per100;
  /** INDB's serving unit and its weight, when plausible: ["1 chapati", 36]. */
  serving?: [label: string, grams: number];
  piece?: number;
}

/** A FitCraft standard recipe: USDA ingredients as used, and the cooked weight. */
export interface RecipeSeed {
  key: string;
  name: string;
  local: string[];
  cuisine: string;
  veg: boolean;
  cat: FoodCategory;
  /** [USDA ref, grams as used]. Cooked USDA items are used where they exist, so their cooking water is already counted. */
  ingredients: [ref: string, grams: number][];
  /** Weight of the finished dish; less than the ingredients when water evaporates while simmering. */
  yieldG: number;
  /** Why the yield is what it is, in words (shown in the credits doc). */
  yieldNote: string;
  /** Cooking fat (oil, ghee, butter) in the whole recipe, in grams: the baseline for the "How much oil?" question. */
  fatAddedG: number;
  density?: number;
  piece?: number;
  measures: [label: string, grams: number][];
}

/** One food ready to insert, whatever its source. */
export interface CatalogFood {
  /** Stable key, stored in `foods.source_ref`: `fdc:…`, `indb:…` or `recipe:…`. */
  ref: string;
  /** `foods.data_source`: usda_sr | usda_foundation | usda_fndds | indb | recipe. */
  dataSource: string;
  name: string;
  localNames: string[];
  cuisine: string | null;
  category: FoodCategory;
  veg: boolean | null;
  n: Per100;
  density: number | null;
  piece: number | null;
  serving: number | null;
  measures: [label: string, grams: number][];
  /** Extra lower-case names for matching, with their language when known. */
  synonyms: { name: string; lang: string | null }[];
}
