import type { Database } from '../db/client';
import { buildCatalog, seedFoods } from '../db/seed/foods-catalog';
import { REF_FOODS } from '../modules/food/questions';

/** A small slice of the real food database (real USDA / INDB / recipe values) for tests. */
export const TEST_FOOD_REFS = [
  'indb:ASC096', // Chapati/Roti
  'recipe:dal_tadka',
  'indb:ASC113', // Boiled rice
  'fdc:168878', // Rice, white, long-grain, cooked
  'indb:ASC282', // Rice kheer
  'indb:ASC001', // Hot tea (Garam Chai)
  'fdc:2708347', // Dosa, plain
  'indb:ASC167', // Sambar
  'fdc:173944', // Bananas, raw
  'fdc:2709130', // Vada
  'fdc:169260', // Okra, raw
  'fdc:169261', // Okra, cooked
  'indb:BFP269', // Okra fry (Bhindi sabzi)
  'indb:ASC240', // Chicken curry
  'fdc:2706437', // Chicken curry (FNDDS)
  'fdc:172437', // Pigeon peas, cooked
  'indb:OSR112', // Pav bhaji
  'indb:OSR097', // Pav bhaji masala
  'fdc:2707654', // Roll, white, soft (pav)
  'fdc:172793', // Rolls, dinner, plain
  'fdc:2709168', // Lemon, raw
  'fdc:167746', // Lemons, raw, without peel
  'fdc:167747', // Lemon juice, raw
  'indb:ASC511', // Sweet lemon pickle
  'indb:BFP595', // Lemon green chilli pickle
  'indb:ASC493', // Lemon squash
  'fdc:170000', // Onions, raw
  ...Object.values(REF_FOODS),
];

export async function seedTestFoods(db: Database, refs: string[] = TEST_FOOD_REFS) {
  const want = new Set(refs);
  return seedFoods(db, buildCatalog().filter((f) => want.has(f.ref)));
}
