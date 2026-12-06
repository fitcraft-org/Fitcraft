import type {
  AdminLifeStoryItem,
  AdminStoryUpdateItem,
  LifeStory,
  LifeStoryInsights,
  LifeStoryUpdate,
  Notification,
  Page,
  RemovedFiles,
  ReviewQueueCounts,
  TranslatedLifeStory,
} from '@fitcraft/shared';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { follows, lifeStories, lifeStoryReads, lifeStoryTranslations } from '../../db/schema';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { member, type Member } from '../../test-utils/clubs';
import type { AiProvider, ChatEvent, CompletionRequest } from '../ai/provider';

/**
 * Real stories, round 2, over HTTP on PGlite: the AI part of the automatic
 * check on submit, updates after publishing (review rules, notifications to
 * readers it helped, the moderators' queue), grounded and cached AI
 * translation, the author's insights, the files a deleted story leaves for
 * the app to remove, and the review queue's items and counts.
 */

/** Answers the automatic check with `label`, and translations from `translations` (then `{}`). */
class FakeAi implements AiProvider {
  readonly id = 'fake';
  label = 'ok';
  translations: string[] = [];
  translatePrompts: CompletionRequest[] = [];
  async recognizeFood(): Promise<never> {
    throw new Error('not used');
  }
  async *chat(): AsyncIterable<ChatEvent> {
    yield { type: 'text', text: 'not used' };
  }
  async complete(req: CompletionRequest) {
    const usage = { model: 'fake', inputTokens: 5, outputTokens: 5 };
    if (/check short posts/.test(req.system)) return { text: this.label, usage };
    if (/^Translate a FitCraft member/.test(req.system)) {
      this.translatePrompts.push(req);
      return { text: this.translations.shift() ?? '{}', usage };
    }
    return { text: '{}', usage };
  }
}

let t: TestApp;
const ai = new FakeAi();
let mod: Member;
let bala: Member;
let chen: Member;

beforeAll(async () => {
  t = await createTestApp({ provider: ai });
  mod = await member(t, { admin: true, name: 'Moderator' });
  bala = await member(t, { name: 'Bala' });
  chen = await member(t, { name: 'Chen' });
}, 90_000);
afterAll(async () => t?.close());

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}
const code = (res: { status: number; body: unknown }) => (res.body as { error?: { code: string } } | null)?.error?.code ?? `status ${res.status}`;

const story = (over: Record<string, unknown> = {}) => ({
  title: 'Walking back to 5 km',
  summary: 'In 2024 I could walk 2 km. Now I walk 5 km before work.',
  theme: 'comebacks',
  sections: [
    { promptKey: 'start', body: 'After 12 weeks off my feet, I started with 10 minutes a day.' },
    { promptKey: 'advice', body: 'Start with 10 minutes. Add 5 more each week.' },
  ],
  visibility: 'followers',
  ...over,
});

/** Writes, sends and (for Everyone) approves a story; returns it as published. */
async function publish(m: Member, over: Record<string, unknown> = {}): Promise<LifeStory> {
  const s = ok(await m.call<LifeStory>('POST', '/life-stories', story(over)), 201);
  const sent = ok(await m.call<LifeStory>('POST', `/life-stories/${s.id}/submit`));
  if (sent.state === 'in_review') ok(await mod.call('POST', `/admin/life-stories/${s.id}/decision`, { decision: 'approve' }));
  return ok(await m.call<LifeStory>('GET', `/life-stories/${s.id}`));
}
const follow = (follower: Member, followee: Member) => t.db.insert(follows).values({ followerId: follower.id, followeeId: followee.id, status: 'accepted' }).onConflictDoNothing();
const notificationsOf = async (m: Member) => ok(await m.call<Page<Notification>>('GET', '/notifications?limit=50')).items;
const addUpdate = (m: Member, id: string, body: Record<string, unknown>) => m.call<LifeStoryUpdate>('POST', `/life-stories/${id}/updates`, body);

