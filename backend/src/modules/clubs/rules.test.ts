import { describe, expect, it } from 'vitest';
import {
  checkpointEditable,
  checkpointStates,
  checkpointStatus,
  checkpointWindow,
  cohortLabel,
  cohortView,
  comparisonRows,
  defaultPhases,
  expertTitleOf,
  finisherResult,
  finisherTitle,
  howToJoin,
  joinUrlFor,
  jumpTarget,
  myClubStatus,
  nextCheckpointDay,
  planSuggestion,
  sampleExpertNote,
  sessionEligibility,
  sessionState,
  slugBase,
  suggestMeasures,
  summarize,
  takesEnrolments,
  taskMinutes,
} from './rules';

/** Thursday 19 Nov 2026 (the member's own local date). */
const TODAY = '2026-11-19';

describe('checkpoint windows', () => {
  it('each checkpoint is open until the next one opens; Day 40 until a week after the end', () => {
    expect(checkpointWindow(0, 40)).toEqual({ opens: 0, closes: 9 });
    expect(checkpointWindow(10, 40)).toEqual({ opens: 10, closes: 19 });
    expect(checkpointWindow(20, 40)).toEqual({ opens: 20, closes: 39 });
    expect(checkpointWindow(40, 40)).toEqual({ opens: 40, closes: 47 });
  });

  it('upcoming, open, missed; submitted is done even while the window is still open', () => {
    // Day 0 is open from enrolment, also before a cohort starts (day 0).
    expect(checkpointStatus(0, 0, 40, false)).toBe('open');
    expect(checkpointStatus(0, 9, 40, false)).toBe('open');
    expect(checkpointStatus(0, 10, 40, false)).toBe('missed');
    expect(checkpointStatus(10, 9, 40, false)).toBe('upcoming');
    expect(checkpointStatus(10, 10, 40, false)).toBe('open');
    expect(checkpointStatus(20, 39, 40, false)).toBe('open');
    expect(checkpointStatus(40, 47, 40, false)).toBe('open');
    expect(checkpointStatus(40, 48, 40, false)).toBe('missed');
    expect(checkpointStatus(10, 12, 40, true)).toBe('done');
    // Answers can still change while the window is open, even once done.
    expect(checkpointEditable(10, 12, 40)).toBe(true);
    expect(checkpointEditable(10, 20, 40)).toBe(false);
    expect(checkpointEditable(10, 9, 40)).toBe(false);
  });

  it('opening dates are local dates from the start; Day 0 opens on enrolment, also before a cohort starts', () => {
    const states = checkpointStates({ startLocalDate: '2026-11-24', enrolledOn: TODAY, rawDay: 0, durationDays: 40, rows: [] });
    expect(states.map((s) => [s.day, s.state, s.opensOn])).toEqual([
      [0, 'open', TODAY],
      [10, 'upcoming', '2026-12-03'],
      [20, 'upcoming', '2026-12-13'],
      [40, 'upcoming', '2027-01-02'],
    ]);
    expect(nextCheckpointDay(states)).toBe(0);
    const later = checkpointStates({ startLocalDate: '2026-11-08', enrolledOn: '2026-11-08', rawDay: 12, durationDays: 40, rows: [{ day: 0, submittedAt: new Date('2026-11-08T10:00:00Z'), hasNote: true }] });
    expect(later.map((s) => s.state)).toEqual(['done', 'open', 'upcoming', 'upcoming']);
    expect(later[0]).toMatchObject({ hasNote: true, submittedAt: '2026-11-08T10:00:00.000Z' });
    // The next checkpoint still to do skips done and missed ones.
    expect(nextCheckpointDay(later)).toBe(10);
    expect(nextCheckpointDay(checkpointStates({ startLocalDate: '2026-10-01', enrolledOn: '2026-10-01', rawDay: 25, durationDays: 40, rows: [] }))).toBe(20);
  });
});

