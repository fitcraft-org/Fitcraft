import type { ConversationDetail, ChatMessage, CreateReelInput, Page, Post, Reel } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client';
import { activities, challengeEntries, challenges, follows, notifications, posts, reels, stories, users } from '../../db/schema';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { member, type Member } from '../../test-utils/clubs';

/**
 * Reels over HTTP on PGlite: a reel is a post with a video. Creating one
 * checks own keys, links and next steps; reading follows the post's
 * visibility, blocks and private accounts; Explore lists only public reels
 * from public accounts, with a ranked cursor that never repeats or skips.
 * Stats come from the author's own activity, only for viewers who may see it.
 */

let t: TestApp;
let asha: Member;
let bala: Member;
let chen: Member;

beforeAll(async () => {
  t = await createTestApp();
  asha = await member(t, { name: 'Asha' });
  bala = await member(t, { name: 'Bala' });
  chen = await member(t, { name: 'Chen' });
}, 90_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}
const code = (res: { status: number; body: unknown }) => (res.body as { error?: { code: string } } | null)?.error?.code ?? `status ${res.status}`;

const videoKey = (m: { id: string }, ext = 'mp4') => `users/${m.id}/reel/${randomUUID()}.${ext}`;
const posterKey = (m: { id: string }) => `users/${m.id}/reel/${randomUUID()}.jpg`;

/** Posts a reel and, as a moderator would, approves it for Explore (new creators' reels start pending; see reels-2). */
async function postReel(m: Member, over: Partial<CreateReelInput> = {}): Promise<Reel> {
  const reel = ok(
    await m.call<Reel>('POST', '/reels', {
      videoKey: videoKey(m),
      posterKey: posterKey(m),
      durationSeconds: 24,
      width: 720,
      height: 1280,
      caption: 'Easy morning miles',
      topics: ['running'],
      ...over,
    }),
    201,
  );
  await t.db.update(reels).set({ exploreState: 'approved' }).where(eq(reels.postId, reel.id));
  return reel;
}

async function addActivity(db: Database, ownerId: string, over: Partial<typeof activities.$inferInsert> = {}) {
  const [row] = await db
    .insert(activities)
    .values({
      ownerId,
      idempotencyKey: randomUUID(),
      sport: 'run',
      source: 'recorded',
      title: 'Morning run',
      startedAt: new Date(Date.now() - 86_400_000),
      timeZone: 'Asia/Kolkata',
      localDate: '2026-11-20',
      elapsedSeconds: 1800,
      movingSeconds: 1694,
      distanceM: 5200,
      elevationGainM: 42,
      trustLevel: 'gps',
      visibility: 'everyone',
      ...over,
    })
    .returning();
  return row!;
}

async function follow(follower: Member, followee: Member) {
  await t.db.insert(follows).values({ followerId: follower.id, followeeId: followee.id, status: 'accepted' }).onConflictDoNothing();
}

/** Every page of a feed, following `nextCursor`; `between` runs after each page. */
async function allPages(m: Member, url: string, limit: number, between?: (page: number) => Promise<void>): Promise<Reel[]> {
  const out: Reel[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 50; page++) {
    const sep = url.includes('?') ? '&' : '?';
    const res: Page<Reel> = ok(await m.call<Page<Reel>>('GET', `${url}${sep}limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`));
    out.push(...res.items);
    if (!res.nextCursor) break;
    cursor = res.nextCursor;
    if (between) await between(page);
  }
  return out;
}

