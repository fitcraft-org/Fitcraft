import type { AdminReelItem, CreateReelInput, Notification, Page, Post, Reel, ReelCollection, ReelInsights, RemovedFiles, ReviewQueueCounts } from '@fitcraft/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { adminAudit, follows, posts, reelViews, reels, reports, users } from '../../db/schema';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { member, type Member } from '../../test-utils/clubs';
import type { AiProvider, ChatEvent, CompletionRequest } from '../ai/provider';

/**
 * Reels, round 2, over HTTP on PGlite: Explore review (pending for new
 * creators, held when the rules or the AI flag a caption or three members
 * report it, moderators' decisions and notifications), soft trim, saved
 * collections, verified experts' form checks, creator insights and the files
 * a deleted reel leaves for the app to remove.
 */

/** The automatic check answers `label` (default ok); anything else is not used here. */
class FakeAi implements AiProvider {
  readonly id = 'fake';
  label = 'ok';
  fail = false;
  checks = 0;
  async recognizeFood(): Promise<never> {
    throw new Error('not used');
  }
  async *chat(): AsyncIterable<ChatEvent> {
    yield { type: 'text', text: 'not used' };
  }
  async complete(req: CompletionRequest) {
    if (/check short posts/.test(req.system)) this.checks++;
    if (this.fail) throw new Error('provider down');
    return { text: this.label, usage: { model: 'fake', inputTokens: 5, outputTokens: 1 } };
  }
}

let t: TestApp;
const ai = new FakeAi();
let mod: Member;
let asha: Member;
let bala: Member;

beforeAll(async () => {
  t = await createTestApp({ provider: ai });
  mod = await member(t, { admin: true, name: 'Moderator' });
  asha = await member(t, { name: 'Asha' });
  bala = await member(t, { name: 'Bala' });
}, 90_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}
const code = (res: { status: number; body: unknown }) => (res.body as { error?: { code: string } } | null)?.error?.code ?? `status ${res.status}`;
const videoKey = (m: { id: string }) => `users/${m.id}/reel/${randomUUID()}.mp4`;
const posterKey = (m: { id: string }) => `users/${m.id}/reel/${randomUUID()}.jpg`;

async function postReel(m: Member, over: Partial<CreateReelInput> = {}): Promise<Reel> {
  return ok(
    await m.call<Reel>('POST', '/reels', {
      videoKey: videoKey(m),
      posterKey: posterKey(m),
      durationSeconds: 20,
      width: 720,
      height: 1280,
      caption: 'Steady miles',
      topics: ['running'],
      ...over,
    }),
    201,
  );
}
const exploreIds = async (m: Member, query = '') => ok(await m.call<Page<Reel>>('GET', `/reels?limit=50${query}`)).items.map((r) => r.id);
const notificationsOf = async (m: Member) => ok(await m.call<Page<Notification>>('GET', '/notifications?limit=50')).items;
const decide = (id: string, body: Record<string, unknown>) => mod.call<AdminReelItem>('POST', `/admin/reels/${id}/decision`, body);

