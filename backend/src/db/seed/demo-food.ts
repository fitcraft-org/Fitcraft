/**
 * Sample food diaries for the demo: two weeks of meals and water for four
 * sample members, in their own time zones and cuisines:
 *
 * - Divya (Kochi): idli and sambar, rice with avial and sambar (her photo
 *   scan, as in her posts and story), dinners that change every day.
 * - Karan (Delhi), the showcase member: oats after his morning run, roti, dal
 *   and curd for lunch, rajma chawal most evenings (photo scan), and two dates
 *   on long-run days (his story's "two dates").
 * - Lucía (Valencia): tostada con tomate and café con leche, lentejas at lunch
 *   (photo scan), paella on Sundays, yoghurt and an orange in the afternoon.
 * - Maggie (Leeds): porridge with blueberries, tea with milk, a jacket
 *   potato with beans and cheddar (photo scan).
 *
 * Every entry is a food from the seeded catalog, looked up by `source_ref`
 * (USDA FoodData Central, the Indian Nutrient Databank, FitCraft recipes,
 * Open Food Facts); nutrients are worked out from the food's own values per
 * 100 g with `nutrientsForGrams`, exactly as `POST /food-entries` does, and
 * never typed in. A meal the catalog lacks a food for is skipped.
 *
 * How each item was logged:
 * - `photo_ai`: a stored sample estimate (`ai_food_estimates`, model
 *   "sample", no photo kept, confirmed), the entry linked to it and flagged as
 *   an estimate. The confirmed grams train the member's usual portions
 *   (`user_food_portions`) with the same moving average the server uses.
 * - `barcode`: only the toned milk, the one packed product in the catalog
 *   (Open Food Facts, by its barcode).
 * - `search`: everything else.
 *
 * Meals logged on three or more days are the member's usual meals
 * (`GET /food/usual-meals`, two or three each); every other meal set appears
 * on at most two days. Times are local; nothing is logged after the run of
 * the seed (today's later meals and water are left out). Ids are stable.
 */
import { addDays, localDateOf, type Meal } from '@fitcraft/shared';
import { nutrientsForGrams } from '@fitcraft/nutrition';
import { inArray } from 'drizzle-orm';
import type { StoredItem, StoredMeal } from '../../modules/food/meal-estimate';
import type { ItemKind } from '../../modules/food/portion';
import type { Database } from '../db.module';
import { aiFoodEstimates, foodEntries, foods, userFoodPortions, waterLogs } from '../schema';
import { demoId, rng } from './demo-util';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const MIN_MS = 60_000;

export interface DiaryItem {
  ref: string;
  grams: number;
  quantity: number;
  unit: string;
  /** What the (sample) photo estimate called it, and its kind. */
  said: string;
  kind: ItemKind;
  /** Logged by scanning the pack (the toned milk only). */
  barcode?: boolean;
}

export interface DiaryMeal {
  key: string;
  meal: Meal;
  /** Local time, HH:MM. */
  at: string;
  source: 'search' | 'photo_ai';
  items: DiaryItem[];
  /** Days ago (0 = today in the member's time zone). */
  days: number[];
}

export interface Diary {
  handle: string;
  timeZone: string;
  meals: DiaryMeal[];
  /** A day's water: local time and millilitres; a few logs are skipped on some days. */
  water: [at: string, ml: number][];
  /** Extra water on these days (Karan's long runs). */
  extraWater?: { days: number[]; at: string; ml: number };
}

const ALL = Array.from({ length: 14 }, (_, i) => i);
const except = (...days: number[]) => ALL.filter((d) => !days.includes(d));