describe('creating a reel', () => {
  it('saves a post with its video, poster, topics and stats line', async () => {
    const run = await addActivity(t.db, asha.id, { deviceName: null });
    const reel = await postReel(asha, { activityId: run.id, caption: 'First 5K under 30', topics: ['running', 'beginners'] });
    expect(reel).toMatchObject({
      caption: 'First 5K under 30',
      topics: ['running', 'beginners'],
      visibility: 'everyone',
      allowComments: true,
      isMine: true,
      isDemo: false,
      cheerCount: 0,
      hasCheered: false,
      isSaved: false,
      whyShown: null,
      insights: { views: 0, finishedShare: 0, triedNextStep: 0 },
      nextStep: null,
    });
    expect(reel.video.url).toMatch(new RegExp(`^https://fitcraft-test\\.invalid/storage/v1/object/public/reels/users/${asha.id}/reel/.+\\.mp4$`));
    expect(reel.video.posterUrl).toMatch(/^https:\/\/cdn\.fitcraft-test\.invalid\/users\/.+\/reel\/.+\.jpg$/);
    expect(reel.video).toMatchObject({ durationSeconds: 24, width: 720, height: 1280 });
    expect(reel.stats).toEqual({
      activityId: run.id,
      sport: 'run',
      distanceM: 5200,
      movingSeconds: 1694,
      climbM: 42,
      localDate: '2026-11-20',
      trust: 'gps',
      device: null,
      checksPassed: true,
    });
    // It is a post: /posts/:id, the feed and the profile carry the video.
    const post = ok(await asha.call<Post>('GET', `/posts/${reel.id}`));
    expect(post.type).toBe('reel');
    // The creator also sees whether it is in Explore (approved here by the test helper).
    expect(post.video).toEqual({ ...reel.video, exploreState: 'approved' });
    expect(post.linked).toBeNull();
    const feed = ok(await asha.call<Page<Post>>('GET', '/feed'));
    expect(feed.items.find((p) => p.id === reel.id)?.video?.url).toBe(reel.video.url);
    const profile = ok(await bala.call<Page<Post>>('GET', `/users/${asha.id}/posts`));
    expect(profile.items.find((p) => p.id === reel.id)?.video?.posterUrl).toBe(reel.video.posterUrl);
    // Ordinary posts carry no video.
    const text = ok(await asha.call<Post>('POST', '/posts', { body: 'Just words', visibility: 'everyone' }), 201);
    expect(text.video).toBeUndefined();
  });

  it('refuses keys outside your reel folder, other videos, others’ activities and closed next steps', async () => {
    const base = { durationSeconds: 20, width: 720, height: 1280 };
    expect(code(await asha.call('POST', '/reels', { ...base, videoKey: videoKey(bala) }))).toBe('invalid_media_key');
    expect(code(await asha.call('POST', '/reels', { ...base, videoKey: `users/${asha.id}/post/${randomUUID()}.mp4` }))).toBe('invalid_media_key');
    expect(code(await asha.call('POST', '/reels', { ...base, videoKey: videoKey(asha, 'gif') }))).toBe('invalid_video');
    expect(code(await asha.call('POST', '/reels', { ...base, videoKey: videoKey(asha), posterKey: posterKey(bala) }))).toBe('invalid_media_key');
    const balaRun = await addActivity(t.db, bala.id);
    expect(code(await asha.call('POST', '/reels', { ...base, videoKey: videoKey(asha), activityId: balaRun.id }))).toBe('invalid_link');
    expect(code(await asha.call('POST', '/reels', { ...base, videoKey: videoKey(asha), nextStep: { type: 'challenge', id: randomUUID() } }))).toBe('invalid_link');
    expect(code(await asha.call('POST', '/reels', { ...base, durationSeconds: 75, videoKey: videoKey(asha) }))).toBe('reel_too_long');
    expect(code(await asha.call('POST', '/reels', { ...base, durationSeconds: 3601, videoKey: videoKey(asha) }))).toBe('validation_failed');
    // A reel is only made through POST /reels.
    expect(code(await asha.call('POST', '/posts', { type: 'reel', body: 'x' }))).toBe('use_reels');
  });

  it('labels the next step and counts viewers who then started it', async () => {
    const [ch] = await t.db
      .insert(challenges)
      .values({
        slug: `tgif-${randomUUID().slice(0, 6)}`,
        title: 'TGIF Marathon',
        description: 'Move on Fridays.',
        kind: 'tgif',
        organiser: 'FitCraft',
        startsAt: new Date(Date.now() - 86_400_000),
        endsAt: new Date(Date.now() + 30 * 86_400_000),
        timeZone: 'Asia/Kolkata',
        rules: { qualifyingSports: ['run'], qualifyingSources: ['recorded'], minMinutes: 20, dailyCap: 1, targetDays: 4 },
        rulesVersion: 'test',
        state: 'published',
      })
      .returning();
    const reel = await postReel(asha, { nextStep: { type: 'challenge', id: ch!.id } });
    expect(reel.nextStep).toEqual({ type: 'challenge', id: ch!.id, slug: ch!.slug, title: 'TGIF Marathon', label: 'Join TGIF Marathon' });
    ok(await bala.call('POST', `/reels/${reel.id}/view`, { watchedSeconds: 24, finished: true }), 204);
    ok(await chen.call('POST', `/reels/${reel.id}/view`, { watchedSeconds: 4 }), 204);
    // Bala joins after watching; Chen doesn't.
    await t.db.insert(challengeEntries).values({ challengeId: ch!.id, userId: bala.id, joinedAt: new Date(Date.now() + 1000) });
    // Your own views are not counted; a repeat view keeps the longest watch and the first finish.
    ok(await asha.call('POST', `/reels/${reel.id}/view`, { watchedSeconds: 24, finished: true }), 204);
    ok(await bala.call('POST', `/reels/${reel.id}/view`, { watchedSeconds: 2, finished: false }), 204);
    const mine = ok(await asha.call<Reel>('GET', `/reels/${reel.id}`));
    expect(mine.insights).toEqual({ views: 2, finishedShare: 0.5, triedNextStep: 1 });
    // Insights and the cheer count are the creator's only.
    const theirs = ok(await bala.call<Reel>('GET', `/reels/${reel.id}`));
    expect(theirs.insights).toBeNull();
    expect(theirs.cheerCount).toBeNull();
  });
});

