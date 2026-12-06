import { addDays } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import {
  averageRunPace,
  dailyAverage,
  dayFlags,
  hrAtPace,
  median,
  type ProgressSession,
  runPace,
  sinceStart,
  summarise,
  trainingLoad,
  typicalHrPace,
  weekBlocks,
} from './progress';

const today = '2026-11-18';
const ago = (n: number) => addDays(today, -n);

/** A 5 km run in 30 minutes (360 s/km) unless overridden. */
const run = (localDate: string, o: Partial<ProgressSession> = {}): ProgressSession => ({
  localDate,
  sport: 'run',
  movingSeconds: 1800,
  distanceM: 5000,
  avgHr: null,
  ...o,
});

describe('runPace', () => {
  it('is seconds per km for runs, trail runs and treadmill runs', () => {
    expect(runPace(run(today))).toBe(360);
    expect(runPace(run(today, { sport: 'trail_run' }))).toBe(360);
    expect(runPace(run(today, { sport: 'treadmill' }))).toBe(360);
  });

  it('is null for other sports and for runs without distance or time', () => {
    expect(runPace(run(today, { sport: 'ride' }))).toBeNull();
    expect(runPace(run(today, { distanceM: 0 }))).toBeNull();
    expect(runPace(run(today, { movingSeconds: 0 }))).toBeNull();
  });
});

describe('averageRunPace', () => {
  it('divides total run time by total run distance', () => {
    // 4800 s over 15 km.
    expect(averageRunPace([run(today), run(today, { movingSeconds: 3000, distanceM: 10000 })])).toBe(320);
  });

  it('leaves out other sports and runs without distance', () => {
    const sessions = [run(today), run(today, { sport: 'ride', movingSeconds: 600 }), run(today, { distanceM: 0, movingSeconds: 5000 })];
    expect(averageRunPace(sessions)).toBe(360);
  });

  it('is null without run distance', () => {
    expect(averageRunPace([])).toBeNull();
    expect(averageRunPace([run(today, { sport: 'walk' })])).toBeNull();
  });
});

