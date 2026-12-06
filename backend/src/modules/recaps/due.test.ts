import { describe, expect, it } from 'vitest';
import { localClock, recapDue } from './due';

// Monday 16 November 2026, 01:30 UTC.
const MON_0130Z = new Date('2026-11-16T01:30:00Z');

describe('localClock', () => {
  it('reads the weekday and hour in the member’s zone', () => {
    expect(localClock(MON_0130Z, 'Asia/Kolkata')).toEqual({ isoDay: 1, hour: 7 });
    expect(localClock(MON_0130Z, 'America/New_York')).toEqual({ isoDay: 7, hour: 20 });
    expect(localClock(MON_0130Z, 'Pacific/Auckland')).toEqual({ isoDay: 1, hour: 14 });
  });

  it('falls back to UTC for an unknown zone', () => {
    expect(localClock(MON_0130Z, 'Not/AZone')).toEqual({ isoDay: 1, hour: 1 });
  });
});

describe('recapDue', () => {
  it('is due from 07:00 on the member’s own Monday', () => {
    expect(recapDue(MON_0130Z, 'Asia/Kolkata')).toBe(true);
    expect(recapDue(new Date('2026-11-16T01:00:00Z'), 'Asia/Kolkata')).toBe(false); // 06:30 IST
  });

  it('waits while it is still Sunday where the member lives', () => {
    expect(recapDue(MON_0130Z, 'America/New_York')).toBe(false);
    expect(recapDue(new Date('2026-11-16T12:00:00Z'), 'America/New_York')).toBe(true); // Monday 07:00 EST
  });

  it('catches up on Tuesday and stops on Wednesday', () => {
    expect(recapDue(new Date('2026-11-17T10:00:00Z'), 'Europe/London')).toBe(true);
    expect(recapDue(new Date('2026-11-18T10:00:00Z'), 'Europe/London')).toBe(false);
  });
});