describe('the automatic check on submit', () => {
  it('adds the AI label to the flags, which sends even a Followers story to review', async () => {
    const dia = await member(t, { name: 'Dia' });
    ai.label = 'eating_disorder';
    const s = ok(await dia.call<LifeStory>('POST', '/life-stories', story()), 201);
    expect(ok(await dia.call<LifeStory>('POST', `/life-stories/${s.id}/submit`)).state).toBe('in_review');
    ai.label = 'ok';
    const [row] = await t.db.select({ flags: lifeStories.flags }).from(lifeStories).where(eq(lifeStories.id, s.id));
    expect(row!.flags).toEqual(['ai:eating_disorder']);
    const item = ok(await mod.call<AdminLifeStoryItem[]>('GET', '/admin/life-stories')).find((x) => x.story.id === s.id)!;
    expect(item.flags).toEqual([{ source: 'ai', label: 'Eating disorder' }]);
    // An open report on the story shows in its flags too.
    ok(await chen.call('POST', '/reports', { targetType: 'life_story', targetId: s.id, reason: 'spam' }), 201);
    const again = ok(await mod.call<AdminLifeStoryItem[]>('GET', '/admin/life-stories')).find((x) => x.story.id === s.id)!;
    expect(again.flags).toEqual([
      { source: 'ai', label: 'Eating disorder' },
      { source: 'reports', label: '1 open report' },
    ]);
    expect(again.story.state).toBe('in_review');
  });
});

describe('updates', () => {
  it('publishes an update to a Followers story at once and tells readers it helped, once a day', async () => {
    const eli = await member(t, { name: 'Eli' });
    await follow(bala, eli);
    await follow(chen, eli);
    const s = await publish(eli);
    expect(s.state).toBe('published');
    ok(await bala.call('POST', `/life-stories/${s.id}/helped`));
    ok(await chen.call('POST', `/life-stories/${s.id}/helped`));

    const short = await addUpdate(eli, s.id, { title: 'Later', body: 'Too short' });
    expect(code(short)).toBe('validation_failed');
    const u = ok(await addUpdate(eli, s.id, { title: '6 months later', body: 'I walked 5 km every week this autumn, and joined a Sunday group.' }), 201);
    expect(u).toMatchObject({ title: '6 months later', state: 'published', reviewNote: null });
    ok(await addUpdate(eli, s.id, { title: 'And one more', body: 'The Sunday group now meets twice a week, and I lead the warm-up.' }), 201);

    for (const reader of [bala, chen]) {
      const n = (await notificationsOf(reader)).filter((x) => x.kind === 'life_story_update');
      expect(n, reader.id).toMatchObject([{ actor: { id: eli.id }, targetType: 'life_story', targetId: s.id }]);
    }
    expect((await notificationsOf(eli)).some((x) => x.kind === 'life_story_update')).toBe(false);
    expect(ok(await bala.call<LifeStory>('GET', `/life-stories/${s.id}`)).updates.map((x) => x.title)).toEqual(['6 months later', 'And one more']);

    // A risky claim goes to review: the author sees it with its state, readers don't.
    const risky = ok(await addUpdate(eli, s.id, { title: '', body: 'I stopped taking my medication and feel great now.' }), 201);
    expect(risky.state).toBe('in_review');
    expect(ok(await eli.call<LifeStory>('GET', `/life-stories/${s.id}`)).updates.map((x) => x.state)).toEqual(['published', 'published', 'in_review']);
    expect(ok(await bala.call<LifeStory>('GET', `/life-stories/${s.id}`)).updates).toHaveLength(2);
    const queued = ok(await mod.call<AdminStoryUpdateItem[]>('GET', '/admin/life-story-updates')).find((x) => x.update.id === risky.id)!;
    expect(queued).toMatchObject({ storyId: s.id, storyTitle: 'Walking back to 5 km', author: { id: eli.id }, flags: [{ source: 'rules', label: 'Stopping medication' }] });

    // Deleting: your own only.
    expect(code(await bala.call('DELETE', `/life-stories/${s.id}/updates/${u.id}`))).toBe('not_found');
    ok(await eli.call('DELETE', `/life-stories/${s.id}/updates/${u.id}`), 204);
    expect(code(await eli.call('DELETE', `/life-stories/${s.id}/updates/${u.id}`))).toBe('not_found');
    expect(ok(await bala.call<LifeStory>('GET', `/life-stories/${s.id}`)).updates.map((x) => x.title)).toEqual(['And one more']);
  });

  it('needs a published story', async () => {
    const fay = await member(t, { name: 'Fay' });
    const s = ok(await fay.call<LifeStory>('POST', '/life-stories', story()), 201);
    expect(code(await addUpdate(fay, s.id, { body: 'A long enough update about my progress.' }))).toBe('not_published');
    expect(code(await addUpdate(bala, s.id, { body: 'A long enough update about my progress.' }))).toBe('not_found');
  });

  it('sends updates to an Everyone story to moderators: needs changes with a note, or approve and tell the readers', async () => {
    const gil = await member(t, { name: 'Gil' });
    const s = await publish(gil, { visibility: 'everyone', title: 'Everyone story' });
    ok(await chen.call('POST', `/life-stories/${s.id}/helped`));
    const before = ok(await mod.call<ReviewQueueCounts>('GET', '/admin/review'));
    const u = ok(await addUpdate(gil, s.id, { title: 'A year on', body: 'A year on, I still walk every morning before work.' }), 201);
    expect(u.state).toBe('in_review');
    expect(ok(await mod.call<ReviewQueueCounts>('GET', '/admin/review')).updates).toBe(before.updates + 1);
    expect(ok(await chen.call<LifeStory>('GET', `/life-stories/${s.id}`)).updates).toEqual([]);
    expect(code(await bala.call('GET', '/admin/life-story-updates'))).toBe('forbidden');

    expect(code(await mod.call('POST', `/admin/life-story-updates/${u.id}/decision`, { decision: 'needs_changes' }))).toBe('note_required');
    const sent = ok(await mod.call<AdminStoryUpdateItem>('POST', `/admin/life-story-updates/${u.id}/decision`, { decision: 'needs_changes', note: 'Please add when this was.' }));
    expect(sent.update).toMatchObject({ state: 'needs_changes', reviewNote: 'Please add when this was.' });
    expect(ok(await gil.call<LifeStory>('GET', `/life-stories/${s.id}`)).updates[0]).toMatchObject({ state: 'needs_changes', reviewNote: 'Please add when this was.' });
    expect(code(await mod.call('POST', `/admin/life-story-updates/${u.id}/decision`, { decision: 'approve' }))).toBe('invalid_transition');
    expect(code(await mod.call('POST', `/admin/life-story-updates/${randomUUID()}/decision`, { decision: 'approve' }))).toBe('not_found');

    const again = ok(await addUpdate(gil, s.id, { title: 'A year on', body: 'In November 2026, a year on, I still walk every morning.' }), 201);
    const approved = ok(await mod.call<AdminStoryUpdateItem>('POST', `/admin/life-story-updates/${again.id}/decision`, { decision: 'approve' }));
    expect(approved.update.state).toBe('published');
    expect(ok(await chen.call<LifeStory>('GET', `/life-stories/${s.id}`)).updates.map((x) => x.id)).toEqual([again.id]);
    expect((await notificationsOf(chen)).filter((n) => n.kind === 'life_story_update' && n.targetId === s.id)).toHaveLength(1);
  });
});

