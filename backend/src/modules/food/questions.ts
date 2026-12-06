import type { FoodQuestion } from '@fitcraft/shared';
import { displayName, lowerFirst } from './names';
import type { FatLevel, ItemKind, Triple } from './portion';

/**
 * Up to three tap questions whose answers change the estimate by fixed rules
 * (no new AI call). The nutrients they add or remove come from reference
 * foods in the database (USDA oil, ghee, sugar and milks), never from the
 * model.
 */

/** Reference foods the answers use, by `foods.source_ref`. */
export const REF_FOODS = {
  oil: 'fdc:171411', // Oil, soybean, salad or cooking
  ghee: 'fdc:173412', // Butter oil, anhydrous (ghee)
  sugar: 'fdc:746784', // Sugars, granulated
  milkWhole: 'fdc:746782', // Milk, whole, 3.25% milkfat
  milkToned: 'fdc:746778', // Milk, reduced fat, 2% milkfat (closest to Indian toned milk)
  milkSkim: 'fdc:746776', // Milk, nonfat (skim)
  milkPlant: 'fdc:172446', // Soymilk, original, unfortified
} as const;
export type RefFoodKey = keyof typeof REF_FOODS;

/** Oil or ghee added to one item, in grams, for each answer. */
export const FAT_G: Record<Exclude<FatLevel, 'unknown'>, number> = { none: 0, little: 3, normal: 7, lot: 12 };
/** Sugar in one drink: teaspoons of 4 g. */
export const SUGAR_G: Record<string, number> = { none: 0, one: 4, two: 8, three: 12 };
/** "Was the portion…": a factor on the item's grams. */
export const PORTION_FACTOR: Record<string, number> = { smaller: 0.75, right: 1, bigger: 1.3 };
export const MILK_OPTIONS = ['whole', 'toned', 'skimmed', 'plant', 'none'] as const;
export type MilkOption = (typeof MILK_OPTIONS)[number];
export const MILK_REF: Record<Exclude<MilkOption, 'none'>, RefFoodKey> = { whole: 'milkWhole', toned: 'milkToned', skimmed: 'milkSkim', plant: 'milkPlant' };
/**
 * Share of a milky drink's weight that is milk: all of it for a glass of
 * milk; about a third for tea or coffee made with milk (a typical Indian chai
 * or a latte-style coffee is one part milk to two parts brew).
 */
export const MILK_SHARE = { milk: 1, brew: 0.33 } as const;

/** What the questions need to know about each item. */
export interface QuestionItem {
  index: number;
  name: string;
  kind: ItemKind;
  /** The matched food's name and data source, or null when unmatched. */
  foodName: string | null;
  dataSource: string | null;
  /** The matched food's group (dish, grain, …), for the cooking-fat baseline. */
  foodCategory?: string | null;
  /** How the model says it was cooked ("hard-boiled", "deep-fried"). */
  preparation?: string | null;
  fatLevel: FatLevel;
  grams: Triple;
  confidence: 'low' | 'medium' | 'high';
  /** kcal at the likely grams (for picking the item that matters most). */
  kcal: number;
  sugarPer100: number | null;
}

const FAT_KINDS = new Set<ItemKind>(['curry', 'dry_dish', 'bread', 'vegetable', 'protein', 'snack']);
/** Rice only gets the oil question when it is cooked with fat. */
const FATTY_RICE = /fried|pulao|pulav|biryani|biriyani|pilaf|jeera|cumin|lemon|tamarind|ghee/i;
/** Ways of cooking (or not) that use no fat. */
const NO_FAT_PREP = /\b(raw|boiled|hard[- ]boiled|soft[- ]boiled|poached|steamed|no added fat|without (added )?fat|made with water|cooked in water|fat not added)\b/i;
/** Words that say fat was used after all ("boiled, then tempered with ghee"). */
const FAT_WORDS = /\b(fry|fried|oil|oily|ghee|butter|buttered|tadka|tempered|tempering|sauteed|sautéed|cream|creamy|roasted in|tossed|greased)\b/i;
const RAW_RECORD = /,\s*raw\b|\braw,/i;
const COOKING_WORDS = /\b(cook|cooked|curry|sabzi|masala|stew|stewed|roast|roasted|baked|grilled|fried|fry|boiled|steamed|sauteed|tempered|tadka|gravy)\b/i;
/** Prepared dishes in USDA (FNDDS and SR mixed dishes) already include their cooking fat. */
const PREPARED_CATEGORIES = new Set(['dish', 'snack', 'soup']);
const NO_ADDED_FAT = /\b(no added fat|without (added )?fat|fat not added|fat free|nonfat)\b/i;

