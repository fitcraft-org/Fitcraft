import { nutrientsForGrams, sumNutrients, type NutrientTotals } from '@fitcraft/nutrition';
import type {
  Food,
  FoodEstimate,
  LeftoversInput,
  Meal,
  MealPhotoInput,
  PreciseFoodEstimate,
  PreciseFoodItem,
  Range as GramRange,
  UsualMeal,
} from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';

import { api, ApiError } from '@/lib/api';
import { qk } from '@/lib/queryClient';

/**
 * Precise meal photos (2026-11-22): the photo, the estimate under review and
 * the small amount of maths the review screen does on its own (scaling an item
 * to the grams the member chose). The AI only names foods and judges portions;
 * every nutrient here comes from the food database through the server, or
 * from a database food's values per 100 g.
 */

export const foodPhotoKeys = { usualMeals: ['food', 'usual-meals'] as const };

// ---------------------------------------------------------------- the draft under review

interface PreciseDraftState {
  estimate: PreciseFoodEstimate | null;
  /** Came from the older one-step estimate (no tap questions, no leftovers). */
  legacy: boolean;
  /** The older estimate's questions, in words. */
  notes: string[];
  photoUri: string | null;
  sideUri: string | null;
  meal: Meal | null;
  date: string | null;
  /**
   * The review in progress (the latest numbers after questions or leftovers,
   * the member's edits, the meal), kept while they step away to eat or check
   * something, until they save or discard.
   */
  review: ReviewState | null;
  start: (d: { estimate: PreciseFoodEstimate; legacy: boolean; notes: string[]; photoUri: string | null; sideUri: string | null; meal: Meal; date: string }) => void;
  clear: () => void;
}

export interface ReviewState {
  current: PreciseFoodEstimate;
  items: ReviewItem[];
  meal: Meal;
}

const EMPTY = { estimate: null, legacy: false, notes: [], photoUri: null, sideUri: null, meal: null, date: null, review: null };

/** Nothing here is saved: the diary only changes when the member taps Save on the review. */
export const usePreciseDraft = create<PreciseDraftState>((set) => ({
  ...EMPTY,
  start: (d) => set({ ...d, review: { current: d.estimate, items: reviewItemsFrom(d.estimate), meal: d.meal } }),
  clear: () => set(EMPTY),
}));

/** Changes the review in progress (no-op when there is none). */
export function updateReview(fn: (r: ReviewState) => Partial<ReviewState>) {
  usePreciseDraft.setState((s) => (s.review ? { review: { ...s.review, ...fn(s.review) } } : {}));
}

// ---------------------------------------------------------------- API

/** The server doesn't have this endpoint yet (the precise backend ships separately). */
export function isMissingEndpoint(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 404 || e.status === 405 || e.status === 501);
}

export type EstimateFailure = 'offline' | 'ai_off' | 'quota' | 'busy' | 'failed' | 'cancelled' | 'other';

/** What went wrong, in the few kinds the screens design for. */
export function failureKind(e: unknown): EstimateFailure {
  if (!(e instanceof ApiError)) return 'other';
  if (e.code === 'aborted') return 'cancelled';
  if (e.isNetwork) return 'offline';
  if (e.status === 503 && e.code === 'ai_unavailable') return 'ai_off';
  if (e.status === 429) return e.code === 'ai_quota' ? 'quota' : 'busy';
  if (e.status >= 500) return 'failed';
  return 'other';
}

export interface EstimateResult {
  estimate: PreciseFoodEstimate;
  legacy: boolean;
  notes: string[];
}

const SPREAD: Record<PreciseFoodItem['confidence'], number> = { high: 0.15, medium: 0.25, low: 0.4 };

/** Where an item's nutrients come from, in words. */
export function dataSourceLabel(source: string | null | undefined): string | null {
  if (!source) return null;
  const s = source.toLowerCase();
  if (/indb|indian nutrient/.test(s)) return 'Indian Nutrient Databank (INDB)';
  if (/usda|fdc|fooddata|fndds/.test(s)) return 'USDA FoodData Central';
  if (/recipe/.test(s)) return 'Standard recipe (FitCraft)';
  if (s === 'off' || /open\s?food/.test(s)) return 'Open Food Facts';
  if (s === 'curated' || s === 'fitcraft') return 'FitCraft food database';
  return source;
}

