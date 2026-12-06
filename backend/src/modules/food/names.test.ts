import { describe, expect, it } from 'vitest';
import { countPhrase, displayName, plural, singular, unitFromMeasure } from './names';

/** Words members read: clean names, plurals and units (never "onion, raw" or "4 pavs"). */
describe('names', () => {
  it('drops USDA-style descriptor segments', () => {
    expect(displayName('Onion, raw')).toBe('Onion');
    expect(displayName('Onions, raw')).toBe('Onion');
    expect(displayName('Lemons, raw, without peel')).toBe('Lemon');
    expect(displayName('Beans, black, cooked')).toBe('Black beans');
    expect(displayName('Peas, green, raw')).toBe('Green peas');
    expect(displayName('Chopped onion')).toBe('Chopped onion');
    expect(displayName('Dal tadka (toor dal)')).toBe('Dal tadka (toor dal)');
  });

  it('pluralises the last word, and knows words that don’t change', () => {
    expect(plural('roti', 2)).toBe('rotis');
    expect(plural('pav', 4)).toBe('pav');
    expect(plural('lemon wedge', 2)).toBe('lemon wedges');
    expect(plural('patty', 2)).toBe('patties');
    expect(plural('sandwich', 2)).toBe('sandwiches');
    expect(plural('idli', 1)).toBe('idli');
    expect(singular('tomatoes')).toBe('tomato');
    expect(singular('peas')).toBe('peas');
  });

  it('counts items in their own words', () => {
    expect(countPhrase('Pav', 'roll', 4)).toBe('4 pav');
    expect(countPhrase('Lemon', 'wedge', 2)).toBe('2 lemon wedges');
    expect(countPhrase('Roti', 'chapati', 2)).toBe('2 rotis');
    expect(countPhrase('Idli', 'piece', 3)).toBe('3 idlis');
    expect(countPhrase('Pizza', 'slice', 2)).toBe('2 pizza slices');
  });

  it('reads a counting unit from a household measure', () => {
    expect(unitFromMeasure('1 medium/regular/sandwich size roll')).toBe('roll');
    expect(unitFromMeasure('1 slice or wedge')).toBe('wedge');
    expect(unitFromMeasure('1 chapati')).toBe('chapati');
    expect(unitFromMeasure('1 miniature/small roll')).toBe('roll');
    expect(unitFromMeasure('1 cup')).toBeNull();
    expect(unitFromMeasure('1 item, any size')).toBeNull();
    expect(unitFromMeasure('1 fruit (2-1/8" dia)')).toBe('fruit');
  });
});