describe('median', () => {
  it('takes the middle value, or the mean of the two middle values', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe('typicalHrPace', () => {
  it('is the median pace of runs with heart rate, to the nearest 5 s', () => {
    const sessions = [
      run(ago(1), { avgHr: 150 }), // 360
      run(ago(2), { avgHr: 150, movingSeconds: 1860 }), // 372
      run(ago(3), { avgHr: 150, movingSeconds: 2000 }), // 400
    ];
    expect(typicalHrPace(sessions, today)).toBe(370);
  });

  it('needs at least 3 runs with heart rate in the last 180 days', () => {
    const sessions = [
      run(ago(1), { avgHr: 150 }),
      run(ago(179), { avgHr: 150 }),
      run(ago(180), { avgHr: 150 }), // too old
      run(ago(2)), // no heart rate
      run(ago(3), { avgHr: 150, sport: 'ride' }), // not a run
    ];
    expect(typicalHrPace(sessions, today)).toBeNull();
    expect(typicalHrPace([...sessions, run(ago(4), { avgHr: 140 })], today)).toBe(360);
  });
});

describe('hrAtPace', () => {
  it('averages heart rate over runs within 20 s/km of the pace', () => {
    const sessions = [
      run(today, { avgHr: 150 }), // 360
      run(today, { avgHr: 155, movingSeconds: 1900 }), // 380, on the edge
      run(today, { avgHr: 170, movingSeconds: 1500 }), // 300, too fast
      run(today, { avgHr: 120, sport: 'ride' }),
      run(today), // no heart rate
    ];
    expect(hrAtPace(sessions, 360)).toBe(153);
  });

  it('is null without a pace or without nearby runs', () => {
    expect(hrAtPace([run(today, { avgHr: 150 })], null)).toBeNull();
    expect(hrAtPace([run(today, { avgHr: 150 })], 300)).toBeNull();
  });
});

describe('summarise', () => {
  it('counts sessions, minutes, km to one decimal and distinct active days', () => {
    const w = summarise([run(ago(1), { movingSeconds: 1750, distanceM: 5040 }), run(ago(1), { sport: 'gym', movingSeconds: 2000, distanceM: 0 }), run(ago(2))]);
    expect(w).toEqual({ sessions: 3, minutes: 93, distanceKm: 10, activeDays: 2, runPaceSecPerKm: 354 });
  });
});

describe('weekBlocks', () => {
  it('makes 7-day blocks, oldest first, the last one ending today', () => {
    const weeks = weekBlocks([], today, 4, null);
    expect(weeks.map((w) => w.start)).toEqual([ago(27), ago(20), ago(13), ago(6)]);
    expect(weeks[3]).toEqual({ start: ago(6), minutes: 0, distanceKm: 0, activeDays: 0, runPaceSecPerKm: null, hrAtPace: null });
  });

  it('puts each session in its block and ignores the rest', () => {
    const sessions = [
      run(today, { avgHr: 150 }),
      run(ago(6), { avgHr: 160, movingSeconds: 1900 }), // 380
      run(ago(7), { sport: 'ride', movingSeconds: 3600, distanceM: 20000 }),
      run(ago(28)), // before the range
      run(addDays(today, 1)), // after today
    ];
    const weeks = weekBlocks(sessions, today, 4, 365);
    expect(weeks[3]).toEqual({ start: ago(6), minutes: 62, distanceKm: 10, activeDays: 2, runPaceSecPerKm: 370, hrAtPace: 155 });
    expect(weeks[2]).toEqual({ start: ago(13), minutes: 60, distanceKm: 20, activeDays: 1, runPaceSecPerKm: null, hrAtPace: null });
    expect(weeks[0]!.minutes + weeks[1]!.minutes).toBe(0);
  });

  it('makes 13 and 52 blocks for 3m and 1y', () => {
    expect(weekBlocks([], today, 13, null)[0]!.start).toBe(ago(90));
    expect(weekBlocks([], today, 52, null)[0]!.start).toBe(ago(363));
  });
});

describe('sinceStart', () => {
  it('is null without sessions or before 56 days after the first', () => {
    expect(sinceStart([], [], today)).toBeNull();
    expect(sinceStart([run(ago(55))], [run(ago(55))], today)).toBeNull();
  });

  it('compares the first 28 days with the last 28', () => {
    const first = [run(ago(400)), run(ago(373)), run(ago(372))];
    const recent = [run(ago(28)), run(ago(27), { movingSeconds: 1200, distanceM: 4000 }), run(today), run(today)];
    expect(sinceStart(first, recent, today)).toEqual({
      firstOn: ago(400),
      then: { sessions: 2, minutes: 60, distanceKm: 10, activeDays: 2, runPaceSecPerKm: 360 },
      now: { sessions: 3, minutes: 80, distanceKm: 14, activeDays: 2, runPaceSecPerKm: 343 },
    });
  });

  it('does not count a first window that is also in the recent list twice', () => {
    const sessions = [run(ago(56)), run(ago(10))];
    const r = sinceStart([run(ago(56))], sessions, today);
    expect(r?.firstOn).toBe(ago(56));
    expect(r?.then.sessions).toBe(1);
    expect(r?.now.sessions).toBe(1);
  });
});

describe('trainingLoad', () => {
  it('compares the last 7 days with the weekly average of the 28 before', () => {
    const sessions = [
      { localDate: today, movingSeconds: 3600 },
      { localDate: ago(6), movingSeconds: 1800 },
      { localDate: ago(7), movingSeconds: 3600 },
      { localDate: ago(34), movingSeconds: 3600 },
      { localDate: ago(35), movingSeconds: 99_999 }, // too old
    ];
    expect(trainingLoad(sessions, today)).toEqual({ last7: 90, weeklyAvg: 30, ratio: 3 });
  });

  it('rounds the ratio to 2 decimals', () => {
    const sessions = [
      { localDate: today, movingSeconds: 60 * 40 },
      { localDate: ago(10), movingSeconds: 60 * 120 },
    ];
    expect(trainingLoad(sessions, today)).toEqual({ last7: 40, weeklyAvg: 30, ratio: 1.33 });
  });

  it('has no ratio without history', () => {
    expect(trainingLoad([{ localDate: today, movingSeconds: 1800 }], today)).toEqual({ last7: 30, weeklyAvg: 0, ratio: null });
    expect(trainingLoad([], today)).toEqual({ last7: 0, weeklyAvg: 0, ratio: null });
  });
});

describe('dailyAverage', () => {
  it('averages only the days with a total, inside the range', () => {
    const days = [
      { localDate: today, total: 100 },
      { localDate: ago(2), total: 51 },
      { localDate: ago(7), total: 1000 },
    ];
    expect(dailyAverage(days, ago(6), today)).toBe(76);
    expect(dailyAverage(days, ago(13), ago(7))).toBe(1000);
    expect(dailyAverage(days, ago(20), ago(14))).toBeNull();
  });
});

describe('dayFlags', () => {
  it('marks the last days oldest first, today last', () => {
    expect(dayFlags([today, ago(6), ago(7)], today, 7)).toEqual([true, false, false, false, false, false, true]);
    expect(dayFlags([], today, 7)).toEqual(Array(7).fill(false));
  });
});
