import type { HouseholdPortion, Range } from '@fitcraft/shared';
import { plural as pluralOf, unitFromMeasure } from './names';

/**
 * Deterministic portion maths for meal photos. The model describes what it
 * sees (what the food sits in, how full, how wide, how many); the grams are
 * worked out here from fixed reference sizes and the food's own density and
 * piece weight from the database. Nothing here is a nutrient value.
 */

export const ITEM_KINDS = ['rice', 'bread', 'curry', 'dry_dish', 'drink', 'soup', 'fruit', 'vegetable', 'salad', 'snack', 'sweet', 'protein', 'dairy', 'condiment', 'cereal', 'other'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const VESSELS = ['plate', 'quarter_plate', 'katori', 'bowl', 'glass', 'cup', 'hand', 'none'] as const;
export type Vessel = (typeof VESSELS)[number];
export const FAT_LEVELS = ['none', 'little', 'normal', 'lot', 'unknown'] as const;
export type FatLevel = (typeof FAT_LEVELS)[number];
export type Confidence = 'low' | 'medium' | 'high';

export interface Triple {
  low: number;
  likely: number;
  high: number;
}

/** Reference sizes the model is told about, and used here. */
export const REFERENCE = {
  plateCm: 26,
  quarterPlateCm: 15,
  katoriCm: 9,
  rotiCm: 18,
} as const;

/** What a full vessel holds (ml): a 9 cm katori ~150 ml, a cereal or soup bowl ~350 ml, a tea cup ~200 ml, a glass ~250 ml. */
export const VESSEL_ML: Partial<Record<Vessel, number>> = { katori: 150, bowl: 350, cup: 200, glass: 250 };

/**
 * Bulk density (g per ml) when the food record has none of its own. Liquids
 * and curries are close to water; cooked rice and dry dishes are lighter
 * because of the air between grains and pieces.
 */
export const DEFAULT_DENSITY: Record<ItemKind, number> = {
  rice: 0.72,
  bread: 0.4,
  curry: 1.0,
  dry_dish: 0.6,
  drink: 1.02,
  soup: 1.0,
  fruit: 0.65,
  vegetable: 0.55,
  salad: 0.35,
  snack: 0.45,
  sweet: 0.8,
  protein: 0.85,
  dairy: 1.03,
  condiment: 1.05,
  cereal: 0.85,
  other: 0.7,
};

/** Typical heap height (cm) of food served on a plate, when the model can't judge it. */
const DEFAULT_HEIGHT_CM: Partial<Record<ItemKind, number>> = { rice: 3, dry_dish: 2.5, vegetable: 2.5, salad: 4, snack: 3, protein: 2.5, sweet: 2.5, other: 2.5 };
/** A heap is roughly a dome: about 60% of the cylinder with the same base and height. */
const HEAP_SHAPE = 0.6;
const SIZE_FACTOR = { small: 0.75, medium: 1, large: 1.3 } as const;
/**
 * A weight the member stated ("about 200 g") is used as given, with this
 * spread for "about": people rarely weigh exactly what they describe.
 */
export const STATED_SPREAD = 0.1;
/** A vessel whose fill the model didn't judge holds between a little and brimming; the model's grams sit inside, ± spread. */
const UNKNOWN_FILL = { min: 0.15, max: 1.15, spread: 0.25 } as const;
/** The largest stated weight taken for one item (the schema's own limit). */
const STATED_MAX = 3000;
/** Flatbreads whose piece weight is a roti of the reference size (the record names no diameter). */
const ROTI_LIKE = /\b(roti|chapati|chapathi|chappati|chappatti|phulka|fulka|paratha|parantha|thepla|rotli|poli)\b/i;
/** Upper bounds for one item, in grams, so a misread photo can't become a kilo of rice. */
const MAX_GRAMS: Partial<Record<ItemKind, number>> = { drink: 1000, soup: 800, curry: 700, rice: 700, condiment: 150, bread: 600 };
const DEFAULT_MAX = 600;
/** Measured and model grams this far apart (as a ratio) widen the range to cover both. */
const DISAGREE = 1.5;
/** Spread around the middle when nothing better is known, by confidence. */
const SPREAD: Record<Confidence, number> = { high: 0.2, medium: 0.3, low: 0.45 };

/** What the model saw about one item's portion (already validated). */
export interface SeenPortion {
  kind: ItemKind;
  vessel: Vessel;
  /** 0–1. */
  fill: number | null;
  /** Width of the food on the plate as a fraction of the plate's width. */
  sizeVsPlate: number | null;
  heightCm: number | null;
  count: Triple | null;
  pieceSize: 'small' | 'medium' | 'large' | null;
  diameterCm: number | null;
  volumeMl: Triple | null;
  /** The model's own estimate, used as a cross-check and last resort. */
  grams: Triple;
  /** The total weight in grams when the member's description or note states it ("200 g of rice"). */
  statedGrams?: number | null;
  confidence: Confidence;
}

/** What the matched food record says about portions. */
export interface FoodPortionFacts {
  name: string;
  densityGPerMl: number | null;
  typicalPieceG: number | null;
  servingG: number | null;
  /** The record's own measures, e.g. "1 chapati" = 36 g (first = default). */
  measures: { label: string; grams: number }[];
}

export interface PortionResult {
  grams: Triple;
  method: 'stated' | 'count' | 'volume' | 'area' | 'model';
  /** In words: "2 rotis, about 18 cm across". */
  basis: string;
  household: HouseholdPortion | null;
  /** True when the photo gave little to go on (the member's usual portion may be better). */
  ambiguous: boolean;
}

const round = (n: number) => Math.max(1, Math.round(n));
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));

