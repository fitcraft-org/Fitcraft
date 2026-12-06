import { addDays, type EnrolmentToday, type PersonalGoal, type ProgramTask } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import { clockFor } from './format';
import {
  ALL_DOMAINS_ON,
  fingerprintOf,
  RULES,
  runRules,
  THRESHOLDS,
  type FactActivity,
  type FactRecordActivity,
  type FactSleep,
  type IntelFacts,
  type RuleKey,
} from './rules';

/** Thursday 19 Nov 2026, 09:30 in India. The week is Mon 16 – Sun 22. */
const NOW = new Date('2026-11-19T04:00:00Z');
const TODAY = '2026-11-19';
const ago = (n: number, from = TODAY) => addDays(from, -n);

function facts(over: Partial<IntelFacts> = {}, timeZone = 'Asia/Kolkata', now = NOW): IntelFacts {
  const { today, hour } = clockFor(now, timeZone);
  return {
    now,
    timeZone,
    today,
    localHour: hour,
    domains: { ...ALL_DOMAINS_ON },
    activities: [],
    recordActivities: [],
    activityDates: [],
    checkinDays: [],
    enrolments: [],
    goals: [],
    foodDays: [],
    waterDays: [],
    waterTargetMl: null,
    sleep: [],
    challenges: [],
    personalChallenges: [],
    ...over,
  };
}

let seq = 0;
const id = (p: string) => `${p}-${String(++seq).padStart(4, '0')}`;

function act(localDate: string, over: Partial<FactActivity> = {}): FactActivity {
  return {
    id: id('act'),
    sport: 'walk',
    source: 'recorded',
    trustLevel: 'gps',
    startedAt: new Date(`${localDate}T06:00:00Z`),
    localDate,
    movingSeconds: 1800,
    distanceM: 2400,
    ...over,
  };
}

const rule = (key: RuleKey) => RULES.find((r) => r.key === key)!;
const run = (key: RuleKey, f: IntelFacts) => rule(key).run(f);

function task(dayIndex: number, title: string, done = false): ProgramTask {
  return { id: id('task'), dayIndex, title, body: '', taskType: 'movement', targetMinutes: 20, suggestedSessionId: null, done, doneLate: false };
}

function enrolment(over: Partial<EnrolmentToday> = {}): EnrolmentToday {
  return {
    enrolmentId: 'enr-1',
    club: { id: 'club-1', slug: 'sunrise-runners', name: 'Sunrise Runners' },
    state: 'active',
    startLocalDate: ago(11),
    todayLocalDate: TODAY,
    dayIndex: 12,
    durationDays: 40,
    tasks: [task(12, 'Morning walk'), task(12, 'Stretch')],
    missedTasks: [],
    completedTaskCount: 20,
    totalTaskCountToDate: 24,
    nextMilestone: 20,
    kind: 'community',
    premium: false,
    startsInDays: null,
    cohort: null,
    checkpoints: [],
    plan: 'keep',
    canJumpAhead: false,
    sample: false,
    ...over,
  };
}

function goal(over: Partial<PersonalGoal> = {}): PersonalGoal {
  return {
    id: 'goal-1',
    metric: 'distance_km',
    period: 'week',
    target: 20,
    sport: null,
    startsOn: '2026-11-16',
    endsOn: '2026-11-22',
    current: 14,
    share: 0.7,
    done: false,
    projectedOn: '2026-11-21',
    onTrack: true,
    createdAt: '2026-11-02T04:00:00.000Z',
    ...over,
  };
}

const night = (localDate: string, minutes: number, over: Partial<FactSleep> = {}): FactSleep => ({
  id: id('sleep'),
  localDate,
  minutes,
  bedtime: '23:10',
  wakeTime: '06:30',
  source: 'manual',
  ...over,
});