// The catalog foods used (source_ref → item builder).
const F = {
  idli: (n: number): DiaryItem => ({ ref: 'indb:ASC144', grams: Math.round(25.1 * n * 10) / 10, quantity: n, unit: 'idli', said: 'idli', kind: 'bread' }),
  sambar: (g: number): DiaryItem => ({ ref: 'indb:ASC167', grams: g, quantity: g, unit: 'g', said: 'sambar', kind: 'curry' }),
  filterCoffee: (): DiaryItem => ({ ref: 'recipe:filter_coffee', grams: 150, quantity: 1, unit: 'cup', said: 'filter coffee', kind: 'drink' }),
  rice: (g: number): DiaryItem => ({ ref: 'indb:ASC113', grams: g, quantity: g, unit: 'g', said: 'rice', kind: 'rice' }),
  avial: (g: number): DiaryItem => ({ ref: 'indb:ASC219', grams: g, quantity: g, unit: 'g', said: 'avial', kind: 'dry_dish' }),
  fishCurry: (g: number): DiaryItem => ({ ref: 'indb:ASC246', grams: g, quantity: g, unit: 'g', said: 'fish curry', kind: 'curry' }),
  appam: (): DiaryItem => ({ ref: 'indb:BFP153', grams: 152.9, quantity: 1, unit: 'appam', said: 'appam', kind: 'bread' }),
  puttu: (g: number): DiaryItem => ({ ref: 'indb:OSR105', grams: g, quantity: g, unit: 'g', said: 'puttu', kind: 'cereal' }),
  upma: (g: number): DiaryItem => ({ ref: 'indb:BFP039', grams: g, quantity: g, unit: 'g', said: 'upma', kind: 'dry_dish' }),
  curdRice: (g: number): DiaryItem => ({ ref: 'indb:ASC126', grams: g, quantity: 1, unit: 'plate', said: 'curd rice', kind: 'rice' }),
  chapati: (n: number): DiaryItem => ({ ref: 'indb:ASC096', grams: 36 * n, quantity: n, unit: 'chapati', said: 'chapati', kind: 'bread' }),
  dal: (g: number): DiaryItem => ({ ref: 'recipe:dal_tadka', grams: g, quantity: g, unit: 'g', said: 'dal', kind: 'curry' }),
  paneerCurry: (g: number): DiaryItem => ({ ref: 'indb:ASC195', grams: g, quantity: g, unit: 'g', said: 'paneer curry', kind: 'curry' }),
  dosa: (n: number): DiaryItem => ({ ref: 'fdc:2708347', grams: 80 * n, quantity: n, unit: 'dosa', said: 'dosa', kind: 'bread' }),
  banana: (): DiaryItem => ({ ref: 'fdc:173944', grams: 118, quantity: 1, unit: 'banana', said: 'banana', kind: 'fruit' }),
  tonedMilk: (g: number, unit: string): DiaryItem => ({ ref: 'off:8901262150064', grams: g, quantity: 1, unit, said: 'milk', kind: 'drink', barcode: true }),
  sprouts: (g: number): DiaryItem => ({ ref: 'indb:ASC259', grams: g, quantity: g, unit: 'g', said: 'sprouted moong salad', kind: 'salad' }),
  buttermilk: (): DiaryItem => ({ ref: 'fdc:2705393', grams: 244, quantity: 1, unit: 'glass', said: 'buttermilk', kind: 'drink' }),
  oatsPorridge: (g: number): DiaryItem => ({ ref: 'indb:ASC050', grams: g, quantity: g, unit: 'g', said: 'oats porridge', kind: 'cereal' }),
  rajma: (g: number): DiaryItem => ({ ref: 'indb:ASC165', grams: g, quantity: g, unit: 'g', said: 'rajma', kind: 'curry' }),
  kadhaiPaneer: (g: number): DiaryItem => ({ ref: 'indb:ASC226', grams: g, quantity: g, unit: 'g', said: 'kadhai paneer', kind: 'curry' }),
  alooParatha: (n: number): DiaryItem => ({ ref: 'indb:ASC098', grams: Math.round(93.4 * n * 10) / 10, quantity: n, unit: 'paratha', said: 'aloo paratha', kind: 'bread' }),
  curd: (g: number): DiaryItem => ({ ref: 'fdc:2259793', grams: g, quantity: g, unit: 'g', said: 'curd', kind: 'dairy' }),
  chole: (g: number): DiaryItem => ({ ref: 'indb:ASC162', grams: g, quantity: g, unit: 'g', said: 'chole', kind: 'curry' }),
  dates: (n: number): DiaryItem => ({ ref: 'fdc:168191', grams: 24 * n, quantity: n, unit: 'date', said: 'dates', kind: 'fruit' }),
  boiledEgg: (n: number): DiaryItem => ({ ref: 'fdc:2707154', grams: 50 * n, quantity: n, unit: 'egg', said: 'boiled egg', kind: 'protein' }),
  chai: (): DiaryItem => ({ ref: 'indb:ASC001', grams: 210.5, quantity: 1, unit: 'cup', said: 'chai', kind: 'drink' }),
  almonds: (g: number): DiaryItem => ({ ref: 'fdc:170567', grams: g, quantity: g, unit: 'g', said: 'almonds', kind: 'snack' }),
  poha: (g: number): DiaryItem => ({ ref: 'indb:BFP045', grams: g, quantity: g, unit: 'g', said: 'poha', kind: 'dry_dish' }),
  toast: (n: number): DiaryItem => ({ ref: 'fdc:174925', grams: 27 * n, quantity: n, unit: 'slice', said: 'toast', kind: 'bread' }),
  tomato: (g: number): DiaryItem => ({ ref: 'fdc:170457', grams: g, quantity: g, unit: 'g', said: 'tomato', kind: 'vegetable' }),
  oliveOil: (g: number): DiaryItem => ({ ref: 'fdc:171413', grams: g, quantity: 1, unit: 'tsp', said: 'olive oil', kind: 'condiment' }),
  coffee: (): DiaryItem => ({ ref: 'fdc:171890', grams: 150, quantity: 150, unit: 'ml', said: 'coffee', kind: 'drink' }),
  milk: (g: number): DiaryItem => ({ ref: 'fdc:746782', grams: g, quantity: g, unit: 'ml', said: 'milk', kind: 'dairy' }),
  lentils: (g: number): DiaryItem => ({ ref: 'fdc:172421', grams: g, quantity: g, unit: 'g', said: 'lentil stew', kind: 'curry' }),
  bread: (g: number): DiaryItem => ({ ref: 'fdc:2758993', grams: g, quantity: g, unit: 'g', said: 'bread', kind: 'bread' }),
  orange: (): DiaryItem => ({ ref: 'fdc:169097', grams: 140, quantity: 1, unit: 'orange', said: 'orange', kind: 'fruit' }),
  yogurt: (g: number): DiaryItem => ({ ref: 'fdc:2259793', grams: g, quantity: 1, unit: 'pot', said: 'yoghurt', kind: 'dairy' }),
  paella: (g: number): DiaryItem => ({ ref: 'fdc:2706723', grams: g, quantity: g, unit: 'g', said: 'paella', kind: 'rice' }),
  omelette: (g: number): DiaryItem => ({ ref: 'fdc:172185', grams: g, quantity: g, unit: 'g', said: 'omelette', kind: 'protein' }),
  lettuce: (g: number): DiaryItem => ({ ref: 'fdc:2346389', grams: g, quantity: g, unit: 'g', said: 'lettuce', kind: 'salad' }),
  salmon: (g: number): DiaryItem => ({ ref: 'fdc:175168', grams: g, quantity: g, unit: 'g', said: 'salmon', kind: 'protein' }),
  whiteRice: (g: number): DiaryItem => ({ ref: 'fdc:168878', grams: g, quantity: g, unit: 'g', said: 'rice', kind: 'rice' }),
  tuna: (): DiaryItem => ({ ref: 'fdc:334194', grams: 75, quantity: 1, unit: 'small can', said: 'tuna', kind: 'protein' }),
  strawberries: (g: number): DiaryItem => ({ ref: 'fdc:2346409', grams: g, quantity: g, unit: 'g', said: 'strawberries', kind: 'fruit' }),
  porridge: (g: number): DiaryItem => ({ ref: 'fdc:173905', grams: g, quantity: g, unit: 'g', said: 'porridge', kind: 'cereal' }),
  blueberries: (g: number): DiaryItem => ({ ref: 'fdc:2346411', grams: g, quantity: g, unit: 'g', said: 'blueberries', kind: 'fruit' }),
  tea: (): DiaryItem => ({ ref: 'fdc:173227', grams: 250, quantity: 1, unit: 'mug', said: 'tea', kind: 'drink' }),
  jacketPotato: (g: number): DiaryItem => ({ ref: 'fdc:170093', grams: g, quantity: g, unit: 'g', said: 'jacket potato', kind: 'vegetable' }),
  bakedBeans: (g: number): DiaryItem => ({ ref: 'fdc:2707390', grams: g, quantity: g, unit: 'g', said: 'baked beans', kind: 'curry' }),
  cheddar: (g: number): DiaryItem => ({ ref: 'fdc:328637', grams: g, quantity: g, unit: 'g', said: 'cheddar', kind: 'dairy' }),
  chicken: (g: number): DiaryItem => ({ ref: 'fdc:171477', grams: g, quantity: g, unit: 'g', said: 'chicken breast', kind: 'protein' }),
  eggSandwich: (): DiaryItem => ({ ref: 'fdc:2707280', grams: 200, quantity: 1, unit: 'sandwich', said: 'egg sandwich', kind: 'other' }),
  apple: (): DiaryItem => ({ ref: 'fdc:171688', grams: 182, quantity: 1, unit: 'apple', said: 'apple', kind: 'fruit' }),
  brownBread: (n: number): DiaryItem => ({ ref: 'fdc:172688', grams: 36 * n, quantity: n, unit: 'slice', said: 'wholemeal toast', kind: 'bread' }),
} as const;

