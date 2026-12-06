import { describe, expect, it } from 'vitest';
import {
  clock,
  distanceText,
  factLines,
  firstSentence,
  lastCompletedWeek,
  paceText,
  pickRecord,
  rulesSummary,
  SUMMARY_MAX_CHARS,
  suggestion,
  validateAiSummary,
  weekFacts,
  type RecapSession,
  type WeekFacts,
} from './summary';

let seq = 0;
/** A 5 km, 30-minute run unless overridden. */
const s = (localDate: string, over: Partial<RecapSession> = {}): RecapSession => {
  seq += 1;
  return {
    id: `s${String(seq).padStart(4, '0')}`,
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

const WEEK = '2026-11-09'; // Monday 9 – Sunday 15 Nov

/** Four steady weeks (30 min a week), then a bigger week with a 5 km best. */
const history = (): RecapSession[] => [
  s('2026-10-12', { bestEfforts: [{ distanceM: 5000, seconds: 1800 }] }),
  s('2026-10-19', { bestEfforts: [{ distanceM: 5000, seconds: 1800 }] }),
  s('2026-10-26', { bestEfforts: [{ distanceM: 5000, seconds: 1800 }] }),
  s('2026-11-02', { bestEfforts: [{ distanceM: 5000, seconds: 1800 }] }),
  s('2026-11-09', { bestEfforts: [{ distanceM: 1000, seconds: 330 }, { distanceM: 5000, seconds: 1740 }] }),
  s('2026-11-11', { movingSeconds: 2100, distanceM: 6000 }),
  s('2026-11-14', { sport: 'yoga', distanceM: 0 }),
];

const quiet = (over: Partial<WeekFacts> = {}): WeekFacts => ({
  weekStart: WEEK,
  weekEnd: '2026-11-15',
  sessions: 0,
  activeDays: 0,
  minutes: 0,
  distanceKm: 0,
  topSport: null,
  prevWeeklyMinutes: null,
  minutesChangePct: null,
  record: null,
  runPace: null,
  prevRunPace: null,
  ...over,
});

describe('lastCompletedWeek', () => {
  it('is the Monday–Sunday before the current week, whatever the day', () => {
    for (const today of ['2026-11-16', '2026-11-18', '2026-11-22']) {
      expect(lastCompletedWeek(today)).toEqual({ start: '2026-11-09', end: '2026-11-15' });
    }
  });
});

describe('weekFacts', () => {
  it('sums the week and compares it with the four weeks before', () => {
    const f = weekFacts(history(), WEEK);
    expect(f).toMatchObject({
      weekStart: WEEK,
      weekEnd: '2026-11-15',
      sessions: 3,
      activeDays: 3,
      minutes: 95,
      distanceKm: 11,
      topSport: 'run',
      prevWeeklyMinutes: 30,
      minutesChangePct: 217,
      runPace: 355,
      prevRunPace: 360,
    });
    // A beaten best (5 km) is preferred over first-ever marks (1 km).
    expect(f.record).toMatchObject({ key: 'run_5k', value: 1740, previous: 1800, localDate: '2026-11-09' });
  });

  it('ignores sessions after the week and leaves comparisons empty without history', () => {
    const f = weekFacts([s('2026-11-10'), s('2026-11-20', { distanceM: 42000 })], WEEK);
    expect(f).toMatchObject({ sessions: 1, prevWeeklyMinutes: null, minutesChangePct: null, prevRunPace: null });
    expect(f.record?.key).toBe('longest_run');
    expect(f.record?.value).toBe(5000);
  });

  it('is empty for a quiet week', () => {
    expect(weekFacts([s('2026-11-02')], WEEK)).toMatchObject({ sessions: 0, activeDays: 0, minutes: 0, topSport: null, record: null, prevWeeklyMinutes: 8 });
  });
});

describe('pickRecord', () => {
  it('prefers beaten bests, then the priority order', () => {
    const r = (key: 'run_1k' | 'run_10k' | 'longest_ride', previous: number | null) => ({ key, value: 1, previous, activityId: 'a', localDate: WEEK });
    expect(pickRecord([r('run_10k', null), r('run_1k', 300)])?.key).toBe('run_1k');
    expect(pickRecord([r('longest_ride', null), r('run_10k', null)])?.key).toBe('run_10k');
    expect(pickRecord([])).toBeNull();
  });
});

describe('rulesSummary', () => {
  it('writes the week, the comparison, the best and one suggestion', () => {
    expect(rulesSummary(weekFacts(history(), WEEK), 'metric')).toBe(
      'Last week you moved on 3 days: 3 sessions, 95 minutes and 11 km in total. ' +
        'That is 217% more than your weekly average over the four weeks before. ' +
        'New personal best: your fastest 5 km yet, in 29:00. ' +
        'Keep an easy day or two in the mix this week so your body can recover.',
    );
  });

  it('mentions run pace when there is no record', () => {
    const f = quiet({ sessions: 4, activeDays: 4, minutes: 120, distanceKm: 20, prevWeeklyMinutes: 118, minutesChangePct: 2, runPace: 340, prevRunPace: 352 });
    expect(rulesSummary(f, 'metric')).toBe(
      'Last week you moved on 4 days: 4 sessions, 120 minutes and 20 km in total. ' +
        'That is in line with your weekly average over the four weeks before. ' +
        'Your average run pace was 5:40 per km, 12 s per km quicker than the four weeks before. ' +
        'Keep the same steady rhythm this week.',
    );
  });

  it('leaves out distance for sessions without any and handles a first week', () => {
    const f = quiet({ sessions: 1, activeDays: 1, minutes: 30, topSport: 'yoga' });
    expect(rulesSummary(f, 'metric')).toBe(
      'Last week you moved on 1 day: 1 session and 30 minutes in total. A good base to build on. ' +
        'This week, try adding one more short session; an easy walk counts too.',
    );
  });

  it('is gentle about a quiet week', () => {
    const text = rulesSummary(quiet(), 'metric');
    expect(text.startsWith('A quiet week: no sessions logged from 9 Nov to 15 Nov.')).toBe(true);
    expect(rulesSummary(quiet({ prevWeeklyMinutes: 40 }), 'metric')).toContain('still counts');
  });

  it('uses miles for imperial members', () => {
    const f = quiet({ sessions: 2, activeDays: 2, minutes: 60, distanceKm: 16.1, runPace: 360, prevRunPace: 380 });
    const text = rulesSummary(f, 'imperial');
    expect(text).toContain('10 mi in total');
    expect(text).toContain('9:39 per mile, 32 s per mile quicker');
  });

  it('stays within the length limit at its longest', () => {
    const f = quiet({
      sessions: 28,
      activeDays: 7,
      minutes: 12345,
      distanceKm: 1234.5,
      prevWeeklyMinutes: 100,
      minutesChangePct: 12245,
      record: { key: 'run_half', value: 7322, previous: 7400, activityId: 'a', localDate: WEEK },
    });
    for (const fx of [f, quiet(), quiet({ prevWeeklyMinutes: 1 })]) {
      expect(rulesSummary(fx, 'imperial').length).toBeLessThanOrEqual(SUMMARY_MAX_CHARS);
    }
  });

  it('gives exactly one suggestion that fits the week', () => {
    expect(suggestion(quiet({ activeDays: 1 }))).toMatch(/one more short session/);
    expect(suggestion(quiet({ activeDays: 4, minutesChangePct: -40 }))).toMatch(/rhythm again/);
    expect(suggestion(quiet({ activeDays: 4, minutesChangePct: 45 }))).toMatch(/recover/);
    expect(suggestion(quiet({ activeDays: 3, minutesChangePct: 0 }))).toMatch(/one more active day/);
    expect(suggestion(quiet({ activeDays: 5, minutesChangePct: 0 }))).toMatch(/steady rhythm/);
  });
});

describe('formatting', () => {
  it('formats times, distances and paces', () => {
    expect(clock(1740)).toBe('29:00');
    expect(clock(3725)).toBe('1:02:05');
    expect(distanceText(16.09344, 'imperial')).toBe('10 mi');
    expect(distanceText(12.34, 'metric')).toBe('12.3 km');
    expect(paceText(360, 'metric')).toBe('6:00 per km');
    expect(paceText(360, 'imperial')).toBe('9:39 per mile');
  });
});

describe('validateAiSummary', () => {
  const facts = factLines(weekFacts(history(), WEEK), 'metric');

  it('lists the facts the assistant may use', () => {
    expect(facts).toEqual([
      'Week: Monday 9 Nov to Sunday 15 Nov',
      'Sessions: 3',
      'Active days: 3',
      'Moving time: 95 minutes',
      'Distance: 11 km',
      'Main activity: Run',
      'Weekly average over the four weeks before: 30 minutes',
      'Moving time against that average: 217% more',
      'New personal best this week: your fastest 5 km yet, in 29:00 (previous best 30:00)',
      'Average run pace: 5:55 per km (four weeks before: 6:00 per km, 5 s per km quicker now)',
    ]);
  });

  const good =
    'You moved on 3 days last week, with 95 minutes in total and a new best 5 km of 29:00. ' +
    'That is a lovely step up from the weeks before. This week, keep one easy day so your legs stay fresh.';

  it('accepts a short note that only uses the facts', () => {
    expect(validateAiSummary(`  "${good}"\n`, facts)).toBe(good);
  });

  it('rejects numbers that are not in the facts', () => {
    expect(validateAiSummary('You ran 12 km last week. Keep it up this week.', facts)).toBeNull();
  });

  it('rejects health claims, formatting and the wrong length', () => {
    expect(validateAiSummary('You burned lots of calories last week. Keep going this week.', facts)).toBeNull();
    expect(validateAiSummary('**Great week!** You moved on 3 days. Keep going.', facts)).toBeNull();
    expect(validateAiSummary('Nice.', facts)).toBeNull();
    expect(validateAiSummary(`${good} ${good}`, facts)).toBeNull();
    expect(validateAiSummary('You moved on 3 days last week and it shows in every step you took', facts)).toBeNull(); // one sentence
  });
});

describe('firstSentence', () => {
  it('takes the first sentence', () => {
    expect(firstSentence('Last week you moved on 3 days. That is more.')).toBe('Last week you moved on 3 days.');
  });

  it('cuts a long sentence at a word with an ellipsis', () => {
    const long = `${'word '.repeat(40)}end.`;
    const cut = firstSentence(long, 120);
    expect(cut.length).toBeLessThanOrEqual(120);
    expect(cut.endsWith('word…')).toBe(true);
  });
});
