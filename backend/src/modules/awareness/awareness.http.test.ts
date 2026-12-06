import { Logger } from '@nestjs/common';
import {
  AWARENESS_SECTIONS,
  type AwarenessCard,
  type AwarenessCatalogue,
  type AwarenessHome,
  type AwarenessItem,
  type AwarenessSearch,
  type AwarenessTopic,
} from '@fitcraft/shared';
import { eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { awItems, awTopics, clubs } from '../../db/schema';
import { seedDemoAwareness } from '../../db/seed/demo-awareness';
import { AWARENESS_MEDIA, type AwarenessMedia } from '../../db/seed/demo-awareness-media';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { addFortyDayProgram, member, sampleMember, type Member } from '../../test-utils/clubs';
import { AwarenessService } from './awareness.service';

/**
 * Awareness over HTTP on the whole app with an in-memory PGlite database:
 * the page, sections, search, topics, items, and privacy (a search writes
 * nothing and never reaches the logs). The sample content is seeded with a
 * test media file, so research comes from known test entries (one null, one
 * without an https link, one incomplete) whatever the real media file holds.
 */

const nullsOf = <T>(o: Record<string, unknown>, v: T) => Object.fromEntries(Object.keys(o).map((k) => [k, v])) as Record<string, T>;

/** Test data only: these are not publications. */
const MEDIA: AwarenessMedia = {
  clip: {
    ...nullsOf(AWARENESS_MEDIA.clip, { video: null, poster: null }),
    'med-hair-assessed': { video: 'https://media.example.org/hair.mp4', poster: 'https://media.example.org/hair.jpg' },
    'med-sleep': { video: 'http://media.example.org/insecure.mp4', poster: 'not a url' },
  },
  speaker: { ...nullsOf(AWARENESS_MEDIA.speaker, null), 'speaker-dermatologist': 'https://media.example.org/derm.jpg' },
  source: {
    ...nullsOf(AWARENESS_MEDIA.source, null),
    'hair-aad': { title: 'Hair loss guide (test entry)', publisher: 'Test Dermatology Society', year: 2024, url: 'https://example.org/test-hair-loss', kind: 'page' },
    'hair-nutrition-review': null,
    'hair-nhs': { title: 'Test page', publisher: 'Test Health Service', year: 2023, url: 'https://example.org/test-page', kind: 'page' },
    'sleep-aasm': { title: 'Test paper without https', publisher: 'Test Journal', year: 2015, url: 'http://example.org/insecure', kind: 'paper' },
    'gut-fermented-cell': { title: 'Test study (test entry)', publisher: 'Test Journal', year: 2021, url: 'https://example.org/test-study', kind: 'paper' },
    'back-nice': { title: 'Test guideline (test entry)', publisher: 'Test Institute', year: 2020, url: 'https://example.org/test-guideline', kind: 'guideline' },
    'back-lancet': { title: '', publisher: 'Test Journal', year: 2018, url: 'https://example.org/untitled', kind: 'paper' },
  },
};

const HAIR_FLAGS = [
  'Hair falls out suddenly, in clumps or in patches',
  'Your scalp itches, burns, hurts or looks red or scaly',
  'You also feel very tired, notice weight change or feel cold often',
  "It started after a new medicine and isn't settling",
  'It is worrying you or affecting how you feel',
];
const SLEEP_FLAGS = [
  'You snore loudly and someone notices you stop breathing or gasp in your sleep',
  'You are so sleepy in the day you could nod off at work or while driving',
  "You've had trouble sleeping most nights for three months or more",
  'Low mood or anxiety is affecting your daily life',
];
const GUT_FLAGS = [
  'Blood in your poo, or black, tar-like poo',
  "Weight loss you can't explain",
  'A change in your bowel habits lasting more than three weeks',
  'Severe or lasting tummy pain, or vomiting',
  'Difficulty swallowing',
];
const BACK_FLAGS = [
  'Numbness around your genitals or bottom, or trouble controlling your bladder or bowels: get emergency care now',
  'Weakness or numbness in both legs',
  'Back pain with a fever, unexplained weight loss, or after a fall or injury',
  'Pain that is severe, getting worse, or keeps you awake at night',
];
const CURATED = ['hair-fall', 'sleep', 'gut-health', 'back-pain'];

let t: TestApp;
let m: Member;

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}