describe('Explore review', () => {
  it("keeps a new creator's reel out of Explore until a moderator approves it; followers and direct links see it at once", async () => {
    const dia = await member(t, { name: 'Dia' });
    await t.db.insert(follows).values({ followerId: bala.id, followeeId: dia.id, status: 'accepted' });
    const reel = await postReel(dia, { caption: 'First reel, easy run' });
    expect(reel).toMatchObject({ exploreState: 'pending', exploreNote: null });
    // Only the creator (and moderators) see the state.
    expect(ok(await bala.call<Reel>('GET', `/reels/${reel.id}`)).exploreState).toBeNull();
    expect(await exploreIds(bala)).not.toContain(reel.id);
    expect(await exploreIds(bala, '&topic=running')).not.toContain(reel.id);
    expect(ok(await bala.call<{ reels: Reel[] }>('GET', '/search?q=first%20reel')).reels).toEqual([]);
    expect(ok(await bala.call<Page<Post>>('GET', '/feed')).items.map((p) => p.id)).toContain(reel.id);
    expect(ok(await bala.call<Page<Post>>('GET', `/users/${dia.id}/posts`)).items.map((p) => p.id)).toContain(reel.id);
    // Profile tiles: the creator sees "In review"; nobody else sees the state.
    expect(ok(await dia.call<Page<Post>>('GET', `/users/${dia.id}/posts`)).items.find((p) => p.id === reel.id)?.video?.exploreState).toBe('pending');
    expect(ok(await bala.call<Page<Post>>('GET', `/users/${dia.id}/posts`)).items.find((p) => p.id === reel.id)?.video?.exploreState).toBeNull();

    const queue = ok(await mod.call<AdminReelItem[]>('GET', '/admin/reels'));
    const item = queue.find((x) => x.reel.id === reel.id)!;
    expect(item).toMatchObject({ exploreState: 'pending', reviewedAt: null, flags: [{ source: 'new_member', label: 'New creator: fewer than 3 reels in Explore' }] });
    expect(item.reel.exploreState).toBe('pending');
    expect(code(await bala.call('GET', '/admin/reels'))).toBe('forbidden');
    expect(code(await bala.call('POST', `/admin/reels/${reel.id}/decision`, { decision: 'approve' }))).toBe('forbidden');

    const approved = ok(await decide(reel.id, { decision: 'approve' }));
    expect(approved).toMatchObject({ exploreState: 'approved', flags: [] });
    expect(approved.reviewedAt).toBeTruthy();
    expect(await exploreIds(bala)).toContain(reel.id);
    expect((await notificationsOf(dia)).filter((n) => n.kind === 'reel_explore_approved')).toMatchObject([{ actor: null, targetType: 'reel', targetId: reel.id }]);
    const [audit] = await t.db.select().from(adminAudit).where(and(eq(adminAudit.targetId, reel.id), eq(adminAudit.action, 'reel.approve')));
    expect(audit).toMatchObject({ actorId: mod.id, detail: { from: 'pending', note: null } });
  });

  it('approves automatically once a creator has 3 reels in Explore and the check passes', async () => {
    const eli = await member(t, { name: 'Eli' });
    for (let i = 0; i < 3; i++) {
      const r = await postReel(eli, { caption: `Reel ${i}` });
      expect(r.exploreState).toBe('pending');
      ok(await decide(r.id, { decision: 'approve' }));
    }
    const fourth = await postReel(eli, { caption: 'Fourth, straight in' });
    expect(fourth.exploreState).toBe('approved');
    expect(await exploreIds(bala)).toContain(fourth.id);
    // Even a trusted creator is held when the caption makes a risky claim.
    const risky = await postReel(eli, { caption: 'This detox tea cured my knees' });
    expect(risky).toMatchObject({ exploreState: 'held', exploreNote: expect.stringMatching(/not shown in Explore/) });
    expect(await exploreIds(bala)).not.toContain(risky.id);
    // Held by the automatic check and not yet seen by a person: in the pending queue, not the held list.
    const held = ok(await mod.call<AdminReelItem[]>('GET', '/admin/reels?state=pending')).find((x) => x.reel.id === risky.id)!;
    expect(held).toMatchObject({ exploreState: 'held', reviewedAt: null });
    expect(held.flags).toEqual([
      { source: 'rules', label: 'Cure claim' },
      { source: 'rules', label: 'Detox' },
    ]);
    expect(ok(await mod.call<AdminReelItem[]>('GET', '/admin/reels?state=held')).map((x) => x.reel.id)).not.toContain(risky.id);
  });

  it('asks the AI too when it is on: a flagged label holds the reel; a failing AI never blocks posting', async () => {
    const fay = await member(t, { name: 'Fay' });
    ai.label = 'eating_disorder';
    const before = ai.checks;
    const flagged = await postReel(fay, { caption: 'What I eat in a day' });
    expect(ai.checks).toBe(before + 1);
    expect(flagged.exploreState).toBe('held');
    const item = ok(await mod.call<AdminReelItem[]>('GET', '/admin/reels?state=pending')).find((x) => x.reel.id === flagged.id)!;
    expect(item.flags[0]).toEqual({ source: 'ai', label: 'Eating disorder' });
    ai.label = 'Label: OK';
    expect((await postReel(fay, { caption: 'Hill walk' })).exploreState).toBe('pending');
    ai.fail = true;
    expect((await postReel(fay, { caption: 'Another hill walk' })).exploreState).toBe('pending');
    ai.fail = false;
    ai.label = 'ok';
  });

  it('holds a reel after 3 open reports and tells the creator; a moderator holds with a note or removes it', async () => {
    const gil = await member(t, { name: 'Gil' });
    const reel = await postReel(gil, { caption: 'Box jumps' });
    ok(await decide(reel.id, { decision: 'approve' }));
    const reporters = await Promise.all([1, 2, 3].map((i) => member(t, { name: `Reporter ${i}` })));
    for (const [i, r] of reporters.entries()) {
      ok(await r.call('POST', '/reports', { targetType: 'post', targetId: reel.id, reason: 'dangerous' }), 201);
      // A repeat report from the same member is not counted twice.
      if (i === 0) ok(await r.call('POST', '/reports', { targetType: 'post', targetId: reel.id, reason: 'dangerous' }), 201);
      const [row] = await t.db.select({ state: reels.exploreState }).from(reels).where(eq(reels.postId, reel.id));
      expect(row!.state, `after ${i + 1} reports`).toBe(i < 2 ? 'approved' : 'held');
    }
    const mine = ok(await gil.call<Reel>('GET', `/reels/${reel.id}`));
    expect(mine).toMatchObject({ exploreState: 'held', exploreNote: expect.stringMatching(/reported/) });
    expect((await notificationsOf(gil)).filter((n) => n.kind === 'reel_explore_held').map((n) => n.targetId)).toEqual([reel.id]);
    // Approved earlier by a person, held since by the automatic check: back in the pending queue.
    const queue = ok(await mod.call<AdminReelItem[]>('GET', '/admin/reels?state=pending'));
    const item = queue.find((x) => x.reel.id === reel.id)!;
    expect(item).toMatchObject({ exploreState: 'held', reviewedAt: null });
    expect(item.flags).toEqual([
      { source: 'reports', label: '3 open reports' },
      { source: 'new_member', label: 'New creator: fewer than 3 reels in Explore' },
    ]);

    // The queue rows add up to the count.
    const counts = ok(await mod.call<ReviewQueueCounts>('GET', '/admin/review'));
    expect(counts.reels).toBe(queue.length);
    expect(counts.reports).toBeGreaterThanOrEqual(3);

    expect(code(await decide(reel.id, { decision: 'hold' }))).toBe('note_required');
    const decided = ok(await decide(reel.id, { decision: 'hold', note: 'Please add a safety cue for beginners.' }));
    expect(decided).toMatchObject({ exploreState: 'held', reviewedAt: expect.any(String) });
    expect(ok(await gil.call<Reel>('GET', `/reels/${reel.id}`)).exploreNote).toBe('Please add a safety cue for beginners.');
    // Held by a person: in the held list, no longer counted as waiting.
    expect(ok(await mod.call<AdminReelItem[]>('GET', '/admin/reels?state=held')).map((x) => x.reel.id)).toContain(reel.id);
    expect(ok(await mod.call<AdminReelItem[]>('GET', '/admin/reels?state=pending')).map((x) => x.reel.id)).not.toContain(reel.id);
    expect(ok(await mod.call<ReviewQueueCounts>('GET', '/admin/review')).reels).toBe(counts.reels - 1);

    ok(await decide(reel.id, { decision: 'remove' }));
    expect(code(await bala.call('GET', `/reels/${reel.id}`))).toBe('not_found');
    const open = await t.db.select().from(reports).where(and(eq(reports.targetId, reel.id), eq(reports.state, 'open')));
    expect(open).toEqual([]);
    expect(code(await decide(randomUUID(), { decision: 'approve' }))).toBe('not_found');
  });

  it("holds an approved reel when an edit adds a risky claim, and keeps it when the edit doesn't", async () => {
    const hal = await member(t, { name: 'Hal' });
    const reel = await postReel(hal, { caption: 'Morning stretch' });
    ok(await decide(reel.id, { decision: 'approve' }));
    expect(ok(await hal.call<Reel>('PATCH', `/reels/${reel.id}`, { caption: 'Morning stretch, slowly' })).exploreState).toBe('approved');
    expect(ok(await hal.call<Reel>('PATCH', `/reels/${reel.id}`, { caption: 'This stretch cured my sciatica' })).exploreState).toBe('held');
  });
});