describe('the Day 20 plan', () => {
  it('scales the minutes of tasks after day 20 only, to the nearest 5 and never below 5', () => {
    expect(taskMinutes(20, 20, 'harder')).toBe(20);
    expect(taskMinutes(21, 20, 'harder')).toBe(25);
    expect(taskMinutes(31, 25, 'harder')).toBe(30);
    expect(taskMinutes(21, 20, 'lighter')).toBe(15);
    expect(taskMinutes(31, 25, 'lighter')).toBe(20);
    expect(taskMinutes(25, 5, 'lighter')).toBe(5);
    expect(taskMinutes(25, 20, 'keep')).toBe(20);
    expect(taskMinutes(25, null, 'harder')).toBeNull();
  });

  it('suggests lighter under 50%, harder only from 85% with energy 4 or more, else keep, with an honest reason', () => {
    expect(planSuggestion({ daysCheckedIn: 9, daysSoFar: 20, latestEnergy: 5 })).toEqual({
      plan: 'lighter',
      reason: 'You checked in on 9 of 20 days so far. A lighter plan for the second half makes it easier to keep going.',
    });
    expect(planSuggestion({ daysCheckedIn: 17, daysSoFar: 20, latestEnergy: 4 }).plan).toBe('harder');
    expect(planSuggestion({ daysCheckedIn: 17, daysSoFar: 20, latestEnergy: 4 }).reason).toBe(
      'You checked in on 17 of 20 days so far and rated your energy 4 of 5 at your last checkpoint, so you could take on a little more.',
    );
    expect(planSuggestion({ daysCheckedIn: 19, daysSoFar: 20, latestEnergy: 3 }).plan).toBe('keep');
    expect(planSuggestion({ daysCheckedIn: 19, daysSoFar: 20, latestEnergy: null }).reason).toContain('Without an energy rating');
    expect(planSuggestion({ daysCheckedIn: 12, daysSoFar: 20, latestEnergy: 5 }).plan).toBe('keep');
    expect(planSuggestion({ daysCheckedIn: 10, daysSoFar: 20, latestEnergy: 5 }).plan).toBe('keep');
  });
});

describe('summaries and prefills use real records only', () => {
  it('per-day averages from the member own records; null when there are none', () => {
    expect(summarize({ daysCheckedIn: 8, daysSoFar: 10, tasksDone: 14, tasksAvailable: 20, movingMinutes: 250, stepDays: [6000, 7000] })).toEqual({
      daysCheckedIn: 8,
      daysSoFar: 10,
      tasksDone: 14,
      tasksAvailable: 20,
      activeMinutesPerDay: 25,
      stepsPerDay: 6500,
      headline: 'Checked in 8 of 10 days',
    });
    const empty = summarize({ daysCheckedIn: 0, daysSoFar: 1, tasksDone: 0, tasksAvailable: 2, movingMinutes: null, stepDays: [] });
    expect(empty).toMatchObject({ activeMinutesPerDay: null, stepsPerDay: null, headline: 'Checked in 0 of 1 day' });
  });

  it('prefills Day 0 and 40 from the last 14 days, with null where there is no data', () => {
    expect(suggestMeasures({ movingMinutes: 420, stepDays: [8000, 6000], sleepMinutes: [420, 480], latestWeightKg: 80.04 })).toEqual({
      activeMinutes: 30,
      steps: 7000,
      energy: null,
      sleepHours: 7.5,
      weightKg: 80,
    });
    expect(suggestMeasures({ movingMinutes: null, stepDays: [], sleepMinutes: [], latestWeightKg: null })).toEqual({
      activeMinutes: null,
      steps: null,
      energy: null,
      sleepHours: null,
      weightKg: null,
    });
  });

  it('compares Day 0 with Day 40, leaving out weight the viewer may not see', () => {
    const d0 = { day: 0 as const, activeMinutes: 20, steps: 5000, energy: 3, sleepHours: 6.5, weightKg: 82 };
    const d40 = { day: 40 as const, activeMinutes: 35, steps: 7500, energy: 4, sleepHours: 7, weightKg: 79 };
    const rows = comparisonRows(d0, d40, { day0: true, day40: false });
    expect(rows.map((r) => [r.key, r.unit, r.day0, r.day40])).toEqual([
      ['activeMinutes', 'min/day', 20, 35],
      ['steps', 'steps/day', 5000, 7500],
      ['energy', 'of 5', 3, 4],
      ['sleepHours', 'h', 6.5, 7],
      ['weightKg', 'kg', 82, null],
    ]);
  });
});