// A POST: the concern travels in the body, never in a URL that access logs keep.
const search = (q: string) => m.call<AwarenessSearch>('POST', '/awareness/search', { q });
const topic = async (slug: string) => ok(await m.call<AwarenessTopic>('GET', `/awareness/topics/${slug}`));
const titles = (cards: AwarenessCard[]) => cards.map((c) => c.title);

beforeAll(async () => {
  t = await createTestApp();
  const programId = await addFortyDayProgram(t.db);
  const sara = await sampleMember(t.db, 'Sara Thomas', { expert: 'fitness_coach' });
  await t.db.insert(clubs).values({
    slug: '40-day-transformation',
    name: '40-Day Transformation',
    description: 'A sample 40-day club for the tests.',
    goal: 'Forty days to a routine that lasts',
    kind: 'transformation',
    accessTier: 'paid',
    programId,
    organiserId: sara,
    state: 'published',
    isDemo: true,
  });
  await t.db.transaction((tx) => seedDemoAwareness(tx, Date.now(), MEDIA));
  m = await member(t);
}, 60_000);
afterAll(async () => t?.close());

describe('the Awareness page', () => {
  it('needs sign-in', async () => {
    const res = await t.app.inject({ method: 'GET', url: '/v1/awareness/home' });
    expect(res.statusCode).toBe(401);
    expect((await t.app.inject({ method: 'POST', url: '/v1/awareness/search', payload: { q: 'hair' } })).statusCode).toBe(401);
  });

  it('home: recent conferences and podcasts (a conference first), the five sections with two items and a total, popular topics', async () => {
    const home = ok(await m.call<AwarenessHome>('GET', '/awareness/home'));
    expect(titles(home.recent)).toEqual([
      "India's health priorities",
      'Hair fall questions for a dermatologist',
      "What's new in sleep science",
      'Fermentation, from curd to kanji',
      'Inside the consultation',
    ]);
    expect(home.recent.map((c) => c.kind)).toEqual(['conference', 'podcast', 'conference', 'podcast', 'podcast']);
    const sixWeeksAgo = new Date(Date.now() - 43 * 86_400_000).toISOString().slice(0, 10);
    for (const c of home.recent) {
      expect(c.date, c.title).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(c.date! >= sixWeeksAgo, c.title).toBe(true);
    }
    expect(home.recent[0]).toMatchObject({
      format: 'conference_session',
      organiser: 'FitCraft Health Summit 2026',
      durationSeconds: 52 * 60,
      speaker: { name: 'Dr. Arvind Rao', role: 'Physician, internal medicine', sample: true },
      sample: true,
    });

    expect(home.sections.map((s) => [s.section, s.total, s.items.length])).toEqual([
      ['medicine', 5, 2],
      ['ayurveda', 3, 2],
      ['yoga', 4, 2],
      ['food_science', 3, 2],
      ['dietitians', 5, 2],
    ]);
    expect(home.sections.map((s) => s.section)).toEqual([...AWARENESS_SECTIONS]);
    expect(titles(home.sections[0]!.items)).toEqual(['How is hair fall assessed?', 'What happens at a skin check?']);
    expect(home.sections[0]!.items[0]).toMatchObject({ format: 'specialist_video', durationSeconds: 12 * 60 + 48, subject: 'Dermatology' });
    // Hydration and Posture are popular but have no content yet, so they are not offered.
    expect(home.popular.map((p) => p.slug)).toEqual(CURATED);
  });

  it('features the newest conference even when a podcast is newer', async () => {
    const [hair] = await t.db.select().from(awItems).where(eq(awItems.title, 'Hair fall questions for a dermatologist'));
    await t.db.update(awItems).set({ publishedAt: new Date() }).where(eq(awItems.id, hair!.id));
    try {
      const home = ok(await m.call<AwarenessHome>('GET', '/awareness/home'));
      expect(titles(home.recent).slice(0, 2)).toEqual(["India's health priorities", 'Hair fall questions for a dermatologist']);
    } finally {
      await t.db.update(awItems).set({ publishedAt: hair!.publishedAt }).where(eq(awItems.id, hair!.id));
    }
  });
});