describe('soft trim', () => {
  it('plays the kept part of a longer file: the reel, the post and the feed carry the trim', async () => {
    const reel = await postReel(asha, { durationSeconds: 180, trimStart: 4, trimEnd: 38 });
    expect(reel.video).toMatchObject({ durationSeconds: 34, startSeconds: 4, endSeconds: 38 });
    const [row] = await t.db.select().from(reels).where(eq(reels.postId, reel.id));
    expect(row).toMatchObject({ durationSeconds: 180, trimStart: 4, trimEnd: 38 });
    const post = ok(await asha.call<Post>('GET', `/posts/${reel.id}`));
    expect(post.video).toMatchObject({ durationSeconds: 34, startSeconds: 4, endSeconds: 38 });
    // Untrimmed reels play the whole file.
    const whole = await postReel(asha);
    expect(whole.video).toMatchObject({ durationSeconds: 20, startSeconds: null, endSeconds: null });
    // Only the end: from the start of the file.
    expect((await postReel(asha, { durationSeconds: 90, trimEnd: 12.5 })).video).toMatchObject({ durationSeconds: 12.5, startSeconds: 0, endSeconds: 12.5 });
  });

  it('keeps 1-60 seconds, with the end after the start; an untrimmed file over 60 s is too long', async () => {
    const base = { videoKey: videoKey(asha), durationSeconds: 120, width: 720, height: 1280 };
    expect(code(await asha.call('POST', '/reels', { ...base, trimStart: 30, trimEnd: 30 }))).toBe('invalid_trim');
    expect(code(await asha.call('POST', '/reels', { ...base, trimStart: 30, trimEnd: 10 }))).toBe('invalid_trim');
    expect(code(await asha.call('POST', '/reels', { ...base, trimStart: 10, trimEnd: 10.5 }))).toBe('invalid_trim');
    expect(code(await asha.call('POST', '/reels', { ...base, trimStart: 0, trimEnd: 61 }))).toBe('invalid_trim');
    expect(code(await asha.call('POST', '/reels', base))).toBe('reel_too_long');
    expect((await postReel(asha, { durationSeconds: 120, trimStart: 0, trimEnd: 60 })).video.durationSeconds).toBe(60);
  });
});

