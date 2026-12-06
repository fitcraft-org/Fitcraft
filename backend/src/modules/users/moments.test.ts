import { describe, expect, it } from 'vitest';
import { resolveMoments, type MomentPost } from './moments';

const urlOf = (key: string) => (key.startsWith('broken') ? null : `https://cdn.test/${key}`);
const post = (id: string, day: number, keys = [`users/o/post/${id}.jpg`]): MomentPost => ({ id, mediaKeys: keys, createdAt: new Date(Date.UTC(2026, 10, day)) });

const a = post('a', 1);
const b = post('b', 2);
const c = post('c', 3);
const d = post('d', 4);

describe('resolveMoments', () => {
  it('keeps the chosen order and leaves out posts the viewer may not see', () => {
    // b exists but this viewer may not see it.
    expect(b.id).toBe('b');
    const m = resolveMoments({ chosen: ['c', 'a', 'b'], ownerValid: new Set(['a', 'b', 'c']), visibleChosen: [a, c], newest: [d], urlOf });
    expect(m.map((x) => x.postId)).toEqual(['c', 'a']);
    expect(m[0]).toEqual({ postId: 'c', mediaUrl: 'https://cdn.test/users/o/post/c.jpg', createdAt: c.createdAt.toISOString() });
  });

  it('never falls back to other posts when the chosen ones are hidden from this viewer', () => {
    expect(resolveMoments({ chosen: ['a'], ownerValid: new Set(['a']), visibleChosen: [], newest: [d], urlOf })).toEqual([]);
  });

  it('uses the newest photo posts when nothing was chosen or every choice is gone', () => {
    expect(resolveMoments({ chosen: [], ownerValid: new Set(), visibleChosen: [], newest: [d, c], urlOf }).map((x) => x.postId)).toEqual(['d', 'c']);
    expect(resolveMoments({ chosen: ['gone'], ownerValid: new Set(), visibleChosen: [], newest: [d], urlOf }).map((x) => x.postId)).toEqual(['d']);
  });

  it('skips posts without a usable photo, removes repeats and stops at five', () => {
    const many = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map((id, i) => post(id, i + 1));
    expect(resolveMoments({ chosen: [], ownerValid: new Set(), visibleChosen: [], newest: many, urlOf })).toHaveLength(5);
    const broken = post('x', 9, ['broken-key']);
    expect(resolveMoments({ chosen: [], ownerValid: new Set(), visibleChosen: [], newest: [broken, a], urlOf }).map((x) => x.postId)).toEqual(['a']);
    expect(resolveMoments({ chosen: ['a', 'a'], ownerValid: new Set(['a']), visibleChosen: [a], newest: [], urlOf })).toHaveLength(1);
  });
});