export const DEMO_DIARIES: Diary[] = [
  {
    handle: 'divya.eats',
    timeZone: 'Asia/Kolkata',
    meals: [
      { key: 'idli-sambar', meal: 'breakfast', at: '07:45', source: 'search', items: [F.idli(3), F.sambar(150), F.filterCoffee()], days: [0, 1, 3, 4, 6, 8, 10, 12] },
      { key: 'appam', meal: 'breakfast', at: '08:00', source: 'search', items: [F.appam(), F.filterCoffee()], days: [2, 9] },
      { key: 'puttu-banana', meal: 'breakfast', at: '07:50', source: 'search', items: [F.puttu(150), F.banana(), F.filterCoffee()], days: [5, 11] },
      { key: 'upma', meal: 'breakfast', at: '08:10', source: 'search', items: [F.upma(160), F.filterCoffee()], days: [7, 13] },
      { key: 'rice-avial-sambar', meal: 'lunch', at: '13:00', source: 'photo_ai', items: [F.rice(180), F.avial(150), F.sambar(150)], days: [0, 1, 2, 4, 5, 7, 9, 11, 12] },
      { key: 'rice-fish-curry', meal: 'lunch', at: '13:10', source: 'photo_ai', items: [F.rice(180), F.fishCurry(150), F.avial(100)], days: [3, 10] },
      { key: 'curd-rice', meal: 'lunch', at: '13:20', source: 'search', items: [F.curdRice(216)], days: [6, 13] },
      { key: 'chapati-dal-lunch', meal: 'lunch', at: '13:30', source: 'search', items: [F.chapati(2), F.dal(150)], days: [8] },
      { key: 'banana', meal: 'snack', at: '16:30', source: 'search', items: [F.banana()], days: [1, 6] },
      { key: 'buttermilk', meal: 'snack', at: '16:15', source: 'search', items: [F.buttermilk()], days: [3, 9] },
      { key: 'milk', meal: 'snack', at: '16:30', source: 'search', items: [F.tonedMilk(155, 'cup')], days: [0, 4] },
      { key: 'chapati-dal', meal: 'dinner', at: '20:00', source: 'search', items: [F.chapati(2), F.dal(150)], days: [1, 5] },
      { key: 'chapati-paneer', meal: 'dinner', at: '20:10', source: 'search', items: [F.chapati(2), F.paneerCurry(150)], days: [2, 9] },
      { key: 'dosa-sambar', meal: 'dinner', at: '20:00', source: 'search', items: [F.dosa(2), F.sambar(150)], days: [3, 11] },
      { key: 'appam-fish', meal: 'dinner', at: '20:15', source: 'photo_ai', items: [F.appam(), F.fishCurry(150)], days: [4, 12] },
      { key: 'chapati-sprouts', meal: 'dinner', at: '19:50', source: 'search', items: [F.chapati(2), F.sprouts(150)], days: [6, 10] },
      { key: 'rice-avial-dinner', meal: 'dinner', at: '20:00', source: 'search', items: [F.rice(150), F.avial(120), F.sambar(120)], days: [7, 13] },
      { key: 'curd-rice-dinner', meal: 'dinner', at: '20:05', source: 'search', items: [F.curdRice(216)], days: [8] },
    ],
    water: [
      ['07:00', 250],
      ['10:00', 250],
      ['12:30', 250],
      ['15:30', 250],
      ['18:00', 250],
      ['21:00', 250],
    ],
  },
  {
    handle: 'karan.marathon',
    timeZone: 'Asia/Kolkata',
    meals: [
      { key: 'oats-banana-milk', meal: 'breakfast', at: '08:00', source: 'search', items: [F.oatsPorridge(300), F.banana(), F.tonedMilk(258, 'glass')], days: except(3, 10) },
      { key: 'poha-chai', meal: 'breakfast', at: '08:15', source: 'search', items: [F.poha(200), F.chai()], days: [3, 10] },
      { key: 'roti-dal-curd', meal: 'lunch', at: '13:15', source: 'search', items: [F.chapati(3), F.dal(200), F.curd(150)], days: [0, 1, 4, 6, 8, 11] },
      { key: 'aloo-paratha-curd', meal: 'lunch', at: '13:00', source: 'search', items: [F.alooParatha(2), F.curd(150)], days: [2, 9] },
      { key: 'chole-rice', meal: 'lunch', at: '13:20', source: 'photo_ai', items: [F.chole(200), F.rice(200)], days: [5, 12] },
      { key: 'kadhai-paneer-lunch', meal: 'lunch', at: '13:10', source: 'search', items: [F.kadhaiPaneer(200), F.chapati(3)], days: [3, 10] },
      { key: 'rajma-rice-lunch', meal: 'lunch', at: '13:30', source: 'photo_ai', items: [F.rajma(180), F.rice(200)], days: [7, 13] },
      { key: 'dates', meal: 'snack', at: '06:30', source: 'search', items: [F.dates(2)], days: [0, 7] },
      { key: 'chai-almonds', meal: 'snack', at: '16:30', source: 'search', items: [F.chai(), F.almonds(20)], days: [2, 9] },
      { key: 'rajma-rice', meal: 'dinner', at: '20:15', source: 'photo_ai', items: [F.rajma(180), F.rice(200)], days: [0, 1, 3, 5, 7, 8, 10, 12] },
      { key: 'dal-rice-egg', meal: 'dinner', at: '20:00', source: 'search', items: [F.dal(200), F.rice(200), F.boiledEgg(2)], days: [2, 9] },
      { key: 'paneer-roti', meal: 'dinner', at: '20:30', source: 'photo_ai', items: [F.kadhaiPaneer(200), F.chapati(3)], days: [4, 11] },
      { key: 'chole-roti', meal: 'dinner', at: '20:10', source: 'search', items: [F.chole(200), F.chapati(3)], days: [6, 13] },
    ],
    water: [
      ['05:45', 250],
      ['08:30', 500],
      ['11:00', 500],
      ['14:00', 500],
      ['17:00', 500],
      ['21:00', 250],
    ],
    // Long-run days (every seventh day, today's 21.2 km included).
    extraWater: { days: [0, 7], at: '09:30', ml: 750 },
  },
  {
    handle: 'lucia.walks',
    timeZone: 'Europe/Madrid',
    meals: [
      { key: 'tostada', meal: 'breakfast', at: '08:30', source: 'search', items: [F.toast(2), F.tomato(60), F.oliveOil(5), F.coffee(), F.milk(100)], days: except(6, 13) },
      { key: 'yogurt-strawberries', meal: 'breakfast', at: '09:30', source: 'search', items: [F.yogurt(125), F.strawberries(100), F.coffee(), F.milk(100)], days: [6, 13] },
      { key: 'lentejas', meal: 'lunch', at: '14:30', source: 'photo_ai', items: [F.lentils(250), F.bread(40)], days: [1, 3, 5, 8, 10, 12] },
      { key: 'paella', meal: 'lunch', at: '14:45', source: 'photo_ai', items: [F.paella(300), F.lettuce(50)], days: [6, 13] },
      { key: 'salmon-rice', meal: 'lunch', at: '14:30', source: 'search', items: [F.salmon(120), F.whiteRice(150), F.lettuce(40)], days: [2, 9] },
      { key: 'tuna-salad', meal: 'lunch', at: '14:15', source: 'search', items: [F.tuna(), F.lettuce(60), F.tomato(100), F.oliveOil(5)], days: [4, 11] },
      { key: 'omelette-salad', meal: 'lunch', at: '14:30', source: 'photo_ai', items: [F.omelette(120), F.lettuce(50), F.tomato(80), F.bread(40)], days: [0, 7] },
      { key: 'yogurt-orange', meal: 'snack', at: '17:30', source: 'search', items: [F.yogurt(125), F.orange()], days: except(6, 13) },
      { key: 'salmon-rice-dinner', meal: 'dinner', at: '21:15', source: 'search', items: [F.salmon(110), F.whiteRice(120)], days: [1, 8] },
      { key: 'omelette-dinner', meal: 'dinner', at: '21:00', source: 'search', items: [F.omelette(120), F.lettuce(50), F.tomato(80)], days: [2, 9] },
      { key: 'tomato-bread', meal: 'dinner', at: '21:30', source: 'search', items: [F.bread(60), F.tomato(100), F.oliveOil(5)], days: [3, 10] },
      { key: 'lentejas-dinner', meal: 'dinner', at: '21:15', source: 'search', items: [F.lentils(200), F.bread(30)], days: [4, 11] },
      { key: 'tuna-dinner', meal: 'dinner', at: '21:00', source: 'search', items: [F.tuna(), F.whiteRice(150), F.tomato(80)], days: [5, 12] },
      { key: 'light-dinner', meal: 'dinner', at: '21:30', source: 'search', items: [F.yogurt(125), F.bread(40), F.tomato(80)], days: [6, 13] },
    ],
    water: [
      ['08:00', 250],
      ['11:30', 500],
      ['14:00', 250],
      ['17:00', 500],
      ['21:00', 250],
    ],
  },
  {
    handle: 'maggie.lifts',
    timeZone: 'Europe/London',
    meals: [
      { key: 'porridge', meal: 'breakfast', at: '08:00', source: 'search', items: [F.porridge(250), F.milk(100), F.blueberries(50)], days: except(6, 13) },
      { key: 'egg-toast', meal: 'breakfast', at: '08:45', source: 'search', items: [F.boiledEgg(2), F.brownBread(2)], days: [6, 13] },
      { key: 'tea', meal: 'snack', at: '10:30', source: 'search', items: [F.tea(), F.milk(30)], days: ALL },
      { key: 'apple', meal: 'snack', at: '15:30', source: 'search', items: [F.apple()], days: [2, 9] },
      { key: 'jacket-potato', meal: 'lunch', at: '12:45', source: 'photo_ai', items: [F.jacketPotato(220), F.bakedBeans(130), F.cheddar(25)], days: [0, 1, 3, 5, 7, 8, 10, 12] },
      { key: 'egg-sandwich', meal: 'lunch', at: '12:30', source: 'search', items: [F.eggSandwich()], days: [2, 9] },
      { key: 'chicken-salad', meal: 'lunch', at: '13:00', source: 'search', items: [F.chicken(100), F.lettuce(50), F.tomato(80), F.brownBread(1)], days: [4, 11] },
      { key: 'sunday-chicken', meal: 'lunch', at: '13:30', source: 'photo_ai', items: [F.chicken(120), F.jacketPotato(200)], days: [6, 13] },
      { key: 'salmon-potato', meal: 'dinner', at: '18:30', source: 'photo_ai', items: [F.salmon(130), F.jacketPotato(180)], days: [1, 8] },
      { key: 'chicken-rice', meal: 'dinner', at: '18:15', source: 'search', items: [F.chicken(110), F.whiteRice(150)], days: [2, 9] },
      { key: 'beans-toast', meal: 'dinner', at: '18:00', source: 'search', items: [F.bakedBeans(200), F.brownBread(2)], days: [3, 10] },
      { key: 'omelette-toast', meal: 'dinner', at: '18:30', source: 'search', items: [F.omelette(120), F.brownBread(1)], days: [4, 11] },
      { key: 'salmon-rice', meal: 'dinner', at: '18:20', source: 'search', items: [F.salmon(120), F.whiteRice(150)], days: [5, 12] },
      { key: 'egg-sandwich-dinner', meal: 'dinner', at: '18:00', source: 'search', items: [F.eggSandwich()], days: [6, 13] },
    ],
    water: [
      ['09:00', 250],
      ['12:00', 250],
      ['15:00', 250],
      ['19:00', 250],
    ],
  },
];