describe('walk_consistency', () => {
  const walksOn = (...days: number[]) => days.map((d) => act(ago(d)));

  it('needs walks on at least 3 of the last 7 days', () => {
    expect(run('walk_consistency', facts({ activities: walksOn(0, 3) }))).toBeNull();
    const c = run('walk_consistency', facts({ activities: walksOn(0, 3, 6) }))!;
    expect(c.observation).toBe('You recorded walks on 3 of the last 7 days.');
    expect(c.confidence).toBe('PARTIAL');
    expect(c.action).toEqual({ label: 'Plan next week', type: 'OPEN_PLAN_BUILDER', targetId: null });
  });

  it('is SUFFICIENT from 4 days, with each walk as evidence', () => {
    const acts = walksOn(0, 1, 3, 5);
    const c = run('walk_consistency', facts({ activities: acts }))!;
    expect(c.observation).toBe('You recorded walks on 4 of the last 7 days.');
    expect(c.meaning).toBe('Based on recorded sessions. Want to plan next week around your schedule?');
    expect(c.confidence).toBe('SUFFICIENT');
    expect(c.evidence.map((e) => e.id).sort()).toEqual(acts.map((a) => a.id).sort());
    expect(c.evidence[0]).toMatchObject({ kind: 'activity', label: 'Walk · 30 min · 2.4 km', source: 'Recorded with GPS' });
    expect(c.why).toContain('13 Nov to 19 Nov');
    expect(c.window).toEqual({ start: '2026-11-13', end: TODAY });
  });

  it('counts a day once, ignores other sports and the 8th day back', () => {
    const acts = [act(ago(0)), act(ago(0)), act(ago(1), { sport: 'run' }), act(ago(2)), act(ago(7))];
    expect(run('walk_consistency', facts({ activities: acts }))).toBeNull();
  });
});

describe('active_days', () => {
  it('compares the last 7 days with the 7 before when both have 2+ active days', () => {
    const c = run('active_days', facts({ activities: [act(ago(0)), act(ago(2)), act(ago(4)), act(ago(8)), act(ago(10))] }))!;
    expect(c.observation).toBe('Active on 3 of the last 7 days, compared with 2 in the 7 days before.');
    expect(c.window).toEqual({ start: ago(13), end: TODAY });
    expect(c.confidence).toBe('PARTIAL');
  });

  it('says "the same" for equal weeks', () => {
    const c = run('active_days', facts({ activities: [act(ago(0)), act(ago(2)), act(ago(7)), act(ago(9))] }))!;
    expect(c.observation).toBe('Active on 2 of the last 7 days, the same as the 7 days before.');
  });

  it(`stays quiet when either week has fewer than ${THRESHOLDS.activeDaysMin} active days`, () => {
    expect(run('active_days', facts({ activities: [act(ago(0)), act(ago(8)), act(ago(9))] }))).toBeNull();
    expect(run('active_days', facts({ activities: [act(ago(0)), act(ago(1)), act(ago(8))] }))).toBeNull();
  });
});

describe('club rules', () => {
  it("club_today: today's open tasks, pointing at the enrolment", () => {
    const c = run('club_today', facts({ enrolments: [enrolment()] }))!;
    expect(c.observation).toBe('Day 12 of 40 in Sunrise Runners: 2 tasks today.');
    expect(c.action).toEqual({ label: "Open today's tasks", type: 'OPEN_CLUB_TODAY', targetId: 'enr-1' });
    expect(c.category).toBe('TRANSFORMATION');
    expect(c.evidence).toEqual([{ kind: 'enrolment', id: 'enr-1', label: 'Sunrise Runners · day 12 of 40', localDate: TODAY, source: 'Club programme' }]);
  });

  it('club_today: counts what is left, and is silent when everything is checked in or the club ended', () => {
    const one = run('club_today', facts({ enrolments: [enrolment({ tasks: [task(12, 'Morning walk', true), task(12, 'Stretch')] })] }))!;
    expect(one.observation).toBe('Day 12 of 40 in Sunrise Runners: 1 task left today.');
    expect(run('club_today', facts({ enrolments: [enrolment({ tasks: [task(12, 'Morning walk', true)] })] }))).toBeNull();
    expect(run('club_today', facts({ enrolments: [enrolment({ state: 'completed' })] }))).toBeNull();
  });

  it("club_missed: only yesterday's open task, still inside the late window", () => {
    const c = run('club_missed', facts({ enrolments: [enrolment({ missedTasks: [task(11, 'Evening stretch')] })] }))!;
    expect(c.observation).toBe("Yesterday's task in Sunrise Runners is still open: Evening stretch.");
    expect(c.meaning).toBe('You can still check it in; late check-ins still count.');
    expect(c.window).toEqual({ start: ago(1), end: ago(1) });
    expect(run('club_missed', facts({ enrolments: [enrolment({ missedTasks: [task(10, 'Older task')] })] }))).toBeNull();
    expect(run('club_missed', facts({ enrolments: [enrolment({ dayIndex: 1, missedTasks: [] })] }))).toBeNull();
  });

  it('club_milestone: the next checkpoint, within 2 days only', () => {
    const at = (dayIndex: number) => run('club_milestone', facts({ enrolments: [enrolment({ dayIndex, nextMilestone: 20 })] }));
    expect(at(17)).toBeNull();
    expect(at(18)!.observation).toBe('Your Day 20 checkpoint in Sunrise Runners opens in 2 days.');
    expect(at(19)!.observation).toBe('Your Day 20 checkpoint in Sunrise Runners opens tomorrow.');
    expect(at(20)!.observation).toBe('Your Day 20 checkpoint in Sunrise Runners opens today.');
    expect(at(20)!.title).toBe('Day 20 checkpoint');
    // Day 0 is open from enrolment, so it is never announced ahead.
    expect(run('club_milestone', facts({ enrolments: [enrolment({ dayIndex: 0, nextMilestone: 0, tasks: [] })] }))).toBeNull();
  });

  it('do not run when community is off', () => {
    const off = facts({ enrolments: [enrolment({ missedTasks: [task(11, 'Evening stretch')] })], domains: { ...ALL_DOMAINS_ON, community: false } });
    expect(runRules(off).map((c) => c.ruleKey)).toEqual([]);
  });
});

