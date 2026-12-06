import { describe, expect, it } from 'vitest';
import {
  bmrMifflinStJeor,
  estimateActivityKcal,
  estimatedOneRepMax,
  heartRateZones,
  kcalFromMet,
  nutrientsForGrams,
  sumNutrients,
} from './index';

describe('nutrientsForGrams', () => {
  it('scales per-100 g values and keeps unknowns unknown', () => {
    const roti = { kcal: 297, proteinG: 9.8, carbsG: 51, fatG: 6, fiberG: null };
    expect(nutrientsForGrams(roti, 40)).toEqual({ kcal: 119, proteinG: 3.9, carbsG: 20.4, fatG: 2.4, fiberG: null });
  });
});

describe('sumNutrients', () => {
  it('sums known values and flags partial data', () => {
    const total = sumNutrients([
      { kcal: 100, proteinG: 5, carbsG: 10, fatG: 2, fiberG: null },
      { kcal: 50, proteinG: null, carbsG: 5, fatG: 1, fiberG: null },
    ]);
    expect(total).toMatchObject({ kcal: 150, proteinG: 5, carbsG: 15, fatG: 3, fiberG: null, partial: true });
  });

  it('an empty day is zero kcal and unknown macros, not a failed day', () => {
    expect(sumNutrients([])).toMatchObject({ kcal: 0, proteinG: null, partial: false });
  });
});

describe('energy', () => {
  it('Mifflin–St Jeor matches the published formula', () => {
    expect(bmrMifflinStJeor({ weightKg: 70, heightCm: 175, age: 30, sex: 'male' })).toBe(1649);
    expect(bmrMifflinStJeor({ weightKg: 60, heightCm: 162, age: 30, sex: 'female' })).toBe(1302);
  });

  it('MET kcal excludes resting energy', () => {
    expect(kcalFromMet({ met: 1, weightKg: 70, minutes: 60 })).toBe(0);
    expect(kcalFromMet({ met: 3.5, weightKg: 70, minutes: 60 })).toBe(175);
  });

  it('reports which method produced the estimate', () => {
    expect(estimateActivityKcal({ sport: 'yoga', minutes: 30 }).method).toBe('none');
    expect(estimateActivityKcal({ sport: 'yoga', minutes: 30, weightKg: 60 }).method).toBe('met');
    expect(estimateActivityKcal({ sport: 'run', minutes: 30, weightKg: 60, avgSpeedKmh: 10 }).method).toBe('met_speed');
    expect(
      estimateActivityKcal({ sport: 'run', minutes: 30, weightKg: 60, age: 30, sex: 'female', avgHr: 150 }).method,
    ).toBe('heart_rate');
  });
});

describe('strength and heart rate', () => {
  it('Epley 1RM', () => {
    expect(estimatedOneRepMax(100, 1)).toBe(100);
    expect(estimatedOneRepMax(100, 10)).toBe(133.3);
  });

  it('builds five contiguous zones', () => {
    const zones = heartRateZones(190);
    expect(zones).toHaveLength(5);
    expect(zones[0]).toEqual({ zone: 1, min: 95, max: 114 });
    expect(zones[4]!.max).toBe(190);
  });
});
