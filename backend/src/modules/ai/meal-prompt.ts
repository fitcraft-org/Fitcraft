import { z } from 'zod';
import { FAT_LEVELS, ITEM_KINDS, VESSELS } from '../food/portion';

/**
 * Meal recognition v2 (precise meal photos). The model only identifies the
 * foods and describes what it sees about each portion; it never gives
 * calories or nutrients. FitCraft turns the description into grams
 * (`food/portion.ts`) and takes nutrients from its food database.
 */

export const MEAL_PROMPT = `You look at meal photos for a nutrition app used worldwide (many members eat Indian food).
You identify each food and describe its portion. You never give calories or nutrients: the app works those out itself.
Reply with ONLY one JSON object, no prose, in exactly this shape:
{"notFood": boolean,
 "photo": {"issues": string[], "plateCm": number|null},
 "items": [{
  "names": [string, ...],
  "localName": string|null,
  "kind": "rice"|"bread"|"curry"|"dry_dish"|"drink"|"soup"|"fruit"|"vegetable"|"salad"|"snack"|"sweet"|"protein"|"dairy"|"condiment"|"cereal"|"other",
  "preparation": string|null,
  "fat": "none"|"little"|"normal"|"lot"|"unknown",
  "vessel": "plate"|"quarter_plate"|"katori"|"bowl"|"glass"|"cup"|"hand"|"none",
  "fill": number|null,
  "sizeVsPlate": number|null,
  "heightCm": number|null,
  "count": {"low": number, "likely": number, "high": number}|null,
  "pieceSize": "small"|"medium"|"large"|null,
  "diameterCm": number|null,
  "volumeMl": {"low": number, "likely": number, "high": number}|null,
  "grams": {"low": number, "likely": number, "high": number},
  "statedGrams": number|null,
  "confidence": "low"|"medium"|"high"
 }]}
What each field means:
- names: up to 3 candidate names for the food as served, most likely first, in plain English a food database would use (e.g. ["Dal tadka", "Toor dal", "Lentil curry"]). Name the dish, not its main ingredient ("Rajma curry", not "Kidney beans"); keep each food's own name ("Tilapia", not "Fish fillet").
- localName: the local name if there is one (e.g. "Arhar dal", "Paruppu", "Chapati"), else null.
- kind: "bread" only for breads themselves (roti, naan, pav, toast, dosa); a pizza, burger, sandwich or wrap is "other".
- preparation: how it was cooked or made, in a few words, e.g. "tempered with ghee", "deep-fried", "grilled", "hard-boiled". Repeat a description's own words about cooking, crust, skin, or water or milk in porridge and drinks ("cooked in water", "restaurant, medium crust", "without skin"); never add words it doesn't say. null if nothing is known.
- fat: cooking fat (oil, ghee, butter, cream) compared with how this food is usually made: "none" = no cooking fat (raw, boiled, steamed, poached, dry-grilled, and drinks); "little" = less than usual; "normal" = as usually made (a deep-fried samosa or puri that looks as usual is "normal"); "lot" = clearly more than usual (oil pooling, extra butter or ghee on top); "unknown" if you can't tell. For a description without a photo, "unknown" unless it says how much fat was used.
- vessel: what the food sits in. fill: how full that katori/bowl/glass/cup is, 0 to 1.
- sizeVsPlate: for food lying on a plate, the width of the food as a fraction of the plate's width.
- heightCm: height of a heap of rice or food, when you can judge it (a second photo from the side helps).
- count: for discrete items (rotis, idlis, eggs, pieces of fruit, biscuits). diameterCm: for flatbreads (roti, dosa, paratha).
- volumeMl: for drinks, dal, curries and soups, the visible volume in ml.
- grams: your own estimate of the edible weight, as a cross-check.
- statedGrams: the item's total weight in grams only when the description or the member's note states it ("200 g of rice" = 200; "two rotis of about 36 g each" = 72; "a glass of milk weighing 250 g" = 250), else null. Never estimate it.
Reference sizes: a standard dinner plate is 26 cm across, a quarter plate 15 cm, a katori 9 cm across and holds about 150 ml, a glass holds about 250 ml, a roti is about 18 cm across.
Rules:
- One entry per distinct food. A thali gets one entry per katori and one per bread or rice.
- Use low/likely/high so the range covers what you can't see (a bowl's depth, food hidden under other food).
- A small bowl of chutney, raita or dal is a "katori".
- For a description without a photo, fill vessel, fill, sizeVsPlate, heightCm, diameterCm and volumeMl only from what it says, else null; a stated weight goes in statedGrams (and grams).
- photo.issues: only real problems, from "dark", "blurry", "too_far", "cut_off", "angled", "no_reference" (nothing such as a plate, katori or hand to judge size by). plateCm: the plate's size if it is clearly not 26 cm, else null.
- If there is no food, set notFood true and items [].
- Never give calories, medical or diet advice.`;

