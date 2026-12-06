/**
 * Deterministic nutrition and energy maths. AI may identify foods and estimate
 * portions, but every number shown to a member is computed here.
 */

export interface NutrientsPer100g {
  kcal: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG?: number | null;
}

export interface NutrientTotals {
  kcal: number;
  proteinG: number | null;
  carbsG: number | null;
  fatG: number | null;
  fiberG: number | null;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const scale = (v: number | null | undefined, f: number) => (v == null ? null : round1(v * f));

/** Nutrients for a quantity in grams of a food described per 100 g. */
export function nutrientsForGrams(per100g: NutrientsPer100g, grams: number): NutrientTotals {
  const f = grams / 100;
  return {
    kcal: Math.round(per100g.kcal * f),
    proteinG: scale(per100g.proteinG, f),
    carbsG: scale(per100g.carbsG, f),
    fatG: scale(per100g.fatG, f),
    fiberG: scale(per100g.fiberG, f),
  };
}

/**
 * Sums entries. A nutrient is null in the total only when it is unknown for
 * every entry; otherwise known values are summed and `partial` flags the gap,
 * so the UI can say "protein from 3 of 4 items".
 */
export function sumNutrients(entries: readonly NutrientTotals[]): NutrientTotals & { partial: boolean } {
  let partial = false;
  const sum = (key: keyof Omit<NutrientTotals, 'kcal'>) => {
    const known = entries.map((e) => e[key]).filter((v): v is number => v != null);
    if (known.length !== entries.length) partial = true;
    return known.length ? round1(known.reduce((a, b) => a + b, 0)) : null;
  };
  const result = {
    kcal: Math.round(entries.reduce((a, e) => a + e.kcal, 0)),
    proteinG: sum('proteinG'),
    carbsG: sum('carbsG'),
    fatG: sum('fatG'),
    fiberG: sum('fiberG'),
  };
  return { ...result, partial };
}

/** Household measures common in Indian kitchens, in grams/ml of water. Food-specific measures override these. */
export const GENERIC_MEASURES_G: Record<string, number> = {
  tsp: 5,
  tbsp: 15,
  cup: 240,
  katori: 150,
  glass: 250,
  ladle: 60,
};

// ------------------------------------------------------------------ energy

export type Sex = 'female' | 'male' | 'prefer_not_to_say';

/** Mifflin–St Jeor basal metabolic rate (kcal/day). Requires member-supplied metrics. */
export function bmrMifflinStJeor(p: { weightKg: number; heightCm: number; age: number; sex: Sex }): number {
  const base = 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age;
  // With no stated sex, use the midpoint of the two constants (+5 / −161).
  const offset = p.sex === 'male' ? 5 : p.sex === 'female' ? -161 : -78;
  return Math.round(base + offset);
}

/**
 * Activity energy from METs (Compendium of Physical Activities). Returns net kcal
 * above resting (MET − 1), which avoids double counting with BMR.
 */
export function kcalFromMet(p: { met: number; weightKg: number; minutes: number }): number {
  return Math.round(Math.max(0, p.met - 1) * p.weightKg * (p.minutes / 60));
}

/**
 * Representative MET values at a moderate effort, after the 2024 Adult
 * Compendium of Physical Activities. Kabaddi and kho-kho have no Compendium
 * entry and borrow a comparable field-sport value. Refine per intensity as
 * data improves; results are always shown as estimates.
 */
export const MET_BY_SPORT: Record<string, number> = {
  walk: 3.5,
  hike: 6,
  run: 9.8,
  ride: 7.5,
  swim: 7,
  gym: 5,
  yoga: 2.5,
  badminton: 5.5,
  cricket: 4.8,
  football: 7,
  other: 4,
  trail_run: 9.5,
  skating: 7,
  open_water_swim: 7.5,
  wheelchair: 3.8,
  treadmill: 9,
  indoor_ride: 7,
  elliptical: 5,
  rowing: 7,
  stair_climb: 9,
  skipping: 11,
  strength: 5,
  hiit: 8,
  circuit: 7.5,
  calisthenics: 5.5,
  pilates: 3,
  dance: 6,
  aerobics: 6.5,
  tennis: 7.3,
  table_tennis: 4,
  squash: 7.3,
  basketball: 6.5,
  volleyball: 4,
  hockey: 7.8,
  kabaddi: 6,
  kho_kho: 6,
  boxing: 7.5,
  martial_arts: 7,
  meditation: 1,
  breathwork: 1.3,
  stretching: 2.3,
};

/** Running MET from speed (ACSM-style relationship; valid ~6–20 km/h). */
export function runningMet(speedKmh: number): number {
  const vo2 = 0.2 * (speedKmh * 1000 / 60) + 3.5; // ml/kg/min, level ground
  return vo2 / 3.5;
}

/**
 * Keytel et al. (2005) heart-rate energy equation (gross kcal). Only valid for
 * steady aerobic exercise roughly 90–150 bpm; callers fall back to METs otherwise.
 */
export function kcalFromHeartRate(p: {
  avgHr: number;
  weightKg: number;
  age: number;
  sex: Sex;
  minutes: number;
}): number | null {
  if (p.avgHr < 90 || p.avgHr > 180 || p.sex === 'prefer_not_to_say') return null;
  const perMin =
    p.sex === 'male'
      ? (-55.0969 + 0.6309 * p.avgHr + 0.1988 * p.weightKg + 0.2017 * p.age) / 4.184
      : (-20.4022 + 0.4472 * p.avgHr - 0.1263 * p.weightKg + 0.074 * p.age) / 4.184;
  return perMin > 0 ? Math.round(perMin * p.minutes) : null;
}

export type KcalMethod = 'heart_rate' | 'met_speed' | 'met' | 'none';

/**
 * Picks the best available estimate of ACTIVE energy (calories above resting)
 * and reports which method produced it. MET paths already count MET − 1; the
 * heart-rate equation is gross, so resting energy (1 kcal per kg per hour) is
 * taken off. One definition everywhere keeps 1 BurnCredit = 100 active kcal.
 */
export function estimateActivityKcal(p: {
  sport: string;
  minutes: number;
  weightKg?: number;
  age?: number;
  sex?: Sex;
  avgHr?: number | null;
  avgSpeedKmh?: number;
}): { kcal: number | null; method: KcalMethod } {
  if (!p.weightKg || p.minutes <= 0) return { kcal: null, method: 'none' };

  if (p.avgHr && p.age && p.sex) {
    const hr = kcalFromHeartRate({ avgHr: p.avgHr, weightKg: p.weightKg, age: p.age, sex: p.sex, minutes: p.minutes });
    if (hr != null) return { kcal: Math.max(0, Math.round(hr - p.weightKg * (p.minutes / 60))), method: 'heart_rate' };
  }
  if (p.sport === 'run' && p.avgSpeedKmh && p.avgSpeedKmh >= 6 && p.avgSpeedKmh <= 20) {
    return {
      kcal: kcalFromMet({ met: runningMet(p.avgSpeedKmh), weightKg: p.weightKg, minutes: p.minutes }),
      method: 'met_speed',
    };
  }
  const met = MET_BY_SPORT[p.sport] ?? MET_BY_SPORT.other!;
  return { kcal: kcalFromMet({ met, weightKg: p.weightKg, minutes: p.minutes }), method: 'met' };
}

// ------------------------------------------------------------------ strength

/** Epley estimated one-rep max. */
export function estimatedOneRepMax(weightKg: number, reps: number): number {
  if (reps <= 0) return 0;
  if (reps === 1) return weightKg;
  return round1(weightKg * (1 + reps / 30));
}

// ------------------------------------------------------------------ heart rate

/** Five heart-rate zones from max HR (and resting HR for the Karvonen method). */
export function heartRateZones(maxHr: number, restingHr?: number): { zone: number; min: number; max: number }[] {
  const bounds = [0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
  const hrAt = (pct: number) =>
    Math.round(restingHr != null ? restingHr + pct * (maxHr - restingHr) : pct * maxHr);
  return bounds.slice(0, 5).map((lo, i) => ({ zone: i + 1, min: hrAt(lo), max: hrAt(bounds[i + 1]!) }));
}