/** The same, short enough for a row: "INDB", "USDA", "Open Food Facts". */
export function shortSourceLabel(source: string | null | undefined): string | null {
  const full = dataSourceLabel(source);
  if (!full) return null;
  if (full.includes('INDB')) return 'INDB';
  if (full.startsWith('USDA')) return 'USDA';
  if (full.startsWith('Standard recipe')) return 'Standard recipe';
  if (full === 'FitCraft food database') return 'FitCraft database';
  return full;
}

// ---------------------------------------------------------------- optional fields (read safely until the shared types have them)

export interface FoodSourceRef {
  name: string;
  licence: string;
  url: string;
}

/** A portion in the database's household measure: 2 rotis = 70 g. */
export interface HouseholdPortion {
  quantity: number;
  unit: string;
  grams: number;
}

interface FullerNutrients {
  kcal: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fibreG?: number | null;
  fiberG?: number | null;
  sugarG?: number | null;
  sodiumMg?: number | null;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The one-line summary ("Lunch: dal tadka, rice and 2 rotis") and the data sources, when the server sends them. */
export function estimateExtras(e: PreciseFoodEstimate): { summary: string | null; sources: FoodSourceRef[] } {
  const x = e as PreciseFoodEstimate & { summary?: unknown; sources?: unknown };
  const sources = Array.isArray(x.sources)
    ? (x.sources as Partial<FoodSourceRef>[])
        .filter((r): r is FoodSourceRef => typeof r?.name === 'string' && r.name.trim().length > 0)
        .map((r) => ({ name: r.name, licence: typeof r.licence === 'string' ? r.licence : '', url: typeof r.url === 'string' ? r.url : '' }))
    : [];
  return { summary: typeof x.summary === 'string' && x.summary.trim() ? x.summary.trim() : null, sources };
}

/** An item's database id and household portion, when the server sends them. */
export function itemExtras(it: PreciseFoodItem): { sourceId: string | null; household: HouseholdPortion | null } {
  const x = it as PreciseFoodItem & { sourceId?: unknown; household?: unknown };
  const h = (x.household ?? null) as Partial<HouseholdPortion> | null;
  const q = num(h?.quantity);
  const g = num(h?.grams);
  const unit = typeof h?.unit === 'string' ? h.unit.trim() : '';
  return { sourceId: typeof x.sourceId === 'string' ? x.sourceId : null, household: q && g && unit ? { quantity: q, unit, grams: g } : null };
}

/**
 * The older estimate shown the precise way. Its ranges are a plain allowance
 * around the AI's portion (wider when it was less sure) and the method line
 * says so; nutrients still come from the matched database food.
 */
export function fromLegacy(old: FoodEstimate): EstimateResult {
  const items: PreciseFoodItem[] = old.items.map((it) => {
    const s = SPREAD[it.confidence];
    const kcal = it.nutrients?.kcal ?? null;
    return {
      ...it,
      gramsRange: { low: Math.max(1, Math.round(it.estGrams * (1 - s))), high: Math.round(it.estGrams * (1 + s)) },
      kcalRange: kcal == null ? null : { low: Math.round(kcal * (1 - s)), high: Math.round(kcal * (1 + s)) },
      portionBasis: `${it.estQuantity} ${it.estUnit}`,
      personalDefault: false,
      matchScore: it.match ? 0.7 : 0,
      source: dataSourceLabel(it.match?.dataSource),
    };
  });
  const known = items.filter((i) => i.nutrients);
  const totals = known.length
    ? {
        kcal: Math.round(known.reduce((a, i) => a + (i.nutrients?.kcal ?? 0), 0)),
        kcalRange: {
          low: Math.round(known.reduce((a, i) => a + (i.kcalRange?.low ?? 0), 0)),
          high: Math.round(known.reduce((a, i) => a + (i.kcalRange?.high ?? 0), 0)),
        },
        proteinG: known.reduce((a, i) => a + (i.nutrients?.proteinG ?? 0), 0),
        carbsG: known.reduce((a, i) => a + (i.nutrients?.carbsG ?? 0), 0),
        fatG: known.reduce((a, i) => a + (i.nutrients?.fatG ?? 0), 0),
        fibreG: null,
      }
    : null;
  const low = items.some((i) => i.confidence === 'low');
  const high = items.length > 0 && items.every((i) => i.confidence === 'high');
  return {
    legacy: true,
    notes: old.clarifyingQuestions,
    estimate: {
      estimateId: old.estimateId,
      notFood: old.notFood,
      items,
      questions: [],
      answers: {},
      photoCheck: { ok: true, issues: [], tip: null },
      totals,
      confidence: low ? 'low' : high ? 'high' : 'medium',
      method: 'AI judged the portions from one photo; ranges are a simple allowance either side. Nutrients come from the FitCraft food database.',
    },
  };
}

/** `POST /ai/food/photo`. Falls back to the older `/ai/food/estimate` (top photo only) when the server doesn't have it yet. */
export function useMealPhotoEstimate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ input, signal }: { input: MealPhotoInput; signal?: AbortSignal }): Promise<EstimateResult> => {
      try {
        const estimate = await api.post<PreciseFoodEstimate>('/ai/food/photo', input, { timeoutMs: 120_000, signal });
        return { estimate, legacy: false, notes: [] };
      } catch (e) {
        if (!isMissingEndpoint(e)) throw e;
      }
      const top = input.images.find((i) => i.angle === 'top') ?? input.images[0]!;
      const note = input.note && input.note.length >= 2 ? input.note : undefined;
      const old = await api.post<FoodEstimate>('/ai/food/estimate', { imageBase64: top.base64, mediaType: top.mediaType, text: note }, { timeoutMs: 90_000, signal });
      return fromLegacy(old);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: qk.aiStatus }),
  });
}

