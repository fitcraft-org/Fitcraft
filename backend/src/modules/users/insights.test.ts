import { addDays } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import {
  bestEffortSeconds,
  buildInsights,
  clubFinisher,
  computeAchievements,
  computeMomentum,
  computeRecords,
  computeRhythm,
  computeSportMix,
  computeTopSports,
  goalDaysMet,
  isoWeekday,
  streakReachedOn,
  type InsightActivity,
  type InsightsInput,
} from './insights';

const TODAY = '2026-11-18'; // a Wednesday
const ago = (n: number) => addDays(TODAY, -n);

let seq = 0;
/** A 30-minute, 5 km morning run unless overridden; startedAt follows localDate and hour. */
const act = (localDate: string, over: Partial<InsightActivity> = {}): InsightActivity => {
  seq += 1;
  const hour = over.hour ?? 8;
  return {
    id: `a${String(seq).padStart(4, '0')}`,
    sport: 'run',
    startedAt: new Date(`${localDate}T${String(hour).padStart(2, '0')}:00:00Z`),
    localDate,
    hour,
    movingSeconds: 1800,
    distanceM: 5000,
    elevationGainM: null,
    bestEfforts: [],
    ...over,
  };
};

const fresh = (over: Partial<InsightsInput> = {}): InsightsInput => ({
  today: TODAY,
  joinedOn: TODAY,
  self: true,
  activities: [],
  checkinDays: [],
  enrolments: [],
  minutesPerDay: null,
  viewerTotals: null,
  ...over,
});

const NO_ACHIEVEMENTS = [
  { key: 'first_5k', earned: false, earnedOn: null, current: 0, target: 1 },
  { key: 'early_riser', earned: false, earnedOn: null, current: 0, target: 10 },
  { key: 'streak_4w', earned: false, earnedOn: null, current: 0, target: 28 },
  { key: 'km_500', earned: false, earnedOn: null, current: 0, target: 500 },
  { key: 'club_finisher', earned: false, earnedOn: null, current: 0, target: 40 },
  { key: 'half_marathon', earned: false, earnedOn: null, current: 0, target: 21.1 },
];

describe('buildInsights', () => {
  it('describes a brand-new profile', () => {
    expect(buildInsights(fresh())).toEqual({
      joinedOn: TODAY,
      sessions: 0,
      orbit: new Array(84).fill(false),
      streak: { current: 0, best: 0 },
      topSports: [],
      momentum: { weekly: new Array(12).fill(0), last28: 0, prev28: 0 },
      rhythm: null,
      sportMix: [],
      lifetime: { sessions: 0, minutes: 0, distanceKm: 0, firstOn: null },
      records: [],
      achievements: NO_ACHIEVEMENTS,
      goal: null,
      versus: null,
      hidden: { orbit: false, insights: false, records: false },
    });
  });

  it('shows the goal on your own profile only, and versus on others only', () => {
    const you = { sessions: 3, minutes: 95, distanceKm: 12.4 };
    const own = buildInsights(fresh({ minutesPerDay: 30, viewerTotals: you }));
    expect(own.goal).toEqual({ minutesPerDay: 30, daysMet: 0 });
    expect(own.versus).toBeNull();

    const other = buildInsights(fresh({ self: false, minutesPerDay: 30, viewerTotals: you, enrolments: null }));
    expect(other.goal).toBeNull();
    expect(other.versus).toEqual({ you, them: { sessions: 0, minutes: 0, distanceKm: 0 } });
  });

  it('treats a zero daily goal as no goal', () => {
    expect(buildInsights(fresh({ minutesPerDay: 0 })).goal).toBeNull();
  });

  it('counts club check-in days as active on your own profile only', () => {
    const input = fresh({ activities: [act(ago(2))], checkinDays: [ago(1), TODAY] });
    const own = buildInsights(input);
    expect(own.orbit.slice(-3)).toEqual([true, true, true]);
    expect(own.streak).toEqual({ current: 3, best: 3 });

    const other = buildInsights({ ...input, self: false, enrolments: null, viewerTotals: { sessions: 0, minutes: 0, distanceKm: 0 } });
    expect(other.orbit.slice(-3)).toEqual([true, false, false]);
    expect(other.streak).toEqual({ current: 1, best: 1 });
  });

  it('puts today last in the orbit and drops days older than 84', () => {
    const r = buildInsights(fresh({ activities: [act(TODAY), act(ago(83)), act(ago(84))] }));
    expect(r.orbit).toHaveLength(84);
    expect(r.orbit[83]).toBe(true);
    expect(r.orbit[0]).toBe(true);
    expect(r.orbit.filter(Boolean)).toHaveLength(2);
  });

  it('adds up lifetime totals and the first date', () => {
    const r = buildInsights(
      fresh({
        activities: [
          act(ago(400), { movingSeconds: 1830, distanceM: 4049 }),
          act(ago(10), { movingSeconds: 1800, distanceM: 6000, sport: 'ride' }),
        ],
      }),
    );
    expect(r.sessions).toBe(2);
    expect(r.lifetime).toEqual({ sessions: 2, minutes: 61, distanceKm: 10, firstOn: ago(400) });
  });

  it('compares the same last 28 days on someone else profile', () => {
    const you = { sessions: 1, minutes: 30, distanceKm: 5 };
    const r = buildInsights(
      fresh({
        self: false,
        enrolments: null,
        viewerTotals: you,
        activities: [act(ago(27), { movingSeconds: 600, distanceM: 2000 }), act(ago(28)), act(TODAY, { movingSeconds: 1200, distanceM: 3050 })],
      }),
    );
    expect(r.versus).toEqual({ you, them: { sessions: 2, minutes: 30, distanceKm: 5.1 } });
  });
});

