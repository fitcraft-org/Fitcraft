import { describe, expect, it } from 'vitest';
import {
  decidePulse,
  DISMISS_DAYS,
  exclusionOf,
  isNewUser,
  needsRecompute,
  normalizeDomains,
  PULSE_WEIGHTS,
  rankCandidates,
  REVIEW_DAYS,
  scoreOf,
  statePulse,
  STATE_COPY,
  turnedOff,
  usesDisabledDomain,
  type PulseHistory,
} from './pulse';
import { ALL_DOMAINS_ON, fingerprintOf, type Candidate } from './rules';

const NOW = new Date('2026-11-19T10:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);
const EMPTY: PulseHistory = { insights: [], feedback: [] };

function cand(over: Partial<Candidate> = {}): Candidate {
  return {
    ruleKey: 'walk_consistency',
    category: 'ACTIVITY',
    domains: ['activity'],
    title: 'Walking rhythm',
    observation: 'You recorded walks on 4 of the last 7 days.',
    meaning: null,
    action: { label: 'Plan next week', type: 'OPEN_PLAN_BUILDER', targetId: null },
    window: { start: '2026-11-13', end: '2026-11-19' },
    confidence: 'SUFFICIENT',
    evidence: [],
    why: 'why',
    limits: null,
    facts: { walkDays: 4 },
    relevance: 0.3,
    actionability: 0.6,
    ...over,
  };
}

const club = cand({ ruleKey: 'club_today', category: 'TRANSFORMATION', domains: ['community'], facts: { enrolmentId: 'e1', day: 12, open: 2 }, relevance: 1, actionability: 0.9 });
const walk = cand();

describe('ranking', () => {
  it('scores relevance, actionability, evidence and novelty with the shared weights', () => {
    const w = PULSE_WEIGHTS;
    expect(scoreOf(walk, fingerprintOf(walk), EMPTY, NOW)).toBeCloseTo(w.relevance * 0.3 + w.actionability * 0.6 + w.evidence * 1 + w.novelty * 1, 3);
    expect(scoreOf(cand({ confidence: 'PARTIAL' }), 'x', EMPTY, NOW)).toBeLessThan(scoreOf(walk, 'x', EMPTY, NOW));
  });

  it('puts an enrolment task above a general observation', () => {
    const { ranked } = rankCandidates([walk, club], EMPTY, NOW);
    expect(ranked.map((r) => r.candidate.ruleKey)).toEqual(['club_today', 'walk_consistency']);
  });

  it(`leaves out a rule dismissed in the last ${DISMISS_DAYS} days, but not before`, () => {
    const dismissed = (n: number): PulseHistory => ({ insights: [], feedback: [{ ruleKey: 'club_today', kind: 'dismissed', at: daysAgo(n) }] });
    expect(rankCandidates([walk, club], dismissed(3), NOW).ranked.map((r) => r.candidate.ruleKey)).toEqual(['walk_consistency']);
    expect(exclusionOf(club, fingerprintOf(club), dismissed(13), NOW)).toBe('dismissed');
    expect(exclusionOf(club, fingerprintOf(club), dismissed(15), NOW)).toBeNull();
  });

  it('lowers a rule marked not useful in the last 30 days', () => {
    const notUseful: PulseHistory = { insights: [], feedback: [{ ruleKey: 'club_today', kind: 'not_useful', at: daysAgo(10) }] };
    expect(scoreOf(club, fingerprintOf(club), notUseful, NOW)).toBeCloseTo(scoreOf(club, fingerprintOf(club), EMPTY, NOW) - PULSE_WEIGHTS.notUseful, 3);
    expect(rankCandidates([walk, club], notUseful, NOW).ranked[0]!.candidate.ruleKey).toBe('walk_consistency');
  });

  it('does not show the exact observation marked not useful again, only lowers its rule', () => {
    const marked: PulseHistory = { insights: [], feedback: [{ ruleKey: 'walk_consistency', fingerprint: fingerprintOf(walk), kind: 'not_useful', at: daysAgo(2) }] };
    expect(exclusionOf(walk, fingerprintOf(walk), marked, NOW)).toBe('not_useful');
    const fiveDays = cand({ facts: { walkDays: 5 } });
    expect(exclusionOf(fiveDays, fingerprintOf(fiveDays), marked, NOW)).toBeNull();
    expect(decidePulse({ domains: ALL_DOMAINS_ON, newUser: false, candidates: [walk], history: marked, now: NOW }).state).toBe('QUIET');
  });

  it('keeps the current Pulse during its review window, then treats the same facts as not new', () => {
    const fp = fingerprintOf(walk);
    const shown = (shownDaysAgo: number): PulseHistory => ({
      insights: [{ fingerprint: fp, ruleKey: 'walk_consistency', shownAt: daysAgo(shownDaysAgo), reviewAfter: new Date(daysAgo(shownDaysAgo).getTime() + REVIEW_DAYS * 86_400_000) }],
      feedback: [],
    });
    expect(exclusionOf(walk, fp, shown(1), NOW)).toBeNull();
    expect(scoreOf(walk, fp, shown(1), NOW)).toBeCloseTo(scoreOf(walk, fp, EMPTY, NOW) - PULSE_WEIGHTS.novelty * 0.5, 3);
    expect(exclusionOf(walk, fp, shown(4), NOW)).toBe('recently_shown');
    expect(exclusionOf(walk, fp, shown(15), NOW)).toBeNull();
  });

  it('penalises the same rule shown recently with other facts', () => {
    const other: PulseHistory = { insights: [{ fingerprint: 'walk_consistency|walkDays=3', ruleKey: 'walk_consistency', shownAt: daysAgo(1), reviewAfter: daysAgo(-2) }], feedback: [] };
    expect(scoreOf(walk, fingerprintOf(walk), other, NOW)).toBeCloseTo(scoreOf(walk, fingerprintOf(walk), EMPTY, NOW) - PULSE_WEIGHTS.repetition, 3);
  });

  it('never shows a LIMITED candidate', () => {
    expect(rankCandidates([cand({ confidence: 'LIMITED' })], EMPTY, NOW).ranked).toEqual([]);
  });
});

describe('decidePulse', () => {
  const base = { domains: { ...ALL_DOMAINS_ON }, newUser: false, candidates: [walk, club], history: EMPTY, now: NOW };

  it('picks the best candidate', () => {
    const d = decidePulse(base);
    expect(d.state).toBe('INSIGHT_READY');
    expect(d.state === 'INSIGHT_READY' && d.pick.candidate.ruleKey).toBe('club_today');
  });

  it('NEW_USER for a new member, whatever the candidates', () => {
    expect(decidePulse({ ...base, newUser: true }).state).toBe('NEW_USER');
    expect(isNewUser({ activeGoals: 0, activeEnrolments: 0, activitiesEver: 2 })).toBe(true);
    expect(isNewUser({ activeGoals: 0, activeEnrolments: 0, activitiesEver: 3 })).toBe(false);
    expect(isNewUser({ activeGoals: 1, activeEnrolments: 0, activitiesEver: 0 })).toBe(false);
    expect(isNewUser({ activeGoals: 0, activeEnrolments: 1, activitiesEver: 0 })).toBe(false);
  });

  it('LIMITED_DATA when nothing meets its threshold, and paused when every domain is off', () => {
    expect(decidePulse({ ...base, candidates: [] })).toEqual({ state: 'LIMITED_DATA', paused: false });
    const off = Object.fromEntries(Object.keys(ALL_DOMAINS_ON).map((k) => [k, false])) as typeof ALL_DOMAINS_ON;
    expect(decidePulse({ ...base, domains: off })).toEqual({ state: 'LIMITED_DATA', paused: true });
  });

  it('QUIET when every candidate was dismissed or already seen', () => {
    const history: PulseHistory = {
      insights: [{ fingerprint: fingerprintOf(walk), ruleKey: 'walk_consistency', shownAt: daysAgo(5), reviewAfter: daysAgo(2) }],
      feedback: [{ ruleKey: 'club_today', kind: 'dismissed', at: daysAgo(1) }],
    };
    expect(decidePulse({ ...base, history }).state).toBe('QUIET');
  });

  it('builds the state copy without an id', () => {
    const quiet = statePulse({ state: 'QUIET' }, NOW);
    expect(quiet).toMatchObject({ id: null, state: 'QUIET', observation: 'No new insight needs your attention.', observedWindow: null, updatedAt: NOW.toISOString() });
    expect(quiet.action.type).toBe('OPEN_INTELLIGENCE');
    expect(statePulse({ state: 'NEW_USER' }, NOW).action.type).toBe('SET_FIRST_GOAL');
    expect(statePulse({ state: 'LIMITED_DATA', paused: false }, NOW).action.type).toBe('OPEN_ACTIVITY_TRACKER');
    expect(statePulse({ state: 'LIMITED_DATA', paused: true }, NOW).title).toBe(STATE_COPY.PAUSED.title);
  });
});

describe('refresh and domains', () => {
  const stored = { computedAt: new Date(NOW.getTime() - 3_600_000), stamp: 'abc' };

  it('recomputes when missing, older than 24 h or when a source changed', () => {
    expect(needsRecompute(null, 'abc', NOW)).toBe(true);
    expect(needsRecompute(stored, 'abc', NOW)).toBe(false);
    expect(needsRecompute(stored, 'abd', NOW)).toBe(true);
    expect(needsRecompute({ ...stored, computedAt: daysAgo(1) }, 'abc', NOW)).toBe(true);
    expect(needsRecompute({ ...stored, computedAt: new Date(NOW.getTime() - 23.9 * 3_600_000) }, 'abc', NOW)).toBe(false);
  });

  it('treats missing domains as on', () => {
    expect(normalizeDomains(null)).toEqual(ALL_DOMAINS_ON);
    expect(normalizeDomains({ nutrition: false, junk: 1 })).toEqual({ ...ALL_DOMAINS_ON, nutrition: false });
  });

  it('finds domains turned off and insights that read them', () => {
    expect(turnedOff(ALL_DOMAINS_ON, { ...ALL_DOMAINS_ON, sleep_water: false })).toEqual(['sleep_water']);
    expect(turnedOff({ ...ALL_DOMAINS_ON, sleep_water: false }, { ...ALL_DOMAINS_ON, sleep_water: false })).toEqual([]);
    expect(usesDisabledDomain(['activity', 'community'], { ...ALL_DOMAINS_ON, community: false })).toBe(true);
    expect(usesDisabledDomain(['activity'], { ...ALL_DOMAINS_ON, community: false })).toBe(false);
  });
});