describe('who sees a reel', () => {
  it('follows the post: followers-only, private accounts and blocks; Explore lists only public reels from public accounts', async () => {
    const dia = await member(t, { name: 'Dia' });
    const eli = await member(t, { name: 'Eli' });
    const fan = await member(t, { name: 'Fan' });
    await follow(fan, dia);
    const forFollowers = await postReel(dia, { visibility: 'followers', topics: ['yoga'], caption: 'Followers only flow' });
    expect(code(await eli.call('GET', `/reels/${forFollowers.id}`))).toBe('not_found');
    ok(await fan.call<Reel>('GET', `/reels/${forFollowers.id}`));
    const yogaForFan = ok(await fan.call<Page<Reel>>('GET', '/reels?topic=yoga&limit=50'));
    expect(yogaForFan.items.map((r) => r.id)).not.toContain(forFollowers.id);

    // A private account's "Everyone" reel: approved followers only, and never on Explore.
    await t.db.update(users).set({ isPrivate: true }).where(eq(users.id, dia.id));
    const privateReel = await postReel(dia, { topics: ['yoga'], caption: 'Private flow' });
    expect(code(await eli.call('GET', `/reels/${privateReel.id}`))).toBe('not_found');
    ok(await fan.call<Reel>('GET', `/reels/${privateReel.id}`));
    expect(ok(await fan.call<Page<Reel>>('GET', '/reels?topic=yoga&limit=50')).items.map((r) => r.id)).not.toContain(privateReel.id);
    await t.db.update(users).set({ isPrivate: false }).where(eq(users.id, dia.id));

    // A block either way hides it everywhere, and nothing can be done to it.
    const open = await postReel(dia, { topics: ['yoga'], caption: 'Open flow' });
    expect(ok(await eli.call<Page<Reel>>('GET', '/reels?topic=yoga&limit=50')).items.map((r) => r.id)).toContain(open.id);
    ok(await eli.call('POST', `/users/${dia.id}/block`), 204);
    expect(code(await eli.call('GET', `/reels/${open.id}`))).toBe('not_found');
    expect(code(await eli.call('POST', `/reels/${open.id}/view`, { watchedSeconds: 3 }))).toBe('not_found');
    expect(code(await eli.call('POST', `/reels/${open.id}/save`))).toBe('not_found');
    expect(ok(await eli.call<Page<Reel>>('GET', '/reels?topic=yoga&limit=50')).items.map((r) => r.id)).not.toContain(open.id);
    expect(code(await dia.call('GET', `/reels/${(await postReel(eli)).id}`))).toBe('not_found');
  });

  it('shows the stats line only to people who may see the activity, measured distance only, and checks only when clean', async () => {
    const gil = await member(t, { name: 'Gil' });
    const fan = await member(t, { name: 'Gil fan' });
    const stranger = await member(t, { name: 'Stranger' });
    await follow(fan, gil);
    const followersRun = await addActivity(t.db, gil.id, { visibility: 'followers' });
    const reel = await postReel(gil, { activityId: followersRun.id });
    expect(ok(await stranger.call<Reel>('GET', `/reels/${reel.id}`)).stats).toBeNull();
    expect(ok(await fan.call<Reel>('GET', `/reels/${reel.id}`)).stats?.activityId).toBe(followersRun.id);

    const typed = await addActivity(t.db, gil.id, { source: 'manual', trustLevel: 'self_reported' });
    const typedReel = await postReel(gil, { activityId: typed.id });
    expect(ok(await stranger.call<Reel>('GET', `/reels/${typedReel.id}`)).stats).toMatchObject({ trust: 'self_reported', distanceM: null, climbM: null, checksPassed: false });

    const watch = await addActivity(t.db, gil.id, { source: 'healthkit', trustLevel: 'device', deviceName: 'Apple Watch', proofFlags: ['speed_implausible'] });
    const watchReel = await postReel(gil, { activityId: watch.id });
    expect(ok(await stranger.call<Reel>('GET', `/reels/${watchReel.id}`)).stats).toMatchObject({ trust: 'device', device: 'Apple Watch', distanceM: 5200, checksPassed: false });

    // Turning stats off, or deleting the activity, removes the line everywhere.
    ok(await gil.call('PATCH', `/reels/${watchReel.id}`, { showStats: false }));
    expect(ok(await stranger.call<Reel>('GET', `/reels/${watchReel.id}`)).stats).toBeNull();
    await t.db.update(activities).set({ deletedAt: new Date() }).where(eq(activities.id, typed.id));
    expect(ok(await stranger.call<Reel>('GET', `/reels/${typedReel.id}`)).stats).toBeNull();
  });
});