/** Every catalog food the diaries use. */
export const DEMO_FOOD_REFS: string[] = [...new Set(DEMO_DIARIES.flatMap((d) => d.meals.flatMap((m) => m.items.map((i) => i.ref))))];

/** The UTC instant of a local date and time in a time zone. */
export function atLocal(localDate: string, hhmm: string, timeZone: string): Date {
  const [y, mo, d] = localDate.split('-').map(Number) as [number, number, number];
  const [h, mi] = hhmm.split(':').map(Number) as [number, number];
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offset = (t: number) => {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
        .formatToParts(new Date(t))
        .map((p) => [p.type, p.value]),
    );
    return Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!) - t;
  };
  let t = wall - offset(wall);
  t = wall - offset(t);
  return new Date(t);
}

/** The usual-portion moving average `FoodService.learnPortion` keeps (70% old, 30% new, one decimal). */
export function learnPortions(confirmed: readonly { foodId: string; grams: number }[]): Map<string, { grams: number; times: number }> {
  const out = new Map<string, { grams: number; times: number }>();
  for (const c of confirmed) {
    const cur = out.get(c.foodId);
    out.set(c.foodId, cur ? { grams: Math.round((cur.grams * 0.7 + c.grams * 0.3) * 10) / 10, times: cur.times + 1 } : { grams: c.grams, times: 1 });
  }
  return out;
}