/** Orders a triple and keeps it positive. */
export function tidy(t: Triple): Triple {
  const pos = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
  const vals = [pos(t.low), pos(t.likely), pos(t.high)].filter((v) => v > 0);
  if (!vals.length) return { low: 0, likely: 0, high: 0 };
  const low = Math.min(...vals);
  const high = Math.max(...vals);
  const likely = pos(t.likely) || (low + high) / 2;
  return { low, likely: Math.min(high, Math.max(low, likely)), high };
}

/** A unit word for counted items: the food's own measure ("chapati", "idli") or "piece". */
export function pieceUnit(food: FoodPortionFacts | null): string {
  return countingMeasure(food)?.unit ?? 'piece';
}

/**
 * The household measure a counted item is counted in: the one whose weight
 * is the food's typical piece (so the unit and the grams agree), else the
 * first countable one ("1 chapati", "1 roll", "1 wedge").
 */
export function countingMeasure(food: FoodPortionFacts | null): { unit: string; grams: number } | null {
  if (!food) return null;
  const countable = food.measures
    .filter((m) => /^1\s/.test(m.label) && m.grams > 0)
    .map((m) => ({ unit: unitFromMeasure(m.label), grams: m.grams }))
    .filter((m): m is { unit: string; grams: number } => !!m.unit);
  const typical = food.typicalPieceG;
  return (typical != null ? countable.find((m) => Math.abs(m.grams - typical) < 0.6) : undefined) ?? countable[0] ?? null;
}

/** The label of the measure the piece weight comes from ("1 regular/large", '1 medium chappatti or roti (7")'). */
export function pieceLabel(food: FoodPortionFacts | null): string | null {
  if (!food) return null;
  const typical = food.typicalPieceG;
  const own = typical != null ? food.measures.find((m) => /^1\s/.test(m.label) && Math.abs(m.grams - typical) < 0.6) : undefined;
  return (own ?? food.measures.find((m) => /^1\s/.test(m.label) && m.grams > 0))?.label ?? null;
}

/**
 * Grams for one item. Order of preference: a count of pieces (× the food's
 * piece weight), a volume (what the model measured, or the vessel's capacity
 * × how full), the area on the plate × a heap height, and finally the
 * model's own grams. The result is clamped to sane bounds.
 */
