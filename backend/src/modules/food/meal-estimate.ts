import type {
  Food,
  FoodQuestion,
  HouseholdPortion,
  Meal,
  MealTotals,
  PhotoIssue,
  PreciseFoodEstimate,
  PreciseFoodItem,
  PreciseNutrients,
} from '@fitcraft/shared';
import { countPhrase, displayName, lowerFirst } from './names';
import { photoCheck } from './photo-check';
import { scaleRange, type Confidence, type FatLevel, type ItemKind, type Triple } from './portion';
import { FAT_G, fatApplies, fatBaseline, MILK_REF, milkBaseline, milkShare, PORTION_FACTOR, SUGAR_G, sugarBaseline, type MilkOption, type RefFoodKey } from './questions';
import { sourceId, sourceLabel, sourcesUsed } from './sources';

/**
 * Turns a stored meal estimate into the response. Pure: the same stored
 * estimate, foods and answers always give the same numbers, which is how
 * `/answers` refines an estimate without a new AI call.
 */

/** One item as stored with the estimate (before answers and leftovers). */
export interface StoredItem {
  name: string;
  localName: string | null;
  preparation: string | null;
  kind: ItemKind;
  names: string[];
  foodId: string | null;
  matchScore: number;
  alternativeIds: string[];
  grams: Triple;
  basis: string;
  household: HouseholdPortion | null;
  personalDefault: boolean;
  fatLevel: FatLevel;
  confidence: Confidence;
}

/** What `ai_food_estimates.output` holds for a precise meal estimate (version 2). */
export interface StoredMeal {
  v: 2;
  input: 'photo' | 'text';
  meal: Meal | null;
  notFood: boolean;
  items: StoredItem[];
  photoIssues: PhotoIssue[];
  questions: FoodQuestion[];
  answers: Record<string, string>;
  /** Share of each item eaten, from a leftovers photo; null until then. */
  eaten: number[] | null;
  /** The model's reply, kept for evaluation. */
  recognition: unknown;
}

/** A food with its nutrients per 100 g and the fields the estimate needs. */
export type EstimateFood = Food & { dataSource: string; sourceRef?: string | null; category?: string | null };

/**
 * How far a record's energy may be from the food actually eaten, as a share
 * of the item's kcal (the edge of the likely range, not a standard
 * deviation). Single foods (a banana, milk, an egg) vary little from the
 * database value; dishes vary with the recipe (oil, ratios, water); a weak
 * match may be a somewhat different food. Calibrated on the food photo eval
 * (see food-eval/README.md).
 */
export const COMPOSITION_SPREAD = { plain: 0.06, dish: 0.12, weakMatch: 0.1 } as const;
/** A match below this score adds `weakMatch` to the composition spread. */
export const WEAK_MATCH = 0.8;
/** Unknown cooking fat in a cooked item: about this much oil or ghee either way, until the member answers. */
export const FAT_UNSURE_G = 3;
const PREPARED_CATEGORIES = new Set(['dish', 'snack', 'sweet', 'bread', 'soup', 'condiment']);

/** The composition share for one matched item (see COMPOSITION_SPREAD). */
export function compositionSpread(food: Pick<EstimateFood, 'dataSource' | 'category'>, matchScore: number): number {
  const prepared = food.dataSource === 'indb' || food.dataSource === 'recipe' || food.dataSource === 'curated' || food.dataSource === 'usda_fndds' || PREPARED_CATEGORIES.has(food.category ?? '');
  return (prepared ? COMPOSITION_SPREAD.dish : COMPOSITION_SPREAD.plain) + (matchScore < WEAK_MATCH ? COMPOSITION_SPREAD.weakMatch : 0);
}

type Nutr = { kcal: number; proteinG: number; carbsG: number; fatG: number; fibreG: number | null; sugarG: number | null; sodiumMg: number | null };

const per100 = (f: EstimateFood): Nutr => ({
  kcal: f.per100g.kcal,
  proteinG: f.per100g.proteinG ?? 0,
  carbsG: f.per100g.carbsG ?? 0,
  fatG: f.per100g.fatG ?? 0,
  fibreG: f.per100g.fiberG ?? null,
  sugarG: f.per100g.sugarG ?? null,
  sodiumMg: f.per100g.sodiumMg ?? null,
});