describe('goal_progress', () => {
  it('reports progress and days left in the period', () => {
    const c = run('goal_progress', facts({ goals: [goal()] }))!;
    expect(c.observation).toBe('14 of 20 km this week, 3 days left.');
    expect(c.meaning).toBe("Based on recorded sessions. If the pace so far holds, you'd reach it around 21 Nov.");
    expect(c.action).toEqual({ label: 'Open goals', type: 'OPEN_GOALS', targetId: 'goal-1' });
    expect(c.evidence[0]).toMatchObject({ kind: 'goal', id: 'goal-1', label: '20 km this week' });
  });

  it('stays neutral when behind', () => {
    const c = run('goal_progress', facts({ goals: [goal({ current: 4, onTrack: false, projectedOn: '2026-12-01' })] }))!;
    expect(c.observation).toBe('4 of 20 km this week, 3 days left.');
    expect(c.meaning).toBe('Based on recorded sessions. 16 km to go, and every recorded session counts toward it.');
  });

  it('words other metrics and the last day', () => {
    const c = run('goal_progress', facts({ goals: [goal({ metric: 'sessions', target: 4, current: 2, endsOn: TODAY, onTrack: false, projectedOn: null })] }))!;
    expect(c.observation).toBe('2 of 4 sessions this week, and today is the last day.');
  });

  it('skips goals that are done or run times', () => {
    expect(run('goal_progress', facts({ goals: [goal({ done: true })] }))).toBeNull();
    expect(run('goal_progress', facts({ goals: [goal({ metric: 'run_5k_time', target: 1500, current: 1600 })] }))).toBeNull();
  });
});

describe('streak_open', () => {
  const evening = new Date('2026-11-19T12:30:00Z'); // 18:00 in India

  it('mentions an open streak of 3+ days from 17:00 local, when nothing is recorded today', () => {
    const f = facts({ activityDates: [ago(3), ago(2), ago(1)] }, 'Asia/Kolkata', evening);
    const c = run('streak_open', f)!;
    expect(c.observation).toBe('Your 3-day streak is still open today.');
    expect(c.meaning).toBe("Any recorded session today keeps it going, and one rest day won't end it.");
    expect(c.action.type).toBe('START_RECORDING');
    expect(c.window).toEqual({ start: ago(3), end: TODAY });
  });

  it('is silent before 17:00, after a session today, or under 3 days', () => {
    expect(run('streak_open', facts({ activityDates: [ago(3), ago(2), ago(1)] }))).toBeNull(); // 09:30
    expect(run('streak_open', facts({ activityDates: [ago(2), ago(1), TODAY] }, 'Asia/Kolkata', evening))).toBeNull();
    expect(run('streak_open', facts({ activityDates: [ago(2), ago(1)] }, 'Asia/Kolkata', evening))).toBeNull();
  });

  it('counts club check-ins only while community is on', () => {
    const f = facts({ activityDates: [ago(2), ago(1)], checkinDays: [ago(3)] }, 'Asia/Kolkata', evening);
    expect(run('streak_open', f)!.domains).toEqual(['activity', 'community']);
    expect(run('streak_open', { ...f, domains: { ...ALL_DOMAINS_ON, community: false } })).toBeNull();
  });
});