export interface DemoFoodMade {
  members: number;
  entries: number;
  photoMeals: number;
  water: number;
  portions: number;
}

/**
 * Writes the diaries for the members in `ids` (handle → id; members missing
 * there are skipped). Their earlier diary rows went with them (cascade).
 * `showcase` always has something logged today: when the run is before their
 * first meal, the pre-run dates are logged a few minutes ago.
 */
export async function seedDemoFood(tx: Tx, ids: Record<string, string>, now: number, showcase?: string): Promise<DemoFoodMade> {
  const made: DemoFoodMade = { members: 0, entries: 0, photoMeals: 0, water: 0, portions: 0 };
  const rows = await tx.select().from(foods).where(inArray(foods.sourceRef, DEMO_FOOD_REFS));
  const byRef = new Map(rows.map((f) => [f.sourceRef!, f]));
  if (!byRef.size) {
    console.log('Sample food diaries: the food catalog is not seeded yet (run the base seed first), so no diaries.');
    return made;
  }

  for (const diary of DEMO_DIARIES) {
    const ownerId = ids[diary.handle];
    if (!ownerId) continue;
    const tz = diary.timeZone;
    const today = localDateOf(new Date(now), tz);
    const entries: (typeof foodEntries.$inferInsert)[] = [];
    const estimates: (typeof aiFoodEstimates.$inferInsert)[] = [];
    const confirmed: { at: number; foodId: string; grams: number }[] = [];
    const r = rng(`food:${diary.handle}`);

    for (const m of diary.meals) {
      if (!m.items.every((i) => byRef.has(i.ref))) continue;
      for (const day of [...m.days].sort((a, b) => b - a)) {
        const localDate = addDays(today, -day);
        let eaten = atLocal(localDate, m.at, tz);
        let logged = new Date(eaten.getTime() + 4 * MIN_MS);
        if (logged.getTime() > now) {
          // Not eaten yet today, except the showcase member's pre-run dates when nothing else is logged yet.
          if (!(diary.handle === showcase && m.key === 'dates')) continue;
          logged = new Date(now - 6 * MIN_MS);
          eaten = new Date(now - 10 * MIN_MS);
        }
        const photo = m.source === 'photo_ai';
        // A photo estimate's portions vary a little from day to day (to 5 g); searched portions are the measure.
        const grams = m.items.map((i) => (photo ? Math.max(5, Math.round((i.grams * (0.9 + r() * 0.2)) / 5) * 5) : i.grams));
        const estimateId = photo ? demoId(`food-estimate:${diary.handle}:${m.key}:${day}`) : null;
        if (photo) {
          const items: StoredItem[] = m.items.map((it, k) => ({
            name: it.said[0]!.toUpperCase() + it.said.slice(1),
            localName: null,
            preparation: null,
            kind: it.kind,
            names: [it.said],
            foodId: byRef.get(it.ref)!.id,
            matchScore: 0.92,
            alternativeIds: [],
            grams: { low: Math.round(grams[k]! * 0.8), likely: grams[k]!, high: Math.round(grams[k]! * 1.2) },
            basis: `about ${grams[k]} g from the photo`,
            household: null,
            personalDefault: false,
            fatLevel: it.kind === 'curry' || it.kind === 'dry_dish' ? 'normal' : 'none',
            confidence: 'medium',
          }));
          const output: StoredMeal = {
            v: 2,
            input: 'photo',
            meal: m.meal,
            notFood: false,
            items,
            photoIssues: [],
            questions: [],
            answers: {},
            eaten: null,
            recognition: { sample: true, note: 'A sample estimate written by the demo seed: no photo was taken and no AI model was called.' },
          };
          estimates.push({ id: estimateId!, ownerId, inputType: 'photo', photoKey: null, model: 'sample', output, confirmed: true, createdAt: new Date(eaten.getTime() + MIN_MS) });
          made.photoMeals++;
        }
        m.items.forEach((it, k) => {
          const food = byRef.get(it.ref)!;
          const g = grams[k]!;
          const n = nutrientsForGrams(
            { kcal: food.kcalPer100g, proteinG: food.proteinPer100g, carbsG: food.carbsPer100g, fatG: food.fatPer100g, fiberG: food.fiberPer100g },
            g,
          );
          entries.push({
            id: demoId(`food-entry:${diary.handle}:${m.key}:${day}:${k}`),
            ownerId,
            idempotencyKey: `demo-food-${m.key}-${day}-${k}`,
            localDate,
            meal: m.meal,
            eatenAt: eaten,
            foodId: food.id,
            name: food.name,
            quantity: photo ? g : it.quantity,
            unit: photo ? 'g' : it.unit,
            grams: g,
            kcal: n.kcal,
            proteinG: n.proteinG,
            carbsG: n.carbsG,
            fatG: n.fatG,
            fiberG: n.fiberG ?? null,
            source: photo ? 'photo_ai' : it.barcode ? 'barcode' : 'search',
            isEstimate: photo,
            aiEstimateId: estimateId,
            note: null,
            createdAt: new Date(logged.getTime() + k * 1000),
            updatedAt: new Date(logged.getTime() + k * 1000),
          });
          if (photo) confirmed.push({ at: logged.getTime() + k, foodId: food.id, grams: g });
        });
      }
    }

    // Water: most logs every day; today only what is already past.
    const water: (typeof waterLogs.$inferInsert)[] = [];
    for (const day of ALL) {
      const localDate = addDays(today, -day);
      const logs = [...diary.water, ...(diary.extraWater?.days.includes(day) ? [[diary.extraWater.at, diary.extraWater.ml] as [string, number]] : [])];
      logs.forEach(([at, ml], i) => {
        if (i > 0 && r() < 0.12) return;
        const t = atLocal(localDate, at, tz).getTime();
        if (t > now) return;
        water.push({ id: demoId(`water:${diary.handle}:${day}:${i}`), ownerId, idempotencyKey: `demo-water-${day}-${i}`, localDate, ml, createdAt: new Date(t) });
      });
    }
    if (diary.handle === showcase && !water.some((w) => w.localDate === today)) {
      water.push({ id: demoId(`water:${diary.handle}:0:early`), ownerId, idempotencyKey: 'demo-water-0-early', localDate: today, ml: 250, createdAt: new Date(now - 8 * MIN_MS) });
    }

    if (estimates.length) await tx.insert(aiFoodEstimates).values(estimates);
    for (let i = 0; i < entries.length; i += 200) await tx.insert(foodEntries).values(entries.slice(i, i + 200));
    if (water.length) await tx.insert(waterLogs).values(water);
    // Usual portions, as the confirmed photo estimates taught them (oldest first).
    const portions = learnPortions(confirmed.sort((a, b) => a.at - b.at));
    if (portions.size) {
      await tx.insert(userFoodPortions).values([...portions].map(([foodId, p]) => ({ userId: ownerId, foodId, grams: p.grams, times: p.times, updatedAt: new Date(now - 5 * MIN_MS) })));
    }
    made.members++;
    made.entries += entries.length;
    made.water += water.length;
    made.portions += portions.size;
  }
  return made;
}
