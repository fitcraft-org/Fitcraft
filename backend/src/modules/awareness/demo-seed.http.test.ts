import { normaliseConcern, type AwarenessHome, type AwarenessItem, type AwarenessTopic } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { awItems, awSpeakers, awTopicItems, awTopics } from '../../db/schema';
import { seedDemoCommunity } from '../../db/seed/demo';
import { AWARENESS_PLAN_CLUB, DEMO_AWARENESS_ITEMS, DEMO_AWARENESS_RESEARCH, DEMO_AWARENESS_SPEAKERS, DEMO_AWARENESS_TOPICS, usableSource } from '../../db/seed/demo-awareness';
import { AWARENESS_MEDIA } from '../../db/seed/demo-awareness-media';
import { createTestApp, type TestApp } from '../../test-utils/app';
import { addFortyDayProgram, member, type Member } from '../../test-utils/clubs';

/**
 * The demo seed's Awareness content, run twice against the in-memory database
 * (as re-running the seed would), then read through the API like the app
 * does. Media and research sources may still be placeholders, so
 * expectations come from the media file.
 */

let t: TestApp;
let m: Member;
let firstRun: Record<string, number>;
let firstIds: string[];

const https = (url: string | null | undefined) => (url && /^https:\/\/\S+$/.test(url) ? url : null);
const realSources = DEMO_AWARENESS_RESEARCH.filter((r) => usableSource(AWARENESS_MEDIA.source[r.key]));

async function counts(): Promise<Record<string, number>> {
  return {
    speakers: (await t.db.select().from(awSpeakers)).length,
    items: (await t.db.select().from(awItems)).length,
    research: (await t.db.select().from(awItems).where(eq(awItems.kind, 'research'))).length,
    topics: (await t.db.select().from(awTopics)).length,
    links: (await t.db.select().from(awTopicItems)).length,
  };
}

const ids = async () => (await t.db.select({ id: awItems.id }).from(awItems)).map((r) => r.id).sort();

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}

beforeAll(async () => {
  t = await createTestApp();
  // The base seed's published 40-day program, which the sample clubs (and so the plans) use.
  await addFortyDayProgram(t.db);
  // Never upload photos from a test.
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await seedDemoCommunity(t.db);
  firstRun = await counts();
  firstIds = await ids();
  await seedDemoCommunity(t.db);
  log.mockRestore();
  m = await member(t);
}, 180_000);
afterAll(async () => t?.close());

