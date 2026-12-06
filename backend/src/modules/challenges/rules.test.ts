import { addDays, CHALLENGE_TEMPLATES, type ChallengeGoal, type StartChallengeInput } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import {
  checkRunStart,
  checkStart,
  computeProgress,
  endDateOf,
  friendLine,
  goalLabelOf,
  logLabelFor,
  matchesExercise,
  suggestChallenges,
  winConditionOf,
  winResultOf,
  type ActivityFact,
  type DefFacts,
  type LogFact,
  type RunFacts,
  type SetFact,
  type SuggestFacts,
} from './rules';

/** Thursday 19 Nov 2026 (the member's own local date). */
const TODAY = '2026-11-19';

let seq = 0;
const id = (p: string) => `${p}-${String(++seq).padStart(4, '0')}`;

function defOf(goal: ChallengeGoal, over: Partial<DefFacts> = {}): DefFacts {
  const t = CHALLENGE_TEMPLATES[goal];
  return { goal, rule: t.rule, unit: t.unit, target: t.defaultTarget, targetIsChange: t.targetIsChange, perWeek: t.perWeek, weeks: t.weeks, days: [...t.days], variation: t.variation, ...over };
}

function runOf(def: DefFacts, over: Partial<RunFacts> = {}): RunFacts {
  const startDate = over.startDate ?? '2026-11-16';
  return { def, start: null, goalValue: def.target, startDate, endDate: endDateOf(startDate, def.weeks), days: def.days, ...over };
}

const log = (localDate: string, value: number, kind: LogFact['kind'] = 'set', over: Partial<LogFact> = {}): LogFact => ({
  id: id('log'),
  kind,
  value,
  localDate,
  source: 'manual',
  note: null,
  createdAt: new Date(`${localDate}T08:00:00Z`),
  ...over,
});

const act = (localDate: string, over: Partial<ActivityFact> = {}): ActivityFact => ({
  id: id('act'),
  sport: 'walk',
  title: 'Walk',
  localDate,
  startedAt: new Date(`${localDate}T06:00:00Z`),
  movingSeconds: 1800,
  distanceM: 2400,
  sessionKind: null,
  sessionFocus: null,
  ...over,
});

const set = (localDate: string, exercise: string, reps: number): SetFact => ({
  id: id('set'),
  activityId: id('act'),
  exercise,
  reps,
  localDate,
  startedAt: new Date(`${localDate}T07:00:00Z`),
});

// ---------------------------------------------------------------- best_set

describe('best_set: one consecutive set', () => {
  const def = defOf('pushups');
  const run = runOf(def, { start: 8, goalValue: 25 });

  it('takes the best single set; separate sets never add together', () => {
    const p = computeProgress(run, [log('2026-11-16', 15), log('2026-11-17', 12), log('2026-11-18', 10)], [], [], TODAY);
    expect(p.progress).toEqual({ rule: 'best_set', start: 8, best: 15, target: 25, share: 0.41 });
    expect(p.metOn).toBeNull();
    expect(friendLine(def, p.progress)).toBe('Best set 15');
    expect(logLabelFor(def)).toBe('Log a set');
  });

  it('counts standard push-up sets from GymCraft workouts, not other variations or sets before the start', () => {
    const sets = [set('2026-11-18', 'Push-ups', 20), set('2026-11-18', 'Wall or knee push-ups', 30), set('2026-11-10', 'Push-ups', 40)];
    const p = computeProgress(run, [log('2026-11-16', 15)], [], sets, TODAY);
    expect(p.progress).toMatchObject({ best: 20 });
    expect(p.counted).toEqual([expect.objectContaining({ kind: 'set', value: 20, source: 'gymcraft', note: 'Push-ups' })]);
    // A custom challenge counts only what you log.
    expect(computeProgress(runOf(defOf('custom'), { goalValue: 10 }), [], [], sets, TODAY).progress).toMatchObject({ best: null, share: 0 });
  });

  it('is won by one set at the goal, with the result in plain words', () => {
    const p = computeProgress(run, [log('2026-11-16', 15), log('2026-11-19', 25)], [], [], TODAY);
    expect(p.metOn).toBe('2026-11-19');
    expect(p.progress.share).toBe(1);
    expect(winResultOf(run, p.progress)).toBe('Started at 8. Completed 25 in one set.');
  });

  it('matches exercise names to the standard movement only', () => {
    expect(matchesExercise('pushups', 'Push-ups')).toBe(true);
    expect(matchesExercise('pushups', 'pushups')).toBe(true);
    expect(matchesExercise('pushups', 'Knee push-ups')).toBe(false);
    expect(matchesExercise('pullups', 'Pull-up')).toBe(true);
    expect(matchesExercise('pullups', 'Band-assisted pull-ups')).toBe(false);
    expect(matchesExercise('pullups', 'Lat pulldown')).toBe(false);
    expect(matchesExercise('pullups', 'Chin-ups')).toBe(false);
  });
});