describe('new_record', () => {
  const rec = (localDate: string, seconds: number, over: Partial<FactRecordActivity> = {}): FactRecordActivity => ({
    id: id('rec'),
    sport: 'run',
    startedAt: new Date(`${localDate}T06:00:00Z`),
    localDate,
    distanceM: 5000,
    elevationGainM: null,
    bestEfforts: [{ distanceM: 5000, seconds }],
    source: 'recorded',
    trustLevel: 'gps',
    ...over,
  });

  it('reports a record set in the last 3 days that beat an earlier one', () => {
    const newer = rec(ago(1), 1661);
    const c = run('new_record', facts({ recordActivities: [rec('2026-11-01', 1700), newer] }))!;
    expect(c.observation).toBe('New 5 km best: 27:41, 39 s faster than your previous best.');
    expect(c.action).toEqual({ label: 'See your records', type: 'OPEN_RECORDS', targetId: newer.id });
    expect(c.evidence[0]).toMatchObject({ kind: 'record', id: newer.id, localDate: ago(1) });
  });

  it('ignores older records and first-ever marks', () => {
    expect(run('new_record', facts({ recordActivities: [rec('2026-11-01', 1700), rec(ago(3), 1661)] }))).toBeNull();
    expect(run('new_record', facts({ recordActivities: [rec(ago(1), 1661)] }))).toBeNull();
  });
});

describe('food_logging_gap', () => {
  const logged = (...days: number[]) => days.map((d) => ({ localDate: ago(d), entries: 3 }));

  it('notes ≤2 logged days after ≥4 the week before, never mentioning weight', () => {
    const c = run('food_logging_gap', facts({ foodDays: logged(0, 4, 7, 8, 9, 10) }))!;
    expect(c.observation).toBe('Food logged on 2 of the last 7 days.');
    expect(c.meaning).toBe('The 7 days before, it was 4 of 7. Totals are only as complete as the log.');
    expect(c.action.type).toBe('LOG_FOOD');
    expect(`${c.observation} ${c.meaning} ${c.why} ${c.limits}`).not.toMatch(/weight|kg/i);
  });

  it('is silent at 3 recent days or 3 days before', () => {
    expect(run('food_logging_gap', facts({ foodDays: logged(0, 2, 4, 7, 8, 9, 10) }))).toBeNull();
    expect(run('food_logging_gap', facts({ foodDays: logged(0, 7, 8, 9) }))).toBeNull();
  });

  it('needs the nutrition domain', () => {
    expect(runRules(facts({ foodDays: logged(0, 7, 8, 9, 10), domains: { ...ALL_DOMAINS_ON, nutrition: false } }))).toEqual([]);
  });
});

describe('water_vs_target', () => {
  const water = (...ml: number[]) => ml.map((v, i) => ({ localDate: ago(i), ml: v }));

  it('compares the average on logged days with the target', () => {
    const c = run('water_vs_target', facts({ waterTargetMl: 2500, waterDays: water(2000, 1800, 2200, 1600) }))!;
    expect(c.observation).toBe('Water averaged 1.9 L on the 4 days you logged it, against a 2.5 L target.');
    expect(c.confidence).toBe('PARTIAL');
    expect(c.domains).toEqual(['sleep_water']);
  });

  it('needs a target and 4 logged days', () => {
    expect(run('water_vs_target', facts({ waterTargetMl: 2500, waterDays: water(2000, 1800, 2200) }))).toBeNull();
    expect(run('water_vs_target', facts({ waterTargetMl: null, waterDays: water(2000, 1800, 2200, 1600) }))).toBeNull();
  });
});