function times(n: Nutr, grams: number): Nutr {
  const f = grams / 100;
  return {
    kcal: n.kcal * f,
    proteinG: n.proteinG * f,
    carbsG: n.carbsG * f,
    fatG: n.fatG * f,
    fibreG: n.fibreG == null ? null : n.fibreG * f,
    sugarG: n.sugarG == null ? null : n.sugarG * f,
    sodiumMg: n.sodiumMg == null ? null : n.sodiumMg * f,
  };
}

function plus(a: Nutr, b: Nutr): Nutr {
  const opt = (x: number | null, y: number | null) => (x == null && y == null ? null : (x ?? 0) + (y ?? 0));
  return { kcal: a.kcal + b.kcal, proteinG: a.proteinG + b.proteinG, carbsG: a.carbsG + b.carbsG, fatG: a.fatG + b.fatG, fibreG: opt(a.fibreG, b.fibreG), sugarG: opt(a.sugarG, b.sugarG), sodiumMg: opt(a.sodiumMg, b.sodiumMg) };
}

const r1 = (v: number) => Math.round(v * 10) / 10;
function finish(n: Nutr): PreciseNutrients {
  const pos = (v: number) => Math.max(0, v);
  return {
    kcal: Math.round(pos(n.kcal)),
    proteinG: r1(pos(n.proteinG)),
    carbsG: r1(pos(n.carbsG)),
    fatG: r1(pos(n.fatG)),
    fibreG: n.fibreG == null ? null : r1(pos(n.fibreG)),
    sugarG: n.sugarG == null ? null : r1(pos(n.sugarG)),
    sodiumMg: n.sodiumMg == null ? null : Math.round(pos(n.sodiumMg)),
  };
}

/**
 * The extra nutrients an item gets from the answers and the model's view
 * of cooking fat: oil or ghee (grams vs the food's own baseline), sugar in a
 * drink, and a different milk. Cooking fat only changes cooked kinds of item
 * that weren't cooked without fat (the same items the oil question is asked
 * for): a glass of milk or a boiled egg keeps its record's own fat. Also
 * returns the kcal of the cooking fat that is still unknown (no answer yet).
 */
function extras(item: StoredItem, index: number, food: EstimateFood, grams: number, answers: Record<string, string>, refs: Map<RefFoodKey, EstimateFood>): { add: Nutr; fatUnsureKcal: number } {
  let add: Nutr = { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fibreG: null, sugarG: null, sodiumMg: null };
  let fatUnsureKcal = 0;

  const fatRef = refs.get(/ghee|butter/i.test(`${item.preparation ?? ''} ${item.name}`) ? 'ghee' : 'oil') ?? refs.get('oil');
  if (fatRef) {
    const answered = answers[`fat_${index}`] as FatLevel | undefined;
    const applies = fatApplies(item.kind, item.name, food.name, item.preparation);
    if (answered || applies) {
      const baseline = fatBaseline(food.dataSource, food.name, food.category ?? null);
      const chosen = answered ?? (item.fatLevel === 'unknown' ? baseline : item.fatLevel);
      let delta = (FAT_G[chosen as Exclude<FatLevel, 'unknown'>] ?? 0) - FAT_G[baseline];
      // Can't take out more fat than the portion has.
      const portionFat = ((food.per100g.fatG ?? 0) * grams) / 100;
      if (delta < 0) delta = -Math.min(-delta, portionFat);
      if (delta) add = plus(add, times(per100(fatRef), delta));
    }
    if (applies && !answered) fatUnsureKcal = (fatRef.per100g.kcal * FAT_UNSURE_G) / 100;
  }

  const sugar = answers[`sugar_${index}`];
  const sugarRef = refs.get('sugar');
  if (sugar && sugarRef) {
    const delta = (SUGAR_G[sugar] ?? 0) - (SUGAR_G[sugarBaseline(food.per100g.sugarG ?? null)] ?? 0);
    if (delta) add = plus(add, times(per100(sugarRef), delta));
  }

  const milk = answers[`milk_${index}`] as MilkOption | undefined;
  if (milk) {
    const base = milkBaseline(food.name);
    if (milk !== base) {
      const milkGrams = grams * milkShare(item.name, food.name);
      const from = base === 'none' ? null : refs.get(MILK_REF[base]);
      const to = milk === 'none' ? null : refs.get(MILK_REF[milk]);
      if (from) add = plus(add, times(per100(from), -milkGrams));
      if (to) add = plus(add, times(per100(to), milkGrams));
    }
  }
  return { add, fatUnsureKcal };
}

