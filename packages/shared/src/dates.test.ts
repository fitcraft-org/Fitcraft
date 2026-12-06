import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, localDateOf, programDay } from './dates';

describe('localDateOf', () => {
  it('uses the member time zone, not UTC', () => {
    // 20:00 UTC on 1 Jan is already 2 Jan in India (UTC+5:30).
    const instant = new Date('2026-01-01T20:00:00Z');
    expect(localDateOf(instant, 'Asia/Kolkata')).toBe('2026-01-02');
    expect(localDateOf(instant, 'America/New_York')).toBe('2026-01-01');
  });
});

describe('daysBetween / addDays', () => {
  it('handles month and year boundaries', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
  });
});

describe('programDay', () => {
  it('is 1 on the start date and keeps advancing', () => {
    expect(programDay('2026-10-25', '2026-10-25')).toBe(1);
    expect(programDay('2026-10-25', '2026-11-03')).toBe(10);
  });
  it('is 0 before the start date', () => {
    expect(programDay('2026-10-25', '2026-10-24')).toBe(0);
  });
  it('gives two members different days for different join dates', () => {
    const today = '2026-11-10';
    expect(programDay('2026-11-01', today)).toBe(10);
    expect(programDay('2026-10-22', today)).toBe(20);
  });
});
