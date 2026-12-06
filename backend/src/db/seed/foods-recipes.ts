import type { Per100, RecipeSeed, UsdaFoodSeed } from './foods-types';

/**
 * FitCraft standard recipes, only for common dishes that the Indian Nutrient
 * Databank (INDB) and USDA FNDDS don't have. Nutrients are never typed in:
 * they are computed from the USDA FoodData Central values of the ingredients
 * (grams as used) divided by the finished weight. Cooked USDA items (boiled
 * dal, roasted chicken) are used where they exist, so their cooking water is
 * already in their values. Labelled "Standard recipe (FitCraft)" in the app.
 * Recipes and yields are typical home-style amounts, pending dietitian review.
 */
export const FITCRAFT_RECIPES: RecipeSeed[] = [
  {
    key: 'dal_tadka',
    name: 'Dal tadka (toor dal)',
    local: ['dal tadka', 'dal fry', 'toor dal', 'arhar dal', 'tuvar dal', 'dal', 'paruppu', 'pappu', 'tovve', 'varan'],
    cuisine: 'Indian',
    veg: true,
    cat: 'dish',
    ingredients: [
      ['fdc:172437', 400], // Pigeon peas (red gram), mature seeds, cooked, boiled, without salt
      ['fdc:173647', 150], // Water, tap, drinking (to thin the dal)
      ['fdc:170000', 40], // Onions, raw
      ['fdc:170457', 60], // Tomatoes, red, ripe, raw
      ['fdc:171411', 10], // Oil, soybean, salad or cooking
      ['fdc:173412', 5], // Butter oil, anhydrous (ghee)
      ['fdc:1104647', 5], // Garlic, raw
      ['fdc:169231', 5], // Ginger root, raw
      ['fdc:170923', 2], // Spices, cumin seed
      ['fdc:172231', 1], // Spices, turmeric, ground
      ['fdc:171319', 1], // Spices, chili powder
      ['fdc:173468', 6], // Salt, table
      ['fdc:169997', 5], // Coriander (cilantro) leaves, raw
    ],
    yieldG: 650,
    yieldNote: 'About 6% of the water simmers off after the tadka is added (690 g of ingredients → 650 g).',
    fatAddedG: 15,
    density: 1.03,
    measures: [
      ['1 katori', 150],
      ['1 cup', 245],
    ],
  },
  {
    key: 'chicken_tikka_masala',
    name: 'Chicken tikka masala',
    local: ['chicken tikka masala', 'tikka masala', 'murgh tikka masala'],
    cuisine: 'Indian',
    veg: false,
    cat: 'dish',
    ingredients: [
      ['fdc:171477', 300], // Chicken, broilers or fryers, breast, meat only, cooked, roasted
      ['fdc:170457', 200], // Tomatoes, red, ripe, raw
      ['fdc:170000', 100], // Onions, raw
      ['fdc:2259793', 60], // Yogurt, plain, whole milk
      ['fdc:170859', 50], // Cream, fluid, heavy whipping
      ['fdc:173410', 15], // Butter, salted
      ['fdc:171411', 15], // Oil, soybean, salad or cooking
      ['fdc:1104647', 10], // Garlic, raw
      ['fdc:169231', 10], // Ginger root, raw
      ['fdc:171319', 3], // Spices, chili powder
      ['fdc:170923', 2], // Spices, cumin seed
      ['fdc:172231', 1], // Spices, turmeric, ground
      ['fdc:173468', 7], // Salt, table
      ['fdc:173647', 100], // Water, tap, drinking
    ],
    yieldG: 780,
    yieldNote: 'The gravy simmers about 10 minutes; about 11% of the weight is lost as steam (873 g → 780 g).',
    fatAddedG: 30,
    density: 1.02,
    measures: [
      ['1 katori', 150],
      ['1 cup', 240],
    ],
  },
  {
    key: 'kadhi',
    name: 'Kadhi (plain, without pakoras)',
    local: ['kadhi', 'kadi', 'majjige huli', 'mor kuzhambu', 'kadhi chawal'],
    cuisine: 'Indian',
    veg: true,
    cat: 'dish',
    ingredients: [
      ['fdc:2259793', 200], // Yogurt, plain, whole milk
      ['fdc:174288', 30], // Chickpea flour (besan)
      ['fdc:173647', 400], // Water, tap, drinking
      ['fdc:171411', 8], // Oil, soybean, salad or cooking
      ['fdc:173412', 5], // Butter oil, anhydrous (ghee)
      ['fdc:170923', 2], // Spices, cumin seed
      ['fdc:172231', 1], // Spices, turmeric, ground
      ['fdc:169231', 5], // Ginger root, raw
      ['fdc:171319', 1], // Spices, chili powder
      ['fdc:173468', 5], // Salt, table
    ],
    yieldG: 560,
    yieldNote: 'Kadhi simmers 15–20 minutes to thicken; about 15% of the weight is lost as steam (657 g → 560 g).',
    fatAddedG: 13,
    density: 1.03,
    measures: [
      ['1 katori', 150],
      ['1 cup', 245],
    ],
  },
  {
    key: 'filter_coffee',
    name: 'Filter coffee (with milk and sugar)',
    local: ['filter coffee', 'kaapi', 'kapi', 'madras coffee', 'south indian coffee'],
    cuisine: 'South Indian',
    veg: true,
    cat: 'drink',
    ingredients: [
      ['fdc:171890', 50], // Coffee, brewed (decoction)
      ['fdc:746782', 100], // Milk, whole, 3.25% milkfat
      ['fdc:746784', 8], // Sugars, granulated (2 teaspoons)
    ],
    yieldG: 158,
    yieldNote: 'Mixed, not cooked: the yield is the sum of the ingredients.',
    fatAddedG: 0,
    density: 1.03,
    measures: [
      ['1 tumbler', 150],
      ['1 cup', 200],
    ],
  },
];

const round1 = (v: number) => Math.round(v * 10) / 10;

/**
 * Nutrients per 100 g of the finished dish: the sum over ingredients of
 * (USDA value per 100 g × grams / 100), divided by the cooked weight × 100.
 * A nutrient the source doesn't report for an ingredient that matters
 * (≥ 5% of the weight) makes it unknown for the dish, rather than guessed.
 */
export function computeRecipe(recipe: RecipeSeed, usda: ReadonlyMap<string, UsdaFoodSeed>): Per100 {
  const sums: (number | null)[] = [0, 0, 0, 0, 0, 0, 0];
  const total = recipe.ingredients.reduce((s, [, g]) => s + g, 0);
  for (const [ref, grams] of recipe.ingredients) {
    const food = usda.get(ref);
    if (!food) throw new Error(`Recipe ${recipe.key}: ingredient ${ref} is not in the USDA seed`);
    food.n.forEach((v, i) => {
      if (sums[i] == null) return;
      if (v == null) {
        if (grams / total >= 0.05 && food.n[0] > 0) sums[i] = null;
        return;
      }
      sums[i] = sums[i]! + (v * grams) / 100;
    });
  }
  const per = (i: number) => (sums[i] == null ? null : (sums[i]! / recipe.yieldG) * 100);
  return [
    Math.round(per(0)!),
    round1(per(1)!),
    round1(per(2)!),
    round1(per(3)!),
    per(4) == null ? null : round1(per(4)!),
    per(5) == null ? null : round1(per(5)!),
    per(6) == null ? null : Math.round(per(6)!),
  ];
}
