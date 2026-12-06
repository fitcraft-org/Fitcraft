import { describe, expect, it } from 'vitest';

import { groupStreak, weekStartOf } from './pacts.service';

describe('pact weeks', () => {
  it('weeks start on Monday', () => {
    expect(weekStartOf('2026-10-29')).toBe('2026-10-26'); // Thursday
    expect(weekStartOf('2026-10-26')).toBe('2026-10-26'); // Monday
    expect(weekStartOf('2026-11-01')).toBe('2026-10-26'); // Sunday
  });

  it('the shared streak counts back from the latest finished week', () => {
    expect(groupStreak([])).toBe(0);
    expect(groupStreak([true, true, false, true, true])).toBe(2);
    expect(groupStreak([true, true, true])).toBe(3);
    expect(groupStreak([true, false])).toBe(0);
  });
});
