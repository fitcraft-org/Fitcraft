import type {
  AdminLifeStoryItem,
  ChatMessage,
  ConversationDetail,
  ExploreSearchResult,
  LifeStoriesHome,
  LifeStory,
  LifeStoryCandidates,
  LifeStoryCard,
  LifeStoryKindWord,
  Notification,
  Page,
  ShapedLifeStory,
} from '@fitcraft/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Database } from '../../db/client';
import { activities, clubMembers, courseProgress, courses, follows, lifeStories, notifications, users } from '../../db/schema';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { addMembership, insertClub, member, type Member } from '../../test-utils/clubs';
import type { AiProvider, ChatEvent, CompletionRequest } from '../ai/provider';

/**
 * Real stories over HTTP on PGlite: drafts and the state rules (review for
 * Everyone and for flagged health claims), moderation decisions and their
 * notifications, milestones recounted with trust tags and the author's
 * privacy, "helped", reads, kind words (author only), inspired readers,
 * Explore lists and search, sharing, reports, and grounded AI writing help.
 */

class FakeAi implements AiProvider {
  readonly id = 'fake';
  replies: string[] = [];
  prompts: CompletionRequest[] = [];
  async recognizeFood(): Promise<never> {
    throw new Error('not used');
  }
  async *chat(): AsyncIterable<ChatEvent> {
    yield { type: 'text', text: 'not used' };
  }
  async complete(req: CompletionRequest) {
    this.prompts.push(req);
    return { text: this.replies.shift() ?? '{}', usage: { model: 'fake', inputTokens: 10, outputTokens: 10 } };
  }
}

let t: TestApp;
const ai = new FakeAi();
let mod: Member;
let asha: Member;
let bala: Member;
let chen: Member;

beforeAll(async () => {
  t = await createTestApp({ provider: ai });
  mod = await member(t, { admin: true, name: 'Moderator' });
  asha = await member(t, { name: 'Asha Rao' });
  bala = await member(t, { name: 'Bala' });
  chen = await member(t, { name: 'Chen' });
}, 90_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}
const code = (res: { status: number; body: unknown }) => (res.body as { error?: { code: string } } | null)?.error?.code ?? `status ${res.status}`;

const draft = (over: Record<string, unknown> = {}) => ({
  title: 'From the sofa to my first 5K',
  summary: 'Two years ago I could not run for a bus.',
  theme: 'first_steps',
  sections: [
    { promptKey: 'start', body: 'I sat at a desk all day and felt tired all the time.' },
    { promptKey: 'advice', body: 'Start smaller than you think you should. Walk first, then run a little.' },
  ],
  visibility: 'everyone',
  ...over,
});

async function write(m: Member, over: Record<string, unknown> = {}): Promise<LifeStory> {
  return ok(await m.call<LifeStory>('POST', '/life-stories', draft(over)), 201);
}

async function addActivity(db: Database, ownerId: string, over: Partial<typeof activities.$inferInsert> = {}) {
  const localDate = over.localDate ?? '2026-10-01';
  const [row] = await db
    .insert(activities)
    .values({
      ownerId,
      idempotencyKey: randomUUID(),
      sport: 'run',
      source: 'recorded',
      title: 'Run',
      startedAt: new Date(`${localDate}T01:00:00Z`),
      timeZone: 'Asia/Kolkata',
      localDate,
      elapsedSeconds: 1900,
      movingSeconds: 1800,
      distanceM: 3000,
      trustLevel: 'gps',
      visibility: 'everyone',
      ...over,
    })
    .returning();
  return row!;
}

const approve = async (id: string) => ok(await mod.call<LifeStory>('POST', `/admin/life-stories/${id}/decision`, { decision: 'approve' }));

async function notificationsOf(m: Member) {
  return ok(await m.call<Page<Notification>>('GET', '/notifications?limit=50')).items;
}

