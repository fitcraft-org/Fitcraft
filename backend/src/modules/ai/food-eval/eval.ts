import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { PreciseFoodEstimate } from '@fitcraft/shared';
import type { CatalogFood } from '../../../db/seed/foods-types';

/**
 * The food photo eval: cases, scoring and the summary. Metrics:
 * - item recall: share of the true items the pipeline found (matched to the
 *   true food, or to one of the case's accepted alternatives);
 * - kcal MAPE: mean absolute percentage error of the meal's total kcal;
 * - range coverage: share of meals whose true kcal falls inside the
 *   estimate's kcal range;
 * - grams MAPE: for found items, the error of the portion in grams.
 */

export interface TruthItem {
  label: string;
  /** The true food in the FitCraft database (`foods.source_ref`). */
  ref: string;
  /** Other refs that count as finding this item (e.g. USDA and INDB rice). */
  accept?: string[];
  /** Weighed edible grams. */
  grams: number;
  /** Optional measured kcal (e.g. from a packet label); otherwise computed from the database. */
  kcal?: number;
}

export interface EvalCase {
  id: string;
  kind: 'text' | 'photo';
  meal?: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  /** Text cases: the description (with portions) given to the model. */
  text?: string;
  /** Photo cases: image files, relative to the cases file (JPEG/PNG/WebP, about 1024 px). */
  image?: string;
  side?: string;
  truth: TruthItem[];
}

export function loadCases(file = join(__dirname, 'cases.json')): EvalCase[] {
  const body = JSON.parse(readFileSync(file, 'utf8')) as { cases: EvalCase[] };
  return body.cases;
}

export interface CaseScore {
  id: string;
  found: number;
  truthItems: number;
  truthKcal: number;
  estKcal: number | null;
  kcalRange: { low: number; high: number } | null;
  kcalError: number | null;
  inRange: boolean;
  gramsErrors: number[];
  missed: string[];
  /** What the pipeline made of each item, for finding the cause of an error. */
  items?: ItemDetail[];
  error?: string;
}

/** One estimated item, as the eval output records it. */
export interface ItemDetail {
  names: string[];
  kind?: string;
  preparation: string | null;
  fat?: string;
  statedGrams?: number | null;
  match: string | null;
  ref: string | null;
  matchScore: number;
  grams: number;
  gramsRange: { low: number; high: number };
  basis: string;
  kcal: number | null;
  kcalRange: { low: number; high: number } | null;
}

/** True kcal of an item: its measured kcal, or the database value × grams. */
export function truthKcal(t: TruthItem, catalog: Map<string, CatalogFood>): number {
  if (t.kcal != null) return t.kcal;
  const food = catalog.get(t.ref);
  if (!food) throw new Error(`Eval truth ${t.ref} is not in the food database`);
  return (food.n[0] * t.grams) / 100;
}

/** Scores one estimate. `refOf` gives each matched food id's source_ref. */
export function scoreCase(
  c: EvalCase,
  est: PreciseFoodEstimate | null,
  refOf: (foodId: string) => string | null,
  catalog: Map<string, CatalogFood>,
  error?: string,
  seen?: { names: string[]; kind?: string; preparation: string | null; fat?: string; statedGrams?: number | null }[],
): CaseScore {
  const truth = c.truth.reduce((s, t) => s + truthKcal(t, catalog), 0);
  const used = new Set<number>();
  const gramsErrors: number[] = [];
  const missed: string[] = [];
  for (const t of c.truth) {
    const ok = new Set([t.ref, ...(t.accept ?? [])]);
    const i = est?.items.findIndex((it, idx) => !used.has(idx) && it.match && ok.has(refOf(it.match.id) ?? '')) ?? -1;
    if (i >= 0) {
      used.add(i);
      gramsErrors.push(Math.abs(est!.items[i]!.estGrams - t.grams) / t.grams);
    } else missed.push(t.label);
  }
  const estKcal = est?.totals?.kcal ?? null;
  const range = est?.totals?.kcalRange ?? null;
  return {
    id: c.id,
    found: c.truth.length - missed.length,
    truthItems: c.truth.length,
    truthKcal: Math.round(truth),
    estKcal,
    kcalRange: range,
    kcalError: estKcal == null ? null : Math.abs(estKcal - truth) / truth,
    inRange: !!range && truth >= range.low && truth <= range.high,
    gramsErrors,
    missed,
    items: est?.items.map((it, i) => ({
      names: seen?.[i]?.names ?? [it.name],
      kind: seen?.[i]?.kind,
      preparation: it.preparation,
      fat: seen?.[i]?.fat,
      statedGrams: seen?.[i]?.statedGrams ?? null,
      match: it.match?.name ?? null,
      ref: it.match ? refOf(it.match.id) : null,
      matchScore: it.matchScore,
      grams: it.estGrams,
      gramsRange: it.gramsRange,
      basis: it.portionBasis,
      kcal: it.nutrients?.kcal ?? null,
      kcalRange: it.kcalRange,
    })),
    ...(error ? { error } : {}),
  };
}

export interface EvalSummary {
  cases: number;
  itemRecall: number;
  kcalMape: number | null;
  rangeCoverage: number;
  /** Mean width of the kcal range as a share of the estimate ((high − low) / kcal): coverage is only useful with narrow ranges. */
  rangeWidth: number | null;
  gramsMape: number | null;
  failures: number;
}

export function summarize(scores: CaseScore[]): EvalSummary {
  const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null);
  const round = (v: number | null) => (v == null ? null : Math.round(v * 1000) / 1000);
  const items = scores.reduce((s, c) => s + c.truthItems, 0);
  return {
    cases: scores.length,
    itemRecall: round(scores.reduce((s, c) => s + c.found, 0) / Math.max(1, items))!,
    kcalMape: round(mean(scores.flatMap((c) => (c.kcalError == null ? [] : [c.kcalError])))),
    rangeCoverage: round(scores.filter((c) => c.inRange).length / Math.max(1, scores.length))!,
    rangeWidth: round(mean(scores.flatMap((c) => (c.kcalRange && c.estKcal ? [(c.kcalRange.high - c.kcalRange.low) / c.estKcal] : [])))),
    gramsMape: round(mean(scores.flatMap((c) => c.gramsErrors))),
    failures: scores.filter((c) => c.error).length,
  };
}
