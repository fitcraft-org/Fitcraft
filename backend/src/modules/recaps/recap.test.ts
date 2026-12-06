import { describe, expect, it } from 'vitest';
import { bestDayOf, buildMonthlyRecap, coversByMonth, monthRange, previousMonth, recapList, recentMonths } from './recap';
import type { RecapSession } from './summary';

let seq = 0;
/** A 5 km, 30-minute run unless overridden. */
const s = (localDate: string, over: Partial<RecapSession> = {}): RecapSession => {
  seq += 1;
  return {
    id: `r${String(seq).padStart(4, '0')}`,
    sport: 'run',
    startedAt: new Date(`${localDate}T06:00:00Z`),
    localDate,
    movingSeconds: 1800,
    distanceM: 5000,
    elevationGainM: null,
    bestEfforts: [],
    ...over,
  };
};

const sessions = (): RecapSession[] => [
  s('2026-09-10', { bestEfforts: [{ distanceM: 5000, seconds: 1800 }] }),
  s('2026-09-20', { sport: 'ride', distanceM: 20000, movingSeconds: 3600 }),
  s('2026-10-03', { movingSeconds: 1700, bestEfforts: [{ distanceM: 5000, seconds: 1700 }] }),
  s('2026-10-03', { sport: 'yoga', distanceM: 0, movingSeconds: 1200 }),
  s('2026-10-15', { distanceM: 8000, movingSeconds: 2900 }),
  // After October: never changes October's recap.
  s('2026-11-02', { distanceM: 10000, movingSeconds: 3000, bestEfforts: [{ distanceM: 5000, seconds: 1500 }] }),
];

describe('months', () => {
  it('lists this month and the 11 before, newest first, across a year', () => {
    const m = recentMonths('2026-11-18');
    expect(m).toHaveLength(12);
    expect(m[0]).toBe('2026-11');
    expect(m[10]).toBe('2026-01');
    expect(m[11]).toBe('2025-12');
  });

  it('knows month ranges and the month before', () => {
    expect(monthRange('2028-02')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(previousMonth('2026-01')).toBe('2025-12');
  });
});

describe('buildMonthlyRecap', () => {
  it('adds up the month, its best day, top sport, records and change', () => {
    expect(buildMonthlyRecap('2026-10', sessions(), 'https://cdn.test/p.jpg')).toEqual({
      month: '2026-10',
      sessions: 3,
      minutes: 97,
      distanceKm: 13,
      activeDays: 2,
      topSport: 'run',
      // 3 Oct and 15 Oct both have 2900 s; the earlier day wins.
      bestDay: { localDate: '2026-10-03', minutes: 48 },
      records: [
        { key: 'run_5k', value: 1700, previous: 1800, activityId: expect.any(String), localDate: '2026-10-03' },
        { key: 'longest_run', value: 8000, previous: 5000, activityId: expect.any(String), localDate: '2026-10-15' },
      ],
      change: { minutesPct: 8, activeDaysDiff: 0 },
      coverUrl: 'https://cdn.test/p.jpg',
    });
  });

  it('has no comparison without a month before', () => {
    const r = buildMonthlyRecap('2026-09', sessions(), null)!;
    expect(r.change).toEqual({ minutesPct: null, activeDaysDiff: null });
    // First-ever marks count as records set that month.
    expect(r.records.map((x) => x.key)).toEqual(['run_5k', 'longest_run', 'longest_ride']);
  });

  it('is null for a month without sessions', () => {
    expect(buildMonthlyRecap('2026-08', sessions(), null)).toBeNull();
  });
});

describe('bestDayOf', () => {
  it('is null when no day has moving time', () => {
    expect(bestDayOf([s('2026-10-01', { movingSeconds: 0 })])).toBeNull();
    expect(bestDayOf([])).toBeNull();
  });
});

describe('recapList', () => {
  it('keeps months with sessions, newest first, with their covers', () => {
    const counts = new Map([
      ['2026-09', 2],
      ['2026-11', 1],
      ['2026-10', 0],
    ]);
    const covers = new Map([['2026-11', 'https://cdn.test/n.jpg']]);
    expect(recapList(['2026-09', '2026-10', '2026-11', '2026-08'], counts, covers)).toEqual([
      { month: '2026-11', sessions: 1, coverUrl: 'https://cdn.test/n.jpg' },
      { month: '2026-09', sessions: 2, coverUrl: null },
    ]);
  });
});

describe('coversByMonth', () => {
  it('takes the newest photo of each month', () => {
    const covers = coversByMonth([
      { localDate: '2026-10-02', createdAt: new Date('2026-10-02T10:00:00Z'), url: 'a' },
      { localDate: '2026-10-20', createdAt: new Date('2026-10-20T10:00:00Z'), url: 'b' },
      { localDate: '2026-10-25', createdAt: new Date('2026-10-25T10:00:00Z'), url: null },
      { localDate: '2026-11-01', createdAt: new Date('2026-10-31T20:00:00Z'), url: 'c' },
    ]);
    expect(Object.fromEntries(covers)).toEqual({ '2026-10': 'b', '2026-11': 'c' });
  });
});