// ---------------------------------------------------------------- reach_down

describe('reach_down: a measurement comes down', () => {
  const def = defOf('weight_loss');
  const run = runOf(def, { start: 76, goalValue: 71 });

  it('reads the latest check-in against the start: 76 kg → 74.5 kg is 1.5 of 5 kg', () => {
    const p = computeProgress(run, [log('2026-11-16', 75, 'check_in'), log('2026-11-18', 74.5, 'check_in')], [], [], TODAY);
    expect(p.progress).toEqual({ rule: 'reach_down', start: 76, latest: 74.5, target: 71, changed: 1.5, goalChange: 5, share: 0.3 });
    expect(p.metOn).toBeNull();
  });

  it('shows weight going up as it is, with no progress', () => {
    const p = computeProgress(run, [log('2026-11-16', 75, 'check_in'), log('2026-11-18', 77, 'check_in')], [], [], TODAY);
    expect(p.progress).toMatchObject({ latest: 77, changed: -1, share: 0 });
  });

  it('is won by a check-in at or below the target; the numbers stay with the owner', () => {
    const p = computeProgress(run, [log('2026-11-18', 70.8, 'check_in')], [], [], TODAY);
    expect(p.metOn).toBe('2026-11-18');
    expect(winResultOf(run, p.progress)).toBe('Started at 76 kg. Reached 70.8 kg.');
    expect(friendLine(def, p.progress)).toBeNull();
  });
});

// ---------------------------------------------------------------- weekly_sessions