const MEAL_WORD: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack' };
const listWords = (w: string[]) => (w.length <= 1 ? (w[0] ?? '') : `${w.slice(0, -1).join(', ')} and ${w.at(-1)}`);

/** "Lunch: dal tadka, rice and 2 rotis". */
export function summaryLine(meal: Meal | null, items: { name: string; household?: HouseholdPortion | null }[], notFood: boolean): string {
  if (notFood || !items.length) return 'No food found in this photo';
  const words = items.map((i) => {
    const h = i.household;
    const counted = h && !['katori', 'bowl', 'glass', 'cup'].includes(h.unit) && h.quantity >= 2 && Number.isInteger(h.quantity);
    return counted ? countPhrase(i.name, h.unit, h.quantity) : lowerFirst(displayName(i.name));
  });
  return `${meal ? MEAL_WORD[meal] : 'Your meal'}: ${listWords(words)}`;
}

const STEP_DOWN: Record<Confidence, Confidence> = { high: 'medium', medium: 'low', low: 'low' };

export function composeEstimate(
  estimateId: string,
  stored: StoredMeal,
  foodsById: Map<string, EstimateFood>,
  refs: Map<RefFoodKey, EstimateFood>,
): PreciseFoodEstimate {
  const answers = stored.answers;
  const items: PreciseFoodItem[] = [];
  // Range parts: portion error (summed: one photo misjudges every portion the same way) and
  // composition + unknown fat (independent per item, so added in quadrature).
  let portionDown = 0;
  let portionUp = 0;
  let otherSq = 0;
  const matchedNutr: Nutr[] = [];
  const kcalBase: number[] = [];

  stored.items.forEach((it, i) => {
    const food = it.foodId ? (foodsById.get(it.foodId) ?? null) : null;
    const portionFactor = PORTION_FACTOR[answers[`portion_${i}`] ?? 'right'] ?? 1;
    const eatenShare = stored.eaten?.[i] ?? 1;
    const factor = portionFactor * eatenShare;
    const served = scaleRange(it.grams, portionFactor);
    const g = scaleRange(it.grams, factor);
    const household = it.household ? { ...it.household, quantity: Math.round(it.household.quantity * factor * 4) / 4 || it.household.quantity * factor, grams: g.likely } : null;
    let nutrients: PreciseNutrients | null = null;
    let kcalRange: { low: number; high: number } | null = null;
    if (food) {
      const { add, fatUnsureKcal } = extras(it, i, food, served.likely, answers, refs);
      const scaledAdd = times(add, eatenShare * 100);
      const base = per100(food);
      const total = plus(times(base, g.likely), scaledAdd);
      nutrients = finish(total);
      const k = Math.max(0, total.kcal);
      const down = Math.max(0, k - Math.max(0, (base.kcal * g.low) / 100 + scaledAdd.kcal));
      const up = Math.max(0, (base.kcal * g.high) / 100 + scaledAdd.kcal - k);
      const other = Math.hypot(compositionSpread(food, it.matchScore) * k, fatUnsureKcal * eatenShare);
      kcalRange = { low: Math.max(0, Math.round(k - Math.hypot(down, other))), high: Math.round(k + Math.hypot(up, other)) };
      portionDown += down;
      portionUp += up;
      otherSq += other ** 2;
      matchedNutr.push(total);
      kcalBase.push((base.kcal * served.likely) / 100 + add.kcal);
    }
    items.push({
      name: it.name,
      localName: it.localName,
      preparation: it.preparation,
      estQuantity: household ? household.quantity : g.likely,
      estUnit: household ? household.unit : 'g',
      estGrams: g.likely,
      confidence: it.confidence,
      match: food ? stripFood(food) : null,
      alternatives: it.alternativeIds.map((id) => foodsById.get(id)).filter((f): f is EstimateFood => !!f).map(stripFood),
      nutrients,
      gramsRange: { low: g.low, high: g.high },
      kcalRange,
      portionBasis: it.basis,
      personalDefault: it.personalDefault,
      matchScore: it.matchScore,
      source: food ? sourceLabel(food.dataSource) : null,
      sourceId: food ? (food.sourceId ?? sourceId(food.dataSource, food.sourceRef ?? null)) : null,
      household,
    });
  });

  let totals: MealTotals | null = null;
  if (matchedNutr.length) {
    const sum = matchedNutr.reduce(plus);
    const f = finish(sum);
    totals = {
      kcal: f.kcal,
      kcalRange: { low: Math.max(0, Math.round(sum.kcal - Math.hypot(portionDown, Math.sqrt(otherSq)))), high: Math.round(sum.kcal + Math.hypot(portionUp, Math.sqrt(otherSq))) },
      proteinG: f.proteinG ?? 0,
      carbsG: f.carbsG ?? 0,
      fatG: f.fatG ?? 0,
      fibreG: f.fibreG ?? null,
      sugarG: f.sugarG ?? null,
      sodiumMg: f.sodiumMg ?? null,
    };
  }

  const check = photoCheck(stored.notFood ? ['not_food', ...stored.photoIssues] : stored.photoIssues);
  let confidence: Confidence = stored.items.length ? stored.items.reduce<Confidence>((c, it) => (rank(it.confidence) < rank(c) ? it.confidence : c), 'high') : 'low';
  if (items.some((i) => !i.match)) confidence = 'low';
  if (check.issues.some((i) => i !== 'no_reference')) confidence = STEP_DOWN[confidence];
  if (stored.notFood || !items.length) confidence = 'low';

  const matchedFoods = items.flatMap((i) => (i.match ? [foodsById.get(i.match.id)!] : []));
  const sources = sourcesUsed(matchedFoods.map((f) => f.dataSource));
  const eatenFraction = stored.eaten && kcalBase.length ? Math.round((matchedNutr.reduce((a, n) => a + n.kcal, 0) / Math.max(1, kcalBase.reduce((a, b) => a + b, 0))) * 100) / 100 : null;

  return {
    estimateId,
    summary: summaryLine(stored.meal, items, stored.notFood),
    notFood: stored.notFood,
    items,
    totals,
    questions: stored.questions,
    answers,
    photoCheck: check,
    confidence,
    method: methodLine(stored, items, sources.map((s) => s.name), eatenFraction),
    sources,
    eatenFraction,
  };
}

