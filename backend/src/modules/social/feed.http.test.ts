import type { CreatePostInput, Page, Post } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { follows, posts, users } from '../../db/schema';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { addMembership, insertClub, member, type Member } from '../../test-utils/clubs';
import { SUGGESTED_LAG_HOURS, SUGGESTED_WINDOW_DAYS } from './posts.service';

/**
 * The home feed over HTTP on PGlite. The app shows one feed (`tab=for_you`):
 * your circle (your own posts, people you follow, your clubs and verified
 * experts' education posts) plus public posts from the last 30 days, each of
 * those marked `suggested`. At similar recency your circle ranks first; the
 * cursor never repeats or skips. `following` (the default) stays for older apps.
 */

let t: TestApp;

beforeAll(async () => {
  t = await createTestApp();
}, 90_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}

const HOUR = 3_600_000;

async function post(m: Member, body: string, over: Partial<CreatePostInput> = {}): Promise<Post> {
  return ok(await m.call<Post>('POST', '/posts', { body, visibility: 'everyone', ...over }), 201);
}

/** Moves a post back in time (and optionally gives it likes), straight in the database. */
async function age(id: string, hours: number, kudosCount = 0) {
  await t.db.update(posts).set({ createdAt: new Date(Date.now() - hours * HOUR), kudosCount }).where(eq(posts.id, id));
}

async function follow(follower: Member, followee: Member) {
  await t.db.insert(follows).values({ followerId: follower.id, followeeId: followee.id, status: 'accepted' }).onConflictDoNothing();
}

async function feed(m: Member, query = 'tab=for_you&limit=50'): Promise<Post[]> {
  return ok(await m.call<Page<Post>>('GET', `/feed?${query}`)).items;
}

/** Every page of a feed, following `nextCursor`. */
async function allPages(m: Member, tab: string, limit: number): Promise<Post[]> {
  const out: Post[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 60; page++) {
    const res: Page<Post> = ok(await m.call<Page<Post>>('GET', `/feed?tab=${tab}&limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`));
    out.push(...res.items);
    if (!res.nextCursor) break;
    cursor = res.nextCursor;
  }
  return out;
}

describe('one feed: your circle and suggested posts', () => {
  it('marks posts from outside your circle as suggested; Following keeps only the circle', async () => {
    const asha = await member(t, { name: 'Asha' });
    const bala = await member(t, { name: 'Bala' });
    const chen = await member(t, { name: 'Chen' });
    const dina = await member(t, { name: 'Dina', expert: 'verified' });
    const eli = await member(t, { name: 'Eli' });
    const fay = await member(t, { name: 'Fay' });
    await follow(asha, bala);
    await t.db.update(users).set({ isPrivate: true }).where(eq(users.id, eli.id));
    const club = await insertClub(t.db, { kind: 'community', name: 'Morning Walkers' });
    await addMembership(t.db, club.id, asha.id);
    await addMembership(t.db, club.id, fay.id);

    const mine = await post(asha, 'My own run');
    const friend = await post(bala, 'From someone Asha follows', { visibility: 'followers' });
    const stranger = await post(chen, 'Sunrise on the trail');
    const expertLesson = await post(dina, 'Sleep is part of training', { type: 'expert' });
    const expertChat = await post(dina, 'Coffee after the long run');
    const inClub = await post(fay, 'Walk at seven tomorrow?', { linkedType: 'club', linkedId: club.id });
    const privateAccount = await post(eli, 'Only my followers see this account');
    const followersOnly = await post(chen, 'For my followers', { visibility: 'followers' });
    const tooOld = await post(chen, 'From last season');
    await age(tooOld.id, (SUGGESTED_WINDOW_DAYS + 2) * 24);

    const forYou = await feed(asha);
    const flag = new Map(forYou.map((p) => [p.id, p.suggested]));
    // Your circle: never suggested.
    expect(flag.get(mine.id)).toBe(false);
    expect(flag.get(friend.id)).toBe(false);
    expect(flag.get(inClub.id)).toBe(false);
    expect(flag.get(expertLesson.id)).toBe(false);
    // Public posts from outside it: suggested (a verified expert's everyday post too).
    expect(flag.get(stranger.id)).toBe(true);
    expect(flag.get(expertChat.id)).toBe(true);
    // Never: a private account you don't follow, followers-only posts of strangers, or anything older than the window.
    for (const hidden of [privateAccount, followersOnly, tooOld]) expect(flag.has(hidden.id)).toBe(false);

    const following = await feed(asha, 'tab=following&limit=50');
    expect(new Set(following.map((p) => p.id))).toEqual(new Set([mine.id, friend.id, inClub.id, expertLesson.id]));
    expect(following.every((p) => p.suggested === false)).toBe(true);
    // No tab: Following, as older apps expect.
    expect((await feed(asha, 'limit=50')).map((p) => p.id)).toEqual(following.map((p) => p.id));
    // A single post and other lists never carry the label.
    expect(ok(await asha.call<Post>('GET', `/posts/${stranger.id}`)).suggested).toBe(false);
  });

  it('ranks your circle ahead of suggested posts of a similar age, however lively', async () => {
    const gus = await member(t, { name: 'Gus' });
    const hana = await member(t, { name: 'Hana' });
    const ivan = await member(t, { name: 'Ivan' });
    await follow(gus, hana);

    const friendOld = await post(hana, 'Three hours ago, no likes yet');
    await age(friendOld.id, 3);
    const lively = await post(ivan, 'An hour ago and very popular');
    await age(lively.id, 1, 400);
    const quiet = await post(ivan, 'Just now, quiet');
    const friendStale = await post(hana, 'Three days ago');
    await age(friendStale.id, 72);

    const ids = (await feed(gus)).map((p) => p.id);
    const at = (id: string) => ids.indexOf(id);
    // A lively suggestion stays below what your circle posted a couple of hours before it…
    expect(at(friendOld.id)).toBeLessThan(at(lively.id));
    // …and a quiet new one below your circle's posts of the last day and a half.
    expect(at(friendOld.id)).toBeLessThan(at(quiet.id));
    // Suggestions far newer than your circle's latest still come first: it's recency, not a wall.
    expect(at(quiet.id)).toBeLessThan(at(friendStale.id));
    expect(at(lively.id)).toBeLessThan(at(friendStale.id));
    expect(SUGGESTED_LAG_HOURS).toBeGreaterThan(24);
  });

  it('pages For you with a stable cursor: no repeats, no skips', async () => {
    const jai = await member(t, { name: 'Jai' });
    const kim = await member(t, { name: 'Kim' });
    await follow(jai, kim);
    for (let i = 0; i < 4; i++) await age((await post(kim, `Kim ${i}`)).id, i * 5);
    for (let i = 0; i < 5; i++) await age((await post(jai, `Jai ${i}`)).id, i * 7, i);

    const whole = await feed(jai, 'tab=for_you&limit=50');
    const paged = await allPages(jai, 'for_you', 2);
    expect(paged.map((p) => p.id)).toEqual(whole.map((p) => p.id));
    expect(new Set(paged.map((p) => p.id)).size).toBe(paged.length);
    // Likes and comments still lift a post, within its group.
    expect(whole.some((p) => p.suggested)).toBe(true);
    expect(whole.filter((p) => !p.suggested).map((p) => p.author.id)).toEqual(expect.arrayContaining([kim.id, jai.id]));
  });
});