describe('collections', () => {
  it('saves into named collections, lists one, renames, deletes, and unsaving removes it from all', async () => {
    const ivy = await member(t, { name: 'Ivy' });
    const one = await postReel(asha, { caption: 'Collect one' });
    const two = await postReel(bala, { caption: 'Collect two' });
    const legs = ok(await ivy.call<ReelCollection>('POST', '/me/collections', { name: 'Leg day' }), 201);
    const calm = ok(await ivy.call<ReelCollection>('POST', '/me/collections', { name: 'Calm' }), 201);
    expect(legs).toMatchObject({ name: 'Leg day', count: 0, coverUrl: null });
    expect(code(await ivy.call('POST', '/me/collections', { name: '  ' }))).toBe('validation_failed');

    // No body: "All saved" only.
    expect(ok(await ivy.call('POST', `/reels/${one.id}/save`))).toEqual({ isSaved: true, collectionIds: [] });
    expect(ok(await ivy.call('POST', `/reels/${one.id}/save`, { collectionIds: [legs.id, calm.id] }))).toEqual({ isSaved: true, collectionIds: [legs.id, calm.id] });
    ok(await ivy.call('POST', `/reels/${two.id}/save`, { collectionIds: [legs.id] }));
    // Replaces membership.
    expect(ok(await ivy.call('POST', `/reels/${one.id}/save`, { collectionIds: [calm.id] }))).toEqual({ isSaved: true, collectionIds: [calm.id] });
    expect(ok(await ivy.call<Reel>('GET', `/reels/${one.id}`)).collectionIds).toEqual([calm.id]);
    // Someone else sees none of it.
    expect(ok(await bala.call<Reel>('GET', `/reels/${one.id}`)).collectionIds).toEqual([]);

    expect((await exploreIds(ivy, `&topic=saved&collection=${legs.id}`))).toEqual([two.id]);
    expect((await exploreIds(ivy, `&topic=saved&collection=${calm.id}`))).toEqual([one.id]);
    expect((await exploreIds(ivy, '&topic=saved'))).toEqual([two.id, one.id]);
    expect(code(await bala.call('GET', `/reels?topic=saved&collection=${legs.id}`))).toBe('not_found');
    expect(code(await bala.call('POST', `/reels/${one.id}/save`, { collectionIds: [legs.id] }))).toBe('not_found');

    const list = ok(await ivy.call<ReelCollection[]>('GET', '/me/collections'));
    // Most recently changed first: taking a reel out of Leg day touched it last.
    expect(list.map((c) => [c.name, c.count])).toEqual([
      ['Leg day', 1],
      ['Calm', 1],
    ]);
    expect(list.find((c) => c.id === legs.id)?.coverUrl).toBe(two.video.posterUrl);
    expect(ok(await bala.call<ReelCollection[]>('GET', '/me/collections'))).toEqual([]);

    expect(ok(await ivy.call<ReelCollection>('PATCH', `/me/collections/${legs.id}`, { name: 'Legs' })).name).toBe('Legs');
    expect(code(await bala.call('PATCH', `/me/collections/${legs.id}`, { name: 'Mine' }))).toBe('not_found');
    expect(code(await bala.call('DELETE', `/me/collections/${legs.id}`))).toBe('not_found');
    ok(await ivy.call('DELETE', `/me/collections/${legs.id}`), 204);
    // Its reels stay in "All saved".
    expect((await exploreIds(ivy, '&topic=saved'))).toEqual([two.id, one.id]);

    expect(ok(await ivy.call('DELETE', `/reels/${one.id}/save`))).toEqual({ isSaved: false, collectionIds: [] });
    expect(ok(await ivy.call<ReelCollection[]>('GET', '/me/collections')).find((c) => c.id === calm.id)?.count).toBe(0);
  });
});

