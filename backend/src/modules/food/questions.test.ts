import { describe, expect, it } from 'vitest';
import { imageSize, photoCheck, serverIssues } from './photo-check';
import { buildQuestions, fatApplies, fatBaseline, fatSaid, isMilky, milkShare, noFatPreparation, REF_FOODS, validAnswers, type QuestionItem, type RefFoodKey } from './questions';
import { deflateSync } from 'node:zlib';

const all = new Set(Object.keys(REF_FOODS) as RefFoodKey[]);
const item = (over: Partial<QuestionItem>): QuestionItem => ({
  index: 0,
  name: 'Dal tadka',
  kind: 'curry',
  foodName: 'Dal tadka (toor dal)',
  dataSource: 'recipe',
  fatLevel: 'unknown',
  grams: { low: 130, likely: 150, high: 170 },
  confidence: 'medium',
  kcal: 160,
  sugarPer100: 1,
  ...over,
});

describe('questions', () => {
  it('asks about the least certain portion, the cooking fat, sugar and milk, at most three', () => {
    const q = buildQuestions(
      [
        item({ index: 0, name: 'Rice', kind: 'rice', grams: { low: 100, likely: 200, high: 300 }, confidence: 'low', kcal: 260 }),
        item({ index: 1 }),
        item({ index: 2, name: 'Masala chai', kind: 'drink', foodName: 'Hot tea (Garam Chai)', dataSource: 'indb', sugarPer100: 2.6, kcal: 34 }),
      ],
      all,
    );
    expect(q.map((x) => x.id)).toEqual(['portion_0', 'fat_1', 'sugar_2']);
    expect(q[1]!.defaultOptionId).toBe('normal'); // the recipe already has its tadka
    expect(q[2]!.defaultOptionId).toBe('one'); // INDB chai is sweetened
  });

  it('starts cooking fat at "normal" for dishes and "none" for plain foods', () => {
    expect(fatBaseline('indb', 'Potato cauliflower (Aloo gobhi)')).toBe('normal');
    expect(fatBaseline('recipe', 'Dal tadka (toor dal)')).toBe('normal');
    expect(fatBaseline('usda_sr', 'Okra, cooked, boiled, drained')).toBe('none');
    expect(fatBaseline('usda_fndds', 'Chicken curry')).toBe('normal');
    const [q] = buildQuestions([item({ dataSource: 'usda_sr', foodName: 'Okra, cooked, boiled, drained', name: 'Bhindi', kind: 'vegetable' })], all);
    expect(q).toMatchObject({ id: 'fat_0', defaultOptionId: 'none' });
  });

  it('uses the model’s own view of the fat as the default answer', () => {
    const [q] = buildQuestions([item({ fatLevel: 'lot', confidence: 'medium' })], all);
    expect(q).toMatchObject({ id: 'fat_0', defaultOptionId: 'lot' });
  });

  it('asks about milk for milky drinks only, with "No milk" for tea and coffee', () => {
    expect(isMilky('Masala chai', 'Hot tea (Garam Chai)')).toBe(true);
    expect(isMilky('Black coffee', 'Coffee, brewed')).toBe(false);
    expect(isMilky('Mango milkshake', 'Milk shake')).toBe(false);
    expect(milkShare('Chai', null)).toBe(0.33);
    expect(milkShare('Glass of milk', 'Milk, whole')).toBe(1);
    const q = buildQuestions([item({ name: 'Glass of milk', kind: 'dairy', foodName: 'Milk, whole, 3.25% milkfat', dataSource: 'usda_foundation', confidence: 'high', sugarPer100: 4.8 })], all);
    const milk = q.find((x) => x.id === 'milk_0')!;
    expect(milk.options.map((o) => o.id)).toEqual(['whole', 'toned', 'skimmed', 'plant']);
  });

  it('skips questions it can’t compute and ignores answers to questions not asked', () => {
    expect(buildQuestions([item({})], new Set()).map((q) => q.id)).toEqual([]);
    const q = buildQuestions([item({ confidence: 'low' })], all);
    expect(validAnswers(q, { portion_0: 'bigger', fat_0: 'huge', sugar_9: 'two' })).toEqual({ portion_0: 'bigger' });
  });
});