/** A meal described in words (no photo): the one-step estimate, shown the precise way. */
export function useDescribeMeal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ text, signal }: { text: string; signal?: AbortSignal }) =>
      fromLegacy(await api.post<FoodEstimate>('/ai/food/estimate', { text }, { timeoutMs: 90_000, signal })),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.aiStatus }),
  });
}

/** `POST /ai/food/photo/:id/answers`: recomputes in code, no new AI call. */
export function useMealAnswers() {
  return useMutation({
    mutationFn: ({ estimateId, answers }: { estimateId: string; answers: Record<string, string> }) =>
      api.post<PreciseFoodEstimate>(`/ai/food/photo/${estimateId}/answers`, { answers }, { timeoutMs: 30_000 }),
  });
}

/** `POST /ai/food/photo/:id/leftovers`: one AI call; the estimate comes back scaled to what was eaten. */
export function useMealLeftovers() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ estimateId, image }: { estimateId: string; image: LeftoversInput['image'] }) =>
      api.post<PreciseFoodEstimate>(`/ai/food/photo/${estimateId}/leftovers`, { image }, { timeoutMs: 90_000 }),
    onSettled: () => qc.invalidateQueries({ queryKey: qk.aiStatus }),
  });
}

/** `GET /food/usual-meals`: meals logged at least three times in 30 days. Empty while the server doesn't have it. */
export function useUsualMeals() {
  return useQuery({
    queryKey: foodPhotoKeys.usualMeals,
    queryFn: async () => {
      try {
        return await api.get<UsualMeal[]>('/food/usual-meals');
      } catch (e) {
        if (isMissingEndpoint(e)) return [] as UsualMeal[];
        throw e;
      }
    },
    staleTime: 5 * 60_000,
  });
}

// ---------------------------------------------------------------- review maths