export function judgePortion(seen: SeenPortion, food: FoodPortionFacts | null): PortionResult {
  const model = tidy(seen.grams);
  let grams: Triple | null = null;
  let method: PortionResult['method'] = 'model';
  let basis = '';
  let household: HouseholdPortion | null = null;

  // 0. A weight the member stated: used as given (a count still names the household portion).
  const count = seen.count ? tidy(seen.count) : null;
  const stated = seen.statedGrams != null && Number.isFinite(seen.statedGrams) && seen.statedGrams > 0 ? Math.min(seen.statedGrams, STATED_MAX) : null;
  if (stated) {
    const n = count && count.likely > 0 ? Math.round(count.likely * 10) / 10 : 0;
    const unit = n > 0 ? (countingMeasure(food)?.unit ?? 'piece') : 'piece';
    const result: Triple = { low: round(stated * (1 - STATED_SPREAD)), likely: round(stated), high: round(stated * (1 + STATED_SPREAD)) };
    return {
      grams: result,
      method: 'stated',
      basis: n > 0 ? `${fmt(n)} ${pluralOf(unit, n)}, ${result.likely} g as described` : `${result.likely} g as described`,
      household: n > 0 ? { quantity: n, unit, grams: result.likely } : null,
      ambiguous: false,
    };
  }

  // 1. Counted pieces.
  if (count && count.likely > 0) {
    const measure = countingMeasure(food);
    let piece = food?.typicalPieceG ?? measure?.grams ?? (model.likely > 0 ? model.likely / count.likely : null);
    if (piece) {
      const label = pieceLabel(food);
      let size = sizeFactor(seen.pieceSize, label);
      const refCm = seen.diameterCm ? pieceDiameterCm(food, label) : null;
      if (seen.diameterCm && refCm) {
        // A flatbread's weight follows its area, against the size its piece weight is for.
        size = clamp((seen.diameterCm / refCm) ** 2, 0.4, 2.2);
      }
      piece *= size;
      grams = { low: count.low * piece * 0.9, likely: count.likely * piece, high: count.high * piece * 1.1 };
      method = 'count';
      const unit = measure?.unit ?? 'piece';
      const n = Math.round(count.likely * 10) / 10;
      basis = `${fmt(n)} ${pluralOf(unit, n)}${seen.diameterCm ? `, about ${Math.round(seen.diameterCm)} cm across` : seen.pieceSize && seen.pieceSize !== 'medium' ? `, ${seen.pieceSize}` : ''}`;
      household = { quantity: n, unit, grams: round(grams.likely) };
    }
  }

  // 2. A volume: measured by the model, or the vessel's capacity × fill.
  if (!grams) {
    const capacity = VESSEL_ML[seen.vessel];
    let volume = seen.volumeMl ? tidy(seen.volumeMl) : capacity ? fillVolume(capacity, seen.fill) : null;
    const density = food?.densityGPerMl ?? DEFAULT_DENSITY[seen.kind];
    if (capacity && !seen.volumeMl && seen.fill == null && model.likely > 0) {
      // How full is unknown: the vessel only bounds the portion (a little up to brimming); the model's own grams place it inside.
      const [min, max] = [capacity * UNKNOWN_FILL.min, capacity * UNKNOWN_FILL.max];
      const likely = clamp(model.likely / density, min, max);
      volume = {
        low: clamp(Math.min(model.low / density || likely, likely * (1 - UNKNOWN_FILL.spread)), min, likely),
        likely,
        high: clamp(Math.max(model.high / density, likely * (1 + UNKNOWN_FILL.spread)), likely, max),
      };
    }
    if (volume && volume.likely > 0) {
      grams = { low: volume.low * density, likely: volume.likely * density, high: volume.high * density };
      method = 'volume';
      if (capacity && ['katori', 'bowl', 'glass', 'cup'].includes(seen.vessel)) {
        const share = Math.round((volume.likely / capacity) * 4) / 4 || 0.25;
        basis = `${share === 1 ? 'a full' : share < 1 ? `${fmt(share)} of a` : fmt(share)} ${seen.vessel}${share > 1 ? 's' : ''}, about ${Math.round(volume.likely)} ml`;
        household = { quantity: share, unit: seen.vessel, grams: round(grams.likely) };
      } else {
        basis = `about ${Math.round(volume.likely)} ml`;
      }
    }
  }

  // 3. The area it covers on the plate × a heap height.
  if (!grams && seen.sizeVsPlate && seen.sizeVsPlate > 0) {
    const plateCm = seen.vessel === 'quarter_plate' ? REFERENCE.quarterPlateCm : REFERENCE.plateCm;
    const widthCm = clamp(seen.sizeVsPlate, 0.05, 1) * plateCm;
    const height = clamp(seen.heightCm ?? DEFAULT_HEIGHT_CM[seen.kind] ?? 2.5, 0.3, 12);
    const ml = Math.PI * (widthCm / 2) ** 2 * height * HEAP_SHAPE;
    const density = food?.densityGPerMl ?? DEFAULT_DENSITY[seen.kind];
    const likely = ml * density;
    const spread = seen.heightCm ? 0.25 : 0.4;
    grams = { low: likely * (1 - spread), likely, high: likely * (1 + spread) };
    method = 'area';
    basis = `about ${Math.round(widthCm)} cm across on a ${seen.vessel === 'quarter_plate' ? '15' : '26'} cm plate`;
  }

  // 4. The model's own grams.
  if (!grams) {
    const spread = SPREAD[seen.confidence];
    const likely = model.likely;
    grams = {
      low: Math.min(model.low, likely * (1 - spread)) || likely * (1 - spread),
      likely,
      high: Math.max(model.high, likely * (1 + spread)),
    };
    basis = 'judged from the photo';
  }

  // Cross-check with the model's own grams: far apart means the photo is hard to read.
  let ambiguous = method === 'model' || seen.confidence === 'low';
  if (method !== 'model' && model.likely > 0) {
    const ratio = grams.likely / model.likely;
    if (ratio > 2.5 || ratio < 0.4) {
      const mid = Math.sqrt(grams.likely * model.likely);
      grams = { low: Math.min(grams.low, model.low), likely: mid, high: Math.max(grams.high, model.high) };
      ambiguous = true;
    } else if (ratio > DISAGREE || ratio < 1 / DISAGREE) {
      // Clearly apart but not absurd (a small database idli vs a big one seen): keep the measurement, let the range show the doubt.
      grams = { low: Math.min(grams.low, model.low), likely: grams.likely, high: Math.max(grams.high, model.high) };
    }
  }

  // Sane bounds.
  // Four servings at most, except for counted pieces: five idlis are not an absurd portion.
  const max = Math.min(MAX_GRAMS[seen.kind] ?? DEFAULT_MAX, food?.servingG && method !== 'count' ? Math.max(food.servingG * 4, 60) : Infinity);
  const likely = clamp(grams.likely, 3, max);
  const out = { low: clamp(Math.min(grams.low, likely), 2, likely), likely, high: clamp(Math.max(grams.high, likely), likely, max * 1.2) };
  if (out.high / out.low > 2.2) ambiguous = true;
  const result: Triple = { low: round(out.low), likely: round(out.likely), high: round(out.high) };
  if (household) household = { ...household, grams: result.likely };
  return { grams: result, method, basis, household, ambiguous };
}