describe('cooking fat (live eval regressions, 2026-11-22)', () => {
  it('starts USDA mixed dishes at "normal": their records already include the fat (t13 hamburger, t15 samosa)', () => {
    expect(fatBaseline('usda_fndds', 'Hamburger', 'dish')).toBe('normal');
    expect(fatBaseline('usda_fndds', 'Samosa', 'dish')).toBe('normal');
    expect(fatBaseline('usda_fndds', 'Potato, french fries', 'vegetable')).toBe('normal');
    // Plain foods, and dishes that say so, start at "none".
    expect(fatBaseline('usda_fndds', 'Oatmeal, regular or quick, made with water, no added fat', 'grain')).toBe('none');
    expect(fatBaseline('usda_sr', 'Egg, whole, cooked, hard-boiled', 'egg')).toBe('none');
    expect(fatBaseline('usda_fndds', 'Roll, white, soft', 'bread')).toBe('none');
  });

  it('applies cooking fat only to cooked kinds not cooked without fat (t07 eggs, t17 milk, t05 chai, t14 raita)', () => {
    expect(fatApplies('curry', 'Sambar', 'Sambar')).toBe(true);
    expect(fatApplies('protein', 'Hard-boiled egg', 'Egg, whole, cooked, hard-boiled', 'hard-boiled')).toBe(false);
    expect(fatApplies('drink', 'Whole milk', 'Milk, whole, 3.25% milkfat')).toBe(false);
    expect(fatApplies('condiment', 'Cucumber raita', 'Cucumber raita (Kheere ka raita)')).toBe(false);
    expect(fatApplies('vegetable', 'Sliced cucumber', 'Cucumber, peeled, raw', 'sliced')).toBe(false);
    // Said otherwise: boiled then tempered, or a raw record for a fried item.
    expect(fatApplies('curry', 'Dal', 'Dal', 'boiled, tempered with ghee')).toBe(true);
    expect(fatApplies('vegetable', 'Bhindi fry', 'Okra, raw', 'stir-fried')).toBe(true);
    expect(fatApplies('rice', 'Jeera rice', 'Jeera rice')).toBe(true);
    expect(fatApplies('rice', 'White rice', 'Boiled rice')).toBe(false);
    expect(noFatPreparation('steamed')).toBe(true);
    expect(noFatPreparation(null, 'Okra, cooked, boiled, drained')).toBe(false); // the record alone doesn't say how it was cooked
  });

  it('never asks about oil in a boiled egg', () => {
    const q = buildQuestions([item({ name: 'Hard-boiled egg', kind: 'protein', foodName: 'Egg, whole, cooked, hard-boiled', dataSource: 'usda_sr', preparation: 'hard-boiled', confidence: 'medium' })], all);
    expect(q.find((x) => x.id.startsWith('fat_'))).toBeUndefined();
  });

  it('knows when words say how much fat was used (a description can tell nothing else, t21 pav)', () => {
    expect(fatSaid('Pav soft bread roll')).toBe(false);
    expect(fatSaid('Bhaji with a little butter')).toBe(true);
    expect(fatSaid('Samosa deep-fried')).toBe(true);
    expect(fatSaid('Egg hard-boiled')).toBe(true);
  });
});

describe('photo checks', () => {
  const png = (w: number, h: number) => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = 2;
    const len = Buffer.alloc(4);
    len.writeUInt32BE(13);
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), len, Buffer.from('IHDR'), ihdr, Buffer.alloc(4), deflateSync(Buffer.alloc(10))]);
  };
  const jpeg = (w: number, h: number) => {
    const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, ...Buffer.from('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0]);
    const sof = Buffer.alloc(19);
    sof.set([0xff, 0xc0, 0x00, 0x11, 0x08]);
    sof.writeUInt16BE(h, 5);
    sof.writeUInt16BE(w, 7);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.alloc(20)]);
  };

  it('reads the size from PNG and JPEG headers', () => {
    expect(imageSize(png(1024, 768))).toEqual({ width: 1024, height: 768 });
    expect(imageSize(jpeg(1024, 768))).toEqual({ width: 1024, height: 768 });
    expect(imageSize(Buffer.from('definitely not an image, just text'))).toBeNull();
  });

  it('flags tiny photos and extreme shapes, with one tip', () => {
    expect(serverIssues(png(200, 150).toString('base64'))).toEqual(['blurry']);
    expect(serverIssues(jpeg(1600, 400).toString('base64'))).toEqual(['cut_off']);
    expect(serverIssues(jpeg(1024, 768).toString('base64'))).toEqual([]);
    expect(photoCheck([])).toEqual({ ok: true, issues: [], tip: null });
    const c = photoCheck(['angled', 'dark', 'angled']);
    expect(c).toMatchObject({ ok: false, issues: ['dark', 'angled'] });
    expect(c.tip).toMatch(/dark/);
  });
});