describe('translation', () => {
  const spanish = (s: LifeStory, over: Record<string, unknown> = {}) =>
    JSON.stringify({
      title: 'Volver a caminar 5 km',
      summary: 'En 2024 podía caminar 2 km. Ahora camino 5 km antes del trabajo.',
      sections: [
        { promptKey: 'start', heading: 'Donde empecé', body: 'Tras 12 semanas sin caminar, empecé con 10 minutos al día.' },
        { promptKey: 'advice', heading: 'Lo que te diría', body: 'Empieza con 10 minutos. Añade 5 más cada semana.' },
      ],
      updates: s.updates.map((u) => ({ id: u.id, title: 'Más tarde', body: 'Ahora camino 5 km cada domingo.' })),
      ...over,
    });

  it('translates on request, keeps every number, caches per base language and translates again after an edit', async () => {
    const hal = await member(t, { name: 'Hal' });
    await follow(bala, hal);
    const s = await publish(hal);
    expect(s.canTranslate).toBe(true);
    expect(s.language).toBe('en');

    ai.translatePrompts = [];
    ai.translations = [spanish(s)];
    const es = ok(await bala.call<TranslatedLifeStory>('POST', `/life-stories/${s.id}/translate`, { language: 'es' }));
    expect(es).toMatchObject({ language: 'es', note: 'Translated from English with AI', title: 'Volver a caminar 5 km' });
    expect(es.sections.map((x) => [x.promptKey, x.heading])).toEqual([
      ['start', 'Donde empecé'],
      ['advice', 'Lo que te diría'],
    ]);
    expect(ai.translatePrompts[0]!.system).toMatch(/from English into Spanish/);
    // Cached: a regional tag is the same base language, and no new AI call is made.
    expect(ok(await bala.call<TranslatedLifeStory>('POST', `/life-stories/${s.id}/translate`, { language: 'es-MX' }))).toEqual(es);
    expect(ai.translatePrompts).toHaveLength(1);
    // Someone who can't read the story can't translate it.
    expect(code(await chen.call('POST', `/life-stories/${s.id}/translate`, { language: 'es' }))).toBe('not_found');
    const rows = await t.db.select().from(lifeStoryTranslations).where(eq(lifeStoryTranslations.storyId, s.id));
    expect(rows.map((r) => r.language)).toEqual(['es']);

    expect(code(await bala.call('POST', `/life-stories/${s.id}/translate`, { language: 'en-GB' }))).toBe('same_language');
    expect(code(await bala.call('POST', `/life-stories/${s.id}/translate`, { language: 'zz' }))).toBe('invalid_language');
    expect(code(await bala.call('POST', `/life-stories/${s.id}/translate`, { language: '12!' }))).toBe('invalid_language');

    // An edit changes the words: translated again.
    ok(await hal.call('PATCH', `/life-stories/${s.id}`, { title: 'Walking back to 6 km' }));
    ai.translations = [spanish(s, { title: 'Volver a caminar 6 km' })];
    expect(ok(await bala.call<TranslatedLifeStory>('POST', `/life-stories/${s.id}/translate`, { language: 'es' })).title).toBe('Volver a caminar 6 km');
    expect(ai.translatePrompts).toHaveLength(2);
  });

  it('asks again when a number changes, and fails rather than show changed facts', async () => {
    const ivy = await member(t, { name: 'Ivy' });
    await follow(bala, ivy);
    const s = await publish(ivy);
    ai.translatePrompts = [];
    // First answer turns 12 weeks into 10; the retry fixes it.
    ai.translations = [
      spanish(s, { sections: [{ promptKey: 'start', heading: 'Donde empecé', body: 'Tras 10 semanas, empecé con 10 minutos al día.' }, { promptKey: 'advice', heading: 'Lo que te diría', body: 'Empieza con 10 minutos. Añade 5 más cada semana.' }] }),
      '```json\n' + spanish(s) + '\n```',
    ];
    const es = ok(await bala.call<TranslatedLifeStory>('POST', `/life-stories/${s.id}/translate`, { language: 'es' }));
    expect(es.sections[0]!.body).toBe('Tras 12 semanas sin caminar, empecé con 10 minutos al día.');
    expect(ai.translatePrompts[1]!.system).toMatch(/Correction:.*section:start/);

    // Both answers change a number (and the reply is not even JSON the second time): 503, nothing cached.
    ai.translations = [spanish(s, { title: 'Volver a caminar 50 km' }), 'Lo siento.'];
    const bad = await bala.call('POST', `/life-stories/${s.id}/translate`, { language: 'fr' });
    expect(bad.status).toBe(503);
    expect(code(bad)).toBe('translation_failed');
    expect((await t.db.select().from(lifeStoryTranslations).where(and(eq(lifeStoryTranslations.storyId, s.id), eq(lifeStoryTranslations.language, 'fr'))))).toEqual([]);
    expect(code(await chen.call('POST', `/life-stories/${s.id}/translate`, { language: 'fr' }))).toBe('not_found');
  });

  it('answers 503 and canTranslate false when AI is off', async () => {
    const off = await createTestApp();
    try {
      const m = await member(off);
      const s = ok(await m.call<LifeStory>('POST', '/life-stories', story()), 201);
      expect(s.canTranslate).toBe(false);
      const res = await m.call('POST', `/life-stories/${s.id}/translate`, { language: 'es' });
      expect(res.status).toBe(503);
      expect(code(res)).toBe('ai_unavailable');
    } finally {
      await off.close();
    }
  }, 60_000);
});