describe('cohorts', () => {
  const cohort = { id: 'c1', label: 'December cohort', startsOn: '2026-12-01', capacity: 2 };

  it('open before the start, started (still taking members) for 3 days, then closed; seats from the capacity', () => {
    expect(cohortView(cohort, 1, TODAY)).toMatchObject({ state: 'open', startsInDays: 12, enrolBy: '2026-12-04', seatsLeft: 1 });
    expect(cohortView(cohort, 0, '2026-12-01')).toMatchObject({ state: 'started', startsInDays: 0 });
    expect(cohortView(cohort, 0, '2026-12-04').state).toBe('started');
    expect(cohortView(cohort, 0, '2026-12-05')).toMatchObject({ state: 'closed', startsInDays: -4 });
    expect(takesEnrolments(cohortView(cohort, 2, TODAY))).toBe(false);
    expect(takesEnrolments(cohortView({ ...cohort, capacity: null }, 500, TODAY))).toBe(true);
    expect(cohortView({ ...cohort, capacity: null }, 3, TODAY).seatsLeft).toBeNull();
  });

  it('labels by month, with the day when the month is taken', () => {
    expect(cohortLabel('2026-12-01')).toBe('December cohort');
    expect(cohortLabel('2026-12-14', ['December cohort'])).toBe('December 14 cohort');
  });
});

describe('sessions', () => {
  const at = new Date('2026-11-19T10:00:00Z');
  const s = (minutesFromNow: number, cancelled = false) => ({ startsAt: new Date(at.getTime() + minutesFromNow * 60_000), durationMin: 45, cancelledAt: cancelled ? at : null });

  it('upcoming, open from 10 minutes before, live until it ends, then ended', () => {
    expect(sessionState(s(11), at)).toBe('upcoming');
    expect(sessionState(s(10), at)).toBe('open');
    expect(sessionState(s(0), at)).toBe('live');
    expect(sessionState(s(-44), at)).toBe('live');
    expect(sessionState(s(-45), at)).toBe('ended');
    expect(sessionState(s(5, true), at)).toBe('cancelled');
  });

  it('who may join, and the link only while open or live', () => {
    expect(sessionEligibility('everyone', { isExpert: false, member: false, premium: false })).toEqual({ eligible: true, reason: null });
    expect(sessionEligibility('members', { isExpert: false, member: false, premium: true })).toEqual({ eligible: false, reason: 'Join the club to take part' });
    expect(sessionEligibility('premium', { isExpert: false, member: true, premium: false })).toEqual({ eligible: false, reason: 'Premium members only' });
    expect(sessionEligibility('premium', { isExpert: true, member: false, premium: false }).eligible).toBe(true);
    expect(joinUrlFor('open', true, 'https://meet.jit.si/x')).toBe('https://meet.jit.si/x');
    expect(joinUrlFor('live', false, 'https://meet.jit.si/x')).toBeNull();
    expect(joinUrlFor('upcoming', true, 'https://meet.jit.si/x')).toBeNull();
  });
});

