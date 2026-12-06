import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { type Database, InjectDb } from '../../db/db.module';
import type { ItemKind } from './portion';

/**
 * Matches what the AI saw to the food database: trigram similarity
 * (pg_trgm) over food names, local names and the synonyms table (Indian
 * languages, English names, spelling variants), then a score with these
 * rules, in order of strength:
 *
 * 1. An exact match of the item's own name or local name (a name, synonym
 *    or local name equal to it, or a database name whose head is that word:
 *    "Lemons, raw" for "lemon") beats a food that merely contains the word
 *    ("Pav bhaji" for "pav"). Containment counts for less than a full match.
 * 2. The food group must fit the kind of item seen. For bread and fruit it is
 *    strict: a bread item never becomes a dish, a fruit never a juice.
 * 3. Condiments (pickles, chutneys, sauces, squashes, jams, spice mixes) need
 *    the item to say so; otherwise the fresh food wins ("lemon" is not
 *    "sweet lemon pickle").
 * 4. Only then: for cooked kinds of item, a dish as eaten is preferred over a
 *    raw or dry ingredient, unless the ingredient is an exact match.
 * 5. How it was cooked must agree: "grilled tilapia" is the cooked fish (dry
 *    heat), not the raw one; "boiled potatoes" not baked ones. Words the
 *    item uses that the record also names ("made with water", "restaurant,
 *    medium crust") break ties between records of the same food.
 *
 * USDA names put the food first and its kind after ("Pizza, cheese, …",
 * "Fish, tilapia, cooked, dry heat"), so a record counts as an exact match
 * when it names the same food in any order (see `sameFood`). Candidates are
 * ranked on the unclamped score, so ties at the top still break on the
 * finer rules.
 *
 * The best candidate wins if it scores at least MIN_SCORE.
 */

export const MIN_SCORE = 0.45;

/** Food groups that fit each kind of item the model reports. */
export const KIND_CATEGORIES: Record<ItemKind, string[]> = {
  rice: ['grain', 'dish'],
  bread: ['bread', 'grain', 'snack'],
  curry: ['dish', 'legume', 'soup', 'meat', 'fish', 'egg', 'vegetable', 'dairy'],
  dry_dish: ['dish', 'vegetable', 'meat', 'fish', 'legume', 'egg', 'snack', 'grain'],
  drink: ['drink', 'dairy', 'fruit'],
  soup: ['soup', 'dish', 'drink'],
  fruit: ['fruit'],
  vegetable: ['vegetable', 'dish'],
  salad: ['vegetable', 'dish', 'fruit', 'legume'],
  snack: ['snack', 'dish', 'bread', 'sweet', 'nut'],
  sweet: ['sweet', 'dairy', 'bread', 'snack'],
  protein: ['meat', 'fish', 'egg', 'legume', 'dairy', 'dish'],
  dairy: ['dairy', 'drink', 'sweet'],
  condiment: ['condiment', 'fat', 'sweet'],
  cereal: ['grain', 'dairy'],
  other: [],
};
/** Kinds whose food group is not negotiable. */
const STRICT_KINDS = new Set<ItemKind>(['bread', 'fruit']);
/** Kinds that are cooked dishes, where a raw or dry ingredient is the wrong record. */
const COOKED_KINDS = new Set<ItemKind>(['rice', 'bread', 'curry', 'dry_dish', 'soup', 'snack', 'sweet', 'protein', 'cereal']);
/** Dishes a model may call "bread" (a pizza slice, a sandwich): allowed for bread items. */
const BREAD_DISH = /\b(pizza|sandwich|burger|hamburger|cheeseburger|wrap|toast|burrito|taco|quesadilla|kathi|frankie|dosa|uttapam|uthappam|kulcha|bun|bagel)\b/i;

export interface MatchCandidate {
  foodId: string;
  name: string;
  category: string | null;
  dataSource: string;
  /** The searched term (normalised) and its rank among the item's names (3 = the local name). */
  term: string;
  candidateIndex: number;
  /** Similarity of the whole name to the term (pg_trgm `similarity`). */
  full: number;
  /** Best similarity of the term to any part of the name (`word_similarity`): containment. */
  partial: number;
  /** A name, synonym or local name equal to the term. */
  exact: boolean;
}