/**
 * The piece-size factor: small/large against a medium piece, except when the
 * record's piece already is that size ("1 regular/large" samosa), so a large
 * piece isn't made larger twice.
 */
export function sizeFactor(seen: 'small' | 'medium' | 'large' | null, measureLabel: string | null): number {
  const size = seen ?? 'medium';
  const label = (measureLabel ?? '').toLowerCase();
  const named = new Set<string>();
  if (/\b(small|mini|miniature)\b/.test(label)) named.add('small');
  if (/\b(medium|regular)\b/.test(label)) named.add('medium');
  if (/\b(large|big|jumbo)\b/.test(label)) named.add('large');
  return named.has(size) ? 1 : SIZE_FACTOR[size];
}

/**
 * The diameter (cm) the food's piece weight is for: from the measure's own
 * label ('1 medium chappatti or roti (7")', '1 Naan (10" dia)'), else the
 * reference roti for roti-like breads. Null when unknown (a dosa, or a part
 * of a naan), so no area scaling is guessed.
 */
export function pieceDiameterCm(food: FoodPortionFacts | null, measureLabel: string | null): number | null {
  const label = measureLabel ?? '';
  if (/\d\s*\/\s*\d+\s+of\b/i.test(label)) return null; // "1 piece (1/4 of 10" dia)": a part, not a whole
  const inches = label.match(/(\d+(?:\.\d+)?)(?:-(\d+)\/(\d+))?\s*(?:"|''|in\b|inch)/i);
  if (inches) {
    const frac = inches[2] && inches[3] ? Number(inches[2]) / Number(inches[3]) : 0;
    const cm = (Number(inches[1]) + frac) * 2.54;
    if (cm >= 5 && cm <= 60) return cm;
  }
  if (ROTI_LIKE.test(food?.name ?? '') || ROTI_LIKE.test(label)) return REFERENCE.rotiCm;
  return null;
}

function fillVolume(capacity: number, fill: number | null): Triple {
  const f = fill != null ? clamp(fill, 0.1, 1.1) : 0.8;
  const spread = fill != null ? 0.15 : 0.3;
  return { low: capacity * f * (1 - spread), likely: capacity * f, high: capacity * Math.min(1.15, f * (1 + spread)) };
}

/** Scales a range (portion answers, leftovers). */
export function scaleRange<T extends Range | Triple>(r: T, factor: number): T {
  const out = { ...r } as T;
  for (const k of Object.keys(r) as (keyof T)[]) (out[k] as unknown as number) = Math.max(0, Math.round((r[k] as unknown as number) * factor));
  return out;
}
