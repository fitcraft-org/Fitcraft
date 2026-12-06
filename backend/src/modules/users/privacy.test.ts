import { addDays, type ProfilePrivacy } from '@fitcraft/shared';
import { describe, expect, it } from 'vitest';
import { buildInsights, type InsightActivity, type InsightsInput } from './insights';
import { DEFAULT_PROFILE_PRIVACY, hiddenSections, maskInsights, normalizePrivacy, sectionVisible } from './privacy';

const TODAY = '2026-11-18';
const ago = (n: number) => addDays(TODAY, -n);

let seq = 0;
const act = (localDate: string, over: Partial<InsightActivity> = {}): InsightActivity => {
  seq += 1;
  return {
    id: `p${String(seq).padStart(4, '0')}`,
    sport: 'run',
    startedAt: new Date(`${localDate}T06:00:00Z`),
    localDate,
    hour: 6,
    movingSeconds: 1800,
    distanceM: 5000,
    elevationGainM: 40,
    bestEfforts: [{ distanceM: 1000, seconds: 300 }, { distanceM: 5000, seconds: 1700 }],
    ...over,
  };
};

/** Someone else's busy profile: every section has something in it. */
const busy = (): InsightsInput => ({
  today: TODAY,
  joinedOn: ago(200),
  self: false,
  activities: Array.from({ length: 14 }, (_, i) => act(ago(i * 2))),
  checkinDays: [],
  enrolments: null,
  minutesPerDay: null,
  viewerTotals: { sessions: 2, minutes: 60, distanceKm: 10 },
});

const stranger = { self: false, following: false };
const follower = { self: false, following: true };
const owner = { self: true, following: true };

describe('sectionVisible', () => {
  it('lets the owner see every section', () => {
    for (const a of ['everyone', 'followers', 'only_me'] as const) expect(sectionVisible(a, owner)).toBe(true);
  });

  it('shows followers sections to accepted followers only', () => {
    expect(sectionVisible('followers', follower)).toBe(true);
    expect(sectionVisible('followers', stranger)).toBe(false);
  });

  it('hides only-me sections from everyone else', () => {
    expect(sectionVisible('only_me', follower)).toBe(false);
    expect(sectionVisible('only_me', stranger)).toBe(false);
  });

  it('shows everyone sections to anyone', () => {
    expect(sectionVisible('everyone', stranger)).toBe(true);
  });
});

describe('normalizePrivacy', () => {
  it('fills missing or unknown values with everyone', () => {
    expect(normalizePrivacy(null)).toEqual(DEFAULT_PROFILE_PRIVACY);
    expect(normalizePrivacy({ orbit: 'only_me', insights: 'nobody' })).toEqual({ orbit: 'only_me', insights: 'everyone', records: 'everyone' });
  });
});

describe('hiddenSections', () => {
  const p: ProfilePrivacy = { orbit: 'followers', insights: 'only_me', records: 'everyone' };
  it('is all false for the owner', () => {
    expect(hiddenSections(p, owner)).toEqual({ orbit: false, insights: false, records: false });
  });
  it('applies each audience to other viewers', () => {
    expect(hiddenSections(p, follower)).toEqual({ orbit: false, insights: true, records: false });
    expect(hiddenSections(p, stranger)).toEqual({ orbit: true, insights: true, records: false });
  });
});

describe('maskInsights', () => {
  const full = buildInsights(busy());

  it('leaves everything in place when nothing is hidden', () => {
    expect(maskInsights(full, { orbit: false, insights: false, records: false })).toEqual(full);
  });

  it('empties the orbit and streak', () => {
    expect(full.orbit.some(Boolean)).toBe(true);
    const r = maskInsights(full, { orbit: true, insights: false, records: false });
    expect(r.orbit).toEqual(new Array(84).fill(false));
    expect(r.streak).toEqual({ current: 0, best: 0 });
    expect(r.hidden).toEqual({ orbit: true, insights: false, records: false });
    // Other sections untouched.
    expect(r.momentum).toEqual(full.momentum);
    expect(r.records).toEqual(full.records);
  });

  it('empties the insight cards', () => {
    expect(full.rhythm).not.toBeNull();
    const r = maskInsights(full, { orbit: false, insights: true, records: false });
    expect(r.momentum).toEqual({ weekly: new Array(12).fill(0), last28: 0, prev28: 0 });
    expect(r.rhythm).toBeNull();
    expect(r.sportMix).toEqual([]);
    expect(r.lifetime).toEqual({ sessions: 0, minutes: 0, distanceKm: 0, firstOn: null });
    expect(r.versus).toBeNull();
    expect(r.topSports).toEqual([]);
    expect(r.goal).toBeNull();
    expect(r.orbit).toEqual(full.orbit);
    expect(r.achievements).toEqual(full.achievements);
  });

  it('empties records and resets every achievement', () => {
    expect(full.records.length).toBeGreaterThan(0);
    const r = maskInsights(full, { orbit: false, insights: false, records: true });
    expect(r.records).toEqual([]);
    expect(r.achievements.map((a) => a.key)).toEqual(full.achievements.map((a) => a.key));
    for (const a of r.achievements) {
      expect(a).toMatchObject({ earned: false, earnedOn: null, current: 0 });
    }
    expect(r.achievements.map((a) => a.target)).toEqual(full.achievements.map((a) => a.target));
  });

  it('does not change the input', () => {
    const copy = structuredClone(full);
    maskInsights(full, { orbit: true, insights: true, records: true });
    expect(full).toEqual(copy);
  });
});