describe('sections', () => {
  it('lists every item of a section with its topic chips; the topic filter narrows it', async () => {
    const medicine = ok(await m.call<AwarenessCatalogue>('GET', '/awareness/sections/medicine'));
    expect(titles(medicine.items)).toEqual(['How is hair fall assessed?', 'What happens at a skin check?', 'Understanding sleep', "Bloating: what's normal?", 'Back pain: moving through it']);
    expect(medicine.topics.map((x) => x.slug)).toEqual(CURATED);
    expect(medicine.section).toBe('medicine');

    const sleep = ok(await m.call<AwarenessCatalogue>('GET', '/awareness/sections/medicine?topic=sleep'));
    expect(titles(sleep.items)).toEqual(['Understanding sleep']);
    expect(sleep.topics).toEqual(medicine.topics);
    const recipes = ok(await m.call<AwarenessCatalogue>('GET', '/awareness/sections/dietitians?topic=hair-fall'));
    expect(titles(recipes.items)).toEqual(['Moong dal and paneer bowl', 'Sprouts and greens bowl']);
    expect(recipes.items.every((c) => c.kind === 'recipe' && c.format === 'recipe')).toBe(true);

    expect(ok(await m.call<AwarenessCatalogue>('GET', '/awareness/sections/medicine?topic=')).items).toHaveLength(5);
    expect(ok(await m.call<AwarenessCatalogue>('GET', '/awareness/sections/medicine?topic=no-such-topic')).items).toEqual([]);
    const yoga = ok(await m.call<AwarenessCatalogue>('GET', '/awareness/sections/yoga'));
    expect(titles(yoga.items)).toEqual(['A yogic perspective on hair fall', 'Attention and breath', 'Gentle movement for the back', 'Winding down for sleep']);
    expect(yoga.items.every((c) => c.format === 'teacher_talk' && c.speaker?.name === 'Rohan Das')).toBe(true);
  });

  it('an unknown section is 404', async () => {
    for (const s of ['cardiology', 'food-science', 'MEDICINE']) {
      const res = await m.call('GET', `/awareness/sections/${s}`);
      expect(res.status, s).toBe(404);
      expect(res.body.error.code).toBe('not_found');
    }
  });
});

