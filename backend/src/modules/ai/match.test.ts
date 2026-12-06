import { describe, expect, it } from 'vitest';

import { namesAgree } from './ai.service';

const food = (name: string, localNames: string[] = []) => ({ name, localNames });

describe('matching recognised foods to the database', () => {
  it('matches when the key words agree', () => {
    expect(namesAgree({ name: 'Dal tadka', localName: 'Toor dal' }, food('Dal tadka (toor dal)'))).toBe(true);
    expect(namesAgree({ name: 'Roti', localName: 'Chapati' }, food('Roti (whole wheat chapati)', ['chapati', 'phulka']))).toBe(true);
    expect(namesAgree({ name: 'Curd rice', localName: 'Dahi chawal' }, food('Curd rice'))).toBe(true);
  });

  it('does not swap one dish for a similar one', () => {
    expect(namesAgree({ name: 'Tomato chutney', localName: 'Tomato chutney' }, food('Coconut chutney'))).toBe(false);
    expect(namesAgree({ name: 'Paneer butter masala', localName: null }, food('Butter chicken'))).toBe(false);
  });
});
