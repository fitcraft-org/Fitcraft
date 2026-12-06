/**
 * Clean names and counts for what members read (summaries, questions,
 * household portions). Database names ("Onions, raw") stay on the matched
 * food and its source line only.
 */

/** Trailing USDA-style segments that describe state, not the food. */
const DESCRIPTOR = /^(raw|fresh|cooked|boiled|steamed|plain|chopped|sliced|diced|whole|peeled|unpeeled|without peel|with peel|with skin|without skin|drained|ripe|year round average|nfs|ns as to .*|all varieties|all types|prepared|homemade|home-style)$/i;
/** Plurals that are also singular, or look plural but aren't. */
const INVARIANT = new Set(['pav', 'pao', 'paav', 'sushi', 'bao', 'dim sum', 'tofu', 'paneer', 'rice', 'dal', 'daal', 'poha', 'upma', 'khichdi', 'halwa', 'kheer', 'raita', 'sambar', 'rasam', 'chutney', 'bhaji', 'bhel', 'sev', 'chaat']);
const ALREADY_PLURAL = new Set(['peas', 'beans', 'lentils', 'chickpeas', 'oats', 'grits', 'greens', 'sprouts', 'fries', 'noodles', 'nuts', 'chips', 'crisps', 'molasses', 'hummus', 'couscous', 'asparagus', 'citrus', 'octopus', 'swiss']);

/** "onions" → "onion", "tomatoes" → "tomato", "berries" → "berry"; leaves "peas" and "hummus". */
export function singular(word: string): string {
  const w = word.toLowerCase();
  if (ALREADY_PLURAL.has(w) || w.endsWith('ss') || w.length < 4) return word;
  if (/ies$/.test(w)) return `${word.slice(0, -3)}y`;
  if (/(o|ch|sh|x)es$/.test(w)) return word.slice(0, -2);
  if (/s$/.test(w)) return word.slice(0, -1);
  return word;
}

/** Plural of the last word of a phrase: "lemon wedge" → "lemon wedges", "roti" → "rotis", "pav" → "pav". */
export function plural(phrase: string, n: number): string {
  if (n === 1) return phrase;
  const m = phrase.match(/^(.*?)([\p{L}'-]+)$/u);
  if (!m) return phrase;
  const [, head, last] = m as unknown as [string, string, string];
  const w = last.toLowerCase();
  if (INVARIANT.has(w) || INVARIANT.has(phrase.toLowerCase()) || ALREADY_PLURAL.has(w) || /s$/.test(w)) return phrase;
  if (/[^aeiou]y$/.test(w)) return `${head}${last.slice(0, -1)}ies`;
  if (/(ch|sh|x|z)$/.test(w)) return `${head}${last}es`;
  return `${head}${last}s`;
}

/**
 * A clean display name from the model's (or a database's) name: drops
 * trailing descriptor segments after commas ("Onion, raw" → "Onion",
 * "Onions, raw" → "Onion"), keeps meaningful ones ("Rice, brown" → "Brown
 * rice"), and keeps the model's own words otherwise ("Chopped onion").
 */
export function displayName(name: string): string {
  const parts = name
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length <= 1) return name.trim();
  const keep = parts.slice(1).filter((p) => !DESCRIPTOR.test(p));
  const head = singular(parts[0]!);
  const out = keep.length === 1 && keep[0]!.split(' ').length <= 2 ? `${keep[0]} ${head.toLowerCase()}` : keep.length ? `${head}, ${keep.join(', ')}` : head;
  return out.charAt(0).toUpperCase() + out.slice(1);
}

/** Lower-cases the first letter unless the word is an acronym ("BLT"). */
export function lowerFirst(s: string): string {
  return s.length > 1 && /[A-Z]/.test(s[1]!) ? s : s.charAt(0).toLowerCase() + s.slice(1);
}

/** Parts of a food you count separately from the food: "2 lemon wedges", "3 pizza slices". */
const PART_UNITS = new Set(['wedge', 'slice', 'segment', 'half', 'quarter', 'stick', 'strip', 'cube', 'scoop', 'triangle', 'square', 'ring', 'piece']);

/**
 * A counted item in words: "4 pav", "2 rotis", "2 lemon wedges". A generic
 * "piece" or the food's own unit (chapati for roti) reads as the food.
 */
export function countPhrase(name: string, unit: string | null, n: number): string {
  const food = lowerFirst(displayName(name));
  const u = unit?.toLowerCase() ?? null;
  if (u && PART_UNITS.has(u) && u !== 'piece' && !food.endsWith(u)) return `${n} ${food} ${plural(u, n)}`;
  return `${n} ${plural(food, n)}`;
}

const SIZE_WORDS = /\b(extra small|extra large|miniature|small|medium|large|jumbo|regular|sandwich size|any size|whole|individual|ns as to size|nfs)\b/gi;

/**
 * A counting unit from a household measure label: "1 medium/regular/sandwich
 * size roll" → "roll", "1 slice or wedge" → "wedge", "1 chapati" → "chapati";
 * null when the label isn't something you count ("1 cup", "1 item").
 */
export function unitFromMeasure(label: string): string | null {
  let l = label.toLowerCase().replace(/^1\s+/, '').split(/[,(]/)[0]!;
  l = l.replace(/\//g, ' ').replace(SIZE_WORDS, ' ').replace(/\s+/g, ' ').trim();
  const alternatives = l.split(/\s+or\s+/).map((x) => x.trim()).filter(Boolean);
  // Lemons and limes come in wedges more often than slices.
  let unit = alternatives.find((a) => a === 'wedge') ?? alternatives[0] ?? '';
  unit = singular(unit);
  if (!unit || /^(item|items|serving|nlea serving|surface inch|cubic inch|cup|tbsp|tsp|oz|ml|g|fl oz|katori|bowl|glass|plate|each)$/.test(unit) || /\d/.test(unit)) return null;
  return unit;
}