describe('writing and sending a story', () => {
  it('saves a draft, then changes only the fields a save sends; one story per member', async () => {
    const s = await write(asha);
    expect(s).toMatchObject({ state: 'draft', visibility: 'everyone', isMine: true, aiEdited: false, featured: false, publishedAt: null, readMinutes: 1 });
    expect(s.sections.map((x) => [x.promptKey, x.heading])).toEqual([
      ['start', 'Where I started'],
      ['advice', "What I'd tell you"],
    ]);
    expect(s.quote).toBe('Start smaller than you think you should.');
    expect(s.mine).toMatchObject({ reads: 0, helpedCount: 0, inspiredCount: 0, kindWords: 0, reviewNote: null });
    expect(code(await asha.call('POST', '/life-stories', draft()))).toBe('life_story_exists');

    const saved = ok(await asha.call<LifeStory>('PATCH', `/life-stories/${s.id}`, { title: 'Sofa to 5K' }));
    expect(saved.title).toBe('Sofa to 5K');
    expect(saved.sections).toHaveLength(2);
    expect(saved.summary).toBe('Two years ago I could not run for a bus.');
    expect(ok(await asha.call<LifeStory>('GET', '/life-stories/mine')).id).toBe(s.id);
    expect(ok(await bala.call('GET', '/life-stories/mine'))).toBeNull();

    // Photos and covers must be the member's own life_story uploads.
    expect(code(await asha.call('PATCH', `/life-stories/${s.id}`, { coverKey: `users/${bala.id}/life_story/x.jpg` }))).toBe('invalid_media_key');
    expect(code(await asha.call('PATCH', `/life-stories/${s.id}`, { coverKey: `users/${asha.id}/story/x.jpg` }))).toBe('invalid_media_key');
    const withCover = ok(await asha.call<LifeStory>('PATCH', `/life-stories/${s.id}`, { coverKey: `users/${asha.id}/life_story/cover.jpg` }));
    expect(withCover.coverUrl).toBe(`https://cdn.fitcraft-test.invalid/users/${asha.id}/life_story/cover.jpg`);
    // An edit may send back the keys (or public URLs) the story already holds, sample https URLs included.
    ok(await asha.call('PATCH', `/life-stories/${s.id}`, { coverKey: withCover.coverUrl }));
    const sample = 'https://images.example.test/sample-cover.jpg';
    await t.db.update(lifeStories).set({ coverKey: sample, sections: [{ promptKey: 'start', body: 'Held photo.', photos: [{ key: sample, caption: '', alt: '', beforeAfter: false }] }] }).where(eq(lifeStories.id, s.id));
    const kept = ok(await asha.call<LifeStory>('PATCH', `/life-stories/${s.id}`, { coverKey: sample, sections: [{ promptKey: 'start', body: 'Held photo.', photos: [{ key: sample }] }, draft().sections[1]] }));
    expect(kept.coverUrl).toBe(sample);
    expect(kept.sections[0]!.photos[0]!.url).toBe(sample);
    expect(code(await asha.call('PATCH', `/life-stories/${s.id}`, { coverKey: 'https://images.example.test/new.jpg' }))).toBe('invalid_media_key');
    // Nobody else can see or change a draft.
    expect(code(await bala.call('GET', `/life-stories/${s.id}`))).toBe('not_found');
    expect(code(await bala.call('PATCH', `/life-stories/${s.id}`, { title: 'Mine' }))).toBe('not_found');
  });

  it('needs a title and two answers; Everyone goes to review, and the moderator approves it into Explore', async () => {
    const dia = await member(t, { name: 'Dia' });
    const s = await write(dia, { sections: [{ promptKey: 'start', body: 'Only one answer.' }] });
    const incomplete = await dia.call('POST', `/life-stories/${s.id}/submit`);
    expect(code(incomplete)).toBe('story_incomplete');
    ok(await dia.call('PATCH', `/life-stories/${s.id}`, { sections: draft().sections }));
    const sent = ok(await dia.call<LifeStory>('POST', `/life-stories/${s.id}/submit`));
    expect(sent.state).toBe('in_review');
    expect(sent.mine?.submittedAt).toBeTruthy();
    expect(code(await bala.call('GET', `/life-stories/${s.id}`))).toBe('not_found');
    expect(ok(await bala.call<Page<LifeStoryCard>>('GET', '/life-stories?limit=50')).items.map((x) => x.id)).not.toContain(s.id);

    const queue = ok(await mod.call<AdminLifeStoryItem[]>('GET', '/admin/life-stories'));
    const item = queue.find((x) => x.story.id === s.id);
    expect(item).toMatchObject({ story: { state: 'in_review' }, flags: [] });
    expect(item?.submittedAt).toBe(sent.mine?.submittedAt);
    expect(code(await bala.call('GET', '/admin/life-stories'))).toBe('forbidden');
    expect(code(await mod.call('GET', '/admin/life-stories?state=draft'))).toBe('validation_failed');

    const approved = await approve(s.id);
    expect(approved.state).toBe('published');
    expect(ok(await bala.call<LifeStory>('GET', `/life-stories/${s.id}`))).toMatchObject({ state: 'published', isMine: false, mine: null });
    expect(ok(await bala.call<Page<LifeStoryCard>>('GET', '/life-stories?limit=50')).items.map((x) => x.id)).toContain(s.id);
    expect(ok(await bala.call<Page<LifeStoryCard>>('GET', '/life-stories?theme=first_steps&limit=50')).items.map((x) => x.id)).toContain(s.id);
    expect(ok(await bala.call<Page<LifeStoryCard>>('GET', '/life-stories?theme=over_50&limit=50')).items.map((x) => x.id)).not.toContain(s.id);
    const n = (await notificationsOf(dia)).find((x) => x.kind === 'life_story_published')!;
    expect(n).toMatchObject({ actor: null, targetType: 'life_story', targetId: s.id });
    // Approving twice is not a transition.
    expect(code(await mod.call('POST', `/admin/life-stories/${s.id}/decision`, { decision: 'approve' }))).toBe('invalid_transition');

    // Editing a published story for Everyone sends it back to review.
    const edited = ok(await dia.call<LifeStory>('PATCH', `/life-stories/${s.id}`, { summary: 'A new summary.' }));
    expect(edited.state).toBe('in_review');
    expect(code(await bala.call('GET', `/life-stories/${s.id}`))).toBe('not_found');
    await approve(s.id);
    // Unpublishing (Only me) keeps it published for the author but takes it out of Explore.
    const hidden = ok(await dia.call<LifeStory>('PATCH', `/life-stories/${s.id}`, { visibility: 'only_me' }));
    expect(hidden).toMatchObject({ state: 'published', visibility: 'only_me' });
    expect(code(await bala.call('GET', `/life-stories/${s.id}`))).toBe('not_found');
  });

  it('publishes Followers stories straight away unless the text makes a risky health claim', async () => {
    const eli = await member(t, { name: 'Eli' });
    const fan = await member(t, { name: 'Eli fan' });
    await t.db.insert(follows).values({ followerId: fan.id, followeeId: eli.id, status: 'accepted' });
    const s = await write(eli, { visibility: 'followers' });
    expect(ok(await eli.call<LifeStory>('POST', `/life-stories/${s.id}/submit`)).state).toBe('published');
    ok(await fan.call('GET', `/life-stories/${s.id}`));
    expect(code(await bala.call('GET', `/life-stories/${s.id}`))).toBe('not_found');
    expect(ok(await fan.call<Page<LifeStoryCard>>('GET', '/life-stories?limit=50')).items.map((x) => x.id)).not.toContain(s.id);
    expect(ok(await fan.call<LifeStoryCard | null>('GET', `/users/${eli.id}/life-story`))?.id).toBe(s.id);
    expect(ok(await bala.call('GET', `/users/${eli.id}/life-story`))).toBeNull();

    const flaggedAuthor = await member(t, { name: 'Flagged' });
    const risky = await write(flaggedAuthor, {
      visibility: 'followers',
      sections: [
        { promptKey: 'start', body: 'I was on tablets for years.' },
        { promptKey: 'change', body: 'I stopped taking my medication and lost 10 kg in 2 weeks on a detox.' },
      ],
    });
    expect(ok(await flaggedAuthor.call<LifeStory>('POST', `/life-stories/${risky.id}/submit`)).state).toBe('in_review');
    const queued = ok(await mod.call<AdminLifeStoryItem[]>('GET', '/admin/life-stories')).find((x) => x.story.id === risky.id)!;
    expect(queued.flags).toEqual([
      { source: 'rules', label: 'Stopping medication' },
      { source: 'rules', label: 'Detox' },
      { source: 'rules', label: 'Very fast weight loss' },
    ]);

    // Editing a published Followers story with a risky claim sends it to review too.
    const edited = ok(await eli.call<LifeStory>('PATCH', `/life-stories/${s.id}`, { summary: 'Yoga cured my back.' }));
    expect(edited.state).toBe('in_review');
  });

  it('sends a story back with a note, features and unfeatures, and removes', async () => {
    const gil = await member(t, { name: 'Gil' });
    const s = await write(gil);
    ok(await gil.call('POST', `/life-stories/${s.id}/submit`));
    expect(code(await mod.call('POST', `/admin/life-stories/${s.id}/decision`, { decision: 'needs_changes' }))).toBe('note_required');
    expect(code(await mod.call('POST', `/admin/life-stories/${s.id}/decision`, { decision: 'feature' }))).toBe('not_published');
    ok(await mod.call('POST', `/admin/life-stories/${s.id}/decision`, { decision: 'needs_changes', note: 'Please remove the surname of your friend.' }));
    const mine = ok(await gil.call<LifeStory>('GET', '/life-stories/mine'));
    expect(mine).toMatchObject({ state: 'needs_changes', mine: { reviewNote: 'Please remove the surname of your friend.' } });
    expect((await notificationsOf(gil)).map((n) => n.kind)).toContain('life_story_needs_changes');
    expect(ok(await gil.call<LifeStory>('POST', `/life-stories/${s.id}/submit`)).state).toBe('in_review');
    await approve(s.id);

    ok(await mod.call('POST', `/admin/life-stories/${s.id}/decision`, { decision: 'feature' }));
    const home = ok(await bala.call<LifeStoriesHome>('GET', '/life-stories/home'));
    expect(home.featured).toMatchObject({ id: s.id, featured: true });
    expect(home.forYou.items.map((x) => x.id)).not.toContain(s.id);
    const featured = (await notificationsOf(gil)).find((n) => n.kind === 'life_story_featured')!;
    expect(featured).toMatchObject({ actor: null, targetType: 'life_story', targetId: s.id });
    ok(await mod.call('POST', `/admin/life-stories/${s.id}/decision`, { decision: 'unfeature' }));
    expect(ok(await bala.call<LifeStoriesHome>('GET', '/life-stories/home')).featured?.id).not.toBe(s.id);

    ok(await mod.call('POST', `/admin/life-stories/${s.id}/decision`, { decision: 'remove', note: 'Breaks the guidelines.' }));
    expect(code(await bala.call('GET', `/life-stories/${s.id}`))).toBe('not_found');
    expect(ok(await gil.call<LifeStory>('GET', '/life-stories/mine')).state).toBe('removed');
    expect(code(await gil.call('PATCH', `/life-stories/${s.id}`, { title: 'Back again' }))).toBe('story_removed');
    expect(code(await gil.call('POST', `/life-stories/${s.id}/submit`))).toBe('story_removed');
  });
});