describe('insights, files and the review queue', () => {
  it("gives the author reads by day in their time zone and one plain paragraph; nobody else", async () => {
    const jo = await member(t, { name: 'Jo', timeZone: 'Pacific/Auckland' });
    const s = await publish(jo, { visibility: 'everyone' });
    const draft = ok(await jo.call<LifeStoryInsights>('GET', `/life-stories/${s.id}/insights`));
    expect(draft).toMatchObject({ reads: 0, helped: 0, inspired: 0, kindWords: 0, summary: expect.stringMatching(/^No reads yet/) });
    const readers = await Promise.all([1, 2, 3].map((i) => member(t, { name: `Reader ${i}` })));
    for (const r of readers) ok(await r.call('POST', `/life-stories/${s.id}/read`), 204);
    ok(await readers[0]!.call('POST', `/life-stories/${s.id}/helped`));
    ok(await readers[1]!.call('POST', `/life-stories/${s.id}/kind-words`, { body: 'Thank you for this.' }), 201);
    await t.db.update(lifeStoryReads).set({ readAt: new Date(Date.now() - 5 * 86_400_000) }).where(and(eq(lifeStoryReads.storyId, s.id), eq(lifeStoryReads.readerId, readers[2]!.id)));

    const ins = ok(await jo.call<LifeStoryInsights>('GET', `/life-stories/${s.id}/insights`));
    expect(ins).toMatchObject({ reads: 3, helped: 1, inspired: 0, kindWords: 1, summary: '3 people read your story. 1 said it helped. You have 1 kind word.' });
    expect(ins.readsByDay).toHaveLength(14);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date());
    expect(ins.readsByDay.at(-1)).toEqual({ date: today, n: 2 });
    expect(ins.readsByDay.reduce((n, d) => n + d.n, 0)).toBe(3);
    expect(code(await bala.call('GET', `/life-stories/${s.id}/insights`))).toBe('not_found');
  });

  it("returns the author's own photos on delete, never sample URLs", async () => {
    const kai = await member(t, { name: 'Kai' });
    const cover = `users/${kai.id}/life_story/${randomUUID()}.jpg`;
    const photo = `users/${kai.id}/life_story/${randomUUID()}.jpg`;
    const s = ok(
      await kai.call<LifeStory>(
        'POST',
        '/life-stories',
        story({ coverKey: cover, sections: [{ promptKey: 'start', body: 'Where I began.', photos: [{ key: photo, caption: 'The park', alt: 'A park path' }] }] }),
      ),
      201,
    );
    // A sample photo already on a story stays out of the list.
    await t.db
      .update(lifeStories)
      .set({ sections: [...(await t.db.select().from(lifeStories).where(eq(lifeStories.id, s.id)))[0]!.sections, { promptKey: 'now', body: 'Now.', photos: [{ key: 'https://images.example.com/a.jpg', caption: '', alt: '', beforeAfter: false }] }] })
      .where(eq(lifeStories.id, s.id));
    expect(code(await bala.call('DELETE', `/life-stories/${s.id}`))).toBe('not_found');
    expect(ok(await kai.call<RemovedFiles>('DELETE', `/life-stories/${s.id}`))).toEqual({
      removed: true,
      files: [
        { bucket: 'media', key: cover },
        { bucket: 'media', key: photo },
      ],
    });
  });

  it('counts stories in review and shows the open reports on one', async () => {
    const lee = await member(t, { name: 'Lee' });
    const before = ok(await mod.call<ReviewQueueCounts>('GET', '/admin/review'));
    const s = ok(await lee.call<LifeStory>('POST', '/life-stories', story({ visibility: 'everyone' })), 201);
    ok(await lee.call('POST', `/life-stories/${s.id}/submit`));
    const after = ok(await mod.call<ReviewQueueCounts>('GET', '/admin/review'));
    expect(after.stories).toBe(before.stories + 1);
    expect(after).toEqual({ stories: after.stories, updates: after.updates, reels: after.reels, reports: after.reports });
    const queue = ok(await mod.call<AdminLifeStoryItem[]>('GET', '/admin/life-stories'));
    expect(queue).toHaveLength(after.stories);
    expect(code(await bala.call('GET', '/admin/review'))).toBe('forbidden');
  });
});
