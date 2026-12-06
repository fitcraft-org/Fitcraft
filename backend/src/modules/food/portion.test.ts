import { describe, expect, it } from 'vitest';
import { judgePortion, pieceDiameterCm, scaleRange, sizeFactor, tidy, type FoodPortionFacts, type SeenPortion } from './portion';

/** Portion maths: references, densities, counts and clamps; never the model's word alone when there is something to measure. */

const seen = (over: Partial<SeenPortion> = {}): SeenPortion => ({
  kind: 'curry',
  vessel: 'none',
  fill: null,
  sizeVsPlate: null,
  heightCm: null,
  count: null,
  pieceSize: null,
  diameterCm: null,
  volumeMl: null,
  grams: { low: 0, likely: 0, high: 0 },
  confidence: 'medium',
  ...over,
});
const roti: FoodPortionFacts = { name: 'Chapati/Roti', densityGPerMl: null, typicalPieceG: 36, servingG: 36, measures: [{ label: '1 chapati', grams: 36 }] };
const dal: FoodPortionFacts = { name: 'Dal tadka', densityGPerMl: 1.03, typicalPieceG: null, servingG: 150, measures: [{ label: '1 katori', grams: 150 }] };
const rice: FoodPortionFacts = { name: 'Boiled rice', densityGPerMl: 0.67, typicalPieceG: null, servingG: 300, measures: [] };

describe('judgePortion', () => {
  it('counts pieces with the food’s own piece weight and unit', () => {
    const r = judgePortion(seen({ kind: 'bread', count: { low: 2, likely: 2, high: 3 }, grams: { low: 60, likely: 80, high: 100 } }), roti);
    expect(r.method).toBe('count');
    expect(r.grams).toEqual({ low: 65, likely: 72, high: 119 });
    expect(r.household).toEqual({ quantity: 2, unit: 'chapati', grams: 72 });
    expect(r.basis).toBe('2 chapatis');
  });

  it('scales a flatbread by its area against an 18 cm roti', () => {
    const big = judgePortion(seen({ kind: 'bread', count: { low: 1, likely: 1, high: 1 }, diameterCm: 22, grams: { low: 40, likely: 50, high: 60 } }), roti);
    expect(big.grams.likely).toBe(Math.round(36 * (22 / 18) ** 2));
    expect(big.basis).toBe('1 chapati, about 22 cm across');
  });

  it('turns a katori into millilitres and grams with the food’s density', () => {
    const r = judgePortion(seen({ vessel: 'katori', fill: 1, grams: { low: 120, likely: 150, high: 180 } }), dal);
    expect(r.method).toBe('volume');
    expect(r.grams.likely).toBe(Math.round(150 * 1.03));
    expect(r.household).toEqual({ quantity: 1, unit: 'katori', grams: 155 });
    expect(r.basis).toBe('a full katori, about 150 ml');
    const half = judgePortion(seen({ vessel: 'katori', fill: 0.5 }), dal);
    expect(half.household?.quantity).toBe(0.5);
  });

  it('prefers a measured volume (drinks) over the vessel', () => {
    const r = judgePortion(seen({ kind: 'drink', vessel: 'glass', volumeMl: { low: 180, likely: 200, high: 220 } }), null);
    expect(r.grams.likely).toBe(204); // default drink density 1.02
  });

  it('estimates a heap on the plate from its width and height', () => {
    const r = judgePortion(seen({ kind: 'rice', vessel: 'plate', sizeVsPlate: 0.4, heightCm: 3, grams: { low: 150, likely: 200, high: 250 } }), rice);
    const width = 0.4 * 26;
    const expected = Math.PI * (width / 2) ** 2 * 3 * 0.6 * 0.67;
    expect(r.method).toBe('area');
    expect(r.grams.likely).toBe(Math.round(expected));
  });

  it('falls back to the model’s grams, with a wider range when unsure', () => {
    const r = judgePortion(seen({ kind: 'dry_dish', grams: { low: 0, likely: 100, high: 0 }, confidence: 'low' }), null);
    expect(r.method).toBe('model');
    expect(r.ambiguous).toBe(true);
    expect(r.grams).toEqual({ low: 55, likely: 100, high: 145 });
  });

  it('meets the model halfway when measurement and model disagree wildly', () => {
    const r = judgePortion(seen({ vessel: 'bowl', fill: 1, grams: { low: 40, likely: 50, high: 60 } }), dal);
    // 350 ml × 1.03 = 360 g vs the model's 50 g: geometric middle, flagged ambiguous.
    expect(r.grams.likely).toBe(Math.round(Math.sqrt(350 * 1.03 * 50)));
    expect(r.ambiguous).toBe(true);
  });

  it('clamps absurd values', () => {
    const huge = judgePortion(seen({ kind: 'rice', grams: { low: 2000, likely: 2500, high: 3000 } }), rice);
    expect(huge.grams.likely).toBeLessThanOrEqual(700);
    const chutney = judgePortion(seen({ kind: 'condiment', grams: { low: 400, likely: 500, high: 600 } }), null);
    expect(chutney.grams.likely).toBe(150);
    const tiny = judgePortion(seen({ grams: { low: 0, likely: 0.2, high: 0.5 } }), null);
    expect(tiny.grams.likely).toBeGreaterThanOrEqual(3);
  });

  it('keeps ranges ordered and scales them', () => {
    expect(tidy({ low: 200, likely: 100, high: 50 })).toEqual({ low: 50, likely: 100, high: 200 });
    expect(tidy({ low: 0, likely: 80, high: 0 })).toEqual({ low: 80, likely: 80, high: 80 });
    expect(scaleRange({ low: 100, likely: 150, high: 200 }, 0.5)).toEqual({ low: 50, likely: 75, high: 100 });
  });
});