export interface MatchContext {
  kind: ItemKind;
  hasLocalName: boolean;
  /** The item's names, local name and preparation, for the condiment rule. */
  itemText: string;
}

export interface MatchResult {
  foodId: string | null;
  score: number;
  /** Other good candidates, best first (for "swap food"). */
  alternatives: string[];
}

const CANDIDATE_WEIGHT = [1, 0.92, 0.86, 0.95];
/** Containment ("pav" inside "pav bhaji") counts for less than a full match. */
const PARTIAL_WEIGHT = 0.8;
const RAW = /,\s*raw\b|\braw,|\bmature seeds, raw\b/i;
const NOT_AS_EATEN = /\b(dry|dried|uncooked|unprepared|flour|powder|mix|premix|concentrate|dehydrated)\b/i;
const CONDIMENT_WORDS = /\b(pickles?|achaar|achar|aachar|chutney|chammanthi|pachadi|sauce|ketchup|dip|dressing|jam|jelly|murabba|marmalade|squash|preserves?|syrup|masala|powder|spice|spread|relish|vinegar|paste|thokku)\b/i;
const SWEET_PRESERVE = /\b(jam|jelly|murabba|marmalade|squash|preserves?|syrup|candy)\b/i;

/** "Lemons, raw" → "lemons"; "Chapati/Roti" → ["chapati", "roti"]. */
function heads(name: string): string[] {
  const first = name.toLowerCase().split(',')[0]!.replace(/\([^)]*\)/g, '').trim();
  return first.split('/').map((h) => h.trim()).filter(Boolean);
}
const samePlural = (a: string, b: string) => a === b || a === `${b}s` || a === `${b}es` || b === `${a}s` || b === `${a}es`;

/** True when the food is a condiment-like record (pickle, chutney, sauce, squash, jam, spice mix). */
export function isCondimentFood(c: Pick<MatchCandidate, 'name' | 'category'>): boolean {
  if (c.category === 'condiment') return true;
  return (c.category === 'sweet' || c.category === 'drink') && SWEET_PRESERVE.test(c.name);
}

// ---------------------------------------------------------------- words

type Method = 'raw' | 'cooked' | 'dry' | 'moist' | 'fried';
/** Cooking words and the family they belong to ("dry heat" is grilling, roasting, baking). */
const METHODS: Record<string, Method> = {
  raw: 'raw',
  uncooked: 'raw',
  cooked: 'cooked',
  grilled: 'dry',
  grill: 'dry',
  roasted: 'dry',
  roast: 'dry',
  broiled: 'dry',
  baked: 'dry',
  tandoori: 'dry',
  barbecued: 'dry',
  bbq: 'dry',
  toasted: 'dry',
  dryheat: 'dry',
  boiled: 'moist',
  poached: 'moist',
  steamed: 'moist',
  stewed: 'moist',
  braised: 'moist',
  simmered: 'moist',
  moistheat: 'moist',
  fried: 'fried',
  fry: 'fried',
  sauteed: 'fried',
  breaded: 'fried',
  battered: 'fried',
};
/** Words that don't change which food it is (sizes, cuts, styles, USDA filler). */
const NOISE = new Set(
  'a an and or of in on the with from to as made style styled type types all variety varieties nfs ns plain regular quick fresh whole hard soft deep pan stir oven home homemade boneless skinless meat only flesh broiler broilers fryer fryers mature seed seeds piece pieces slice slices sliced chopped diced cut fillet fillets large medium small mini size serving bowl plate katori cup glass portion enriched unenriched without'.split(' '),
);
/** A first USDA segment that only names the group ("Fish, tilapia"). */
const CLASS_NOUNS = new Set(['fish', 'cereals', 'spices', 'nuts', 'beverages', 'snacks', 'fast foods', 'candies', 'crustaceans', 'mollusks', 'game meat']);