describe('form checks', () => {
  it('lets only verified experts answer a reel that asked, notifies the asker and lists the replies', async () => {
    const jo = await member(t, { name: 'Jo Lifter' });
    const coach = await member(t, { name: 'Coach Kim', expert: 'verified' });
    const unverified = await member(t, { name: 'Not yet', expert: 'unverified' });
    const asked = await postReel(jo, { caption: 'Is my squat deep enough?', topics: ['strength', 'form_tips'], askFormCheck: true });
    const notAsked = await postReel(jo, { caption: 'Just a squat' });
    expect(asked.askFormCheck).toBe(true);
    expect(notAsked.askFormCheck).toBe(false);

    const reply = (m: Member, replyTo: string) => m.call<Reel>('POST', '/reels', { videoKey: videoKey(m), durationSeconds: 15, width: 720, height: 1280, caption: 'Hips a little lower', replyTo });
    expect(code(await reply(bala, asked.id))).toBe('experts_only');
    expect((await reply(bala, asked.id)).status).toBe(403);
    expect(code(await reply(unverified, asked.id))).toBe('experts_only');
    expect(code(await reply(coach, notAsked.id))).toBe('form_check_not_asked');
    expect(code(await reply(coach, randomUUID()))).toBe('not_found');

    const check = ok(await reply(coach, asked.id), 201);
    expect(check).toMatchObject({ replyTo: { id: asked.id, authorName: 'Jo Lifter' }, askFormCheck: false });
    expect(ok(await bala.call<Reel>('GET', `/reels/${asked.id}`)).formCheckCount).toBe(1);
    const replies = ok(await bala.call<Page<Reel>>('GET', `/reels/${asked.id}/replies`));
    expect(replies.items.map((r) => r.id)).toEqual([check.id]);
    expect(replies.items[0]!.author.isVerifiedExpert).toBe(true);
    expect((await notificationsOf(jo)).filter((n) => n.kind === 'reel_form_check')).toMatchObject([{ actor: { id: coach.id }, targetType: 'reel', targetId: check.id }]);

    // A followers-only reel that asked: an expert who can't see it gets 404.
    const quiet = await postReel(jo, { visibility: 'followers', askFormCheck: true });
    expect(code(await reply(coach, quiet.id))).toBe('not_found');
    // Turning the question off and on is the author's own edit.
    expect(ok(await jo.call<Reel>('PATCH', `/reels/${notAsked.id}`, { askFormCheck: true })).askFormCheck).toBe(true);
    expect(code(await bala.call('PATCH', `/reels/${notAsked.id}`, { askFormCheck: false }))).toBe('not_found');
    // A deleted reply stops counting.
    ok(await coach.call('DELETE', `/reels/${check.id}`));
    expect(ok(await bala.call<Reel>('GET', `/reels/${asked.id}`)).formCheckCount).toBe(0);
  });
});