describe('weekly_sessions: every week needs its own sessions', () => {
  // Weeks run from a Wednesday start: 4–10 Nov, 11–17 Nov, 18–24 Nov, 25 Nov–1 Dec.
  const def = defOf('yoga_weekly');
  const run = runOf(def, { startDate: '2026-11-04', goalValue: 3 });
  const yoga = (d: string) => act(d, { sport: 'yoga', title: 'Yoga' });

  it('counts recorded yoga and logged sessions once each, from the start date', () => {
    const acts = [yoga('2026-11-04'), yoga('2026-11-06'), yoga('2026-11-09'), yoga('2026-11-18'), act('2026-11-19', { sport: 'run' })];
    const p = computeProgress(run, [log('2026-11-19', 1, 'session')], acts, [], TODAY);
    expect(p.progress).toEqual({ rule: 'weekly_sessions', week: 3, weeks: 4, thisWeek: 2, perWeek: 3, weeksMet: 1, share: 0.42 });
    expect(p.activityIds).toHaveLength(4);
    expect(friendLine(def, p.progress)).toBe('2 of 3 this week');
  });

  it('a week with no sessions can never be made up, even when the other weeks are met', () => {
    const acts = ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-25', '2026-11-26', '2026-11-27'].map(yoga);
    const p = computeProgress(run, [], acts, [], '2026-12-01');
    expect(p.progress).toMatchObject({ week: 4, weeksMet: 3 });
    expect(p.metOn).toBeNull();
  });

  it('is won on the day the last week meets its number', () => {
    const days = ['2026-11-04', '2026-11-05', '2026-11-06', '2026-11-11', '2026-11-12', '2026-11-13', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-25', '2026-11-26', '2026-11-28'];
    const p = computeProgress(run, [], days.map(yoga), [], '2026-11-29');
    expect(p.metOn).toBe('2026-11-28');
    expect(winResultOf(run, p.progress)).toBe('Completed 3 YogaCraft sessions every week for 4 weeks.');
  });

  it('GymCraft counts gym, strength and GymCraft sessions, not yoga', () => {
    const gym = runOf(defOf('gym_weekly'), { startDate: '2026-11-16', goalValue: 3 });
    const acts = [act('2026-11-16', { sport: 'gym' }), act('2026-11-17', { sport: 'strength' }), act('2026-11-18', { sport: 'gym', sessionKind: 'gym' }), act('2026-11-18', { sport: 'yoga' })];
    expect(computeProgress(gym, [], acts, [], TODAY).progress).toMatchObject({ thisWeek: 3, weeksMet: 1 });
  });
});

// ---------------------------------------------------------------- total_sessions

describe('total_sessions: six-pack training', () => {
  const def = defOf('six_pack');
  const run = runOf(def, { goalValue: 18 });

  it('counts GymCraft sessions with a core focus and logged sessions', () => {
    const acts = [
      act('2026-11-16', { sport: 'gym', sessionKind: 'gym', sessionFocus: ['core'] }),
      act('2026-11-17', { sport: 'gym', sessionKind: 'gym', sessionFocus: ['full body', 'strength'] }),
      act('2026-11-18', { sport: 'gym' }),
    ];
    const p = computeProgress(run, [log('2026-11-18', 1, 'session'), log('2026-11-19', 1, 'session')], acts, [], TODAY);
    expect(p.progress).toEqual({ rule: 'total_sessions', done: 3, target: 18, share: 0.17 });
  });

  it('is won by the session that reaches the number', () => {
    const logs = Array.from({ length: 18 }, (_, i) => log(i < 9 ? '2026-11-16' : '2026-11-18', 1, 'session'));
    const p = computeProgress(run, logs, [], [], TODAY);
    expect(p.metOn).toBe('2026-11-18');
    expect(winResultOf(run, p.progress)).toBe('Completed 18 core sessions.');
  });
});

// ---------------------------------------------------------------- daily_target

describe('daily_target: the goal on each required day', () => {
  it('adds up recorded walks and hikes per required day; other sports and other days do not count', () => {
    const def = defOf('daily_walk', { days: [1, 3, 5], weeks: 1 });
    const run = runOf(def, { goalValue: 30, days: [1, 3, 5] });
    const acts = [
      act('2026-11-16', { movingSeconds: 20 * 60 }),
      act('2026-11-16', { sport: 'hike', movingSeconds: 15 * 60 }),
      act('2026-11-17', { movingSeconds: 60 * 60 }),
      act('2026-11-18', { sport: 'run', movingSeconds: 40 * 60 }),
      act('2026-11-18', { movingSeconds: 25 * 60 }),
    ];
    const p = computeProgress(run, [], acts, [], TODAY);
    expect(p.progress).toEqual({ rule: 'daily_target', daysMet: 1, daysRequiredSoFar: 2, daysRequired: 3, today: 'not_required', todayValue: null, target: 30, share: 0.33 });
    expect(logLabelFor(def)).toBeNull();
    const friday = computeProgress(run, [], [...acts, act('2026-11-20', { movingSeconds: 31 * 60 })], [], '2026-11-20');
    expect(friday.progress).toMatchObject({ today: 'met', todayValue: 31 });
    expect(friday.metOn).toBeNull(); // Wednesday was missed
  });

  it("takes one step reading per day: the phone's count or yours, never added", () => {
    const def = defOf('daily_walk', { unit: 'steps', target: 8000, weeks: 1 });
    const run = runOf(def, { goalValue: 8000 });
    const health = (d: string, v: number) => log(d, v, 'session', { source: 'health' });
    const logs = [
      health('2026-11-16', 8200),
      health('2026-11-17', 7000),
      log('2026-11-17', 5000, 'session'), // 7,000 and 5,000 on one day are not 12,000
      log('2026-11-18', 9500, 'session', { createdAt: new Date('2026-11-18T08:00:00Z') }),
      log('2026-11-18', 6000, 'session', { createdAt: new Date('2026-11-18T20:00:00Z') }), // a later reading replaces yours
    ];
    const p = computeProgress(run, logs, [], [], TODAY);
    expect(p.progress).toMatchObject({ daysMet: 1, daysRequiredSoFar: 4, today: 'not_yet', todayValue: null });
    expect(computeProgress(run, [...logs, health('2026-11-19', 8000)], [], [], TODAY).progress).toMatchObject({ today: 'met', todayValue: 8000, daysMet: 2 });
    expect(logLabelFor(def)).toBe("Add today's steps");
  });

  it('is won on the last required day once every required day is met', () => {
    const def = defOf('daily_walk', { weeks: 1 });
    const run = runOf(def, { goalValue: 30 });
    const acts = ['2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20', '2026-11-21', '2026-11-22'].map((d) => act(d, { movingSeconds: 30 * 60 }));
    const p = computeProgress(run, [], acts, [], '2026-11-22');
    expect(p.metOn).toBe('2026-11-22');
    expect(winResultOf(run, p.progress)).toBe('Met 30 min on all 7 required days.');
  });
});

// ---------------------------------------------------------------- setup

const input = (over: Partial<StartChallengeInput> = {}): StartChallengeInput => ({
  goal: 'pushups',
  title: '25 Push-Ups',
  rule: 'best_set',
  unit: 'reps',
  target: 25,
  targetIsChange: false,
  start: 8,
  perWeek: null,
  weeks: 8,
  startDate: TODAY,
  days: [1, 3, 5],
  variation: null,
  withFriends: false,
  invite: [],
  startedFrom: 'template',
  ...over,
});
const adult = { today: TODAY, birthYear: 1990, year: 2026 };
const weightLoss = (over: Partial<StartChallengeInput> = {}) =>
  input({ goal: 'weight_loss', title: 'Lose 10 kg', rule: 'reach_down', unit: 'kg', target: 10, targetIsChange: true, start: 80, weeks: 10, days: [1], ...over });

describe('setup checks', () => {
  it('writes the exact win condition from the choices', () => {
    const c = checkStart(input({ startDate: '2026-11-24' }), adult);
    expect(c.ok).toBe(true);
    if (!c.ok) return;
    expect(c.value.run).toEqual({ start: 8, goalValue: 25, startDate: '2026-11-24', endDate: '2027-01-18', days: [1, 3, 5] });
    expect(c.value.def.variation).toBe('Standard push-up');
    expect(winConditionOf(c.value.def, c.value.run.endDate)).toBe(
      "Win by doing 25 consecutive standard push-ups in one set, logged by 18 Jan. Separate sets don't add together.",
    );
    expect(winConditionOf(c.value.def, null)).toBe("Win by doing 25 consecutive standard push-ups in one set, logged within 8 weeks of your start. Separate sets don't add together.");
    expect(goalLabelOf(c.value.def)).toBe('25 push-ups in one set');
  });

  it('refuses a weight-loss pace over 1 kg a week, naming the minimum weeks', () => {
    const c = checkStart(weightLoss({ weeks: 8 }), adult);
    expect(c).toEqual({
      ok: false,
      code: 'pace_too_fast',
      message: 'Losing 10 kg safely takes at least 10 weeks: no more than 1 kg a week. Choose 10 weeks or more.',
      details: { minWeeks: 10 },
    });
    const ok = checkStart(weightLoss(), adult);
    expect(ok.ok && ok.value.run.goalValue).toBe(70);
    expect(ok.ok && ok.value.def.bodyData).toBe(true);
  });

  it('keeps body goals for adults with a known birth year', () => {
    expect(checkStart(weightLoss(), { ...adult, birthYear: null })).toMatchObject({ ok: false, code: 'adult_only' });
    expect(checkStart(weightLoss(), { ...adult, birthYear: 2010 })).toMatchObject({ ok: false, code: 'adult_only' });
    expect(checkStart(weightLoss(), { ...adult, birthYear: 2008 }).ok).toBe(true);
    // Push-ups are for everyone.
    expect(checkStart(input(), { ...adult, birthYear: null }).ok).toBe(true);
  });

  it('keeps fat-loss targets below the start and within 10–40 %', () => {
    const fat = (target: number, start: number) => checkStart(input({ goal: 'fat_loss', title: 'Body fat', rule: 'reach_down', unit: 'percent', target, start, weeks: 12, days: [1] }), adult);
    expect(fat(8, 25)).toMatchObject({ ok: false, code: 'invalid_target' });
    expect(fat(45, 50)).toMatchObject({ ok: false, code: 'invalid_target' });
    expect(fat(22, 20)).toMatchObject({ ok: false, code: 'invalid_target' });
    expect(fat(20, 26)).toMatchObject({ ok: true });
  });

  it('keeps best-set targets above the start, and the rule and unit to the template', () => {
    expect(checkStart(input({ start: 25 }), adult)).toMatchObject({ ok: false, code: 'invalid_target' });
    expect(checkStart(input({ start: null }), adult).ok).toBe(true);
    expect(checkStart(input({ rule: 'daily_target' }), adult)).toMatchObject({ ok: false, code: 'invalid_rule' });
    expect(checkStart(input({ unit: 'km' }), adult)).toMatchObject({ ok: false, code: 'invalid_unit' });
    expect(checkStart(input({ goal: 'custom', unit: 'kg' }), adult)).toMatchObject({ ok: false, code: 'invalid_unit' });
    expect(checkStart(input({ startDate: '2026-11-18' }), adult)).toMatchObject({ ok: false, code: 'invalid_date' });
  });

  it('gives each joiner their own target from their own start', () => {
    const def = defOf('weight_loss');
    expect(checkRunStart(def, { start: 90, startDate: TODAY }, TODAY, 'join')).toMatchObject({ ok: true, value: { start: 90, goalValue: 85 } });
    expect(checkRunStart(def, { start: null, startDate: TODAY }, TODAY, 'join')).toMatchObject({ ok: false, code: 'start_required' });
    expect(checkRunStart(defOf('pushups'), { start: 30, startDate: TODAY }, TODAY, 'join')).toMatchObject({ ok: false, code: 'invalid_start' });
  });
});

// ---------------------------------------------------------------- suggestions

describe('Suggested for me', () => {
  const facts = (over: Partial<SuggestFacts> = {}): SuggestFacts => ({ today: TODAY, activities: [], sets: [], activeGoals: [], ...over });
  const walk = (localDate: string, minutes: number) => ({ sport: 'walk' as const, localDate, movingSeconds: minutes * 60, sessionKind: null });

  it('suggests a daily walk on the usual weekdays at the typical minutes, from walks on 3+ of the last 14 days', () => {
    const s = suggestChallenges(facts({ activities: [walk('2026-11-19', 32), walk('2026-11-16', 28), walk('2026-11-12', 30), walk('2026-11-09', 31)] }));
    expect(s).toEqual([
      {
        goal: 'daily_walk',
        title: 'Daily walk · 30 min',
        reason: 'You walked on 4 of the last 14 days, usually about 30 minutes, on Mon and Thu.',
        unit: 'minutes',
        target: 30,
        start: null,
        perWeek: null,
        weeks: 4,
        days: [1, 4],
      },
    ]);
    expect(suggestChallenges(facts({ activities: [walk('2026-11-19', 30), walk('2026-11-16', 30)] }))).toEqual([]);
    expect(suggestChallenges(facts({ activities: [walk('2026-11-19', 30), walk('2026-11-16', 30), walk('2026-11-12', 30)], activeGoals: ['daily_walk'] }))).toEqual([]);
  });

  it('suggests YogaCraft from 2+ yoga sessions a week and GymCraft from gym or strength sessions', () => {
    const yoga = Array.from({ length: 8 }, (_, i) => ({ sport: 'yoga' as const, localDate: addDays(TODAY, -i * 3), movingSeconds: 1800, sessionKind: null }));
    const gym = ['2026-11-18', '2026-11-11', '2026-11-04', '2026-10-28'].map((localDate) => ({ sport: 'strength' as const, localDate, movingSeconds: 2400, sessionKind: null }));
    const s = suggestChallenges(facts({ activities: [...yoga, ...gym] }));
    expect(s.map((x) => [x.goal, x.perWeek, x.reason])).toEqual([
      ['yoga_weekly', 2, 'You recorded 8 yoga sessions in the last 4 weeks, about 2 a week.'],
      ['gym_weekly', 2, 'You recorded 4 gym or strength sessions in the last 4 weeks, about 1 a week.'],
    ]);
    expect(suggestChallenges(facts({ activities: yoga.slice(0, 7) }))).toEqual([]);
  });

  it('suggests push-ups or pull-ups with the best GymCraft set as the start', () => {
    const sets = [
      { exercise: 'Push-ups', reps: 12, localDate: '2026-11-03' },
      { exercise: 'Push-ups', reps: 15, localDate: '2026-11-10' },
      { exercise: 'Wall push-ups', reps: 40, localDate: '2026-11-12' },
      { exercise: 'Pull-ups', reps: 11, localDate: '2026-11-12' },
    ];
    const s = suggestChallenges(facts({ sets }));
    expect(s.map((x) => [x.goal, x.title, x.start, x.target])).toEqual([
      ['pushups', '25 push-ups', 15, 25],
      ['pullups', '14 pull-ups', 11, 14],
    ]);
    expect(s[0]!.reason).toBe('Your best set of standard push-ups in a GymCraft workout was 15, on 10 Nov.');
  });

  it('never suggests weight or body-fat goals, whatever the records', () => {
    const busy = facts({
      activities: [
        ...Array.from({ length: 14 }, (_, i) => walk(`2026-11-${String(19 - i).padStart(2, '0')}`, 45)),
        ...Array.from({ length: 12 }, (_, i) => ({ sport: 'yoga' as const, localDate: `2026-11-${String(19 - i).padStart(2, '0')}`, movingSeconds: 1800, sessionKind: null })),
        ...Array.from({ length: 12 }, (_, i) => ({ sport: 'gym' as const, localDate: `2026-11-${String(19 - i).padStart(2, '0')}`, movingSeconds: 3600, sessionKind: 'gym' })),
      ],
      sets: [{ exercise: 'Push-ups', reps: 30, localDate: TODAY }],
    });
    const goals = suggestChallenges(busy).map((s) => s.goal);
    expect(goals).toEqual(['daily_walk', 'yoga_weekly', 'gym_weekly', 'pushups']);
    expect(goals).not.toContain('weight_loss');
    expect(goals).not.toContain('fat_loss');
  });
});