describe('computeMomentum', () => {
  it('splits 84 days into 12 weeks ending today, oldest first', () => {
    const m = computeMomentum(
      [
        act(TODAY, { movingSeconds: 600 }),
        act(ago(6), { movingSeconds: 600 }),
        act(ago(7), { movingSeconds: 1200 }),
        act(ago(83), { movingSeconds: 3000 }),
        act(ago(84), { movingSeconds: 9999 }),
        act(addDays(TODAY, 1), { movingSeconds: 9999 }),
      ],
      TODAY,
    );
    expect(m.weekly).toEqual([50, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20, 20]);
  });

  it('compares the last 28 days with the 28 before', () => {
    const m = computeMomentum(
      [
        act(TODAY, { movingSeconds: 600 }),
        act(ago(27), { movingSeconds: 600 }),
        act(ago(28), { movingSeconds: 1800 }),
        act(ago(55), { movingSeconds: 1800 }),
        act(ago(56), { movingSeconds: 1800 }),
      ],
      TODAY,
    );
    expect(m.last28).toBe(20);
    expect(m.prev28).toBe(60);
  });
});

describe('computeRhythm', () => {
  it('is null under 10 sessions in the last 90 days', () => {
    const acts = [...Array.from({ length: 9 }, (_, i) => act(ago(i))), act(ago(90)), act(ago(120))];
    expect(computeRhythm(acts, TODAY)).toBeNull();
  });

  it('finds the busiest hour and ISO weekday', () => {
    const mondays = Array.from({ length: 6 }, (_, k) => act(ago(2 + 7 * k), { hour: 7 }));
    const others = [ago(1), ago(3), ago(4), ago(5)].map((d) => act(d, { hour: 18 }));
    const r = computeRhythm([...mondays, ...others, act(ago(95), { hour: 5 })], TODAY);
    expect(r).not.toBeNull();
    expect(r!.hour).toBe(7);
    expect(r!.weekday).toBe(1);
    expect(r!.hours).toHaveLength(24);
    expect(r!.hours[7]).toBe(6);
    expect(r!.hours[18]).toBe(4);
    expect(r!.hours.reduce((a, b) => a + b, 0)).toBe(10);
  });

  it('numbers weekdays from Monday = 1 to Sunday = 7', () => {
    expect(isoWeekday('2026-11-16')).toBe(1);
    expect(isoWeekday('2026-11-18')).toBe(3);
    expect(isoWeekday('2026-11-22')).toBe(7);
  });
});

describe('sports', () => {
  const acts = [
    act(ago(1), { sport: 'ride', movingSeconds: 7200 }),
    act(ago(2), { sport: 'run', movingSeconds: 3600 }),
    act(ago(40), { sport: 'swim', movingSeconds: 5400 }),
    act(ago(3), { sport: 'yoga', movingSeconds: 1800 }),
    act(ago(4), { sport: 'gym', movingSeconds: 20 }),
    act(ago(5), { sport: 'walk', movingSeconds: 0 }),
    act(ago(100), { sport: 'hike', movingSeconds: 99999 }),
  ];

  it('picks up to 3 sports by moving time over 90 days', () => {
    expect(computeTopSports(acts, TODAY)).toEqual(['ride', 'swim', 'run']);
  });

  it('mixes the last 30 days largest first and drops zeros', () => {
    expect(computeSportMix(acts, TODAY)).toEqual([
      { sport: 'ride', minutes: 120 },
      { sport: 'run', minutes: 60 },
      { sport: 'yoga', minutes: 30 },
    ]);
  });
});