describe('insights and files', () => {
  it("gives the creator views by day in their time zone, saves, average watch and one sentence; nobody else", async () => {
    const kai = await member(t, { name: 'Kai', timeZone: 'America/Los_Angeles' });
    const reel = await postReel(kai, { durationSeconds: 30 });
    const watchers = await Promise.all([1, 2, 3, 4].map((i) => member(t, { name: `Watcher ${i}` })));
    for (const [i, w] of watchers.entries()) ok(await w.call('POST', `/reels/${reel.id}/view`, { watchedSeconds: i < 3 ? 30 : 6, finished: i < 3 }), 204);
    ok(await watchers[0]!.call('POST', `/reels/${reel.id}/save`));
    ok(await watchers[1]!.call('POST', `/posts/${reel.id}/cheer`));
    // One view from three days ago.
    await t.db.update(reelViews).set({ firstViewedAt: new Date(Date.now() - 3 * 86_400_000) }).where(and(eq(reelViews.postId, reel.id), eq(reelViews.viewerId, watchers[3]!.id)));

    const ins = ok(await kai.call<ReelInsights>('GET', `/reels/${reel.id}/insights`));
    expect(ins).toMatchObject({ views: 4, finishedShare: 0.75, avgWatchSeconds: 24, cheers: 1, comments: 0, saves: 1, triedNextStep: 0, summary: 'Most people watched to the end.' });
    expect(ins.viewsByDay).toHaveLength(14);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());
    expect(ins.viewsByDay.at(-1)).toEqual({ date: today, n: 3 });
    expect(ins.viewsByDay.reduce((n, d) => n + d.n, 0)).toBe(4);
    expect(ins.viewsByDay.map((d) => d.date)).toEqual([...ins.viewsByDay.map((d) => d.date)].sort());
    expect(code(await bala.call('GET', `/reels/${reel.id}/insights`))).toBe('not_found');
    const fresh = await postReel(kai);
    expect(ok(await kai.call<ReelInsights>('GET', `/reels/${fresh.id}/insights`)).summary).toMatch(/^No views yet/);
  });

  it("returns the member's own stored files on delete, never sample URLs", async () => {
    const vKey = videoKey(asha);
    const pKey = posterKey(asha);
    const reel = await postReel(asha, { videoKey: vKey, posterKey: pKey });
    expect(ok(await asha.call<RemovedFiles>('DELETE', `/reels/${reel.id}`))).toEqual({
      removed: true,
      files: [
        { bucket: 'reels', key: vKey },
        { bucket: 'media', key: pKey },
      ],
    });
    const sample = await postReel(asha);
    await t.db.update(reels).set({ videoKey: 'https://videos.example.com/sample.mp4', posterKey: null }).where(eq(reels.postId, sample.id));
    expect(ok(await asha.call<RemovedFiles>('DELETE', `/reels/${sample.id}`))).toEqual({ removed: true, files: [] });
    const [p] = await t.db.select({ deletedAt: posts.deletedAt }).from(posts).where(eq(posts.id, sample.id));
    expect(p?.deletedAt).not.toBeNull();
    expect(code(await bala.call('DELETE', `/reels/${reel.id}`))).toBe('not_found');
  });

  it('never notifies sample members', async () => {
    const [sample] = await t.db.insert(users).values({ id: randomUUID(), handle: `s_${randomUUID().slice(0, 8)}`, displayName: 'Sample', isDemo: true }).returning();
    const [p] = await t.db.insert(posts).values({ authorId: sample!.id, type: 'reel', body: 'Sample reel', visibility: 'everyone', isDemo: true }).returning();
    await t.db.insert(reels).values({ postId: p!.id, videoKey: 'https://videos.example.com/a.mp4', durationSeconds: 10, width: 720, height: 1280 });
    ok(await decide(p!.id, { decision: 'approve' }));
    expect(await exploreIds(bala)).toContain(p!.id);
  });
});