describe('cheers, comments, saves and hides', () => {
  it('counts cheers for the creator only and refuses comments when they are off', async () => {
    const reel = await postReel(asha, { caption: 'Cheer me' });
    ok(await bala.call('POST', `/posts/${reel.id}/cheer`));
    expect(ok(await bala.call<Reel>('GET', `/reels/${reel.id}`))).toMatchObject({ cheerCount: null, hasCheered: true });
    expect(ok(await asha.call<Reel>('GET', `/reels/${reel.id}`)).cheerCount).toBe(1);

    ok(await bala.call('POST', `/posts/${reel.id}/comments`, { body: 'Lovely form' }), 201);
    expect(ok(await asha.call<Reel>('GET', `/reels/${reel.id}`)).commentCount).toBe(1);
    const off = ok(await asha.call<Reel>('PATCH', `/reels/${reel.id}`, { allowComments: false, caption: 'Quiet now' }));
    expect(off).toMatchObject({ allowComments: false, caption: 'Quiet now' });
    expect(code(await bala.call('POST', `/posts/${reel.id}/comments`, { body: 'Hello?' }))).toBe('comments_off');
    // Only the author edits or deletes.
    expect(code(await bala.call('PATCH', `/reels/${reel.id}`, { caption: 'Mine now' }))).toBe('not_found');
    expect(code(await bala.call('DELETE', `/reels/${reel.id}`))).toBe('not_found');
  });

  it('counts likes for everyone, as on any post, in the player and in lists', async () => {
    const reel = await postReel(asha, { caption: 'Like me' });
    expect(reel).toMatchObject({ kudosCount: 0, hasKudos: false });
    expect(ok(await bala.call<Reel>('GET', `/reels/${reel.id}`))).toMatchObject({ kudosCount: 0, hasKudos: false });

    expect(ok(await bala.call<{ kudosCount: number; hasKudos: boolean }>('POST', `/posts/${reel.id}/kudos`))).toEqual({ kudosCount: 1, hasKudos: true });
    expect(ok(await bala.call<Reel>('GET', `/reels/${reel.id}`))).toMatchObject({ kudosCount: 1, hasKudos: true });
    // Everyone sees the count (unlike cheers); only Bala's own like is marked.
    expect(ok(await chen.call<Reel>('GET', `/reels/${reel.id}`))).toMatchObject({ kudosCount: 1, hasKudos: false });
    expect(ok(await asha.call<Reel>('GET', `/reels/${reel.id}`))).toMatchObject({ kudosCount: 1, hasKudos: false });
    // Lists carry it too, and the feed post is the same like.
    const listed = (await allPages(bala, '/reels', 50)).find((r) => r.id === reel.id);
    expect(listed).toMatchObject({ kudosCount: 1, hasKudos: true });
    expect(ok(await bala.call<Post>('GET', `/posts/${reel.id}`))).toMatchObject({ kudosCount: 1, hasKudos: true });

    // A second like is a no-op; unliking takes it away.
    ok(await bala.call('POST', `/posts/${reel.id}/kudos`));
    expect(ok(await chen.call<Reel>('GET', `/reels/${reel.id}`)).kudosCount).toBe(1);
    ok(await bala.call('DELETE', `/posts/${reel.id}/kudos`));
    expect(ok(await bala.call<Reel>('GET', `/reels/${reel.id}`))).toMatchObject({ kudosCount: 0, hasKudos: false });
  });

  it('saves to a private Saved list (newest saved first) and hides a reel or a person from Explore', async () => {
    const hal = await member(t, { name: 'Hal' });
    const one = await postReel(asha, { topics: ['cycling'], caption: 'Saved one' });
    const two = await postReel(bala, { topics: ['cycling'], caption: 'Saved two' });
    expect(ok(await hal.call('POST', `/reels/${one.id}/save`))).toEqual({ isSaved: true, collectionIds: [] });
    ok(await hal.call('POST', `/reels/${two.id}/save`));
    ok(await hal.call('POST', `/reels/${two.id}/save`));
    const saved = await allPages(hal, '/reels?topic=saved', 1);
    expect(saved.map((r) => r.id)).toEqual([two.id, one.id]);
    expect(saved.every((r) => r.isSaved)).toBe(true);
    expect(ok(await hal.call('DELETE', `/reels/${one.id}/save`))).toEqual({ isSaved: false, collectionIds: [] });
    expect(ok(await hal.call<Page<Reel>>('GET', '/reels?topic=saved')).items.map((r) => r.id)).toEqual([two.id]);
    expect(ok(await asha.call<Page<Reel>>('GET', '/reels?topic=saved')).items.map((r) => r.id)).not.toContain(two.id);

    ok(await hal.call('POST', `/reels/${one.id}/hide`, { scope: 'reel' }), 204);
    let cycling = ok(await hal.call<Page<Reel>>('GET', '/reels?topic=cycling&limit=50')).items.map((r) => r.id);
    expect(cycling).not.toContain(one.id);
    expect(cycling).toContain(two.id);
    ok(await hal.call('POST', `/reels/${two.id}/hide`, { scope: 'author' }), 204);
    cycling = ok(await hal.call<Page<Reel>>('GET', '/reels?topic=cycling&limit=50')).items.map((r) => r.id);
    expect(cycling).not.toContain(two.id);
    // Hidden from Explore only: a direct link still opens.
    ok(await hal.call('GET', `/reels/${two.id}`));
    expect(code(await asha.call('POST', `/reels/${one.id}/hide`, { scope: 'author' }))).toBe('own_reel');
  });

  it('deletes a reel everywhere', async () => {
    const reel = await postReel(asha, { caption: 'Gone soon' });
    ok(await asha.call('DELETE', `/reels/${reel.id}`));
    expect(code(await asha.call('GET', `/reels/${reel.id}`))).toBe('not_found');
    expect(code(await bala.call('GET', `/posts/${reel.id}`))).toBe('not_found');
  });
});