/**
 * Whether cooking fat (the model's view, or the "How much oil?" answer)
 * changes this item: cooked kinds only, and not food cooked without fat.
 * Drinks, dairy, fruit, condiments and sweets keep their record's own fat.
 */
export function fatApplies(kind: ItemKind, name: string, foodName: string | null, preparation: string | null = null): boolean {
  const text = `${name} ${foodName ?? ''}`;
  if (!(FAT_KINDS.has(kind) || (kind === 'rice' && FATTY_RICE.test(text)))) return false;
  return !noFatPreparation(preparation, foodName);
}

/**
 * True when the item was cooked without fat (boiled, steamed, raw…) and
 * nothing says otherwise. What was seen or said counts; the matched record
 * only when it is a raw food and the item names no cooking (a record named
 * "boiled" may just be the nearest food to a fried one).
 */
export function noFatPreparation(preparation: string | null, foodName: string | null = null): boolean {
  const prep = preparation ?? '';
  if (FAT_WORDS.test(prep)) return false;
  if (NO_FAT_PREP.test(prep)) return true;
  return RAW_RECORD.test(foodName ?? '') && !COOKING_WORDS.test(prep);
}

/** True when the words say how much fat was used ("fried", "with a little butter"): the only fat a description can tell. */
export function fatSaid(text: string): boolean {
  return FAT_WORDS.test(text) || NO_FAT_PREP.test(text);
}

const SWEETENED_DRINK = /\b(tea|chai|coffee|kaapi|kapi|lassi|juice|lemonade|nimbu|shake|milkshake|sharbat|cocoa|hot chocolate|thandai|smoothie)\b/i;
const MILKY = /\b(milk|tea|chai|coffee|kaapi|kapi|latte|cappuccino|doodh)\b/i;
const NO_MILK = /\b(black|green tea|lemon tea|herbal|americano|espresso|kehwa|kahwa)\b/i;

/** Foods that already include cooking fat (dishes and recipes) start from "normal"; plain foods from "none". */
export function fatBaseline(dataSource: string | null, foodName: string | null, category: string | null = null): Exclude<FatLevel, 'unknown'> {
  if (!dataSource) return 'normal';
  if (dataSource === 'indb' || dataSource === 'recipe' || dataSource === 'curated') return 'normal';
  const name = foodName ?? '';
  if (NO_ADDED_FAT.test(name)) return 'none';
  if (/\b(fried|fries|fat added|with oil|with butter|cooked with (oil|butter|margarine)|sauteed|curry|masala|stir[- ]fr|biryani|pulao|paratha|puri|samosa|pakora|pakoda|vada|bhatura|breaded|battered|tempura)\b/i.test(name)) return 'normal';
  // USDA mixed dishes as eaten (a hamburger, a pizza, a samosa) already include their fat.
  if (category && PREPARED_CATEGORIES.has(category)) return 'normal';
  return 'none';
}

export function isMilky(name: string, foodName: string | null): boolean {
  const text = `${name} ${foodName ?? ''}`;
  return MILKY.test(text) && !NO_MILK.test(text) && !/\b(milkshake|shake|ice cream|kheer|payasam)\b/i.test(text);
}

export function milkShare(name: string, foodName: string | null): number {
  return /\b(tea|chai|coffee|kaapi|kapi|latte|cappuccino)\b/i.test(`${name} ${foodName ?? ''}`) ? MILK_SHARE.brew : MILK_SHARE.milk;
}

/** The milk a matched food is assumed to contain: whole unless its name says otherwise. */
export function milkBaseline(foodName: string | null): MilkOption {
  const n = foodName ?? '';
  if (/skim|nonfat|fat free/i.test(n)) return 'skimmed';
  if (/reduced fat|2%|1%|lowfat|toned/i.test(n)) return 'toned';
  if (/soy|almond|oat milk|plant/i.test(n)) return 'plant';
  return 'whole';
}