/**
 * Regressions from the first live eval (2026-11-22). Each names the case and
 * what went wrong; none of them special-cases an eval meal.
 */
describe('judgePortion: live eval regressions', () => {
  const masalaDosa: FoodPortionFacts = { name: 'Masala dosa', densityGPerMl: null, typicalPieceG: 209.7, servingG: 209.7, measures: [{ label: '1 dosa', grams: 209.7 }] };
  const samosa: FoodPortionFacts = { name: 'Samosa', densityGPerMl: null, typicalPieceG: 100, servingG: 100, measures: [{ label: '1 regular/large', grams: 100 }, { label: '1 small/individual', grams: 25 }] };
  const hamburger: FoodPortionFacts = { name: 'Hamburger', densityGPerMl: null, typicalPieceG: null, servingG: 145, measures: [{ label: '1 hamburger', grams: 145 }] };
  const milk: FoodPortionFacts = { name: 'Milk, whole', densityGPerMl: 1.03, typicalPieceG: null, servingG: 244, measures: [{ label: '1 cup', grams: 244 }] };
  const fnddsRoti: FoodPortionFacts = { name: 'Bread, chappatti or roti', densityGPerMl: null, typicalPieceG: 40, servingG: 40, measures: [{ label: '1 medium chappatti or roti (7")', grams: 40 }] };
  const idli: FoodPortionFacts = { name: 'Idli', densityGPerMl: null, typicalPieceG: 25.1, servingG: 25.1, measures: [{ label: '1 idli', grams: 25.1 }] };

  it('uses a weight the member stated, whatever the count or vessel says (t13 hamburger 145 → 110 g, t14 biryani 250 ml → 250 g)', () => {
    const burger = judgePortion(seen({ kind: 'other', count: { low: 1, likely: 1, high: 1 }, statedGrams: 110, grams: { low: 100, likely: 110, high: 120 } }), hamburger);
    expect(burger).toMatchObject({ method: 'stated', grams: { low: 99, likely: 110, high: 121 }, ambiguous: false, basis: '1 hamburger, 110 g as described' });
    expect(burger.household).toEqual({ quantity: 1, unit: 'hamburger', grams: 110 });
    const bowl = judgePortion(seen({ kind: 'rice', vessel: 'bowl', volumeMl: { low: 230, likely: 250, high: 270 }, statedGrams: 250 }), rice);
    expect(bowl.grams.likely).toBe(250);
    expect(bowl.basis).toBe('250 g as described');
    expect(bowl.household).toBeNull();
    // Nothing stated: the measurement still wins.
    expect(judgePortion(seen({ kind: 'other', count: { low: 1, likely: 1, high: 1 }, grams: { low: 100, likely: 110, high: 120 } }), hamburger).grams.likely).toBe(145);
  });

  it('scales a flatbread by area only against the size its piece weight is for (t04 masala dosa 427 → 281 kcal)', () => {
    // INDB's masala dosa names no size: a 20 cm dosa is one dosa, not 1.23 rotis' worth of area.
    const dosa = judgePortion(seen({ kind: 'bread', count: { low: 1, likely: 1, high: 1 }, diameterCm: 20, grams: { low: 150, likely: 170, high: 190 } }), masalaDosa);
    expect(dosa.grams.likely).toBe(210);
    // A record that names its diameter (7" roti) scales against that.
    expect(pieceDiameterCm(fnddsRoti, '1 medium chappatti or roti (7")')).toBeCloseTo(17.78, 1);
    const big = judgePortion(seen({ kind: 'bread', count: { low: 1, likely: 1, high: 1 }, diameterCm: 22, grams: { low: 40, likely: 50, high: 60 } }), fnddsRoti);
    expect(big.grams.likely).toBe(Math.round(40 * (22 / (7 * 2.54)) ** 2));
    expect(pieceDiameterCm(null, '1 piece (1/4 of 10" dia)')).toBeNull();
    expect(pieceDiameterCm(null, '1 Naan (10" dia)')).toBeCloseTo(25.4, 1);
  });

  it('does not make a "large" piece larger twice (t15 samosa 2 × 130 g → 2 × 100 g)', () => {
    expect(sizeFactor('large', '1 regular/large')).toBe(1);
    expect(sizeFactor('small', '1 regular/large')).toBe(0.75);
    expect(sizeFactor('large', '1 idli')).toBe(1.3);
    const two = judgePortion(seen({ kind: 'snack', count: { low: 2, likely: 2, high: 2 }, pieceSize: 'large', grams: { low: 180, likely: 200, high: 220 } }), samosa);
    expect(two.grams.likely).toBe(200);
  });

  it('places a portion inside a vessel by the model’s grams when it can’t say how full (t17 milk 206 → 250 g)', () => {
    const glass = judgePortion(seen({ kind: 'drink', vessel: 'glass', grams: { low: 240, likely: 250, high: 260 }, confidence: 'high' }), milk);
    expect(glass.method).toBe('volume');
    expect(glass.grams.likely).toBe(250);
    expect(glass.household?.unit).toBe('glass');
    // A small amount in a katori stays small (chutney 40 g, not 0.8 of a katori).
    const chutney = judgePortion(seen({ kind: 'condiment', vessel: 'katori', grams: { low: 36, likely: 40, high: 44 } }), null);
    expect(chutney.grams.likely).toBe(40);
    // A model that says far more than the vessel holds: a brimming katori (178 g) against 500 g, met halfway and flagged.
    const over = judgePortion(seen({ kind: 'curry', vessel: 'katori', grams: { low: 400, likely: 500, high: 600 } }), dal);
    expect(over.grams.likely).toBe(Math.round(Math.sqrt(150 * 1.15 * 1.03 * 500)));
    expect(over.ambiguous).toBe(true);
    // A fill the model did judge still decides.
    expect(judgePortion(seen({ vessel: 'katori', fill: 1, grams: { low: 60, likely: 80, high: 100 } }), dal).grams.likely).toBe(155);
  });

  it('widens the range when the database piece and the model disagree clearly (t03 idli 25 g vs 40 g each)', () => {
    const r = judgePortion(seen({ kind: 'bread', count: { low: 3, likely: 3, high: 3 }, grams: { low: 108, likely: 120, high: 132 } }), idli);
    expect(r.grams.likely).toBe(75); // still the database's idli
    expect(r.grams.high).toBe(132); // but the range reaches what the model saw
    // Counted pieces aren't capped at four servings: six idlis are 151 g, not 100 g.
    expect(judgePortion(seen({ kind: 'bread', count: { low: 6, likely: 6, high: 6 }, grams: { low: 140, likely: 150, high: 160 } }), idli).grams.likely).toBe(151);
  });
});
