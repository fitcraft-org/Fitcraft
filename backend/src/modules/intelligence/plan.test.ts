import { addDays, planAcceptSchema, type Sport } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import { buildPlanPreview, type PlanInput } from './plan';
import { ALL_DOMAINS_ON } from './rules';

/** Thursday 19 Nov 2026: the plan covers Fri 20 – Thu 26. */
const TODAY = '2026-11-19';

/** Every `weekday` date (YYYY-MM-DD list) in the 4 weeks ending today. */
const days = (...dates: string[]) => dates;
const MONDAYS = days('2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16');
const WEDNESDAYS = days('2026-10-28', '2026-11-04', '2026-11-11', '2026-11-18');
const SATURDAYS = days('2026-10-24', '2026-10-31', '2026-11-07', '2026-11-14');
const FRIDAYS = days('2026-10-23', '2026-10-30', '2026-11-06', '2026-11-13');
const SUNDAYS = days('2026-10-25', '2026-11-01', '2026-11-08', '2026-11-15');

const walks = (dates: string[], minutes = 30, sport: Sport = 'walk') => dates.map((localDate) => ({ localDate, sport, movingSeconds: minutes * 60 }));

function input(over: Partial<PlanInput> = {}): PlanInput {
  return {
    kind: 'activity',
    today: TODAY,
    domains: { ...ALL_DOMAINS_ON },
    sourceInsightId: 'ins-1',
    activities: [],
    sport: 'walk',
    minutesPerDay: 25,
    waterTargetMl: null,
    sleep: [],
    enrolments: [],
    ...over,
  };
}

const valid = (items: unknown[]) => expect(planAcceptSchema.safeParse({ sourceInsightId: null, items }).success).toBe(true);

describe('activity plan', () => {
  it('suggests the weekdays you usually walk, at your typical minutes', () => {
    const p = buildPlanPreview(input({ activities: walks([...MONDAYS, ...WEDNESDAYS, ...SATURDAYS]) }));
    expect(p.items.map((i) => i.localDate)).toEqual(['2026-11-21', '2026-11-23', '2026-11-25']);
    expect(p.items[0]).toEqual({ kind: 'activity', title: 'Walk · 30 min', detail: 'A day you usually walk', localDate: '2026-11-21', minutes: 30, sourceInsightId: 'ins-1' });
    expect(p.basis).toBe('From the days you usually walk (Mon, Wed and Sat) over the last 4 weeks, at your typical 30 minutes.');
    valid(p.items);
  });

  it('is deterministic', () => {
    const i = input({ activities: walks([...SATURDAYS, ...MONDAYS, ...WEDNESDAYS].reverse(), 42) });
    expect(buildPlanPreview(i)).toEqual(buildPlanPreview(structuredClone(i)));
    expect(buildPlanPreview(i).items.every((x) => x.minutes === 40)).toBe(true);
  });

  it('suggests 4 sessions for 4 active days a week, never more', () => {
    const p = buildPlanPreview(input({ activities: walks([...MONDAYS, ...WEDNESDAYS, ...SATURDAYS, ...FRIDAYS, ...SUNDAYS]) }));
    expect(p.items).toHaveLength(4);
    expect(p.items.map((i) => i.localDate)).toEqual(['2026-11-20', '2026-11-21', '2026-11-23', '2026-11-25']);
  });

  it('adds spread-out days when your usual days are fewer than 3', () => {
    const p = buildPlanPreview(input({ activities: walks(SUNDAYS) }));
    expect(p.items.map((i) => i.localDate)).toEqual(['2026-11-22', '2026-11-23', '2026-11-25']);
    expect(p.basis).toBe('From the days you usually walk (Sun) over the last 4 weeks, with Mon and Wed added to make 3, at your typical 30 minutes.');
    expect(p.items.map((i) => i.detail)).toEqual(['A day you usually walk', 'Added to spread the week', 'Added to spread the week']);
  });

  it('falls back to an even spread without a pattern, and only counts the focus sport', () => {
    const p = buildPlanPreview(input({ activities: [...walks(MONDAYS.slice(0, 2)), ...walks(WEDNESDAYS, 30, 'run')] }));
    expect(p.items.map((i) => i.localDate)).toEqual(['2026-11-21', '2026-11-23', '2026-11-25']);
    expect(p.items[0]!.minutes).toBe(25);
    expect(p.basis).toBe("There aren't enough recorded walks in the last 4 weeks to see a pattern, so this spreads 3 walks across the week (Mon, Wed and Sat) at 25 minutes each.");
  });

  it('reads nothing when activity is off', () => {
    const p = buildPlanPreview(input({ sport: null, minutesPerDay: null, domains: { ...ALL_DOMAINS_ON, activity: false }, activities: walks(MONDAYS) }));
    expect(p.basis).toBe("Intelligence isn't reading your activity, so this spreads 3 sessions across the week (Mon, Wed and Sat) at 20 minutes each.");
    expect(p.items[0]!.title).toBe('Session · 20 min');
  });
});

describe('other plans', () => {
  it('water from the target', () => {
    const p = buildPlanPreview(input({ kind: 'water', waterTargetMl: 2500 }));
    expect(p.items).toHaveLength(7);
    expect(p.items[0]).toMatchObject({ kind: 'water', title: 'Water · 2.5 L', localDate: '2026-11-20', minutes: null });
    expect(p.basis).toBe('From your daily water target of 2.5 L.');
    valid(p.items);
  });

  it('sleep from logged nights, or a logging reminder', () => {
    const sleep = [0, 1, 2, 4].map((n, i) => ({ id: `s${i}`, localDate: addDays(TODAY, -n), minutes: [420, 400, 450, 380][i]!, bedtime: ['23:10', '23:40', '00:20', '23:00'][i]!, wakeTime: '06:30', source: 'manual' as const }));
    const p = buildPlanPreview(input({ kind: 'sleep', sleep }));
    expect(p.items[0]).toMatchObject({ title: 'Sleep · around 6 h 40 min', detail: 'In bed around 23:10, as usual', minutes: 400 });
    expect(p.basis).toBe('From the 4 nights you logged in the last 2 weeks: typically 6 h 40 min, in bed around 23:10.');
    valid(p.items);
    expect(buildPlanPreview(input({ kind: 'sleep', sleep: sleep.slice(0, 2) })).items[0]!.title).toBe("Log last night's sleep");
  });

  it('club days until the programme ends', () => {
    const p = buildPlanPreview(input({ kind: 'club', enrolments: [{ enrolmentId: 'e1', clubName: 'Sunrise Runners', dayIndex: 37, durationDays: 40 }] }));
    expect(p.items.map((i) => [i.localDate, i.title])).toEqual([
      ['2026-11-20', 'Sunrise Runners: day 38 tasks'],
      ['2026-11-21', 'Sunrise Runners: day 39 tasks'],
      ['2026-11-22', 'Sunrise Runners: day 40 tasks'],
    ]);
    expect(p.basis).toBe('From your club programme: Sunrise Runners, days 38 to 40 of 40.');
    expect(buildPlanPreview(input({ kind: 'club' })).items).toEqual([]);
  });

  it('food is a plain reminder', () => {
    const p = buildPlanPreview(input({ kind: 'food' }));
    expect(p.items).toHaveLength(7);
    valid(p.items);
  });
});