describe('ready-to-show lines', () => {
  it('slugs avoid the reserved words', () => {
    expect(slugBase('Bengaluru Morning Walkers')).toBe('bengaluru-morning-walkers');
    expect(slugBase('Home')).toBe('home-club');
    expect(slugBase('Discover!')).toBe('discover-club');
    expect(slugBase('Été  Yoga')).toBe('ete-yoga');
    expect(slugBase('!!!')).toBe('club');
  });

  it('jump days, finisher badges and expert titles', () => {
    expect([0, 1, 9, 10, 19, 20, 39].map(jumpTarget)).toEqual([1, 10, 10, 20, 20, 40, 40]);
    expect(jumpTarget(40)).toBeNull();
    expect(finisherTitle('transformation', 'Any')).toBe('40-Day Transformation Finisher');
    expect(finisherTitle('community', 'Bengaluru Morning Walkers')).toBe('Bengaluru Morning Walkers Finisher');
    expect(finisherResult(32, 40)).toBe('Checked in 32 of 40 days');
    expect(expertTitleOf('strength_coach')).toBe('Strength coach');
    expect(expertTitleOf('sports_nutrition')).toBe('Sports nutrition');
    expect(expertTitleOf(null)).toBe('Expert');
  });

  it('my club status lines', () => {
    const e = { dayIndex: 14, durationDays: 40, startsInDays: null, finished: false, tasksToday: 2, tasksLeftToday: 1, openCheckpoint: null };
    expect(myClubStatus({ enrolment: e, memberSince: null })).toBe('Day 14 of 40 · next check-in today');
    expect(myClubStatus({ enrolment: { ...e, openCheckpoint: 10 }, memberSince: null })).toBe('Day 14 of 40 · Day 10 checkpoint open');
    expect(myClubStatus({ enrolment: { ...e, tasksLeftToday: 0 }, memberSince: null })).toBe('Day 14 of 40 · checked in today');
    expect(myClubStatus({ enrolment: { ...e, dayIndex: 0, startsInDays: 5 }, memberSince: null })).toBe('Cohort starts in 5 days');
    expect(myClubStatus({ enrolment: { ...e, dayIndex: 0, startsInDays: 1 }, memberSince: null })).toBe('Cohort starts tomorrow');
    expect(myClubStatus({ enrolment: null, memberSince: '2026-11-02' })).toBe('Member since 2 Nov');
  });

  it('how to join depends on the club and the viewer', () => {
    expect(howToJoin({ kind: 'expert', isPreview: false, durationDays: 40, expertName: 'Aditi Rao' }, { member: false, enrolled: false, premium: false })[0]).toContain('Premium (demo)');
    expect(howToJoin({ kind: 'expert', isPreview: false, durationDays: 40, expertName: 'Aditi Rao' }, { member: false, enrolled: false, premium: true })).not.toContain(
      'Turn on Premium (demo) in your account. No payment is taken.',
    );
    expect(howToJoin({ kind: 'transformation', isPreview: false, durationDays: 40, expertName: null }, { member: true, enrolled: false, premium: false })[0]).toBe('You are in the free discussion.');
    expect(howToJoin({ kind: 'community', isPreview: true, durationDays: null, expertName: null }, { member: false, enrolled: false, premium: false })).toEqual(['This club is a preview and opens soon.']);
  });

  it('default phases cover the whole program', () => {
    expect(defaultPhases(40).map((p) => [p.from, p.to])).toEqual([
      [1, 10],
      [11, 20],
      [21, 30],
      [31, 40],
    ]);
    expect(defaultPhases(10).at(-1)!.to).toBe(10);
  });

  it('sample expert notes use the member own numbers and never mention weight', () => {
    const note = sampleExpertNote({
      name: 'Karan Malhotra',
      answers: { day: 0, activeMinutes: 25, steps: 6200, energy: 3, weightKg: 81, shareWeight: true },
      summary: null,
      comparison: null,
    });
    expect(note).toBe('Thanks for setting your baseline, Karan. You are starting at about 25 active minutes a day, 6,200 steps and energy at 3 of 5. For the first ten days, aim to check in every day and keep the sessions comfortable.');
    expect(note).not.toMatch(/81|weight/i);
    const ten = sampleExpertNote({
      name: 'Kavya',
      answers: { day: 10, energy: 4 },
      summary: summarize({ daysCheckedIn: 6, daysSoFar: 10, tasksDone: 9, tasksAvailable: 20, movingMinutes: null, stepDays: [] }),
      comparison: null,
    });
    expect(ten).toContain('you checked in on 6 of 10 days');
    expect(ten).toContain('Pick one fixed time');
  });
});