describe('Explore feeds', () => {
  it('keeps a stable ranked cursor: no repeats or skips while views, finishes and new reels arrive', async () => {
    const makers = [asha, bala, chen];
    const made: Reel[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await postReel(makers[i % 3]!, { topics: ['form_tips'], caption: `Form tip ${i}` });
      made.push(r);
      // Spread their ages over two weeks, so freshness orders them.
      const at = new Date(Date.now() - (i + 1) * 36 * 3_600_000);
      await t.db.update(posts).set({ createdAt: at }).where(eq(posts.id, r.id));
      await t.db.update(reels).set({ createdAt: at }).where(eq(reels.postId, r.id));
    }
    const viewer = await member(t, { name: 'Ivy' });
    const watchers = await Promise.all([1, 2, 3].map((i) => member(t, { name: `Watcher ${i}` })));
    const seen = await allPages(viewer, '/reels?topic=form_tips', 2, async (page) => {
      if (page !== 0) return;
      // After the first page: the third reel (on the next page) gets three full watches. If the rank moved
      // with them, it would jump above the cursor and be skipped…
      for (const w of watchers) ok(await w.call('POST', `/reels/${made[2]!.id}/view`, { watchedSeconds: 24, finished: true }), 204);
      // …and a brand-new reel arrives.
      await postReel(chen, { topics: ['form_tips'], caption: 'Late tip' });
    });
    const ids = seen.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(made.map((r) => r.id).sort());
    // Freshness orders them when nothing else differs.
    expect(ids).toEqual(made.map((r) => r.id));
    // A new first page sees the finishes and the new reel.
    const again = ok(await viewer.call<Page<Reel>>('GET', '/reels?topic=form_tips&limit=50'));
    expect(again.items).toHaveLength(8);
    expect(again.items[0]!.caption).toBe('Late tip');
    expect(code(await viewer.call('GET', '/reels?cursor=bm9wZQ'))).toBe('invalid_cursor');
  });

  it('says why a reel is shown, and picks a featured reel', async () => {
    const jo = await member(t, { name: 'Jo' });
    await addActivity(t.db, jo.id, { sport: 'run' });
    const walker = await member(t, { name: 'Walker' });
    const runReel = await postReel(walker, { topics: ['running'], caption: 'Hill repeats' });
    const walkReel = await postReel(walker, { topics: ['walking'], caption: 'Evening walk' });
    expect(ok(await jo.call<Reel>('GET', `/reels/${runReel.id}`)).whyShown).toBe('Because you run');
    expect(ok(await jo.call<Reel>('GET', `/reels/${walkReel.id}`)).whyShown).toBeNull();
    ok(await jo.call('POST', `/users/${walker.id}/follow`));
    expect(ok(await jo.call<Reel>('GET', `/reels/${walkReel.id}`)).whyShown).toBe('From someone you follow');

    const featured = ok(await jo.call<Reel | null>('GET', '/reels/featured'));
    expect(featured?.id).toBeTruthy();
    expect(featured?.visibility).toBe('everyone');
  });

  it('finds public reels by caption or topic', async () => {
    const reel = await postReel(chen, { caption: 'Kettlebell swing basics', topics: ['strength'] });
    const res = ok(await bala.call<{ reels: Reel[] }>('GET', '/search?q=kettlebell'));
    expect(res.reels.map((r) => r.id)).toContain(reel.id);
    const byTopic = ok(await bala.call<{ reels: Reel[] }>('GET', '/search?q=strength'));
    expect(byTopic.reels.map((r) => r.id)).toContain(reel.id);
  });
});

