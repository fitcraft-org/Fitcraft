import { describe, expect, it } from 'vitest';
import {
  earliestStart,
  evaluateGoal,
  goalCurrent,
  goalWindow,
  isRealDate,
  mondayOf,
  monthBounds,
  newlyReached,
  projectedDate,
  sessionCounts,
  type GoalRecord,
  type GoalSession,
} from './goals';

const TODAY = '2026-11-18'; // a Wednesday; the week is 16–22 Nov

const goal = (over: Partial<GoalRecord> = {}): GoalRecord => ({
  id: 'g1',
  metric: 'distance_km',
  period: 'week',
  target: 30,
  sport: null,
  startsOn: '2026-11-02',
  endsOn: null,
  createdAt: new Date('2026-11-02T04:00:00Z'),
  ...over,
});

/** A 5 km, 30-minute run unless overridden. */
const s = (localDate: string, over: Partial<GoalSession> = {}): GoalSession => ({
  localDate,
  sport: 'run',
  movingSeconds: 1800,
  distanceM: 5000,
  bestEfforts: [],
  ...over,
});

describe('dates', () => {
  it('finds the Monday of the week', () => {
    expect(mondayOf('2026-11-18')).toBe('2026-11-16');
    expect(mondayOf('2026-11-16')).toBe('2026-11-16');
    expect(mondayOf('2026-11-22')).toBe('2026-11-16');
    expect(mondayOf('2027-01-01')).toBe('2026-12-28');
  });

  it('bounds calendar months, leap years included', () => {
    expect(monthBounds('2026-11-18')).toEqual({ start: '2026-11-01', end: '2026-11-30' });
    expect(monthBounds('2028-02-10')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(monthBounds('2026-12-31')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
  });

  it('accepts real dates only', () => {
    expect(isRealDate('2026-02-28')).toBe(true);
    expect(isRealDate('2026-02-30')).toBe(false);
    expect(isRealDate('2026-2-3')).toBe(false);
  });
});

describe('goalWindow', () => {
  it('is Monday–Sunday for week goals, the calendar month for month goals', () => {
    expect(goalWindow(goal(), TODAY)).toEqual({ start: '2026-11-16', end: '2026-11-22' });
    expect(goalWindow(goal({ period: 'month' }), TODAY)).toEqual({ start: '2026-11-01', end: '2026-11-30' });
  });

  it('runs from the day it was set to its date for by_date goals', () => {
    expect(goalWindow(goal({ period: 'by_date', startsOn: '2026-11-10', endsOn: '2026-12-31' }), TODAY)).toEqual({
      start: '2026-11-10',
      end: '2026-12-31',
    });
  });

  it('picks the earliest start to load sessions from', () => {
    expect(earliestStart([goal(), goal({ period: 'month' }), goal({ period: 'by_date', startsOn: '2026-10-20', endsOn: '2027-01-01' })], TODAY)).toBe('2026-10-20');
    expect(earliestStart([], TODAY)).toBe(TODAY);
  });
});

describe('goalCurrent', () => {
  const w = { start: '2026-11-16', end: '2026-11-22' };
  const sessions = [
    s('2026-11-15'), // the Sunday before: outside
    s('2026-11-16', { distanceM: 5049, movingSeconds: 1830 }),
    s('2026-11-16', { sport: 'ride', distanceM: 20000, movingSeconds: 2400 }),
    s('2026-11-18', { sport: 'yoga', distanceM: 0, movingSeconds: 1200 }),
  ];

  it('sums distance to one decimal, counts sessions, minutes and active days', () => {
    expect(goalCurrent({ metric: 'distance_km', sport: null }, sessions, w)).toBe(25);
    expect(goalCurrent({ metric: 'sessions', sport: null }, sessions, w)).toBe(3);
    expect(goalCurrent({ metric: 'minutes', sport: null }, sessions, w)).toBe(91);
    expect(goalCurrent({ metric: 'active_days', sport: null }, sessions, w)).toBe(2);
  });

  it('filters by sport when set', () => {
    expect(goalCurrent({ metric: 'distance_km', sport: 'run' }, sessions, w)).toBe(5);
    expect(goalCurrent({ metric: 'sessions', sport: 'ride' }, sessions, w)).toBe(1);
    expect(goalCurrent({ metric: 'minutes', sport: 'swim' }, sessions, w)).toBe(0);
  });

  it('takes the best 5 km and 10 km efforts on runs in the window, matching within a metre', () => {
    const bw = { start: '2026-11-01', end: '2026-12-31' };
    const efforts = [
      s('2026-10-30', { bestEfforts: [{ distanceM: 5000, seconds: 1500 }] }), // before the goal was set
      s('2026-11-05', { bestEfforts: [{ distanceM: 5000.4, seconds: 1700 }, { distanceM: 10000, seconds: 3600 }] }),
      s('2026-11-12', { sport: 'trail_run', bestEfforts: [{ distanceM: 5000, seconds: 1650 }] }),
      s('2026-11-13', { sport: 'ride', bestEfforts: [{ distanceM: 5000, seconds: 600 }] }), // not a run
      s('2026-11-14', { sport: 'treadmill', bestEfforts: [{ distanceM: 4998, seconds: 1200 }, 'junk'] }), // 2 m off
    ];
    expect(goalCurrent({ metric: 'run_5k_time', sport: null }, efforts, bw)).toBe(1650);
    expect(goalCurrent({ metric: 'run_10k_time', sport: 'ride' }, efforts, bw)).toBe(3600);
    expect(goalCurrent({ metric: 'run_10k_time', sport: null }, [], bw)).toBeNull();
  });
});

describe('projectedDate', () => {
  it('extends the rate so far to the target', () => {
    // 15 of 30 after 3 days (Mon–Wed): 5 a day, so day 6, Saturday.
    expect(projectedDate(15, 30, '2026-11-16', TODAY)).toBe('2026-11-21');
    expect(projectedDate(10, 30, '2026-11-16', '2026-11-16')).toBe('2026-11-18');
  });

  it('absorbs floating-point noise', () => {
    expect(projectedDate(0.3, 0.9, '2026-11-16', '2026-11-16')).toBe('2026-11-18');
  });

  it('is null with nothing done or the target reached', () => {
    expect(projectedDate(0, 30, '2026-11-16', TODAY)).toBeNull();
    expect(projectedDate(30, 30, '2026-11-16', TODAY)).toBeNull();
  });
});

describe('evaluateGoal', () => {
  it('reports progress, share and an on-track projection for a weekly goal', () => {
    const r = evaluateGoal(goal(), [s('2026-11-16'), s('2026-11-17'), s('2026-11-18')], TODAY);
    expect(r).toEqual({
      id: 'g1',
      metric: 'distance_km',
      period: 'week',
      target: 30,
      sport: null,
      startsOn: '2026-11-16',
      endsOn: '2026-11-22',
      current: 15,
      share: 0.5,
      done: false,
      projectedOn: '2026-11-21',
      onTrack: true,
      createdAt: '2026-11-02T04:00:00.000Z',
    });
  });

  it('is off track when the projection lands after the end', () => {
    const r = evaluateGoal(goal({ period: 'month', target: 100 }), [s('2026-11-03', { distanceM: 10000 })], TODAY);
    expect(r.current).toBe(10);
    expect(r.projectedOn).toBe('2027-04-29');
    expect(r.onTrack).toBe(false);
  });

  it('has no projection before the first session', () => {
    const r = evaluateGoal(goal({ metric: 'sessions', target: 3 }), [], TODAY);
    expect(r).toMatchObject({ current: 0, share: 0, done: false, projectedOn: null, onTrack: false });
  });

  it('caps the share at 1 once done', () => {
    const r = evaluateGoal(goal({ metric: 'active_days', target: 2 }), [s('2026-11-16'), s('2026-11-17'), s('2026-11-18')], TODAY);
    expect(r).toMatchObject({ current: 3, share: 1, done: true, projectedOn: null, onTrack: true });
  });

  it('projects a dated goal over the days that have passed, stopping at its end', () => {
    const g = goal({ period: 'by_date', metric: 'sessions', target: 10, startsOn: '2026-11-09', endsOn: '2026-11-15' });
    // Ended on Sunday with 5 of 10 in 7 days: 14 days at that pace.
    const r = evaluateGoal(g, [1, 2, 3, 4, 5].map((d) => s(`2026-11-1${d}`)), TODAY);
    expect(r).toMatchObject({ startsOn: '2026-11-09', endsOn: '2026-11-15', current: 5, projectedOn: '2026-11-22', onTrack: false });
  });

  it('scores run times by target over best', () => {
    const g = goal({ metric: 'run_5k_time', period: 'by_date', target: 1800, sport: 'ride', startsOn: '2026-11-01', endsOn: '2026-12-31' });
    const slower = evaluateGoal(g, [s('2026-11-05', { bestEfforts: [{ distanceM: 5000, seconds: 2000 }] })], TODAY);
    expect(slower).toMatchObject({ sport: null, current: 2000, share: 0.9, done: false, projectedOn: null, onTrack: false });
    const faster = evaluateGoal(g, [s('2026-11-05', { bestEfforts: [{ distanceM: 5000, seconds: 1790 }] })], TODAY);
    expect(faster).toMatchObject({ current: 1790, share: 1, done: true, onTrack: true });
    expect(evaluateGoal(g, [], TODAY)).toMatchObject({ current: null, share: 0, done: false, onTrack: false });
  });
});

describe('newlyReached', () => {
  it('is news only when done and not yet marked in this period', () => {
    expect(newlyReached(false, null, '2026-11-16')).toBe(false);
    expect(newlyReached(true, null, '2026-11-16')).toBe(true);
    expect(newlyReached(true, '2026-11-12', '2026-11-16')).toBe(true); // last week's
    expect(newlyReached(true, '2026-11-16', '2026-11-16')).toBe(false);
  });
});

describe('sessionCounts', () => {
  it('needs the session inside the window and in the goal sport', () => {
    expect(sessionCounts(goal(), '2026-11-17', 'ride', TODAY)).toBe(true);
    expect(sessionCounts(goal(), '2026-11-15', 'run', TODAY)).toBe(false);
    expect(sessionCounts(goal({ sport: 'swim' }), '2026-11-17', 'run', TODAY)).toBe(false);
  });

  it('only counts runs for run times', () => {
    const g = goal({ metric: 'run_10k_time', period: 'by_date', startsOn: '2026-11-01', endsOn: '2026-12-01' });
    expect(sessionCounts(g, '2026-11-17', 'treadmill', TODAY)).toBe(true);
    expect(sessionCounts(g, '2026-11-17', 'ride', TODAY)).toBe(false);
  });
});