export interface ReviewItem {
  key: string;
  /** Position in the server's list (questions point at it); null for an item the member added. */
  index: number | null;
  name: string;
  localName: string | null;
  food: Food | null;
  grams: number;
  /** The member set the amount or the food themselves; recalculations keep their choice. */
  edited: boolean;
  removed: boolean;
  server: PreciseFoodItem | null;
  /** Set once this item is in the diary (a partial save keeps the rest to retry). */
  savedEntryId?: string;
}

export function reviewItemsFrom(e: PreciseFoodEstimate): ReviewItem[] {
  return e.items.map((it, i) => ({
    key: `${e.estimateId}-${i}`,
    index: i,
    name: it.name,
    localName: it.localName && it.localName.toLowerCase() !== it.name.toLowerCase() ? it.localName : null,
    food: it.match,
    grams: Math.max(1, Math.round(it.estGrams)),
    edited: false,
    removed: false,
    server: it,
  }));
}

/**
 * A recalculated estimate (answers or leftovers) folded into the review.
 * Answers leave amounts the member set alone; leftovers scale them by what
 * was eaten. Items the member added or removed stay as they are.
 */
export function mergeEstimate(prev: ReviewItem[], next: PreciseFoodEstimate, mode: 'answers' | 'leftovers'): ReviewItem[] {
  const fresh = reviewItemsFrom(next);
  const serverItems = prev.filter((p) => p.index != null);
  if (serverItems.length !== next.items.length) {
    // The list changed shape: start from the server's, keep the member's own additions.
    return [...fresh, ...prev.filter((p) => p.index == null)];
  }
  return prev.map((p) => {
    if (p.index == null) return p;
    const n = next.items[p.index]!;
    const before = p.server?.estGrams ?? 0;
    const ratio = before > 0 ? n.estGrams / before : 1;
    const sameFood = !p.food || !n.match || p.food.id === n.match.id;
    if (!p.edited) return { ...p, server: n, food: sameFood ? (n.match ?? p.food) : p.food, grams: Math.max(1, Math.round(n.estGrams)) };
    return { ...p, server: n, grams: mode === 'leftovers' ? Math.max(1, Math.round(p.grams * ratio)) : p.grams };
  });
}

/** The server's values per gram for this item (they include any cooking fat it added), when they still apply. */
function serverDensity(it: ReviewItem) {
  const s = it.server;
  if (!s?.nutrients || s.estGrams <= 0) return null;
  if (it.food && s.match && it.food.id !== s.match.id) return null;
  if (it.food && !s.match) return null;
  return s.nutrients;
}

/** Everything the item detail shows; unknown values stay null. */
export interface ItemNutrients extends NutrientTotals {
  sugarG: number | null;
  sodiumMg: number | null;
}

export function itemNutrients(it: ReviewItem): ItemNutrients | null {
  const d = serverDensity(it) as FullerNutrients | null;
  const s = it.server;
  if (d && s) {
    const f = it.grams / s.estGrams;
    const r = (v: number | null | undefined) => (v == null ? null : Math.round(v * f * 10) / 10);
    const fibre = num(d.fibreG) ?? num(d.fiberG);
    const foodFibre = it.food?.per100g.fiberG;
    return {
      kcal: Math.round(d.kcal * f),
      proteinG: r(d.proteinG),
      carbsG: r(d.carbsG),
      fatG: r(d.fatG),
      fiberG: fibre != null ? r(fibre) : foodFibre == null ? null : Math.round(foodFibre * it.grams) / 100,
      sugarG: r(num(d.sugarG)),
      sodiumMg: num(d.sodiumMg) == null ? null : Math.round(d.sodiumMg! * f),
    };
  }
  if (it.food) {
    const per = it.food.per100g as Food['per100g'] & { sugarG?: unknown; sodiumMg?: unknown };
    const f = it.grams / 100;
    const sugar = num(per.sugarG);
    const sodium = num(per.sodiumMg);
    return {
      ...nutrientsForGrams(it.food.per100g, it.grams),
      sugarG: sugar == null ? null : Math.round(sugar * f * 10) / 10,
      sodiumMg: sodium == null ? null : Math.round(sodium * f),
    };
  }
  return null;
}

