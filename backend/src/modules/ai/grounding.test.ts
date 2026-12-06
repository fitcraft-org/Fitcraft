import { describe, expect, it } from 'vitest';
import { checkGrounding, collectEvidence, correctionNote, extractClaims, GROUNDING_FALLBACK } from './grounding';

const claims = (text: string) => extractClaims(text).map((c) => [c.kind, c.value]);

describe('extractClaims', () => {
  it('finds numbers with decimals, thousands and percentages', () => {
    expect(claims('You walked 14.5 km, drank 1,850 ml and reached 70% of it.')).toEqual([
      ['number', 14.5],
      ['number', 1850],
      ['number', 70],
    ]);
  });

  it('reads dates in ISO, "19 Nov" and "Nov 19th, 2026" forms', () => {
    expect(claims('On 2026-11-19, then 13 Nov and Nov 19th, 2026.')).toEqual([
      ['date', '11-19'],
      ['number', 2026],
      ['date', '11-13'],
      ['date', '11-19'],
      ['number', 2026],
    ]);
  });

  it('reads clock times and run times', () => {
    expect(claims('In bed at 23:10, up at 06:30; 5 km in 27:41.')).toEqual([
      ['time', '23:10'],
      ['time', '6:30'],
      ['time', '27:41'],
      ['number', 5],
    ]);
  });

  it('ignores list markers and record ids', () => {
    expect(claims('1. Walk on Monday\n2) Rest\nid 6a0b1d1e-0000-4000-8000-000000000001')).toEqual([]);
  });

  it('finds nothing in plain words', () => {
    expect(extractClaims('You walked four times this week. Nice and steady.')).toEqual([]);
  });
});

describe('checkGrounding', () => {
  const tool = {
    days: 7,
    total: 4,
    bySport: { walk: { count: 4, minutes: 128, km: 9.6 } },
    nights: [{ localDate: '2026-11-19', minutes: 430, bedtime: '23:10' }],
    effort: { distanceM: 5000, seconds: 1661 },
    goal: { share: 0.7, current: 14, target: 20 },
  };

  it('accepts figures that are in the evidence, including unit conversions', () => {
    const reply =
      'You recorded 4 walks in the last 7 days: 128 minutes and 9.6 km. Last night (19 Nov) you slept 7 h 10 min from 23:10. ' +
      'Your 5 km best is 27:41, and the goal is at 70% (14 of 20).';
    expect(checkGrounding(reply, [tool])).toEqual({ ok: true, unsupported: [] });
  });

  it('accepts metres as km and the day of a stated date', () => {
    expect(checkGrounding('That was 2.4 km on the 19th.', [{ distanceM: 2400, localDate: '2026-11-19' }]).ok).toBe(true);
  });

  it('flags invented figures and dates', () => {
    const r = checkGrounding('You walked 6 times and slept 9 hours on 12 Nov.', [tool]);
    expect(r.ok).toBe(false);
    expect(r.unsupported).toEqual(['12 Nov', '6', '9']);
  });

  it("counts the member's own message and the system context as evidence", () => {
    expect(checkGrounding('Sure, a 45 minute walk sounds good.', [{ x: 1 }]).ok).toBe(false);
    expect(checkGrounding('Sure, a 45 minute walk sounds good.', ['I have 45 minutes today']).ok).toBe(true);
    expect(checkGrounding('Call 112 now.', ['In an emergency: 112 in most of Europe and in India']).ok).toBe(true);
  });

  it('does not let record ids stand in for figures', () => {
    expect(collectEvidence(['6a0b1d1e-0000-4000-8000-000000000001']).numbers.size).toBe(0);
    expect(checkGrounding('You have 4000 steps.', [{ id: '6a0b1d1e-0000-4000-8000-000000000001' }]).ok).toBe(false);
  });

  it('passes replies without figures, and the fallback has none', () => {
    expect(checkGrounding("I don't have enough information to say.", []).ok).toBe(true);
    expect(extractClaims(GROUNDING_FALLBACK)).toEqual([]);
  });

  it('names the unsupported figures in the correction note', () => {
    expect(correctionNote(['6', '9'])).toContain('(6, 9)');
  });
});