describe('milestones and what helped', () => {
  it('recounts milestones over trusted activities and tags them checked, recorded or self-reported', async () => {
    const hal = await member(t, { name: 'Hal' });
    // A typed-in 5K first, then a GPS 5K: the milestone is the checked one.
    await addActivity(t.db, hal.id, { localDate: '2026-09-01', distanceM: 5100, source: 'manual', trustLevel: 'self_reported' });
    await addActivity(t.db, hal.id, { localDate: '2026-09-10', distanceM: 5050, bestEfforts: [{ distanceM: 5000, seconds: 1661 }] });
    // A flagged GPS 10K is only "recorded"; a typed-in half marathon only "self-reported".
    await addActivity(t.db, hal.id, { localDate: '2026-09-20', distanceM: 10_200, proofFlags: ['speed_implausible'] });
    await addActivity(t.db, hal.id, { localDate: '2026-09-25', distanceM: 21_200, source: 'manual', trustLevel: 'self_reported' });
    for (let d = 1; d <= 8; d++) await addActivity(t.db, hal.id, { localDate: `2026-10-${String(d).padStart(2, '0')}`, sport: 'walk', distanceM: 2000 });
    const c = ok(await hal.call<LifeStoryCandidates>('GET', '/life-stories/milestones'));
    const by = new Map(c.milestones.map((m) => [m.key, m]));
    expect(by.get('member_since')).toMatchObject({ title: 'Joined FitCraft', trust: 'recorded' });
    expect(by.get('first_activity')).toMatchObject({ date: '2026-09-01', trust: 'self_reported', detail: 'Run' });
    expect(by.get('first_5k')).toMatchObject({ date: '2026-09-10', trust: 'checked' });
    expect(by.get('first_10k')).toMatchObject({ date: '2026-09-20', trust: 'recorded' });
    expect(by.get('half_marathon')).toMatchObject({ date: '2026-09-25', trust: 'self_reported' });
    expect(by.get('record_run_5k')).toMatchObject({ detail: '27:41', trust: 'checked' });
    // 9 checked days of 12 is under 80%; with the flagged run, 10 recorded days is enough.
    expect(by.get('active_days')).toMatchObject({ title: '10 active days', trust: 'recorded' });
    expect(by.get('streak_best')).toMatchObject({ title: 'Best streak: 8 days', trust: 'checked' });
    expect(c.activeDays).toBe(12);
    expect(c.since).toBe('2026-09-01');
    // No weight or body numbers, ever.
    expect(JSON.stringify(c)).not.toMatch(/weight|kg|bmi/i);

    // Saving keeps only real candidates and snapshots them; readers see them through the author's privacy.
    const s = await write(hal, { milestoneKeys: ['first_5k', 'record_run_5k', 'active_days', 'made_up'], visibility: 'everyone' });
    expect(s.milestones.map((m) => m.key)).toEqual(['first_5k', 'record_run_5k', 'active_days']);
    expect(s.highlight).toEqual({ label: '10 active days', trust: 'recorded' });
    ok(await hal.call('POST', `/life-stories/${s.id}/submit`));
    await approve(s.id);
    await t.db.update(users).set({ profilePrivacy: { orbit: 'everyone', insights: 'everyone', records: 'only_me' } }).where(eq(users.id, hal.id));
    const read = ok(await bala.call<LifeStory>('GET', `/life-stories/${s.id}`));
    expect(read.milestones.map((m) => m.key)).toEqual(['active_days']);
    await t.db.update(users).set({ profilePrivacy: { orbit: 'everyone', insights: 'only_me', records: 'only_me' } }).where(eq(users.id, hal.id));
    const hidden = ok(await bala.call<LifeStory>('GET', `/life-stories/${s.id}`));
    expect(hidden.milestones).toEqual([]);
    expect(hidden.highlight).toBeNull();
    expect(ok(await hal.call<LifeStory>('GET', `/life-stories/${s.id}`)).milestones).toHaveLength(3);
  });

  it('offers clubs and courses as "what helped", and counts readers who started one after reading', async () => {
    const ivy = await member(t, { name: 'Ivy' });
    const club = await insertClub(t.db, { kind: 'community', name: 'Morning Walkers' });
    await addMembership(t.db, club.id, ivy.id);
    const [course] = await t.db
      .insert(courses)
      .values({ slug: `yoga-${randomUUID().slice(0, 6)}`, craft: 'yoga', title: 'Yoga Basics', outcome: 'Breathe', summary: 'Basics', level: 'beginner', state: 'published' })
      .returning();
    await t.db.insert(courseProgress).values({ userId: ivy.id, courseId: course!.id, finishedAt: new Date() });
    const c = ok(await ivy.call<LifeStoryCandidates>('GET', '/life-stories/milestones'));
    expect(c.helped).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: `club:${club.id}`, type: 'club', slug: club.slug, title: 'Morning Walkers', finished: false }),
        expect.objectContaining({ key: `course:${course!.id}`, type: 'course', slug: course!.slug, title: 'Yoga Basics', subtitle: 'YogaCraft', finished: true }),
      ]),
    );
    expect(c.milestones.map((m) => m.key)).toContain(`course_finished:${course!.id}`);

    const s = await write(ivy, { helpedKeys: [`club:${club.id}`, 'club:not-real'], visibility: 'everyone' });
    expect(s.helped).toEqual([{ type: 'club', id: club.id, slug: club.slug, title: 'Morning Walkers', subtitle: 'Move together', finished: false }]);
    // An item already on the story stays when it is sent back after it stopped being a candidate.
    await t.db.delete(clubMembers).where(and(eq(clubMembers.clubId, club.id), eq(clubMembers.userId, ivy.id)));
    const resaved = ok(await ivy.call<LifeStory>('PATCH', `/life-stories/${s.id}`, { helpedKeys: [`club:${club.id}`, `course:${course!.id}`] }));
    expect(resaved.helped.map((h) => h.type)).toEqual(['club', 'course']);
    ok(await ivy.call('POST', `/life-stories/${s.id}/submit`));
    await approve(s.id);

    const reader = await member(t, { name: 'Reader' });
    const other = await member(t, { name: 'Other reader' });
    ok(await reader.call('POST', `/life-stories/${s.id}/read`), 204);
    ok(await reader.call('POST', `/life-stories/${s.id}/read`), 204);
    ok(await other.call('POST', `/life-stories/${s.id}/read`), 204);
    ok(await ivy.call('POST', `/life-stories/${s.id}/read`), 204);
    // The reader joins the club afterwards; the other reader was already a member before reading.
    await t.db.insert(clubMembers).values({ clubId: club.id, userId: reader.id, timeZone: 'Asia/Kolkata', joinedAt: new Date(Date.now() + 60_000) });
    await t.db.insert(clubMembers).values({ clubId: club.id, userId: other.id, timeZone: 'Asia/Kolkata', joinedAt: new Date(Date.now() - 86_400_000) });
    const mine = ok(await ivy.call<LifeStory>('GET', '/life-stories/mine'));
    expect(mine.mine).toMatchObject({ reads: 2, inspiredCount: 1 });
  });
});