describe('sleep_consistency', () => {
  it('gives the typical night and range from 5+ logged nights, with no health judgement', () => {
    const sleep = [night(ago(0), 420), night(ago(1), 400), night(ago(2), 450), night(ago(4), 380), night(ago(5), 440)];
    const c = run('sleep_consistency', facts({ sleep }))!;
    expect(c.observation).toBe('You logged 5 of the last 7 nights: typically 7 h, from 6 h 20 min to 7 h 30 min.');
    expect(c.meaning).toBe("One week of logs can't tell us about your health; it only shows your pattern.");
    expect(c.confidence).toBe('PARTIAL');
    expect(c.action.type).toBe('LOG_SLEEP');
    expect(c.evidence[0]).toMatchObject({ kind: 'sleep', label: '7 h · 23:10 to 06:30', source: 'Logged by you' });
  });

  it('counts a night once when it was both logged and imported, and needs 5 nights', () => {
    const four = [night(ago(0), 420), night(ago(0), 300, { source: 'health_connect' }), night(ago(1), 400), night(ago(2), 450), night(ago(3), 380)];
    expect(run('sleep_consistency', facts({ sleep: four }))).toBeNull();
  });
});

describe('challenge_progress', () => {
  const challenge = {
    id: 'ch-1',
    slug: 'mandala-month',
    title: 'Mandala Month',
    organiser: 'FitCraft',
    startsAt: new Date('2026-11-01T00:00:00Z'),
    endsAt: new Date('2026-11-30T18:29:59Z'), // end of 30 Nov in India
    joinedAt: new Date('2026-11-03T03:00:00Z'),
    qualifyingDays: 9,
    targetDays: 20,
    qualifyingActivityIds: [],
  };

  it('reports qualifying days and days left, pointing at the challenge slug', () => {
    const c = run('challenge_progress', facts({ challenges: [challenge] }))!;
    expect(c.observation).toBe('Mandala Month: 9 of 20 qualifying days, 11 days left.');
    expect(c.action).toEqual({ label: 'Open challenge', type: 'OPEN_CHALLENGE', targetId: 'mandala-month' });
    expect(c.domains).toEqual(['community', 'activity']);
  });

  it('ignores challenges that are not running and needs community and activity', () => {
    expect(run('challenge_progress', facts({ challenges: [{ ...challenge, startsAt: new Date('2026-12-01T00:00:00Z'), endsAt: new Date('2026-12-31T00:00:00Z') }] }))).toBeNull();
    expect(runRules(facts({ challenges: [challenge], domains: { ...ALL_DOMAINS_ON, activity: false } }))).toEqual([]);
  });
});

describe('personal_challenge', () => {
  const pushups = {
    runId: 'run-1',
    title: '25 Push-Ups',
    goal: 'pushups' as const,
    unit: 'reps' as const,
    startDate: '2026-11-02',
    endDate: '2026-12-27',
    progress: { rule: 'best_set' as const, start: 8, best: 15, target: 25, share: 0.41 },
    activityIds: [],
    countsGymcraft: true,
  };

  it('reports the best set against the goal, pointing at the run', () => {
    const c = run('personal_challenge', facts({ personalChallenges: [pushups] }))!;
    expect(c.observation).toBe('25 Push-Ups: best set 15 of 25.');
    expect(c.meaning).toBe("Based on the sets you logged and your GymCraft workouts. Separate sets don't add together.");
    expect(c.action).toEqual({ label: 'Open challenge', type: 'OPEN_CHALLENGE', targetId: 'run-1' });
    expect(c.title).toBe('Your challenge');
    expect(c.category).toBe('GOAL');
    expect(c.domains).toEqual(['activity']);
    expect(c.evidence[0]).toEqual({ kind: 'challenge', id: 'run-1', label: '25 Push-Ups', localDate: null, source: 'Your challenge' });
    expect(c.window).toEqual({ start: '2026-11-02', end: TODAY });
    expect(fingerprintOf(c)).toBe('personal_challenge|best=15|runId=run-1|target=25');
  });

  it('words each rule from the progress, with the sessions that counted as evidence', () => {
    const walk = act(ago(1));
    const yoga = {
      ...pushups,
      runId: 'run-2',
      title: 'YogaCraft',
      goal: 'yoga_weekly' as const,
      unit: 'sessions' as const,
      progress: { rule: 'weekly_sessions' as const, week: 2, weeks: 4, thisWeek: 2, perWeek: 3, weeksMet: 1, share: 0.42 },
    };
    expect(run('personal_challenge', facts({ personalChallenges: [yoga] }))!.observation).toBe('YogaCraft: 2 of 3 sessions this week, week 2 of 4.');
    const daily = {
      ...pushups,
      runId: 'run-3',
      title: 'Daily walk',
      goal: 'daily_walk' as const,
      unit: 'minutes' as const,
      activityIds: [walk.id],
      progress: { rule: 'daily_target' as const, daysMet: 5, daysRequiredSoFar: 6, daysRequired: 28, today: 'not_yet' as const, todayValue: null, target: 30, share: 0.18 },
    };
    const c = run('personal_challenge', facts({ personalChallenges: [daily], activities: [walk] }))!;
    expect(c.observation).toBe('Daily walk: goal met on 5 of 6 required days so far.');
    expect(c.evidence.map((e) => e.id)).toEqual(['run-3', walk.id]);
  });

  it('never words body goals, waits for something logged, and needs the activity domain', () => {
    const weight = { ...pushups, goal: 'weight_loss' as const, unit: 'kg' as const, progress: { rule: 'reach_down' as const, start: 76, latest: 74.5, target: 71, changed: 1.5, goalChange: 5, share: 0.3 } };
    expect(run('personal_challenge', facts({ personalChallenges: [weight] }))).toBeNull();
    expect(run('personal_challenge', facts({ personalChallenges: [{ ...pushups, progress: { ...pushups.progress, best: null } }] }))).toBeNull();
    expect(run('personal_challenge', facts({ personalChallenges: [{ ...pushups, startDate: '2026-11-23' }] }))).toBeNull();
    expect(runRules(facts({ personalChallenges: [pushups], domains: { ...ALL_DOMAINS_ON, activity: false } }))).toEqual([]);
  });
});

