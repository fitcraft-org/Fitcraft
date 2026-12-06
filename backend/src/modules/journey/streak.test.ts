import { describe, expect, it } from 'vitest';
import { computeStreak } from './journey.service';

const s = (...d: string[]) => new Set(d);

describe('computeStreak', () => {
  it('counts consecutive active days ending today', () => {
    expect(computeStreak(s('2026-10-23', '2026-10-24', '2026-10-25'), '2026-10-25')).toEqual({
      current: 3,
      best: 3,
      graceDaysLeft: 1,
    });
  });

  it('does not break when today has no activity yet', () => {
    expect(computeStreak(s('2026-10-23', '2026-10-24'), '2026-10-25').current).toBe(2);
  });

  it('forgives a single missed day and reports the grace as used', () => {
    const r = computeStreak(s('2026-10-21', '2026-10-22', '2026-10-23'), '2026-10-25');
    expect(r.current).toBe(3);
    expect(r.graceDaysLeft).toBe(0);
  });

  it('ends after two missed days in a row', () => {
    expect(computeStreak(s('2026-10-20', '2026-10-21'), '2026-10-25').current).toBe(0);
  });

  it('keeps the best streak from history', () => {
    const r = computeStreak(s('2026-10-01', '2026-10-02', '2026-10-04', '2026-10-05', '2026-10-24'), '2026-10-25');
    expect(r.best).toBe(4);
    expect(r.current).toBe(1);
  });

  it('is zero with no history', () => {
    expect(computeStreak(s(), '2026-10-25')).toEqual({ current: 0, best: 0, graceDaysLeft: 1 });
  });
});