describe('readers: helped, kind words, blocks and private accounts', () => {
  let s: LifeStory;
  let jo: Member;
  beforeAll(async () => {
    jo = await member(t, { name: 'Jo Author' });
    s = await write(jo);
    ok(await jo.call('POST', `/life-stories/${s.id}/submit`));
    await approve(s.id);
    s = ok(await jo.call<LifeStory>('GET', `/life-stories/${s.id}`));
  });
  const author = async () => {
    const [row] = await t.db.select({ authorId: lifeStories.authorId }).from(lifeStories).where(eq(lifeStories.id, s.id));
    return row!.authorId;
  };

  it('"This helped me" has no public count, and tells the author at most once a day', async () => {
    expect(ok(await bala.call('POST', `/life-stories/${s.id}/helped`))).toEqual({ hasHelped: true });
    expect(ok(await bala.call('DELETE', `/life-stories/${s.id}/helped`))).toEqual({ hasHelped: false });
    ok(await bala.call('POST', `/life-stories/${s.id}/helped`));
    ok(await chen.call('POST', `/life-stories/${s.id}/helped`));
    const seen = ok(await bala.call<LifeStory>('GET', `/life-stories/${s.id}`));
    expect(seen).toMatchObject({ hasHelped: true, mine: null });
    expect(JSON.stringify(seen)).not.toMatch(/helpedCount/);
    const authorId = await author();
    const rows = await t.db.select().from(notifications).where(and(eq(notifications.userId, authorId), eq(notifications.kind, 'life_story_helped')));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorId: bala.id, targetType: 'life_story', targetId: s.id });
    const [count] = await t.db.select({ n: lifeStories.helpedCount }).from(lifeStories).where(eq(lifeStories.id, s.id));
    expect(count?.n).toBe(2);
  });

  it('kind words reach only the author', async () => {
    const word = ok(await chen.call<LifeStoryKindWord>('POST', `/life-stories/${s.id}/kind-words`, { body: 'This made my day.' }), 201);
    expect(word).toMatchObject({ body: 'This made my day.', from: { id: chen.id } });
    expect(code(await chen.call('GET', `/life-stories/${s.id}/kind-words`))).toBe('not_found');
    expect(code(await chen.call('POST', `/life-stories/${s.id}/kind-words`, { body: '' }))).toBe('validation_failed');
    const [row] = await t.db.select().from(notifications).where(and(eq(notifications.kind, 'life_story_kind_word'), eq(notifications.targetId, s.id)));
    expect(row).toMatchObject({ actorId: chen.id, targetType: 'life_story' });
  });

  it('a block either way hides the story and its actions; a private author is never on Explore', async () => {
    const kai = await member(t, { name: 'Kai' });
    const authorId = await author();
    ok(await kai.call('GET', `/life-stories/${s.id}`));
    ok(await kai.call('POST', `/users/${authorId}/block`), 204);
    expect(code(await kai.call('GET', `/life-stories/${s.id}`))).toBe('not_found');
    expect(code(await kai.call('POST', `/life-stories/${s.id}/helped`))).toBe('not_found');
    expect(code(await kai.call('POST', `/life-stories/${s.id}/kind-words`, { body: 'Hi' }))).toBe('not_found');
    expect(ok(await kai.call<Page<LifeStoryCard>>('GET', '/life-stories?limit=50')).items.map((x) => x.id)).not.toContain(s.id);
    expect(code(await kai.call('GET', `/users/${authorId}/life-story`))).toBe('not_found');

    await t.db.update(users).set({ isPrivate: true }).where(eq(users.id, authorId));
    expect(ok(await bala.call<Page<LifeStoryCard>>('GET', '/life-stories?limit=50')).items.map((x) => x.id)).not.toContain(s.id);
    expect(code(await bala.call('GET', `/life-stories/${s.id}`))).toBe('not_found');
    await t.db.update(users).set({ isPrivate: false }).where(eq(users.id, authorId));
  });

  it('the author sees kind words and counts; marking or writing to your own story is refused', async () => {
    const words = ok(await jo.call<LifeStoryKindWord[]>('GET', `/life-stories/${s.id}/kind-words`));
    expect(words.map((w) => w.body)).toEqual(['This made my day.']);
    const mine = ok(await jo.call<LifeStory>('GET', `/life-stories/${s.id}`));
    expect(mine.mine).toMatchObject({ helpedCount: 2, kindWords: 1 });
    expect(code(await jo.call('POST', `/life-stories/${s.id}/helped`))).toBe('own_story');
    expect(code(await jo.call('POST', `/life-stories/${s.id}/kind-words`, { body: 'Me again' }))).toBe('own_story');
  });
});