describe('demo seed: Awareness', () => {
  it('makes the same content on every run, all of it sample, with stable ids', async () => {
    const links = DEMO_AWARENESS_TOPICS.reduce(
      (n, x) =>
        n +
        x.medicine.length +
        x.research.filter((k) => realSources.some((r) => r.key === k)).length +
        x.ayurveda.length +
        x.yoga.length +
        x.foodScience.length +
        (x.podcast ? 1 : 0) +
        x.recipes.length,
      0,
    );
    expect(firstRun).toEqual({ speakers: 9, items: 25 + realSources.length, research: realSources.length, topics: 6, links });
    expect(await counts()).toEqual(firstRun);
    expect(await ids()).toEqual(firstIds);
    expect((await t.db.select().from(awSpeakers)).every((s) => s.isDemo)).toBe(true);
    expect((await t.db.select().from(awItems)).every((i) => i.isDemo)).toBe(true);
    expect((await t.db.select().from(awTopics)).every((x) => x.isDemo && x.popular)).toBe(true);
  });

  it('the sections, recent items and topics from the brief', async () => {
    const bySection = (s: string) => DEMO_AWARENESS_ITEMS.filter((i) => i.section === s).length;
    expect(['medicine', 'ayurveda', 'yoga', 'food_science', 'dietitians'].map(bySection)).toEqual([5, 3, 4, 3, 5]);
    expect(DEMO_AWARENESS_ITEMS.filter((i) => i.kind === 'recipe').map((i) => i.title)).toEqual([
      'Moong dal and paneer bowl',
      'Curd rice with tempering',
      'Warm turmeric milk (an evening ritual)',
      'Sprouts and greens bowl',
    ]);
    for (const i of DEMO_AWARENESS_ITEMS.filter((x) => x.recipe)) {
      expect(i.recipe!.steps.length, i.title).toBeGreaterThanOrEqual(5);
      expect(i.recipe!.steps.length, i.title).toBeLessThanOrEqual(7);
      expect(i.recipe!.ingredients.length, i.title).toBeGreaterThanOrEqual(5);
      const n = i.recipe!.nutrition;
      // Per-serving estimates that add up: energy within 15% of 4/4/9 kcal per gram.
      expect(Math.abs(n.kcal - (4 * n.proteinG + 4 * n.carbsG + 9 * n.fatG)) / n.kcal, i.title).toBeLessThan(0.15);
    }
    expect(DEMO_AWARENESS_SPEAKERS.map((s) => s.name)).toEqual([
      'Dr. Meera Iyer',
      'Dr. Arvind Rao',
      'Dr. Sana Qureshi',
      'Dr. Vikram Shetty',
      'Vaidya Lakshmi Nair',
      'Rohan Das',
      'Dr. Kavya Menon',
      'Priya Sharma',
      'Nikhil Bose',
    ]);

    const home = ok(await m.call<AwarenessHome>('GET', '/awareness/home'));
    expect(home.recent.map((c) => c.kind)).toEqual(['conference', 'podcast', 'conference', 'podcast', 'podcast']);
    expect(home.recent.every((c) => c.date && Date.now() - Date.parse(`${c.date}T00:00:00Z`) < 43 * 86_400_000)).toBe(true);
    expect(home.sections.map((s) => s.total)).toEqual([5, 3, 4, 3, 5]);
    // Hydration and Posture have no content yet: still found by search, never offered as popular.
    expect(home.popular.map((p) => p.slug)).toEqual(['hair-fall', 'sleep', 'gut-health', 'back-pain']);
  });

  it('aliases are stored normalised, and every topic plan is the sample 40-Day Transformation club', async () => {
    const [hair] = await t.db.select().from(awTopics).where(eq(awTopics.slug, 'hair-fall'));
    expect(hair!.aliases).toEqual(['hairfall', 'hairloss', 'losinghair', 'hairthinning', 'thinninghair', 'hairfalling', 'baldness']);
    expect((await t.db.select().from(awTopics)).every((x) => x.aliases.every((a) => a === normaliseConcern(a)))).toBe(true);

    for (const slug of ['hair-fall', 'sleep', 'gut-health', 'back-pain']) {
      const topic = ok(await m.call<AwarenessTopic>('GET', `/awareness/topics/${slug}`));
      expect(topic.plan, slug).toMatchObject({
        clubSlug: AWARENESS_PLAN_CLUB,
        programSlug: AWARENESS_PLAN_CLUB,
        focus: 'Forty days to a routine that lasts',
        expert: 'Sara Thomas',
        days: 40,
        access: 'free_premium',
      });
      expect(topic.research.map((r) => r.title), slug).toEqual(
        DEMO_AWARENESS_TOPICS.find((x) => x.slug === slug)!
          .research.map((k) => usableSource(AWARENESS_MEDIA.source[k]))
          .filter((s) => s)
          .map((s) => s!.title),
      );
      expect(topic.medicine).toHaveLength(1);
      expect(topic.podcast?.chapter, slug).not.toBeNull();
    }
    const hairTopic = ok(await m.call<AwarenessTopic>('GET', '/awareness/topics/hair-fall'));
    expect(hairTopic.podcast!.chapter!.title).toBe('What causes hair fall');
    for (const slug of ['hydration', 'posture']) expect(ok(await m.call<AwarenessTopic>('GET', `/awareness/topics/${slug}`))).toMatchObject({ medicine: [], plan: null, podcast: null });
  });

  it('media and research come from the media file: https only, never invented', async () => {
    const rows = await t.db.select().from(awItems);
    for (const it of DEMO_AWARENESS_ITEMS) {
      const r = rows.find((x) => x.title === it.title && x.kind === it.kind);
      expect(r, it.key).toBeDefined();
      expect(r!.videoKey, it.key).toBe(https(AWARENESS_MEDIA.clip[it.key]?.video));
      expect(r!.posterKey, it.key).toBe(https(AWARENESS_MEDIA.clip[it.key]?.poster));
    }
    const research = rows.filter((x) => x.kind === 'research');
    expect(research.map((r) => r.sourceUrl).sort()).toEqual(realSources.map((r) => usableSource(AWARENESS_MEDIA.source[r.key])!.url).sort());
    expect(research.every((r) => r.section === null && r.publication && r.year && r.summary.length > 20)).toBe(true);
    for (const s of await t.db.select().from(awSpeakers)) {
      const key = DEMO_AWARENESS_SPEAKERS.find((x) => x.name === s.name)!.key;
      expect(s.avatarKey, key).toBe(https(AWARENESS_MEDIA.speaker[key]));
    }
  });

  it('health content stays conservative: no cures, dosages or promises; traditional systems are labelled perspectives', async () => {
    const text = [
      ...DEMO_AWARENESS_ITEMS.flatMap((i) => [i.title, i.summary, ...(i.chapters ?? []).map(([c]) => c), ...(i.recipe ? [i.recipe.explanation, ...i.recipe.steps] : [])]),
      ...DEMO_AWARENESS_RESEARCH.map((r) => r.summary),
      ...DEMO_AWARENESS_TOPICS.flatMap((x) => [x.summary, ...x.redFlags]),
    ];
    const banned = /\bcure[sd]?\b|\bguarantee|\bdosage|\bdose\b|\b\d+\s?mg\b|miracle|detox|boosts? (your )?immun|reverses?\b|heals?\b/i;
    for (const line of text) expect(line, line).not.toMatch(banned);
    for (const i of DEMO_AWARENESS_ITEMS.filter((x) => x.section === 'ayurveda' || x.section === 'yoga')) expect(i.summary, i.title).toMatch(/perspective/);

    // Through the API too: an Ayurveda item carries its speaker and the perspective line.
    const card = ok(await m.call<AwarenessTopic>('GET', '/awareness/topics/gut-health')).ayurveda[0]!;
    const item = ok(await m.call<AwarenessItem>('GET', `/awareness/items/${card.id}`));
    expect(item).toMatchObject({ format: 'practitioner_talk', speaker: { name: 'Vaidya Lakshmi Nair', credentials: 'BAMS', sample: true }, sample: true });
    expect(item.summary).toMatch(/traditional perspective/i);
  });
});