describe('search', () => {
  it('Hairfall, hair fall, HAIR LOSS and "my hair is falling" all open the hair fall topic', async () => {
    for (const q of ['Hairfall', 'hair fall', 'HAIR LOSS', 'my hair is falling', '  Hair-Fall!  ']) {
      const r = ok(await search(q));
      expect(r, q).toMatchObject({ matched: true, query: q.trim(), topic: { slug: 'hair-fall', title: 'Hair fall' } });
    }
    expect(ok(await search("can't sleep"))).toMatchObject({ matched: true, topic: { slug: 'sleep' } });
    expect(ok(await search('bloated after meals'))).toMatchObject({ matched: true, topic: { slug: 'gut-health' } });
    expect(ok(await search('lower back pain'))).toMatchObject({ matched: true, topic: { slug: 'back-pain' } });
  });

  it('the matched topic is the full topic page', async () => {
    const r = ok(await search('hair loss'));
    expect(r.matched && r.topic).toEqual(await topic('hair-fall'));
  });

  it('a query that matches nothing returns up to four suggestions: similar first, then popular', async () => {
    const none = ok(await search('diabetes'));
    expect(none).toEqual({ matched: false, query: 'diabetes', suggestions: CURATED.map((slug) => ({ slug, title: expect.any(String) })) });
    const typo = ok(await search('slep'));
    expect(typo.matched).toBe(false);
    if (!typo.matched) {
      expect(typo.suggestions[0]).toEqual({ slug: 'sleep', title: 'Sleep' });
      expect(typo.suggestions).toHaveLength(4);
    }
  });

  it('a topic without content is still found by search (the app says it is in preparation), but never fills the suggestions as popular', async () => {
    expect(ok(await search('drinking water'))).toMatchObject({ matched: true, topic: { slug: 'hydration', medicine: [], plan: null } });
    const typo = ok(await search('posturre'));
    expect(typo.matched).toBe(false);
    // The close spelling is offered; the popular fill is the four topics with content.
    if (!typo.matched) expect(typo.suggestions.map((s) => s.slug)).toEqual(['posture', ...CURATED.slice(0, 3)]);
  });

  it('an empty, blank, missing or too long query is 400, and results are never cached', async () => {
    for (const body of [{ q: '' }, { q: '   ' }, {}, { q: 'a'.repeat(81) }, { q: 42 }]) {
      const res = await m.call('POST', '/awareness/search', body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe('validation_failed');
    }
    // The old GET form is gone, so a concern can never ride in a URL.
    expect((await m.call('GET', '/awareness/search?q=hair')).status).toBe(404);
    expect(ok(await search('a'.repeat(80))).matched).toBe(false);
    expect((await search('hair fall')).headers['cache-control']).toBe('no-store');
  });
});

describe('topics', () => {
  it('reads in order: medicine, red flags, research, Ayurveda, yoga, food science, the podcast chapter, recipes, the plan', async () => {
    const hair = await topic('hair-fall');
    expect(Object.keys(hair)).toEqual(['slug', 'title', 'summary', 'medicine', 'redFlags', 'research', 'ayurveda', 'yoga', 'foodScience', 'podcast', 'recipes', 'plan']);
    expect(hair.summary.length).toBeGreaterThan(20);
    expect(titles(hair.medicine)).toEqual(['How is hair fall assessed?']);
    expect(hair.redFlags).toEqual(HAIR_FLAGS);
    expect(titles(hair.ayurveda)).toEqual(['An Ayurvedic perspective on hair fall']);
    expect(titles(hair.yoga)).toEqual(['A yogic perspective on hair fall']);
    expect(titles(hair.foodScience)).toEqual(['Nutrition and hair research']);
    expect(hair.podcast).toMatchObject({ episode: { title: 'Hair fall questions for a dermatologist', kind: 'podcast' }, chapter: { title: 'What causes hair fall', atSeconds: 220 } });
    expect(titles(hair.recipes)).toEqual(['Moong dal and paneer bowl', 'Sprouts and greens bowl']);
    expect(hair.plan).toEqual({
      clubSlug: '40-day-transformation',
      programSlug: '40-day-transformation',
      title: '40-Day Test Programme',
      focus: 'Forty days to a routine that lasts',
      expert: 'Sara Thomas',
      days: 40,
      access: 'free_premium',
    });

    const sleep = await topic('sleep');
    expect(sleep.redFlags).toEqual(SLEEP_FLAGS);
    expect(titles(sleep.medicine)).toEqual(['Understanding sleep']);
    expect(titles(sleep.ayurveda)).toEqual(["A practitioner's daily routine"]);
    expect(titles(sleep.yoga)).toEqual(['Winding down for sleep']);
    expect(titles(sleep.foodScience)).toEqual(['Food, light and your body clock']);
    expect(sleep.podcast).toMatchObject({ episode: { title: 'Inside the consultation' }, chapter: { title: 'Talking about sleep' } });
    expect(titles(sleep.recipes)).toEqual(['Warm turmeric milk (an evening ritual)']);

    const gut = await topic('gut-health');
    expect(gut.redFlags).toEqual(GUT_FLAGS);
    expect(titles(gut.medicine)).toEqual(["Bloating: what's normal?"]);
    expect(gut.podcast).toMatchObject({ episode: { title: 'Fermentation, from curd to kanji', kind: 'podcast' }, chapter: { title: 'Fermented foods and the gut' } });
    expect(titles(gut.recipes)).toEqual(['Curd rice with tempering']);

    const back = await topic('back-pain');
    expect(back.redFlags).toEqual(BACK_FLAGS);
    expect(titles(back.medicine)).toEqual(['Back pain: moving through it']);
    expect(titles(back.yoga)).toEqual(['Gentle movement for the back']);
    expect(back.podcast!.chapter).toMatchObject({ title: 'Aches, pains and when to get checked' });
  });

  it('research comes only from usable sources: null, non-https and incomplete entries are skipped', async () => {
    const hair = await topic('hair-fall');
    expect(hair.research.map((r) => [r.title, r.kind, r.format, r.publication, r.year, r.source])).toEqual([
      // A patient page is health information; only a guideline is clinical guidance.
      ['Hair loss guide (test entry)', 'research', 'health_information', 'Test Dermatology Society', 2024, { name: 'Test Dermatology Society', url: 'https://example.org/test-hair-loss' }],
      ['Test page', 'research', 'health_information', 'Test Health Service', 2023, { name: 'Test Health Service', url: 'https://example.org/test-page' }],
    ]);
    // The video's study is a null entry, so there is no study link.
    expect(hair.foodScience[0]!.study).toBeNull();
    expect((await topic('sleep')).research).toEqual([]);
    const gut = await topic('gut-health');
    expect(gut.research.map((r) => [r.title, r.format])).toEqual([['Test study (test entry)', 'research_paper']]);
    expect(gut.foodScience[0]!.study).toEqual({ name: 'Test study (test entry)', url: 'https://example.org/test-study' });
    expect((await topic('back-pain')).research.map((r) => [r.title, r.format])).toEqual([['Test guideline (test entry)', 'clinical_guidance']]);
    // Research is not a browse section and never shows as one.
    expect((await t.db.select().from(awItems).where(eq(awItems.kind, 'research'))).every((r) => r.section === null)).toBe(true);
  });

  it('topics without content have empty parts; a missing plan club means no plan; unknown topics are 404', async () => {
    const posture = await topic('posture');
    expect(posture).toMatchObject({ medicine: [], redFlags: [], research: [], ayurveda: [], yoga: [], foodScience: [], podcast: null, recipes: [], plan: null });

    await t.db.update(awTopics).set({ planClubSlug: 'no-such-club' }).where(eq(awTopics.slug, 'sleep'));
    try {
      expect((await topic('sleep')).plan).toBeNull();
    } finally {
      await t.db.update(awTopics).set({ planClubSlug: '40-day-transformation' }).where(eq(awTopics.slug, 'sleep'));
    }
    expect((await m.call('GET', '/awareness/topics/no-such-topic')).status).toBe(404);
  });
});

describe('items', () => {
  it('a recipe: the full recipe, its chapters and the topics it belongs to', async () => {
    const card = (await topic('hair-fall')).recipes[0]!;
    const r = ok(await m.call<AwarenessItem>('GET', `/awareness/items/${card.id}`));
    expect(r).toMatchObject({ title: 'Moong dal and paneer bowl', kind: 'recipe', section: 'dietitians', durationSeconds: 7 * 60 + 49, speaker: { name: 'Priya Sharma', credentials: 'Registered dietitian' } });
    expect(r.recipe!.servings).toBe(2);
    expect(r.recipe!.steps.length).toBeGreaterThanOrEqual(5);
    expect(r.recipe!.steps.length).toBeLessThanOrEqual(7);
    expect(r.recipe!.ingredients.map((i) => i.item)).toEqual(expect.arrayContaining(['Split yellow moong dal', 'Paneer, cubed']));
    expect(r.recipe!.nutrition).toEqual({ kcal: 380, proteinG: 22, carbsG: 35, fatG: 16, fibreG: 6 });
    expect(r.recipe!.explanation.length).toBeGreaterThan(40);
    expect(r.topics).toEqual([
      { slug: 'hair-fall', title: 'Hair fall' },
      { slug: 'back-pain', title: 'Back pain' },
    ]);
    expect(r.chapters.map((c) => c.atSeconds)).toEqual([...r.chapters.map((c) => c.atSeconds)].sort((a, b) => a - b));
  });

  it('a conference: its panel of three, organiser, date and published summary', async () => {
    const home = ok(await m.call<AwarenessHome>('GET', '/awareness/home'));
    const r = ok(await m.call<AwarenessItem>('GET', `/awareness/items/${home.recent[0]!.id}`));
    expect(r.panel.map((s) => [s.name, s.role])).toEqual([
      ['Dr. Sana Qureshi', 'Gastroenterologist'],
      ['Dr. Vikram Shetty', 'Orthopaedic surgeon'],
      ['Priya Sharma', 'Dietitian'],
    ]);
    expect(r).toMatchObject({ kind: 'conference', organiser: 'FitCraft Health Summit 2026', recipe: null, topics: [] });
    expect(r.summary.length).toBeGreaterThan(100);
    expect(r.chapters.length).toBeGreaterThan(0);
  });

  it('a podcast lists its host on the panel and the topics it answers; media is https only', async () => {
    const consultation = (await topic('sleep')).podcast!.episode;
    const pod = ok(await m.call<AwarenessItem>('GET', `/awareness/items/${consultation.id}`));
    expect(pod.panel.map((s) => s.name)).toEqual(['Nikhil Bose']);
    expect(pod.topics.map((x) => x.slug)).toEqual(['sleep', 'back-pain']);
    expect(pod.chapters.map((c) => c.title)).toEqual(expect.arrayContaining(['Talking about sleep', 'Aches, pains and when to get checked']));

    const hairVideo = (await topic('hair-fall')).medicine[0]!;
    const v = ok(await m.call<AwarenessItem>('GET', `/awareness/items/${hairVideo.id}`));
    expect(v).toMatchObject({ videoUrl: 'https://media.example.org/hair.mp4', posterUrl: 'https://media.example.org/hair.jpg', speaker: { avatarUrl: 'https://media.example.org/derm.jpg' } });
    const sleepVideo = (await topic('sleep')).medicine[0]!;
    expect(ok(await m.call<AwarenessItem>('GET', `/awareness/items/${sleepVideo.id}`))).toMatchObject({ videoUrl: null, posterUrl: null, speaker: { avatarUrl: null } });
  });

  it('a research card has its summary and original; unknown ids are 404 and malformed ones 400', async () => {
    const card = (await topic('hair-fall')).research[0]!;
    const r = ok(await m.call<AwarenessItem>('GET', `/awareness/items/${card.id}`));
    expect(r).toMatchObject({ publication: 'Test Dermatology Society', year: 2024, source: { url: 'https://example.org/test-hair-loss' }, videoUrl: null, topics: [{ slug: 'hair-fall', title: 'Hair fall' }] });
    // The entry matches the publication this key is for, so it carries the curated summary.
    expect(r.summary).toMatch(/^A patient page from dermatologists/);
    const generic = ok(await m.call<AwarenessItem>('GET', `/awareness/items/${(await topic('hair-fall')).research[1]!.id}`));
    expect(generic.summary).toBe('Health information from Test Health Service, 2023. Read the original page for the details.');

    expect((await m.call('GET', `/awareness/items/${randomUUID()}`)).status).toBe(404);
    expect((await m.call('GET', '/awareness/items/not-a-uuid')).status).toBe(400);
  });
});

describe('privacy', () => {
  const rowsOf = (res: unknown): Record<string, unknown>[] => (Array.isArray(res) ? res : (res as { rows: Record<string, unknown>[] }).rows);

  async function tableNames(): Promise<string[]> {
    return rowsOf(await t.db.execute(sql`select tablename from pg_tables where schemaname = 'public' order by tablename`)).map((r) => String(r.tablename));
  }

  async function rowCounts(names: string[]): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const name of names) out[name] = Number(rowsOf(await t.db.execute(sql`select count(*)::int as n from ${sql.identifier(name)}`))[0]!.n);
    return out;
  }

  async function tablesHolding(text: string, names: string[]): Promise<string[]> {
    const found: string[] = [];
    for (const name of names) {
      const [row] = rowsOf(await t.db.execute(sql`select count(*)::int as n from ${sql.identifier(name)} as r where r::text ilike ${`%${text}%`}`));
      if (Number(row!.n) > 0) found.push(name);
    }
    return found;
  }

  it('no table gains a row from a search, and the query is stored nowhere', async () => {
    const names = await tableNames();
    expect(names).toEqual(expect.arrayContaining(['aw_items', 'aw_speakers', 'aw_topic_items', 'aw_topics', 'users']));
    const before = await rowCounts(names);
    ok(await search('hair fall'));
    ok(await search('zq private rash 4417'));
    ok(await search('my zq hair is falling'));
    expect((await search('')).status).toBe(400);
    expect(await rowCounts(names)).toEqual(before);
    expect(await tablesHolding('zq private rash', names)).toEqual([]);
    expect(await tablesHolding('zqprivaterash', names)).toEqual([]);
  });

  it('the logger never sees the query, even when a search fails with it in the error', async () => {
    const secret = 'zq secret rash 7731';
    const logged: string[] = [];
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation((...args: unknown[]) => {
      logged.push(args.map(String).join(' | '));
    });
    const fail = vi.spyOn(AwarenessService.prototype, 'search').mockRejectedValueOnce(new Error(`Failed query: select 1\nparams: ${secret}`));
    try {
      const res = await search(secret);
      expect(res.status).toBe(500);
      expect(res.raw).not.toContain('secret rash');
    } finally {
      fail.mockRestore();
      log.mockRestore();
    }
    const text = logged.join('\n');
    expect(text).toContain('POST /v1/awareness/search failed');
    for (const form of [secret, encodeURIComponent(secret), 'secret rash', 'zqsecretrash']) expect(text).not.toContain(form);
  });
});
