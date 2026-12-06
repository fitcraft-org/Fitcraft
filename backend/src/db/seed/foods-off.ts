import type { FoodCategory, Per100 } from './foods-types';

/**
 * Foods taken from Open Food Facts (Open Database License 1.0, © Open Food
 * Facts contributors, https://world.openfoodfacts.org), only where a packed
 * product is the food itself and its label is representative: Indian toned
 * milk is standardised by FSSAI (3.0% fat, 8.5% milk solids-not-fat), and
 * the toned-milk labels on Open Food Facts agree (57–60 kcal, 3.0–3.1 g fat
 * per 100 ml across Amul, Nandini, Heritage, Mother Dairy, Dodla, Milma…).
 *
 * `label` is copied from the product's nutrition panel as published on Open
 * Food Facts, per the label's own basis (`per`); values per 100 g are
 * computed from it with the stated density. Nothing is estimated.
 */
export interface OffFoodSeed {
  /** The product's barcode on Open Food Facts. */
  code: string;
  name: string;
  /** The product as listed (name and brand), for the credits. */
  product: string;
  local: string[];
  cat: FoodCategory;
  veg: boolean;
  /** The label's basis. */
  per: '100g' | '100ml';
  /** As on the label: [kcal, protein g, carbs g, fat g, fibre g, sugars g, sodium mg]; null = not on the label. */
  label: Per100;
  /** g per ml, to turn a per-100-ml label into per 100 g (and for volume portions). */
  density?: number;
  measures: [label: string, grams: number][];
  /** When the values were read from Open Food Facts. */
  retrieved: string;
}

export const OFF_FOODS: OffFoodSeed[] = [
  {
    code: '8901262150064',
    name: 'Milk, toned (3% fat)',
    product: 'Amul Taaza toned milk, 1 L (Amul)',
    local: ['toned milk', 'taaza', 'amul taaza', 'packet milk'],
    cat: 'dairy',
    veg: true,
    per: '100ml',
    // Energy 58.2 kcal, protein 3.0 g, carbohydrate 4.8 g (sugars 4.8 g), fat 3.0 g, sodium 37 mg per 100 ml; no fibre on the label.
    label: [58.2, 3.0, 4.8, 3.0, null, 4.8, 37],
    // Whole milk's density from USDA FoodData Central (fdc:746782: 244 g per cup of 236.6 ml).
    density: 1.03,
    measures: [
      ['1 glass (250 ml)', 258],
      ['1 cup (150 ml)', 155],
      ['100 ml', 103],
    ],
    retrieved: '2026-11-22',
  },
];

/** Values per 100 g from the label: a per-100-ml label divided by the density. */
export function offPer100g(f: OffFoodSeed): Per100 {
  const k = f.per === '100ml' ? 1 / (f.density ?? 1) : 1;
  const r1 = (v: number) => Math.round(v * k * 10) / 10;
  const [kcal, protein, carbs, fat, fibre, sugar, sodium] = f.label;
  return [Math.round(kcal * k), r1(protein), r1(carbs), r1(fat), fibre == null ? null : r1(fibre), sugar == null ? null : r1(sugar), sodium == null ? null : Math.round(sodium * k)];
}