describe('Explore home, search, sharing and reports', () => {
  it('home has your status: none and not yet eligible, then your draft', async () => {
    const lee = await member(t, { name: 'Lee' });
    for (let d = 1; d <= 3; d++) await addActivity(t.db, lee.id, { localDate: `2026-03-0${d}` });
    let home = ok(await lee.call<LifeStoriesHome>('GET', '/life-stories/home'));
    expect(home.mine).toEqual({ storyId: null, state: 'none', activeDays: 3, since: '2026-03-01', eligible: false, reads: 0, helpedCount: 0, updatedAt: null });
    expect(typeof home.forYou.reason).toBe('string');
    const s = await write(lee);
    home = ok(await lee.call<LifeStoriesHome>('GET', '/life-stories/home'));
    expect(home.mine).toMatchObject({ storyId: s.id, state: 'draft' });
    expect(home.forYou.items.map((x) => x.id)).not.toContain(s.id);
    expect(ok(await lee.call('DELETE', `/life-stories/${s.id}`))).toEqual({ removed: true, files: [] });
    expect(ok(await lee.call('GET', '/life-stories/mine'))).toBeNull();
  });

  it('searches people (with your follow status), stories and reels; short queries answer nothing', async () => {
    const mia = await member(t, { name: 'Mia Searchable' });
    const s = await write(mia, { title: 'Marigold mornings changed me' });
    ok(await mia.call('POST', `/life-stories/${s.id}/submit`));
    await approve(s.id);
    ok(await bala.call('POST', `/users/${mia.id}/follow`));
    const res = ok(await bala.call<ExploreSearchResult>('GET', '/search?q=marigold'));
    expect(res.stories.map((x) => x.id)).toEqual([s.id]);
    const people = ok(await bala.call<ExploreSearchResult>('GET', '/search?q=Mia%20Search'));
    expect(people.people.find((p) => p.id === mia.id)?.followStatus).toBe('following');
    const self = ok(await mia.call<ExploreSearchResult>('GET', '/search?q=Mia%20Search'));
    expect(self.people.find((p) => p.id === mia.id)?.followStatus).toBeNull();
    const short = await bala.call<ExploreSearchResult>('GET', '/search?q=m');
    expect(ok(short)).toEqual({ people: [], stories: [], reels: [] });
    expect(short.headers['cache-control']).toBe('no-store');
    // Wildcards are matched literally.
    expect(ok(await bala.call<ExploreSearchResult>('GET', '/search?q=%25%25')).stories).toEqual([]);
  });

  it('shares a published story into a chat as a card that opens the reader', async () => {
    const nia = await member(t, { name: 'Nia' });
    const s = await write(nia, { title: 'Walking back to myself' });
    ok(await nia.call('POST', `/users/${bala.id}/follow`));
    ok(await bala.call('POST', `/users/${nia.id}/follow`));
    const chat = ok(await nia.call<ConversationDetail>('POST', '/conversations', { kind: 'direct', userId: bala.id }), 201);
    const send = () => nia.call<ChatMessage>('POST', `/conversations/${chat.id}/messages`, { clientId: randomUUID(), kind: 'share', share: { type: 'life_story', id: s.id } });
    expect(code(await send())).toBe('not_found');
    ok(await nia.call('POST', `/life-stories/${s.id}/submit`));
    await approve(s.id);
    const card = ok(await send(), 201).share!;
    expect(card).toEqual({
      type: 'life_story',
      id: s.id,
      title: 'Walking back to myself',
      subtitle: 'Real story · Nia · 1 min read',
      metric: null,
      tone: null,
      imageUrl: null,
      polyline: null,
      url: `/real-stories/${s.id}`,
    });
  });

  it('lets moderators preview and act on reported stories and kind words', async () => {
    const oli = await member(t, { name: 'Oli' });
    const s = await write(oli, { title: 'Reported story' });
    ok(await oli.call('POST', `/life-stories/${s.id}/submit`));
    await approve(s.id);
    const word = ok(await bala.call<LifeStoryKindWord>('POST', `/life-stories/${s.id}/kind-words`, { body: 'Rude words here' }), 201);
    ok(await oli.call('POST', '/reports', { targetType: 'kind_word', targetId: word.id, reason: 'harassment' }), 201);
    ok(await chen.call('POST', '/reports', { targetType: 'life_story', targetId: s.id, reason: 'eating_disorder' }), 201);
    const open = ok(await mod.call<{ id: string; reason: string; target: { type: string; id: string; preview: string; authorId: string | null } }[]>('GET', '/admin/reports?state=open'));
    const wordReport = open.find((r) => r.target.id === word.id)!;
    expect(wordReport.target).toMatchObject({ type: 'kind_word', preview: 'Rude words here', authorId: bala.id });
    const storyReport = open.find((r) => r.target.id === s.id)!;
    expect(storyReport).toMatchObject({ reason: 'eating_disorder', target: { type: 'life_story', preview: 'Reported story — Two years ago I could not run for a bus.', authorId: oli.id } });

    ok(await mod.call('POST', `/admin/reports/${wordReport.id}/action`, { action: 'remove' }), 204);
    expect(ok(await oli.call<LifeStoryKindWord[]>('GET', `/life-stories/${s.id}/kind-words`))).toEqual([]);
    expect(ok(await oli.call<LifeStory>('GET', '/life-stories/mine')).mine?.kindWords).toBe(0);
    ok(await mod.call('POST', `/admin/reports/${storyReport.id}/action`, { action: 'hide' }), 204);
    expect(code(await bala.call('GET', `/life-stories/${s.id}`))).toBe('not_found');
    expect(ok(await oli.call<LifeStory>('GET', '/life-stories/mine')).state).toBe('removed');
  });
});