const rank = (c: Confidence) => ({ low: 0, medium: 1, high: 2 })[c];

function stripFood(f: EstimateFood): Food {
  const { dataSource, sourceRef: _ref, category: _category, ...rest } = f;
  return { ...rest, dataSource };
}

function methodLine(stored: StoredMeal, items: PreciseFoodItem[], sourceNames: string[], eaten: number | null): string {
  if (stored.notFood || !items.length) return 'No food was found, so nothing was estimated.';
  const seen = stored.input === 'photo' ? 'FitCraft AI recognised the foods and judged each portion against the plate, katori or glass' : 'FitCraft AI read your description';
  const from = sourceNames.length ? `; FitCraft worked out the grams and nutrients from ${listWords(sourceNames)}` : '';
  const parts = [`${seen}${from}.`];
  const usual = items.filter((i) => i.personalDefault).map((i) => lowerFirst(displayName(i.name)));
  if (usual.length) parts.push(`Used your usual portion for ${listWords(usual)}.`);
  const unmatched = items.filter((i) => !i.match).length;
  if (unmatched) parts.push(`${unmatched === 1 ? '1 item has' : `${unmatched} items have`} no match yet: choose the right food to count it.`);
  if (eaten != null) parts.push(`Scaled to what you ate: about ${Math.round(eaten * 100)}% of the meal.`);
  parts.push('Ranges show how sure the estimate is.');
  return parts.join(' ');
}