export function sugarBaseline(sugarPer100: number | null): 'none' | 'one' {
  return sugarPer100 != null && sugarPer100 >= 2 ? 'one' : 'none';
}

/**
 * Picks at most three questions, most useful first: the portion of the
 * least certain item, the cooking fat of the item that matters most, sugar
 * in a drink, and the milk in a milky drink. `available` says which
 * reference foods exist (a question whose effect can't be computed isn't asked).
 */
export function buildQuestions(items: QuestionItem[], available: Set<RefFoodKey>): FoodQuestion[] {
  const out: FoodQuestion[] = [];
  const matched = items.filter((i) => i.foodName);

  const unsure = [...matched]
    .filter((i) => i.confidence === 'low' || i.grams.high / Math.max(1, i.grams.low) >= 1.8)
    .sort((a, b) => b.kcal * (b.grams.high / Math.max(1, b.grams.low)) - a.kcal * (a.grams.high / Math.max(1, a.grams.low)))[0];
  if (unsure) {
    out.push({
      id: `portion_${unsure.index}`,
      itemIndex: unsure.index,
      text: `Was the ${lower(unsure.name)} portion smaller or bigger than it looks?`,
      options: [
        { id: 'smaller', label: 'Smaller' },
        { id: 'right', label: 'About right' },
        { id: 'bigger', label: 'Bigger' },
      ],
      defaultOptionId: 'right',
    });
  }

  if (available.has('oil')) {
    const fatty = [...matched]
      .filter((i) => fatApplies(i.kind, i.name, i.foodName, i.preparation ?? null) && (i.fatLevel === 'unknown' || i.confidence !== 'high'))
      .sort((a, b) => b.kcal - a.kcal)[0];
    if (fatty) {
      const seen = fatty.fatLevel === 'unknown' ? fatBaseline(fatty.dataSource, fatty.foodName, fatty.foodCategory ?? null) : fatty.fatLevel;
      out.push({
        id: `fat_${fatty.index}`,
        itemIndex: fatty.index,
        text: `How much oil or ghee went into the ${lower(fatty.name)}?`,
        options: [
          { id: 'none', label: 'None' },
          { id: 'little', label: 'A little' },
          { id: 'normal', label: 'Normal' },
          { id: 'lot', label: 'A lot' },
        ],
        defaultOptionId: seen,
      });
    }
  }

  if (available.has('sugar')) {
    const drink = matched.find((i) => (i.kind === 'drink' || i.kind === 'dairy') && SWEETENED_DRINK.test(`${i.name} ${i.foodName}`));
    if (drink) {
      out.push({
        id: `sugar_${drink.index}`,
        itemIndex: drink.index,
        text: `How much sugar is in the ${lower(drink.name)}?`,
        options: [
          { id: 'none', label: 'None' },
          { id: 'one', label: '1 teaspoon' },
          { id: 'two', label: '2 teaspoons' },
          { id: 'three', label: '3 teaspoons' },
        ],
        defaultOptionId: sugarBaseline(drink.sugarPer100),
      });
    }
  }

  if (['milkWhole', 'milkToned', 'milkSkim', 'milkPlant'].every((k) => available.has(k as RefFoodKey))) {
    const milky = matched.find((i) => (i.kind === 'drink' || i.kind === 'dairy') && isMilky(i.name, i.foodName));
    if (milky) {
      const brew = milkShare(milky.name, milky.foodName) < 1;
      out.push({
        id: `milk_${milky.index}`,
        itemIndex: milky.index,
        text: `Which milk is in the ${lower(milky.name)}?`,
        options: [
          { id: 'whole', label: 'Full-cream' },
          { id: 'toned', label: 'Toned or 2%' },
          { id: 'skimmed', label: 'Skimmed' },
          { id: 'plant', label: 'Plant milk' },
          ...(brew ? [{ id: 'none', label: 'No milk' }] : []),
        ],
        defaultOptionId: milkBaseline(milky.foodName),
      });
    }
  }
  return out.slice(0, 3);
}

/** Keeps only answers to questions that were asked, with options that exist. */
export function validAnswers(questions: FoodQuestion[], answers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const q of questions) {
    const a = answers[q.id];
    if (a && q.options.some((o) => o.id === a)) out[q.id] = a;
  }
  return out;
}

/** The item as members read it: "the onion", never "the onion, raw". */
const lower = (s: string) => lowerFirst(displayName(s));
