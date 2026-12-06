/**
 * Starter food list: common Indian dishes and staples with typical values per
 * 100 g (cooked/as eaten). Values are representative figures compiled from
 * public composition tables (IFCT 2017, USDA FoodData Central) and typical
 * home recipes. They are marked `curated` with no reviewer: a qualified
 * dietician must review and replace them before public launch.
 */
export interface SeedFood {
  name: string;
  localNames?: string[];
  cuisine: string;
  veg: boolean;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number;
  measures: [label: string, grams: number][];
}

export const SEED_FOODS: SeedFood[] = [
  // Breads & grains
  { name: 'Roti (whole wheat chapati)', localNames: ['chapati', 'phulka', 'roti'], cuisine: 'North Indian', veg: true, kcal: 297, protein: 9.8, carbs: 51, fat: 6.3, fiber: 9.7, measures: [['1 roti', 40]] },
  { name: 'Paratha (plain)', localNames: ['paratha'], cuisine: 'North Indian', veg: true, kcal: 326, protein: 7.6, carbs: 45, fat: 13, fiber: 6, measures: [['1 paratha', 80]] },
  { name: 'Aloo paratha', localNames: ['aloo paratha'], cuisine: 'North Indian', veg: true, kcal: 264, protein: 5.6, carbs: 37, fat: 10.5, fiber: 4, measures: [['1 paratha', 120]] },
  { name: 'Naan', localNames: ['naan'], cuisine: 'North Indian', veg: true, kcal: 310, protein: 9, carbs: 54, fat: 6, fiber: 2.2, measures: [['1 naan', 90]] },
  { name: 'Puri', localNames: ['poori'], cuisine: 'North Indian', veg: true, kcal: 400, protein: 7, carbs: 45, fat: 21, fiber: 3, measures: [['1 puri', 25]] },
  { name: 'White rice (cooked)', localNames: ['chawal', 'sadam', 'bhaat'], cuisine: 'Indian', veg: true, kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4, measures: [['1 katori', 150], ['1 cup', 160]] },
  { name: 'Brown rice (cooked)', cuisine: 'Indian', veg: true, kcal: 123, protein: 2.7, carbs: 25.6, fat: 1, fiber: 1.6, measures: [['1 katori', 150]] },
  { name: 'Jeera rice', localNames: ['jeera rice'], cuisine: 'North Indian', veg: true, kcal: 165, protein: 3, carbs: 28, fat: 4.5, fiber: 0.6, measures: [['1 katori', 150]] },
  { name: 'Vegetable biryani', localNames: ['veg biryani'], cuisine: 'Indian', veg: true, kcal: 170, protein: 4, carbs: 27, fat: 5.5, fiber: 2, measures: [['1 plate', 300], ['1 katori', 150]] },
  { name: 'Chicken biryani', localNames: ['biryani'], cuisine: 'Indian', veg: false, kcal: 195, protein: 9.5, carbs: 23, fat: 7, fiber: 1, measures: [['1 plate', 350], ['1 katori', 150]] },
  { name: 'Poha', localNames: ['aval', 'pohe'], cuisine: 'Maharashtrian', veg: true, kcal: 180, protein: 3.5, carbs: 30, fat: 5, fiber: 1.5, measures: [['1 plate', 200], ['1 katori', 150]] },
  { name: 'Upma (rava)', localNames: ['uppittu'], cuisine: 'South Indian', veg: true, kcal: 190, protein: 4.5, carbs: 27, fat: 7, fiber: 1.8, measures: [['1 plate', 200], ['1 katori', 150]] },
  { name: 'Khichdi (moong dal)', localNames: ['khichdi'], cuisine: 'Indian', veg: true, kcal: 120, protein: 4.5, carbs: 20, fat: 2.5, fiber: 2, measures: [['1 katori', 200]] },
  { name: 'Oats porridge (with milk)', cuisine: 'Global', veg: true, kcal: 110, protein: 4.5, carbs: 16, fat: 3, fiber: 1.7, measures: [['1 bowl', 250]] },

  // South Indian
  { name: 'Idli', localNames: ['idly'], cuisine: 'South Indian', veg: true, kcal: 146, protein: 4.5, carbs: 30, fat: 0.7, fiber: 1.5, measures: [['1 idli', 40]] },
  { name: 'Plain dosa', localNames: ['dosai'], cuisine: 'South Indian', veg: true, kcal: 168, protein: 3.9, carbs: 29, fat: 3.7, fiber: 1, measures: [['1 dosa', 80]] },
  { name: 'Masala dosa', localNames: ['masala dosai'], cuisine: 'South Indian', veg: true, kcal: 180, protein: 3.8, carbs: 27, fat: 6.5, fiber: 2, measures: [['1 dosa', 170]] },
  { name: 'Medu vada', localNames: ['vada', 'uzhunnu vada'], cuisine: 'South Indian', veg: true, kcal: 290, protein: 10, carbs: 30, fat: 14, fiber: 4, measures: [['1 vada', 45]] },
  { name: 'Uttapam', localNames: ['uthappam'], cuisine: 'South Indian', veg: true, kcal: 160, protein: 4.5, carbs: 26, fat: 4, fiber: 2, measures: [['1 uttapam', 120]] },
  { name: 'Sambar', localNames: ['sambhar'], cuisine: 'South Indian', veg: true, kcal: 65, protein: 3.2, carbs: 9, fat: 1.8, fiber: 2.5, measures: [['1 katori', 150]] },
  { name: 'Rasam', cuisine: 'South Indian', veg: true, kcal: 30, protein: 1, carbs: 4.5, fat: 1, fiber: 0.8, measures: [['1 katori', 150]] },
  { name: 'Coconut chutney', localNames: ['thengai chutney'], cuisine: 'South Indian', veg: true, kcal: 210, protein: 2.5, carbs: 8, fat: 19, fiber: 5, measures: [['1 tbsp', 15], ['1 small bowl', 40]] },
  { name: 'Curd rice', localNames: ['thayir sadam', 'dahi chawal'], cuisine: 'South Indian', veg: true, kcal: 125, protein: 3.5, carbs: 19, fat: 3.8, fiber: 0.4, measures: [['1 katori', 200]] },

  // Dals & curries
  { name: 'Dal tadka (toor dal)', localNames: ['dal', 'arhar dal', 'paruppu'], cuisine: 'North Indian', veg: true, kcal: 105, protein: 5.5, carbs: 13, fat: 3.5, fiber: 3, measures: [['1 katori', 150]] },
  { name: 'Moong dal (cooked)', localNames: ['moong dal'], cuisine: 'Indian', veg: true, kcal: 95, protein: 6, carbs: 13, fat: 2, fiber: 2.5, measures: [['1 katori', 150]] },
  { name: 'Dal makhani', localNames: ['dal makhani'], cuisine: 'Punjabi', veg: true, kcal: 145, protein: 5.5, carbs: 13, fat: 8, fiber: 4, measures: [['1 katori', 150]] },
  { name: 'Rajma curry', localNames: ['rajma'], cuisine: 'Punjabi', veg: true, kcal: 120, protein: 6, carbs: 16, fat: 3.5, fiber: 5, measures: [['1 katori', 150]] },
  { name: 'Chole (chickpea curry)', localNames: ['chana masala', 'chole'], cuisine: 'Punjabi', veg: true, kcal: 145, protein: 6.5, carbs: 18, fat: 5.5, fiber: 6, measures: [['1 katori', 150]] },
  { name: 'Palak paneer', localNames: ['palak paneer'], cuisine: 'North Indian', veg: true, kcal: 160, protein: 7.5, carbs: 6, fat: 12, fiber: 2.5, measures: [['1 katori', 150]] },
  { name: 'Paneer butter masala', localNames: ['paneer makhani'], cuisine: 'North Indian', veg: true, kcal: 230, protein: 8, carbs: 9, fat: 18, fiber: 1.5, measures: [['1 katori', 150]] },
  { name: 'Paneer bhurji', localNames: ['paneer bhurji'], cuisine: 'North Indian', veg: true, kcal: 245, protein: 13, carbs: 6, fat: 19, fiber: 1, measures: [['1 katori', 120]] },
  { name: 'Aloo gobi', localNames: ['aloo gobhi'], cuisine: 'North Indian', veg: true, kcal: 95, protein: 2.5, carbs: 12, fat: 4.5, fiber: 3, measures: [['1 katori', 150]] },
  { name: 'Bhindi masala', localNames: ['bhindi', 'okra fry'], cuisine: 'North Indian', veg: true, kcal: 110, protein: 2.5, carbs: 10, fat: 7, fiber: 4, measures: [['1 katori', 120]] },
  { name: 'Mixed vegetable sabzi', localNames: ['sabzi', 'mix veg'], cuisine: 'Indian', veg: true, kcal: 90, protein: 2.5, carbs: 10, fat: 4.5, fiber: 3.5, measures: [['1 katori', 150]] },
  { name: 'Baingan bharta', localNames: ['bharta'], cuisine: 'North Indian', veg: true, kcal: 85, protein: 2, carbs: 8, fat: 5, fiber: 3.5, measures: [['1 katori', 150]] },
  { name: 'Chicken curry', localNames: ['murgh curry'], cuisine: 'Indian', veg: false, kcal: 165, protein: 15, carbs: 4.5, fat: 9.5, fiber: 1, measures: [['1 katori', 150]] },
  { name: 'Butter chicken', localNames: ['murgh makhani'], cuisine: 'Punjabi', veg: false, kcal: 210, protein: 14, carbs: 6, fat: 14, fiber: 1, measures: [['1 katori', 150]] },
  { name: 'Fish curry', localNames: ['meen kuzhambu', 'macher jhol'], cuisine: 'Coastal', veg: false, kcal: 130, protein: 14, carbs: 4, fat: 6.5, fiber: 0.8, measures: [['1 katori', 150]] },
  { name: 'Egg curry', localNames: ['anda curry'], cuisine: 'Indian', veg: false, kcal: 150, protein: 8.5, carbs: 5, fat: 10.5, fiber: 1, measures: [['1 katori', 150]] },
  { name: 'Mutton curry', localNames: ['gosht curry'], cuisine: 'Indian', veg: false, kcal: 210, protein: 16, carbs: 4, fat: 14.5, fiber: 0.8, measures: [['1 katori', 150]] },

  // Protein & dairy
  { name: 'Boiled egg', localNames: ['anda'], cuisine: 'Global', veg: false, kcal: 155, protein: 12.6, carbs: 1.1, fat: 10.6, fiber: 0, measures: [['1 egg', 50]] },
  { name: 'Omelette (2 eggs, little oil)', localNames: ['omelet'], cuisine: 'Global', veg: false, kcal: 185, protein: 11.5, carbs: 1.5, fat: 15, fiber: 0.2, measures: [['1 omelette', 120]] },
  { name: 'Chicken breast (grilled)', cuisine: 'Global', veg: false, kcal: 165, protein: 31, carbs: 0, fat: 3.6, fiber: 0, measures: [['1 piece', 120]] },
  { name: 'Paneer (raw)', localNames: ['cottage cheese'], cuisine: 'Indian', veg: true, kcal: 265, protein: 18.3, carbs: 1.2, fat: 20.8, fiber: 0, measures: [['1 cube (20 g)', 20], ['100 g', 100]] },
  { name: 'Curd / dahi (whole milk)', localNames: ['dahi', 'thayir', 'yogurt'], cuisine: 'Indian', veg: true, kcal: 60, protein: 3.1, carbs: 4.7, fat: 3.3, fiber: 0, measures: [['1 katori', 150]] },
  { name: 'Milk (toned)', localNames: ['doodh'], cuisine: 'Indian', veg: true, kcal: 58, protein: 3.1, carbs: 4.7, fat: 3, fiber: 0, measures: [['1 glass', 250], ['1 cup', 150]] },
  { name: 'Buttermilk (chaas)', localNames: ['chaas', 'majjige', 'moru'], cuisine: 'Indian', veg: true, kcal: 25, protein: 1.5, carbs: 2.5, fat: 0.9, fiber: 0, measures: [['1 glass', 250]] },
  { name: 'Sprouts salad (moong)', localNames: ['sprouts'], cuisine: 'Indian', veg: true, kcal: 60, protein: 4.5, carbs: 9, fat: 0.6, fiber: 2.5, measures: [['1 katori', 100]] },

  // Snacks & drinks
  { name: 'Samosa', localNames: ['samosa'], cuisine: 'North Indian', veg: true, kcal: 262, protein: 4.5, carbs: 28, fat: 15, fiber: 2.5, measures: [['1 samosa', 80]] },
  { name: 'Pav bhaji', localNames: ['pav bhaji'], cuisine: 'Maharashtrian', veg: true, kcal: 185, protein: 4.5, carbs: 25, fat: 7.5, fiber: 3, measures: [['1 plate (2 pav)', 300]] },
  { name: 'Vada pav', localNames: ['vada pav'], cuisine: 'Maharashtrian', veg: true, kcal: 290, protein: 6, carbs: 38, fat: 12.5, fiber: 2.5, measures: [['1 vada pav', 130]] },
  { name: 'Dhokla', localNames: ['khaman'], cuisine: 'Gujarati', veg: true, kcal: 160, protein: 6, carbs: 24, fat: 4.5, fiber: 2, measures: [['1 piece', 35]] },
  { name: 'Roasted chana', localNames: ['bhuna chana'], cuisine: 'Indian', veg: true, kcal: 370, protein: 20, carbs: 58, fat: 5.5, fiber: 17, measures: [['1 handful', 30]] },
  { name: 'Masala chai (with milk & sugar)', localNames: ['chai', 'tea'], cuisine: 'Indian', veg: true, kcal: 60, protein: 1.8, carbs: 8.5, fat: 2, fiber: 0, measures: [['1 cup', 150]] },
  { name: 'Filter coffee (with milk & sugar)', localNames: ['kaapi'], cuisine: 'South Indian', veg: true, kcal: 65, protein: 2, carbs: 9, fat: 2.2, fiber: 0, measures: [['1 tumbler', 150]] },
  { name: 'Gulab jamun', localNames: ['gulab jamun'], cuisine: 'Indian', veg: true, kcal: 325, protein: 4, carbs: 50, fat: 12, fiber: 0.5, measures: [['1 piece', 40]] },

  // Fruit & veg
  { name: 'Banana', localNames: ['kela', 'vazhaipazham'], cuisine: 'Fruit', veg: true, kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3, fiber: 2.6, measures: [['1 medium', 118]] },
  { name: 'Apple', localNames: ['seb'], cuisine: 'Fruit', veg: true, kcal: 52, protein: 0.3, carbs: 13.8, fat: 0.2, fiber: 2.4, measures: [['1 medium', 180]] },
  { name: 'Mango', localNames: ['aam'], cuisine: 'Fruit', veg: true, kcal: 60, protein: 0.8, carbs: 15, fat: 0.4, fiber: 1.6, measures: [['1 cup sliced', 165]] },
  { name: 'Papaya', localNames: ['papita'], cuisine: 'Fruit', veg: true, kcal: 43, protein: 0.5, carbs: 10.8, fat: 0.3, fiber: 1.7, measures: [['1 cup', 145]] },
  { name: 'Cucumber salad', localNames: ['kheera'], cuisine: 'Indian', veg: true, kcal: 16, protein: 0.7, carbs: 3.6, fat: 0.1, fiber: 0.5, measures: [['1 katori', 100]] },
  { name: 'Almonds', localNames: ['badam'], cuisine: 'Nuts', veg: true, kcal: 579, protein: 21, carbs: 22, fat: 50, fiber: 12.5, measures: [['5 almonds', 6]] },
  { name: 'Peanuts (roasted)', localNames: ['moongphali', 'kadalai'], cuisine: 'Nuts', veg: true, kcal: 585, protein: 24, carbs: 21, fat: 50, fiber: 8, measures: [['1 handful', 30]] },
  { name: 'Ghee', localNames: ['ghee', 'neyyi'], cuisine: 'Indian', veg: true, kcal: 900, protein: 0, carbs: 0, fat: 100, fiber: 0, measures: [['1 tsp', 5], ['1 tbsp', 14]] },
];
