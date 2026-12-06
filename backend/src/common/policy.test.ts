import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor } from './cursor';
import { decide } from './visibility';

const rel = (over: Partial<Parameters<typeof decide>[0]> = {}) => ({
  self: false,
  blocked: false,
  following: false,
  ownerPrivate: false,
  ...over,
});

describe('visibility policy', () => {
  it('owners always see their own content', () => {
    expect(decide(rel({ self: true }), 'only_me')).toBe(true);
  });

  it('only_me is never visible to others, even followers', () => {
    expect(decide(rel({ following: true }), 'only_me')).toBe(false);
  });

  it('followers-only needs an accepted follow', () => {
    expect(decide(rel(), 'followers')).toBe(false);
    expect(decide(rel({ following: true }), 'followers')).toBe(true);
  });

  it('everyone on a private account still needs an accepted follow', () => {
    expect(decide(rel({ ownerPrivate: true }), 'everyone')).toBe(false);
    expect(decide(rel({ ownerPrivate: true, following: true }), 'everyone')).toBe(true);
    expect(decide(rel(), 'everyone')).toBe(true);
  });

  it('a block hides everything in both directions', () => {
    expect(decide(rel({ blocked: true, following: true }), 'everyone')).toBe(false);
  });
});

describe('cursor', () => {
  it('round-trips', () => {
    const c = { at: new Date('2026-10-25T10:00:00.123Z'), id: '6a0b1d1e-0000-4000-8000-000000000001' };
    expect(decodeCursor(encodeCursor(c))).toEqual(c);
  });

  it('rejects garbage', () => {
    expect(() => decodeCursor('not-a-cursor')).toThrow();
  });
});