/**
 * The likely kcal range while the amount is still the estimate's: the
 * server's own range when its values still apply, otherwise the portion range
 * times the chosen food's energy. Once the member sets the amount, no range.
 */
export function itemKcalRange(it: ReviewItem): GramRange | null {
  const s = it.server;
  if (it.edited || !s || s.estGrams <= 0) return null;
  const f = it.grams / s.estGrams;
  if (serverDensity(it)) return s.kcalRange ? { low: Math.round(s.kcalRange.low * f), high: Math.round(s.kcalRange.high * f) } : null;
  const n = itemNutrients(it);
  if (!n || it.grams <= 0 || !(s.gramsRange.high > s.gramsRange.low)) return null;
  const perGram = n.kcal / it.grams;
  return { low: Math.round(perGram * s.gramsRange.low * f), high: Math.round(perGram * s.gramsRange.high * f) };
}

export interface MealSum extends NutrientTotals {
  partial: boolean;
  low: number;
  high: number;
  count: number;
  /** Items still without nutrition (no database food yet). */
  missing: number;
}

export function mealTotals(items: ReviewItem[]): MealSum {
  const live = items.filter((i) => !i.removed);
  const known = live.map((i) => ({ i, n: itemNutrients(i) })).filter((x): x is { i: ReviewItem; n: ItemNutrients } => !!x.n);
  const sum = sumNutrients(known.map((x) => x.n));
  let low = 0;
  let high = 0;
  for (const { i, n } of known) {
    const r = itemKcalRange(i);
    low += r ? r.low : n.kcal;
    high += r ? r.high : n.kcal;
  }
  return { ...sum, low: Math.round(low), high: Math.round(high), count: live.length, missing: live.length - known.length };
}

/** Rounds to a friendly step for "≈" numbers: 10 kcal over 100, otherwise 5. */
export function roughKcal(n: number): number {
  return n >= 100 ? Math.round(n / 10) * 10 : Math.round(n / 5) * 5;
}

const PLURAL: Record<string, string> = {
  cup: 'cups',
  piece: 'pieces',
  slice: 'slices',
  glass: 'glasses',
  bowl: 'bowls',
  roti: 'rotis',
  chapati: 'chapatis',
  idli: 'idlis',
  dosa: 'dosas',
  egg: 'eggs',
  plate: 'plates',
  serving: 'servings',
  katori: 'katoris',
  ladle: 'ladles',
  spoon: 'spoons',
  tablespoon: 'tablespoons',
  teaspoon: 'teaspoons',
  puri: 'puris',
  paratha: 'parathas',
  vada: 'vadas',
  biscuit: 'biscuits',
};

const isGramLabel = (l: string) => /^(1\s*)?(g|gram|grams)$/i.test(l.trim());
const FRACTION: Record<number, string> = { 0.25: '¼', 0.5: '½', 0.75: '¾' };

function quantityWords(q: number): string {
  const whole = Math.floor(q);
  const frac = Math.round((q - whole) * 4) / 4;
  if (frac === 1) return String(whole + 1);
  if (!frac) return String(whole);
  return whole ? `${whole}${FRACTION[frac]}` : FRACTION[frac]!;
}

/**
 * A portion in household words, e.g. "1½ katori" or "2 rotis": from the
 * server's household portion when it sent one, else from the food's own
 * measures. Null when nothing fits.
 */
export function householdWords(it: Pick<ReviewItem, 'food' | 'grams' | 'server'>): string | null {
  const h = it.server ? itemExtras(it.server).household : null;
  const sameFood = !it.food || !it.server?.match || it.food.id === it.server.match.id;
  if (h && sameFood) return amountWords((h.quantity * it.grams) / h.grams, h.unit);
  const food = it.food;
  if (!food) return null;
  const measures = food.measures.filter((m) => m.grams > 1 && !isGramLabel(m.label));
  if (!measures.length) return null;
  const prefer = it.server?.estUnit?.toLowerCase().replace(/^1\s+/, '').trim();
  const m = (prefer && measures.find((x) => x.label.toLowerCase().replace(/^1\s+/, '').trim() === prefer)) || measures.find((x) => x.isDefault) || measures[0]!;
  return amountWords(it.grams / m.grams, m.label);
}