describe('computeRecords', () => {
  it('keeps the fastest efforts with the best that stood before', () => {
    const d1 = act(ago(30), {
      bestEfforts: [
        { distanceM: 400, seconds: 100 },
        { distanceM: 1000, seconds: 290 },
        { distanceM: 5000, seconds: 1500 },
        { distanceM: 10000, seconds: 0 },
      ],
    });
    const d2 = act(ago(20), { bestEfforts: [{ distanceM: 5000, seconds: 1530 }, { distanceM: 1000, seconds: 300 }] });
    const d3 = act(ago(10), {
      sport: 'trail_run',
      distanceM: 21500,
      bestEfforts: [
        { distanceM: 5000, seconds: 1466 },
        { distanceM: 21097.5, seconds: 6600 },
      ],
    });
    // Ride efforts never count as running records.
    const ride = act(ago(5), { sport: 'ride', distanceM: 40000, elevationGainM: 310.4, bestEfforts: [{ distanceM: 5000, seconds: 400 }] });

    expect(computeRecords([ride, d3, d2, d1])).toEqual([
      { key: 'run_1k', value: 290, previous: null, activityId: d1.id, localDate: d1.localDate },
      { key: 'run_5k', value: 1466, previous: 1500, activityId: d3.id, localDate: d3.localDate },
      { key: 'run_half', value: 6600, previous: null, activityId: d3.id, localDate: d3.localDate },
      { key: 'longest_run', value: 21500, previous: 5000, activityId: d3.id, localDate: d3.localDate },
      { key: 'longest_ride', value: 40000, previous: null, activityId: ride.id, localDate: ride.localDate },
      { key: 'biggest_climb', value: 310.4, previous: null, activityId: ride.id, localDate: ride.localDate },
    ]);
  });

  it('tracks previous as the standing best, not the last attempt', () => {
    const a = act(ago(9), { distanceM: 8000 });
    const b = act(ago(8), { distanceM: 6000 });
    const c = act(ago(7), { distanceM: 12000 });
    const [longest] = computeRecords([a, b, c]);
    expect(longest).toEqual({ key: 'longest_run', value: 12000, previous: 8000, activityId: c.id, localDate: c.localDate });
  });

  it('counts a climb from any sport and ignores missing ones', () => {
    const r = computeRecords([act(ago(3), { sport: 'hike', distanceM: 0, elevationGainM: 820 }), act(ago(2), { sport: 'gym', distanceM: 0 })]);
    expect(r).toEqual([{ key: 'biggest_climb', value: 820, previous: null, activityId: expect.any(String), localDate: ago(3) }]);
  });

  it('is empty without activities', () => {
    expect(computeRecords([])).toEqual([]);
  });

  it('reads best efforts defensively', () => {
    expect(bestEffortSeconds(null, 1000)).toBeNull();
    expect(bestEffortSeconds('x', 1000)).toBeNull();
    expect(bestEffortSeconds([null, { distanceM: 1000 }, { distanceM: 1000, seconds: -5 }], 1000)).toBeNull();
    expect(bestEffortSeconds([{ distanceM: 1000, seconds: 260 }, { distanceM: 1000, seconds: 250 }], 1000)).toBe(250);
  });
});