describe('help me shape this', () => {
  const input = {
    title: 'my story',
    sections: [
      { promptKey: 'start', body: 'i was tired all the time and walked 2 km on my first day' },
      { promptKey: 'now', body: 'now i walk every morning with my dog' },
    ],
  };

  it('suggests a title, summary and sections, and keeps the member’s words where a suggestion adds facts', async () => {
    // Earlier tests' submits asked the automatic check; only this test's prompts count here.
    ai.prompts = [];
    ai.replies = [
      JSON.stringify({
        title: 'From tired to every morning',
        summary: 'I was tired all the time. Now I walk every morning.',
        sections: [
          { promptKey: 'start', body: 'I was tired all the time. On my first day I walked 5 km with Priya.' },
          { promptKey: 'now', body: 'Now I walk every morning with my dog.' },
        ],
      }),
      // The retry still adds a number to the first section.
      '```json\n' +
        JSON.stringify({
          title: 'From tired to every morning',
          summary: 'I was tired all the time.',
          sections: [
            { promptKey: 'start', body: 'I was tired all the time. On day 1 I walked 2 km.' },
            { promptKey: 'now', body: 'Now I walk every morning with my dog.' },
          ],
        }) +
        '\n```',
    ];
    const shaped = ok(await asha.call<ShapedLifeStory>('POST', '/life-stories/shape', input));
    expect(shaped).toEqual({
      title: 'From tired to every morning',
      summary: 'I was tired all the time. Now I walk every morning.',
      sections: [
        { promptKey: 'start', body: 'i was tired all the time and walked 2 km on my first day' },
        { promptKey: 'now', body: 'Now I walk every morning with my dog.' },
      ],
    });
    expect(ai.prompts).toHaveLength(2);
    expect(ai.prompts[1]!.system).toMatch(/Correction:.*5.*Priya/);
    expect(ai.prompts[0]!.system).toMatch(/Never add facts/);
  });

  it('answers 503 when the reply is unusable or AI is off', async () => {
    ai.replies = ['Sorry, I cannot help with that.'];
    expect(code(await bala.call('POST', '/life-stories/shape', input))).toBe('ai_unavailable');
    const off = await createTestApp();
    try {
      const m = await member(off);
      const res = await m.call('POST', '/life-stories/shape', input);
      expect(res.status).toBe(503);
      expect(code(res)).toBe('ai_unavailable');
    } finally {
      await off.close();
    }
  }, 60_000);
});