/** Plural to singular for matching only ("potatoes" = "potato", "beans" = "bean"). */
function stem(w: string): string {
  if (w.length <= 3 || w.endsWith('ss')) return w;
  if (w.endsWith('ies')) return `${w.slice(0, -3)}y`;
  if (w.endsWith('oes')) return w.slice(0, -2);
  if (w.endsWith('s')) return w.slice(0, -1);
  return w;
}

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bdry heat\b/g, 'dryheat')
    .replace(/\bmoist heat\b/g, 'moistheat')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(stem);
}
/** A name without its cooking and filler words, in its own order: "grilled chicken breast" → "chicken breast". */
export function coreTerm(term: string): string {
  return term
    .split(/[^\p{L}\p{N}']+/u)
    .filter((w) => w && !METHODS[stem(w.toLowerCase())] && !NOISE.has(stem(w.toLowerCase())))
    .join(' ');
}

/** The words that name the food: no cooking words, no filler. */
const foodWords = (text: string) => new Set(tokens(text).filter((w) => !METHODS[w] && !NOISE.has(w) && w.length > 1));
const methodWords = (text: string) => tokens(text).filter((w) => !!METHODS[w]);
const methodsOf = (text: string) => new Set(tokens(text).flatMap((w) => (METHODS[w] ? [METHODS[w]] : [])));

/**
 * True when a record names the same food as the term, in any order: every
 * food word of the term is in the record's name, and the record's own
 * identity (its first two comma segments, without a group word like "Fish")
 * is all in the term. "Cheese pizza" = "Pizza, cheese, from restaurant…";
 * "Grilled tilapia" = "Fish, tilapia, cooked, dry heat"; "Grilled chicken
 * breast" = "Chicken, broilers or fryers, breast, meat only, cooked, roasted";
 * but "Pav" is not "Pav bhaji" and "Rice" is not "Rice, white".
 */
export function sameFood(term: string, name: string): boolean {
  const want = foodWords(term);
  if (!want.size) return false;
  const all = foodWords(name);
  if (![...want].every((w) => all.has(w))) return false;
  const identity = identityWords(name);
  return identity.size > 0 && [...identity].every((w) => want.has(w));
}

/** The words of a record's first two comma segments, without a group word ("Fish, tilapia" → tilapia). */
function identityWords(name: string): Set<string> {
  const segs = name.toLowerCase().replace(/\([^)]*\)/g, ' ').split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  const idSegs = segs.length > 1 && CLASS_NOUNS.has(segs[0]!) ? segs.slice(1, 2) : segs.slice(0, 2);
  return foodWords(idSegs.join(' '));
}

const STOP = new Set('a an and or of in on the with from to as made style type all nfs ns'.split(' '));
/** Every word but filler and cooking words, sizes included ("medium crust"). */
const qualifierWords = (text: string) => new Set(tokens(text).filter((w) => !STOP.has(w) && !METHODS[w] && w.length > 1));

/** Words in the record beyond its identity that the item also uses ("water", "restaurant", "medium crust"). */
function sharedQualifiers(name: string, itemText: string): number {
  const identity = identityWords(name);
  const item = qualifierWords(itemText);
  let n = 0;
  for (const w of qualifierWords(name)) if (!identity.has(w) && item.has(w)) n++;
  return n;
}

const NO_SKIN = /\b(skinless|without skin|skin removed|no skin|skin not eaten)\b/i;
const WITH_SKIN = /\b(with skin|and skin|skin eaten)\b/i;
const WATER = /\b(with|in) water\b|\bwater[- ]based\b/i;
const SETTING = /\b(restaurant|fast foods?|chinese|mexican|italian|thai|japanese|school|frozen|canned|infant|baby food|toddler|commercial|ready-to-serve|from mix|prepared from)\b/gi;
const EATING_OUT = /\b(restaurant|fast food|takeaway|takeout|take-away|hotel|dhaba|street food|cafe|canteen)\b/i;
const MILK = /\b(with|in) (whole |skim |skimmed |low ?fat |reduced fat |2% |toned )?milk\b/i;

/** The finer rules: cooking method, skin, water or milk, shared words. A factor and a bonus. */
function preparationFit(name: string, ctx: MatchContext, rawCounted = false): { factor: number; bonus: number } {
  const itemMethods = methodsOf(ctx.itemText);
  const foodMethods = methodsOf(name);
  let factor = 1;
  let bonus = 0;
  const itemCooked = [...itemMethods].some((m) => m !== 'raw');
  if (foodMethods.has('raw') && itemCooked && !itemMethods.has('raw')) factor *= rawCounted ? 1 : 0.7;
  else if (itemMethods.size && foodMethods.size) {
    const specific = (set: Set<Method>) => [...set].filter((m) => m === 'dry' || m === 'moist' || m === 'fried');
    const a = specific(itemMethods);
    const b = specific(foodMethods);
    // The same word ("boiled" and "boiled") over the same family ("boiled" and "stewed").
    const sameWord = methodWords(ctx.itemText).some((w) => w !== 'cooked' && methodWords(name).includes(w));
    if (itemMethods.has('raw') && foodMethods.has('raw')) bonus += 0.04;
    else if (a.some((m) => b.includes(m))) bonus += sameWord ? 0.05 : 0.03;
    else if (a.length && b.length) factor *= 0.85;
    else if (foodMethods.has('cooked') && itemCooked) bonus += 0.02;
  }
  if ((NO_SKIN.test(ctx.itemText) && WITH_SKIN.test(name) && !NO_SKIN.test(name)) || (WITH_SKIN.test(ctx.itemText) && NO_SKIN.test(name))) factor *= 0.85;
  if ((WATER.test(ctx.itemText) && MILK.test(name)) || (MILK.test(ctx.itemText) && WATER.test(name))) factor *= 0.85;
  bonus += Math.min(2, sharedQualifiers(name, ctx.itemText)) * 0.04;
  // A record for a particular setting ("Chinese restaurant", "fast foods", "canned") only when the item says so.
  const settings = new Set([...name.toLowerCase().matchAll(SETTING)].map((m) => (m[1]!.startsWith('fast food') ? 'restaurant' : m[1]!)));
  const said = ctx.itemText.toLowerCase();
  const says = (w: string) => (w === 'restaurant' ? EATING_OUT.test(said) : said.includes(w));
  bonus -= Math.min(2, [...settings].filter((w) => !says(w)).length) * 0.04;
  return { factor, bonus };
}

/** The ranking score: like `scoreCandidate` but not clamped, so ties at the top still break. */
export function rankScore(c: MatchCandidate, ctx: MatchContext): number {
  const exact = c.exact || heads(c.name).some((h) => samePlural(h, c.term)) || sameFood(c.term, c.name);
  let s = exact ? 1 : Math.max(c.full, c.partial * PARTIAL_WEIGHT);
  s *= CANDIDATE_WEIGHT[c.candidateIndex] ?? 0.85;

  const allowed = KIND_CATEGORIES[ctx.kind];
  if (allowed.length && c.category) {
    if (allowed.includes(c.category) || (ctx.kind === 'bread' && c.category === 'dish' && BREAD_DISH.test(c.name))) s *= 1.05;
    else s *= STRICT_KINDS.has(ctx.kind) ? 0.35 : 0.6;
  }
  if (isCondimentFood(c) && ctx.kind !== 'condiment' && !CONDIMENT_WORDS.test(ctx.itemText) && !exact) s *= 0.3;
  const cookedNotExact = COOKED_KINDS.has(ctx.kind) && !exact;
  if (cookedNotExact) {
    if (RAW.test(c.name)) s *= 0.7;
    if (NOT_AS_EATEN.test(c.name)) s *= 0.6;
  }
  // The raw-ingredient rule above already covers a raw record that isn't exact.
  const fit = preparationFit(c.name, ctx, cookedNotExact && RAW.test(c.name));
  s *= fit.factor;
  s += fit.bonus;
  // A curry is a dish: on a tie, the dish (rajma curry) over its ingredient (boiled kidney beans).
  if (ctx.kind === 'curry' && (c.category === 'dish' || c.category === 'soup')) s += 0.02;
  // Indian context: a local name was seen, so prefer the Indian databank's recipe on a near tie.
  if (ctx.hasLocalName && c.dataSource === 'indb') s += 0.03;
  // Shorter, plainer records over long variants ("Rice, white, cooked" over "…, glutinous, with butter").
  s -= Math.min(0.06, Math.max(0, c.name.length - 30) / 1000);
  return Math.max(0, s);
}

/** Pure scoring, separate from the query so it can be tested (0–1). */
export function scoreCandidate(c: MatchCandidate, ctx: MatchContext): number {
  return Math.min(1, rankScore(c, ctx));
}

export function pickBest(cands: MatchCandidate[], ctx: MatchContext): MatchResult {
  const best = new Map<string, number>();
  for (const c of cands) {
    const s = rankScore(c, ctx);
    if (s > (best.get(c.foodId) ?? -1)) best.set(c.foodId, s);
  }
  const ranked = [...best].sort((a, b) => b[1] - a[1]).map(([id, s]) => [id, Math.min(1, s)] as const);
  const top = ranked[0];
  const ok = top && top[1] >= MIN_SCORE;
  return {
    foodId: ok ? top[0] : null,
    score: top ? Math.round(top[1] * 100) / 100 : 0,
    alternatives: ranked
      .slice(ok ? 1 : 0)
      .filter(([, s]) => s >= 0.3)
      .slice(0, 4)
      .map(([id]) => id),
  };
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

type Row = { id: string; name: string; category: string | null; data_source: string; full: number; partial: number; exact: boolean };

@Injectable()
export class FoodMatcher {
  constructor(@InjectDb() private readonly db: Database) {}

  /**
   * Candidates for the model's names (best first) plus its local name. One
   * query per name over names, local names and synonyms.
   */
  async match(names: string[], localName: string | null, kind: ItemKind, preparation: string | null = null): Promise<MatchResult> {
    const named = [...names.slice(0, 3).map((n, i) => [norm(n), i] as const), ...(localName ? [[norm(localName), 3] as const] : [])];
    // Each name also without its cooking words ("steamed white rice" → "white rice"), so synonyms match exactly.
    const terms = new Map<string, readonly [string, number]>();
    for (const [name, i] of named) {
      for (const t of [name, coreTerm(name)]) if (t.length >= 2 && !terms.has(`${i}:${t}`)) terms.set(`${i}:${t}`, [t, i]);
    }
    const cands: MatchCandidate[] = [];
    for (const [term, index] of terms.values()) {
      // Records whose name has every food word of the term, in any order ("Fish, tilapia, …" for "grilled tilapia").
      const words = [...foodWords(term)].filter((w) => w.length >= 3).slice(0, 4);
      const byWords = words.length
        ? sql`union all
          (select f.id, similarity(lower(f.name), ${term}), word_similarity(${term}, lower(f.name)), false
             from foods f
            where lower(f.name) like all (array[${sql.join(
              words.map((w) => sql`${`%${w.replace(/[%_\\]/g, '')}%`}`),
              sql`, `,
            )}]::text[])
            order by length(f.name)
            limit 40)`
        : sql``;
      const rows = await this.db.execute<Row>(sql`
        with hits as (
          select f.id, similarity(lower(f.name), ${term}) as full, word_similarity(${term}, lower(f.name)) as partial,
                 lower(f.name) = ${term} as exact
            from foods f
           where lower(f.name) % ${term} or ${term} <% lower(f.name) or lower(f.name) = ${term}
          union all
          select s.food_id, similarity(s.name, ${term}), word_similarity(${term}, s.name), s.name = ${term}
            from food_synonyms s
           where s.name % ${term} or ${term} <% s.name or s.name = ${term}
          union all
          select f.id, similarity(lower(ln), ${term}), word_similarity(${term}, lower(ln)), lower(ln) = ${term}
            from foods f, unnest(f.local_names) ln
           where lower(ln) % ${term} or lower(ln) = ${term}
          ${byWords}
        )
        select f.id, f.name, f.category, f.data_source, max(h.full)::float8 as full, max(h.partial)::float8 as partial, bool_or(h.exact) as exact
          from hits h join foods f on f.id = h.id
         group by f.id, f.name, f.category, f.data_source
         order by bool_or(h.exact) desc, max(h.full) desc, max(h.partial) desc
         limit 60`);
      for (const r of rowsOf<Row>(rows)) {
        cands.push({ foodId: r.id, name: r.name, category: r.category, dataSource: r.data_source, term, candidateIndex: index, full: Number(r.full), partial: Number(r.partial), exact: !!r.exact });
      }
    }
    const itemText = [...names, localName ?? '', preparation ?? ''].join(' ');
    return pickBest(cands, { kind, hasLocalName: !!localName, itemText });
  }
}

/** drizzle's `execute` returns rows directly (postgres-js) or `{ rows }` (PGlite). */
function rowsOf<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  return ((res as { rows?: T[] })?.rows ?? []) as T[];
}