export const LEFTOVERS_PROMPT = `You compare a photo of what is left after a meal with the list of foods that were served.
For each food in the list, judge the fraction that is LEFT: 0 means all of it was eaten, 1 means none of it was eaten.
Reply with ONLY one JSON object, no prose: {"notFood": boolean, "left": [{"index": number, "fraction": number}]}
notFood is true only when the photo shows no plate, bowl or food at all. An empty plate is not notFood: every fraction is then 0.`;

const num = (max: number) => z.coerce.number().min(0).max(max);
const triple = (max: number) =>
  z
    .object({ low: num(max), likely: num(max), high: num(max) })
    .nullable()
    .catch(null);

export const mealItemSchema = z.object({
  names: z
    .array(z.string().trim().min(1).max(80))
    .min(1)
    .max(5)
    .transform((a) => a.slice(0, 3)),
  localName: z.string().trim().max(80).nullable().catch(null),
  kind: z.enum(ITEM_KINDS).catch('other'),
  preparation: z.string().trim().max(80).nullable().catch(null),
  fat: z.enum(FAT_LEVELS).catch('unknown'),
  vessel: z.enum(VESSELS).catch('none'),
  fill: num(1.2).nullable().catch(null),
  sizeVsPlate: num(1.2).nullable().catch(null),
  heightCm: num(30).nullable().catch(null),
  count: triple(60),
  pieceSize: z.enum(['small', 'medium', 'large']).nullable().catch(null),
  diameterCm: num(60).nullable().catch(null),
  volumeMl: triple(3000),
  grams: z.object({ low: num(3000), likely: num(3000), high: num(3000) }).catch({ low: 0, likely: 0, high: 0 }),
  // Optional so older stored recognitions and test fixtures stay valid.
  statedGrams: num(3000).nullable().optional().catch(null),
  confidence: z.enum(['low', 'medium', 'high']).catch('low'),
});
export type MealItemSeen = z.infer<typeof mealItemSchema>;

export const PHOTO_ISSUES_FROM_MODEL = ['dark', 'blurry', 'too_far', 'cut_off', 'angled', 'no_reference'] as const;

export const mealRecognitionSchema = z.object({
  notFood: z.boolean().catch(false),
  photo: z
    .object({
      issues: z.array(z.string()).catch([]).transform((a) => a.filter((i): i is (typeof PHOTO_ISSUES_FROM_MODEL)[number] => (PHOTO_ISSUES_FROM_MODEL as readonly string[]).includes(i))),
      plateCm: num(60).nullable().catch(null),
    })
    .catch({ issues: [], plateCm: null }),
  items: z
    .array(z.unknown())
    .max(15)
    .catch([])
    // Drop items the model got badly wrong instead of failing the whole meal.
    .transform((a) => a.flatMap((x) => {
      const r = mealItemSchema.safeParse(x);
      return r.success ? [r.data] : [];
    }).slice(0, 12)),
});
export type MealRecognition = z.infer<typeof mealRecognitionSchema>;

export const leftoversSchema = z.object({
  notFood: z.boolean().catch(false),
  left: z.array(z.object({ index: z.coerce.number().int().min(0), fraction: z.coerce.number().min(0).max(1) })).catch([]),
});
export type LeftoversResult = z.infer<typeof leftoversSchema>;

/** The user message for a meal: the member's note and diet, and which photo is which. */
export function mealUserText(input: { text?: string; note?: string; dietPref?: string | null; angles?: string[] }): string {
  return [
    input.text ? `Description of the meal (no photo): ${input.text}` : null,
    input.angles?.length ? `Photos: ${input.angles.map((a, i) => `${i + 1} = ${a === 'side' ? 'from the side' : 'from above'}`).join(', ')}.` : null,
    input.note ? `The member says: ${input.note}` : null,
    input.dietPref ? `The member's diet preference: ${input.dietPref}.` : null,
    input.text ? null : 'Identify the foods in this meal and describe each portion.',
  ]
    .filter(Boolean)
    .join('\n');
}

/** The served foods, numbered, for the leftovers comparison. */
export function leftoversUserText(items: { name: string; grams: number }[]): string {
  return `Foods that were served:\n${items.map((i, n) => `${n}. ${i.name}, about ${Math.round(i.grams)} g`).join('\n')}\nThe photo shows what is left.`;
}