describe('computeAchievements', () => {
  const byKey = (list: ReturnType<typeof computeAchievements>) => Object.fromEntries(list.map((a) => [a.key, a]));
  const days = (acts: InsightActivity[]) => new Set(acts.map((a) => a.localDate));

  it('always returns all six, in order', () => {
    expect(computeAchievements([], new Set(), TODAY, null)).toEqual(NO_ACHIEVEMENTS);
  });

  it('earns the first 5K on the first run of at least 5 km', () => {
    const acts = [act(ago(9), { sport: 'walk', distanceM: 8000 }), act(ago(8), { distanceM: 4999 }), act(ago(6), { sport: 'treadmill', distanceM: 5000 })];
    expect(byKey(computeAchievements(acts, days(acts), TODAY, null)).first_5k).toEqual({
      key: 'first_5k',
      earned: true,
      earnedOn: ago(6),
      current: 1,
      target: 1,
    });
  });

  it('counts early starts and caps progress', () => {
    const acts = [...Array.from({ length: 12 }, (_, i) => act(ago(20 - i), { hour: 6 })), act(ago(1), { hour: 7 })];
    expect(byKey(computeAchievements(acts, days(acts), TODAY, null)).early_riser).toEqual({
      key: 'early_riser',
      earned: true,
      earnedOn: ago(11),
      current: 10,
      target: 10,
    });
    const few = acts.slice(0, 4);
    expect(byKey(computeAchievements(few, days(few), TODAY, null)).early_riser).toMatchObject({ earned: false, current: 4 });
  });

  it('earns the 4-week streak on the 28th active day (a single gap is forgiven)', () => {
    const acts = Array.from({ length: 30 }, (_, i) => act(ago(30 - i))).filter((a) => a.localDate !== ago(15));
    expect(byKey(computeAchievements(acts, days(acts), TODAY, null)).streak_4w).toEqual({
      key: 'streak_4w',
      earned: true,
      earnedOn: ago(2),
      current: 28,
      target: 28,
    });
    const short = acts.slice(-27);
    expect(byKey(computeAchievements(short, days(short), TODAY, null)).streak_4w).toMatchObject({ earned: false, earnedOn: null, current: 27 });
  });

  it('earns 500 km when the running total crosses it', () => {
    const acts = [5, 4, 3, 2, 1].map((n) => act(ago(n), { sport: 'ride', distanceM: 100_000 }));
    expect(byKey(computeAchievements(acts, days(acts), TODAY, null)).km_500).toEqual({
      key: 'km_500',
      earned: true,
      earnedOn: ago(1),
      current: 500,
      target: 500,
    });
    const part = acts.slice(0, 3).concat(act(ago(1), { sport: 'ride', distanceM: 1_600 }));
    expect(byKey(computeAchievements(part, days(part), TODAY, null)).km_500).toMatchObject({ earned: false, current: 302 });
  });

  it('shows half-marathon progress as the longest run in km', () => {
    const short = [act(ago(3), { distanceM: 15_049 }), act(ago(2), { sport: 'ride', distanceM: 60_000 })];
    expect(byKey(computeAchievements(short, days(short), TODAY, null)).half_marathon).toEqual({
      key: 'half_marathon',
      earned: false,
      earnedOn: null,
      current: 15,
      target: 21.1,
    });
    const long = [...short, act(ago(1), { distanceM: 21_097 })];
    expect(byKey(computeAchievements(long, days(long), TODAY, null)).half_marathon).toEqual({
      key: 'half_marathon',
      earned: true,
      earnedOn: ago(1),
      current: 21.1,
      target: 21.1,
    });
  });
});

describe('streakReachedOn', () => {
  it('is null when the streak never got there', () => {
    expect(streakReachedOn(new Set([ago(3), ago(2)]), TODAY, 3)).toBeNull();
  });

  it('ignores days after today', () => {
    expect(streakReachedOn(new Set([ago(1), TODAY, addDays(TODAY, 1)]), TODAY, 3)).toBeNull();
  });
});

describe('clubFinisher', () => {
  it('reports the 40-day club with no progress on others profiles', () => {
    expect(clubFinisher(null)).toEqual({ key: 'club_finisher', earned: false, earnedOn: null, current: 0, target: 40 });
  });

  it('shows the furthest day of an active programme', () => {
    expect(
      clubFinisher([
        { state: 'active', startLocalDate: ago(11), todayLocal: TODAY, durationDays: 40 },
        { state: 'active', startLocalDate: ago(4), todayLocal: TODAY, durationDays: 21 },
      ]),
    ).toEqual({ key: 'club_finisher', earned: false, earnedOn: null, current: 12, target: 40 });
  });

  it('is earned by a completed enrolment, on its last programme day', () => {
    expect(
      clubFinisher([
        { state: 'completed', startLocalDate: '2026-08-01', todayLocal: TODAY, durationDays: 40 },
        { state: 'active', startLocalDate: ago(2), todayLocal: TODAY, durationDays: 40 },
      ]),
    ).toEqual({ key: 'club_finisher', earned: true, earnedOn: '2026-09-09', current: 40, target: 40 });
  });

  it('treats an active enrolment past its last day as finished', () => {
    expect(clubFinisher([{ state: 'active', startLocalDate: ago(40), todayLocal: TODAY, durationDays: 40 }])).toEqual({
      key: 'club_finisher',
      earned: true,
      earnedOn: ago(1),
      current: 40,
      target: 40,
    });
  });
});

describe('goalDaysMet', () => {
  it('counts days in the last 84 that reached the daily minutes', () => {
    const acts = [
      act(TODAY, { movingSeconds: 900 }),
      act(TODAY, { movingSeconds: 900 }),
      act(ago(1), { movingSeconds: 1770 }),
      act(ago(2), { movingSeconds: 1760 }),
      act(ago(84), { movingSeconds: 3600 }),
    ];
    expect(goalDaysMet(acts, TODAY, 30)).toBe(2);
  });
});