describe('sharing and moderation', () => {
  it('sends a reel into a chat as a post card that opens the reel player', async () => {
    ok(await bala.call('POST', `/users/${asha.id}/follow`));
    const chat = ok(await asha.call<ConversationDetail>('POST', '/conversations', { kind: 'direct', userId: bala.id }), 201);
    const reel = await postReel(asha, { caption: 'Share me' });
    const sent = ok(await asha.call<ChatMessage>('POST', `/conversations/${chat.id}/messages`, { clientId: randomUUID(), kind: 'share', share: { type: 'post', id: reel.id } }), 201);
    expect(sent.share).toMatchObject({ type: 'post', id: reel.id, title: 'Share me', imageUrl: reel.video.posterUrl, url: `/reels/${reel.id}` });
  });

  it('shows moderators the reel poster and video; hiding removes it; 24-hour stories can be reported and hidden', async () => {
    const mod = await member(t, { admin: true, name: 'Moderator' });
    const reel = await postReel(chen, { caption: 'Reported reel' });
    ok(await bala.call('POST', '/reports', { targetType: 'post', targetId: reel.id, reason: 'dangerous' }), 201);
    const open = ok(await mod.call<{ id: string; target: { type: string; id: string; preview: string; imageUrl?: string | null; videoUrl?: string | null } }[]>('GET', '/admin/reports?state=open'));
    const report = open.find((r) => r.target.id === reel.id)!;
    expect(report.target).toMatchObject({ type: 'post', preview: 'Reel: Reported reel', imageUrl: reel.video.posterUrl, videoUrl: reel.video.url });
    ok(await mod.call('POST', `/admin/reports/${report.id}/action`, { action: 'hide' }), 204);
    expect(code(await bala.call('GET', `/reels/${reel.id}`))).toBe('not_found');

    const story = ok(await chen.call<{ id: string }>('POST', '/stories', { kind: 'text', body: 'Up early', visibility: 'everyone' }), 201);
    ok(await bala.call('POST', '/reports', { targetType: 'story', targetId: story.id, reason: 'spam' }), 201);
    const storyReport = ok(await mod.call<{ id: string; target: { id: string; preview: string } }[]>('GET', '/admin/reports?state=open')).find((r) => r.target.id === story.id)!;
    expect(storyReport.target.preview).toBe('Up early');
    ok(await mod.call('POST', `/admin/reports/${storyReport.id}/action`, { action: 'remove' }), 204);
    const [row] = await t.db.select({ moderation: stories.moderation }).from(stories).where(eq(stories.id, story.id));
    expect(row?.moderation).toBe('removed');
    const row24 = ok(await bala.call<{ stories: { id: string }[] }[]>('GET', '/stories'));
    expect(row24.flatMap((g) => g.stories.map((s) => s.id))).not.toContain(story.id);
  });

  it('notifies the creator of cheers through the post notifications', async () => {
    const reel = await postReel(chen, { caption: 'Notify me' });
    ok(await asha.call('POST', `/posts/${reel.id}/cheer`));
    const rows = await t.db.select().from(notifications).where(eq(notifications.targetId, reel.id));
    expect(rows.map((n) => n.kind)).toEqual(['cheer']);
  });
});