function amountWords(q: number, label: string): string | null {
  if (!(q >= 0.2 && q <= 12)) return null;
  const rounded = Math.max(0.25, Math.round(q * 4) / 4);
  const words = label.replace(/^1\s+/, '').trim().split(' ');
  const last = words[words.length - 1]!;
  if (rounded > 1) words[words.length - 1] = pluralWord(last);
  return `${quantityWords(rounded)} ${words.join(' ')}`;
}

/** Words that stay the same in the plural ("4 pav") and units that never take an s. */
const INVARIANT = new Set(['pav', 'pao', 'g', 'kg', 'ml', 'l', 'oz', 'lb', 'fl', 'sushi', 'bhaji', 'chaat', 'halwa', 'kheer', 'rice', 'dal']);

/** "wedge" → "wedges", "glass" → "glasses", "patty" → "patties", keeping the known Indian plurals. */
function pluralWord(word: string): string {
  const lower = word.toLowerCase();
  if (PLURAL[lower]) return PLURAL[lower]!;
  if (INVARIANT.has(lower) || /[^a-z]/i.test(word) || lower.endsWith('s')) return word;
  if (/(x|z|ch|sh)$/.test(lower)) return `${word}es`;
  if (/[^aeiou]y$/.test(lower)) return `${word.slice(0, -1)}ies`;
  return `${word}s`;
}

/** The likely grams while the amount is still the estimate's (scaled if a question changed it). */
export function gramsRange(it: ReviewItem): GramRange | null {
  const s = it.server;
  if (it.edited || !s || !(s.gramsRange.high > s.gramsRange.low) || s.estGrams <= 0) return null;
  const f = it.grams / s.estGrams;
  return { low: Math.round(s.gramsRange.low * f), high: Math.round(s.gramsRange.high * f) };
}

/** "2 rotis · 70 g (60–85 g)". */
export function portionLine(it: ReviewItem): string {
  const words = householdWords(it);
  const r = gramsRange(it);
  const g = `${Math.round(it.grams)} g${r ? ` (${r.low}–${r.high} g)` : ''}`;
  return words ? `${words} · ${g}` : g;
}

/** Slider bounds around the likely range, so the useful part of the track is wide. */
export function sliderBounds(it: ReviewItem): { min: number; max: number; step: number; band: GramRange | null } {
  const r = it.server?.gramsRange ?? null;
  const centre = Math.max(it.grams, it.server?.estGrams ?? 0, 10);
  const top = Math.max(r?.high ?? centre, centre) * 1.8;
  const step = top > 600 ? 10 : 5;
  const max = Math.min(5000, Math.max(60, Math.ceil(top / step) * step));
  return { min: step, max, step, band: r && r.high > r.low ? r : null };
}

/** The amount to save: a household measure when the grams fit one closely, otherwise grams. */
export function entryAmount(food: Food | null, grams: number, preferUnit?: string | null): { quantity: number; unit: string; measureId?: string } {
  if (food) {
    const prefer = preferUnit?.toLowerCase().replace(/^1\s+/, '').trim();
    const m = food.measures.find((x) => x.grams > 1 && !isGramLabel(x.label) && prefer && x.label.toLowerCase().replace(/^1\s+/, '').trim() === prefer);
    if (m) {
      const q = Math.round((grams / m.grams) * 100) / 100;
      if (q > 0 && Math.abs(q * 4 - Math.round(q * 4)) < 0.02) return { quantity: q, unit: m.label, measureId: m.id };
    }
  }
  return { quantity: Math.round(grams * 10) / 10, unit: 'g' };
}

export const CONFIDENCE_WORDS: Record<PreciseFoodEstimate['confidence'], string> = {
  high: 'Good confidence',
  medium: 'Fair confidence · check the portions',
  low: 'Rough estimate · please check each item',
};