describe("the member's own time zone", () => {
  // The same instant: 17:00 on Thu 19 Nov in Auckland, 23:00 on Wed 18 Nov in New York.
  const instant = new Date('2026-11-19T04:00:00Z');

  it('works out today and the hour per member', () => {
    expect(clockFor(instant, 'Pacific/Auckland')).toEqual({ today: '2026-11-19', hour: 17 });
    expect(clockFor(instant, 'America/New_York')).toEqual({ today: '2026-11-18', hour: 23 });
  });

  it('streak_open: open in Auckland, already kept in New York', () => {
    const activityDates = ['2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18'];
    const auckland = run('streak_open', facts({ activityDates }, 'Pacific/Auckland', instant));
    const newYork = run('streak_open', facts({ activityDates }, 'America/New_York', instant));
    expect(auckland?.observation).toBe('Your 4-day streak is still open today.');
    expect(newYork).toBeNull();
  });

  it('walk_consistency: the 7-day window ends on each member’s own today', () => {
    const activities = ['2026-11-12', '2026-11-13', '2026-11-14'].map((d) => act(d));
    expect(run('walk_consistency', facts({ activities }, 'Pacific/Auckland', instant))).toBeNull();
    expect(run('walk_consistency', facts({ activities }, 'America/New_York', instant))?.observation).toBe('You recorded walks on 3 of the last 7 days.');
  });

  it('goal_progress: days left counts from the local day', () => {
    const g = goal();
    expect(run('goal_progress', facts({ goals: [g] }, 'Pacific/Auckland', instant))!.observation).toBe('14 of 20 km this week, 3 days left.');
    expect(run('goal_progress', facts({ goals: [g] }, 'America/New_York', instant))!.observation).toBe('14 of 20 km this week, 4 days left.');
  });
});

describe('runRules and fingerprints', () => {
  it('runs only rules whose domains are on', () => {
    const f = facts({
      activities: [act(ago(0)), act(ago(1)), act(ago(3))],
      foodDays: [0, 7, 8, 9, 10].map((d) => ({ localDate: ago(d), entries: 2 })),
      enrolments: [enrolment()],
    });
    expect(runRules(f).map((c) => c.ruleKey).sort()).toEqual(['club_today', 'food_logging_gap', 'walk_consistency']);
    const off = { ...f, domains: { ...ALL_DOMAINS_ON, activity: false, community: false } };
    expect(runRules(off).map((c) => c.ruleKey)).toEqual(['food_logging_gap']);
  });

  it('fingerprints the rule and the stated facts, not the dates', () => {
    const a = run('walk_consistency', facts({ activities: [act(ago(0)), act(ago(1)), act(ago(3))] }))!;
    const b = run('walk_consistency', facts({ activities: [act(ago(1)), act(ago(2)), act(ago(4))] }))!;
    expect(fingerprintOf(a)).toBe('walk_consistency|walkDays=3');
    expect(fingerprintOf(a)).toBe(fingerprintOf(b));
  });
});
