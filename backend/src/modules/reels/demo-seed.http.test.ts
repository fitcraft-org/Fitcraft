import { REEL_CAPTION_MAX, REEL_TOPICS, type LifeStoriesHome, type LifeStory, type LifeStoryCandidates, type LifeStoryCard, type Page, type Reel } from '@fitcraft/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  activities,
  challenges,
  courseProgress,
  courses,
  healthProfiles,
  lifeStories,
  lifeStoryKindWords,
  lifeStoryReactions,
  lifeStoryReads,
  lifeStoryUpdates,
  posts,
  reels,
  reelViews,
  users,
  web3MarathonEntries,
  web3Marathons,
} from '../../db/schema';
import { seedDemoCommunity } from '../../db/seed/demo';
import { DEMO_EXPLORE_MEMBERS, DEMO_FORM_CHECK, DEMO_LIFE_STORIES, DEMO_REELS, demoExploreMemberIds, demoExploreText } from '../../db/seed/demo-explore';
import { EXPLORE_MEDIA } from '../../db/seed/demo-explore-media';
import { demoId } from '../../db/seed/demo-util';
import { caller, createTestApp, type TestApp } from '../../test-utils/app';
import { addFortyDayProgram, member, type Member } from '../../test-utils/clubs';
import { riskyClaims, storyText } from '../life-stories/rules';

/**
 * The demo seed's Explore content (sample reels and sample real stories), run
 * twice against the in-memory database (as re-running the seed would), then
 * read through the API like the app does. Media expectations come from the
 * media file; milestones and "what helped" are checked against each author's
 * own `GET /life-stories/milestones`, so a sample story never cites anything
 * its author's records don't show.
 */

let t: TestApp;
let m: Member;
let firstRun: Record<string, number>;
let firstIds: string[];

const https = (url: string | null | undefined) => (url && /^https:\/\/\S+$/.test(url) ? url : null);
const reelId = (key: string) => demoId(`explore-reel:${key}`);
const storyId = (key: string) => demoId(`life-story:${key}`);

async function counts(): Promise<Record<string, number>> {
  const n = async (rows: Promise<unknown[]>) => (await rows).length;
  return {
    reels: await n(t.db.select().from(reels)),
    reelPosts: await n(t.db.select().from(posts).where(eq(posts.type, 'reel'))),
    views: await n(t.db.select().from(reelViews)),
    stories: await n(t.db.select().from(lifeStories)),
    reads: await n(t.db.select().from(lifeStoryReads)),
    helped: await n(t.db.select().from(lifeStoryReactions)),
    kindWords: await n(t.db.select().from(lifeStoryKindWords)),
    updates: await n(t.db.select().from(lifeStoryUpdates)),
    newMembers: await n(t.db.select().from(users).where(inArray(users.id, demoExploreMemberIds()))),
    newActivities: await n(t.db.select().from(activities).where(inArray(activities.ownerId, demoExploreMemberIds()))),
  };
}

const ids = async () => [...(await t.db.select({ id: reels.postId }).from(reels)), ...(await t.db.select({ id: lifeStories.id }).from(lifeStories))].map((r) => r.id).sort();

function ok<T>(res: { status: number; body: T; raw: string }, status = 200): T {
  expect(res.status, res.raw).toBe(status);
  return res.body;
}

const authorOf = async (handle: string) => (await t.db.select({ id: users.id }).from(users).where(eq(users.handle, handle)))[0]!.id;
const km1 = (m: number) => Math.round(m / 100) / 10;

beforeAll(async () => {
  t = await createTestApp();
  // The base seed's published 40-day program (the sample clubs need it) and its Move 20 challenge.
  await addFortyDayProgram(t.db);
  const start = new Date();
  start.setUTCHours(0, 0, 0, 0);
  await t.db.insert(challenges).values({
    slug: 'move-20',
    title: 'Move 20',
    description: 'Be active on 20 days within 30 days.',
    kind: 'consistency',
    organiser: 'FitCraft',
    startsAt: start,
    endsAt: new Date(start.getTime() + 30 * 86_400_000),
    timeZone: 'Asia/Kolkata',
    rules: { qualifyingSports: ['run', 'walk'], qualifyingSources: ['recorded'], minMinutes: 20, dailyCap: 1, targetDays: 20 },
    rulesVersion: '2026-10-v1',
    state: 'published',
  } as typeof challenges.$inferInsert);
  // Never upload photos from a test.
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await seedDemoCommunity(t.db);
  firstRun = await counts();
  firstIds = await ids();
  await seedDemoCommunity(t.db);
  log.mockRestore();
  m = await member(t);
}, 240_000);
afterAll(async () => t?.close());

describe('demo seed: Explore', () => {
  it('makes the same content on every run, all of it sample, with stable ids', async () => {
    // The twelve reels plus the sample expert's form check.
    expect(firstRun).toMatchObject({
      reels: DEMO_REELS.length + 1,
      reelPosts: DEMO_REELS.length + 1,
      stories: DEMO_LIFE_STORIES.length,
      updates: DEMO_LIFE_STORIES.filter((s) => s.update).length,
      newMembers: DEMO_EXPLORE_MEMBERS.length,
    });
    expect(firstRun.views).toBe(DEMO_REELS.reduce((n, r) => n + r.views, 0));
    expect(firstRun.reads).toBe(DEMO_LIFE_STORIES.reduce((n, s) => n + s.reads, 0));
    expect(firstRun.helped).toBe(DEMO_LIFE_STORIES.reduce((n, s) => n + s.helpedBy, 0));
    expect(firstRun.kindWords).toBe(DEMO_LIFE_STORIES.reduce((n, s) => n + s.kindWords.length, 0));
    expect(await counts()).toEqual(firstRun);
    expect(await ids()).toEqual(firstIds);
    expect(firstIds).toEqual([...DEMO_REELS.map((r) => reelId(r.key)), reelId(DEMO_FORM_CHECK.key), ...DEMO_LIFE_STORIES.map((s) => storyId(s.key))].sort());

    expect((await t.db.select().from(posts).where(eq(posts.type, 'reel'))).every((p) => p.isDemo && p.visibility === 'everyone')).toBe(true);
    expect((await t.db.select().from(lifeStories)).every((s) => s.isDemo)).toBe(true);
    const newMembers = await t.db.select().from(users).where(inArray(users.id, demoExploreMemberIds()));
    expect(newMembers.every((u) => u.isDemo && !u.avatarKey)).toBe(true);
    // Worldwide: the two new members live outside India.
    expect(newMembers.map((u) => u.timeZone).sort()).toEqual(['Europe/London', 'Europe/Madrid']);
    // Every reel and story author is a sample member.
    const authors = await t.db.select({ isDemo: users.isDemo }).from(posts).innerJoin(users, eq(users.id, posts.authorId)).where(eq(posts.type, 'reel'));
    expect(authors.every((a) => a.isDemo)).toBe(true);
    const storyAuthors = await t.db.select({ isDemo: users.isDemo }).from(lifeStories).innerJoin(users, eq(users.id, lifeStories.authorId));
    expect(storyAuthors.every((a) => a.isDemo)).toBe(true);
  });

  it('twelve reels from the brief: https media identical to the media file, portrait, short captions, 1–3 topics', async () => {
    const rows = await t.db.select().from(reels);
    for (const r of DEMO_REELS) {
      const row = rows.find((x) => x.postId === reelId(r.key));
      const clip = EXPLORE_MEDIA.reel[r.clip]!;
      expect(row, r.key).toBeDefined();
      expect(row!.videoKey, r.key).toBe(https(clip.video));
      expect(row!.posterKey, r.key).toBe(https(clip.poster));
      expect(row!).toMatchObject({ durationSeconds: clip.durationSeconds, width: clip.width, height: clip.height, topics: r.topics });
      expect(row!.height, r.key).toBeGreaterThan(row!.width);
      expect(row!.height, r.key).toBeLessThanOrEqual(1280);
      expect(clip.durationSeconds, r.key).toBeLessThanOrEqual(60);
      expect(r.caption.length, r.key).toBeLessThanOrEqual(REEL_CAPTION_MAX);
      expect(r.topics.length, r.key).toBeGreaterThanOrEqual(1);
      expect(r.topics.length, r.key).toBeLessThanOrEqual(3);
    }
    // Every media URL in the file is https, and every clip is used once.
    for (const c of Object.values(EXPLORE_MEDIA.reel)) expect([https(c!.video), https(c!.poster)]).toEqual([c!.video, c!.poster]);
    for (const c of Object.values(EXPLORE_MEDIA.cover)) expect(https(c)).toBe(c);
    expect(DEMO_REELS.map((r) => r.clip).sort()).toEqual(Object.keys(EXPLORE_MEDIA.reel).sort());
    // Every topic chip has at least one sample reel.
    for (const topic of REEL_TOPICS) expect(DEMO_REELS.some((r) => r.topics.includes(topic)), topic).toBe(true);

    // The stats line: the author's own activity, finished before the reel was posted; none when the reel has no activity.
    const postRows = await t.db.select().from(posts).where(eq(posts.type, 'reel'));
    for (const r of DEMO_REELS) {
      const row = rows.find((x) => x.postId === reelId(r.key))!;
      const post = postRows.find((p) => p.id === row.postId)!;
      if (!r.activity) {
        expect(row.activityId, r.key).toBeNull();
        continue;
      }
      expect(row.activityId, r.key).not.toBeNull();
      const [a] = await t.db.select().from(activities).where(eq(activities.id, row.activityId!));
      expect(a!.ownerId, r.key).toBe(post.authorId);
      expect(a!.startedAt.getTime() + a!.elapsedSeconds * 1000, r.key).toBeLessThanOrEqual(post.createdAt.getTime());
    }
  });

  it('through the API: sample reels in Explore with the Sample flag, checked stats and a featured hero', async () => {
    // Every sample reel is approved for Explore.
    expect((await t.db.select({ state: reels.exploreState }).from(reels)).every((r) => r.state === 'approved')).toBe(true);
    const page = ok(await m.call<Page<Reel>>('GET', '/reels?limit=50'));
    expect(page.items.map((r) => r.id).sort()).toEqual([...DEMO_REELS.map((r) => reelId(r.key)), reelId(DEMO_FORM_CHECK.key)].sort());
    expect(page.items.every((r) => r.isDemo && r.video.url.startsWith('https://') && r.video.posterUrl?.startsWith('https://'))).toBe(true);
    // Cheer counts are the creator's only.
    expect(page.items.every((r) => r.cheerCount === null)).toBe(true);

    const vikram = page.items.find((r) => r.id === reelId('vikram-walk'))!;
    expect(vikram.stats).toMatchObject({ sport: 'walk', trust: 'gps', checksPassed: true });
    expect(km1(vikram.stats!.distanceM!)).toBe(4.8);
    expect(vikram.nextStep?.type).toBe('club');
    const lucia = page.items.find((r) => r.id === reelId('lucia-laces'))!;
    expect(lucia.stats).toMatchObject({ sport: 'run', trust: 'gps', checksPassed: true });
    expect(lucia.stats!.distanceM).toBeGreaterThanOrEqual(5000);
    expect(lucia.nextStep).toMatchObject({ type: 'challenge', title: 'Move 20' });

    const yoga = ok(await m.call<Page<Reel>>('GET', '/reels?topic=yoga&limit=50'));
    expect(yoga.items.map((r) => r.id).sort()).toEqual(DEMO_REELS.filter((r) => r.topics.includes('yoga')).map((r) => reelId(r.key)).sort());

    const featured = ok(await m.call<Reel | null>('GET', '/reels/featured'));
    expect(featured?.id).toBe(reelId('ananya-tempo'));
    expect(featured).toMatchObject({ isDemo: true, stats: { checksPassed: true } });

    // The creator sees their own cheers and insights.
    const ananya = await caller(t.app, await authorOf('ananya.runs'));
    const own = ok(await ananya.call<Reel>('GET', `/reels/${reelId('ananya-tempo')}`));
    expect(own.cheerCount).toBe(DEMO_REELS.find((r) => r.key === 'ananya-tempo')!.cheers);
    expect(own.insights?.views).toBe(DEMO_REELS.find((r) => r.key === 'ananya-tempo')!.views);
  });

  it("one reel asks for a form check, answered by a sample verified expert's trimmed reel", async () => {
    const asked = DEMO_REELS.filter((r) => r.askFormCheck);
    expect(asked.map((r) => r.key)).toEqual([DEMO_FORM_CHECK.replyTo]);
    const reel = ok(await m.call<Reel>('GET', `/reels/${reelId(DEMO_FORM_CHECK.replyTo)}`));
    expect(reel).toMatchObject({ askFormCheck: true, formCheckCount: 1, exploreState: null });
    const replies = ok(await m.call<Page<Reel>>('GET', `/reels/${reel.id}/replies`));
    expect(replies.items).toHaveLength(1);
    const check = replies.items[0]!;
    expect(check).toMatchObject({
      id: reelId(DEMO_FORM_CHECK.key),
      isDemo: true,
      askFormCheck: false,
      replyTo: { id: reel.id, authorName: reel.author.displayName },
      author: { id: demoId(`expert:${DEMO_FORM_CHECK.expert}`), isVerifiedExpert: true },
      caption: DEMO_FORM_CHECK.caption,
    });
    expect(check.video).toMatchObject({ startSeconds: DEMO_FORM_CHECK.trim.start, endSeconds: DEMO_FORM_CHECK.trim.end, durationSeconds: DEMO_FORM_CHECK.trim.end - DEMO_FORM_CHECK.trim.start });
    expect(check.video.url).toBe(https(EXPLORE_MEDIA.reel[DEMO_FORM_CHECK.clip]!.video));
    expect(new Date(check.createdAt).getTime()).toBeGreaterThan(new Date(reel.createdAt).getTime());
  });

  it('real stories: published for Everyone, approved, listed in Explore, one Story of the week, labelled sample', async () => {
    const home = ok(await m.call<LifeStoriesHome>('GET', '/life-stories/home'));
    const featured = DEMO_LIFE_STORIES.filter((s) => s.featured);
    expect(featured).toHaveLength(1);
    expect(home.featured?.id).toBe(storyId(featured[0]!.key));
    expect(home.featured).toMatchObject({ isDemo: true, featured: true, theme: 'new_parents', highlight: { trust: 'checked' } });
    expect(home.featured!.highlight!.label).toMatch(/^\d+ active days$/);

    const list = ok(await m.call<Page<LifeStoryCard>>('GET', '/life-stories?limit=50'));
    expect(list.items.map((s) => s.id).sort()).toEqual(DEMO_LIFE_STORIES.map((s) => storyId(s.key)).sort());
    expect(list.items.every((s) => s.isDemo && s.coverUrl?.startsWith('https://'))).toBe(true);
    expect(new Set(list.items.map((s) => s.theme)).size).toBe(DEMO_LIFE_STORIES.length);

    const rows = await t.db.select().from(lifeStories);
    for (const s of DEMO_LIFE_STORIES) {
      const row = rows.find((r) => r.id === storyId(s.key))!;
      expect(row, s.key).toMatchObject({ state: 'published', visibility: 'everyone', coverKey: https(EXPLORE_MEDIA.cover[s.key]), flags: [], aiEdited: false });
      expect(row.approvedAt, s.key).not.toBeNull();
      expect(row.publishedAt!.getTime(), s.key).toBeLessThanOrEqual(Date.now());
      expect(row.readCount, s.key).toBe(s.reads);
      expect(row.helpedCount, s.key).toBe(s.helpedBy);
      expect(row.kindWordCount, s.key).toBe(s.kindWords.length);

      const story = ok(await m.call<LifeStory>('GET', `/life-stories/${row.id}`));
      expect(story, s.key).toMatchObject({ isDemo: true, state: 'published' });
      expect(story.sections.length, s.key).toBeGreaterThanOrEqual(2);
      // No photos in the sample sections, so no before-and-after.
      expect(story.sections.every((x) => x.photos.length === 0)).toBe(true);
      expect(story.milestones.length, s.key).toBeGreaterThanOrEqual(2);
      expect(story.milestones.length, s.key).toBeLessThanOrEqual(4);
      expect(story.helped.length, s.key).toBeGreaterThanOrEqual(1);
      // The update, published after the story, is what readers see.
      expect(story.updates.map((u) => [u.title, u.body, u.state]), s.key).toEqual(s.update ? [[s.update.title, s.update.body, 'published']] : []);
      for (const u of story.updates) expect(new Date(u.createdAt).getTime(), s.key).toBeGreaterThan(row.publishedAt!.getTime());
    }
    expect(DEMO_LIFE_STORIES.filter((s) => s.update).map((s) => s.key)).toEqual(['lucia']);
  });

  it("milestones and what helped come from each author's own records, with their trust", async () => {
    const rows = await t.db.select().from(lifeStories);
    for (const s of DEMO_LIFE_STORIES) {
      const row = rows.find((r) => r.id === storyId(s.key))!;
      const author = await caller(t.app, row.authorId);
      const c = ok(await author.call<LifeStoryCandidates>('GET', '/life-stories/milestones'));
      for (const { section: _section, ...ms } of row.milestones) expect(c.milestones, `${s.key}: ${ms.key}`).toContainEqual(ms);
      for (const h of row.helped) expect(c.helped, `${s.key}: ${h.key}`).toContainEqual(h);
      expect(row.milestones.length, s.key).toBe(s.milestones.length);
      expect(row.helped.length, s.key).toBe(s.helped.length);
    }
    // All three kinds of trust appear, and Vikram's story shows each.
    const vikram = rows.find((r) => r.id === storyId('vikram'))!;
    expect(new Set(vikram.milestones.map((x) => x.trust))).toEqual(new Set(['recorded', 'checked', 'self_reported']));
  });

  it('the numbers in the words match the seeded rows', async () => {
    // Vikram: "4.8 km around Lodhi Garden", "the Mandala Mission with 18 qualifying days".
    const [walk] = await t.db.select().from(activities).where(eq(activities.id, demoId('activity:5')));
    expect(km1(walk!.distanceM)).toBe(4.8);
    const entries = async (handle: string) =>
      t.db
        .select({ title: web3Marathons.title, rank: web3MarathonEntries.rank, score: web3MarathonEntries.score, completed: web3MarathonEntries.completed })
        .from(web3MarathonEntries)
        .innerJoin(web3Marathons, eq(web3Marathons.id, web3MarathonEntries.marathonId))
        .where(eq(web3MarathonEntries.userId, await authorOf(handle)));
    expect((await entries('vikram.walks')).find((e) => e.title.includes('Mandala Mission'))).toMatchObject({ score: 18, completed: true });
    // Karan: "ran 21.2 km for the first time", "came first in the TGIF Ambition marathon with 16.3 accepted kilometres".
    const [long] = await t.db.select().from(activities).where(eq(activities.id, demoId('activity:4')));
    expect(km1(long!.distanceM)).toBe(21.2);
    expect((await entries('karan.marathon')).find((e) => e.title.includes('TGIF Ambition'))).toMatchObject({ rank: 1, score: 16.3, completed: true });
    // Meera's reel: "Forty-five minutes".
    const [flow] = await t.db.select().from(activities).where(eq(activities.id, demoId('activity:11')));
    expect(flow!.movingSeconds).toBe(45 * 60);
    // Lucía: "Sixteen weeks after my first logged walk I ran 5 km without a break".
    const luciaActs = (await t.db.select().from(activities).where(eq(activities.ownerId, await authorOf('lucia.walks')))).sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
    const first5k = luciaActs.find((a) => a.sport === 'run' && a.distanceM >= 5000)!;
    expect(luciaActs[0]!.sport).toBe('walk');
    expect(Math.round((Date.parse(first5k.localDate) - Date.parse(luciaActs[0]!.localDate)) / 86_400_000)).toBe(16 * 7);
    // Maggie: "I'm 61 now", "I finished Gym Foundations, I'm working through Dumbbell strength at home".
    const maggie = await authorOf('maggie.lifts');
    const [hp] = await t.db.select().from(healthProfiles).where(eq(healthProfiles.userId, maggie));
    expect(new Date().getUTCFullYear() - hp!.birthYear!).toBe(61);
    const progress = await t.db.select({ slug: courses.slug, finishedAt: courseProgress.finishedAt }).from(courseProgress).innerJoin(courses, eq(courses.id, courseProgress.courseId)).where(eq(courseProgress.userId, maggie));
    expect(progress.find((p) => p.slug === 'gym-foundations')?.finishedAt).not.toBeNull();
    expect(progress.find((p) => p.slug === 'dumbbell-strength-at-home')?.finishedAt).toBeNull();
    // Every activity behind a story was recorded before the story was published.
    for (const s of DEMO_LIFE_STORIES) {
      const [row] = await t.db.select().from(lifeStories).where(and(eq(lifeStories.id, storyId(s.key))));
      for (const ms of row!.milestones) expect(ms.date <= row!.publishedAt!.toISOString().slice(0, 10) || ms.key.startsWith('marathon:'), `${s.key}: ${ms.key}`).toBe(true);
    }
  });

  it('the words stay honest: no cures, medication, weights, body numbers or before-and-after; the risky-claims check passes', async () => {
    const banned =
      /\bcure[sd]?\b|\bcuring\b|\bguarantee|\bmiracle|\bdetox|\breverse[sd]?\b|\bheal(?:s|ed|ing)?\b|\bmedication|\bmedicine|\bmeds\b|\bpills?\b|\binsulin\b|\bdiet\b|\bcalorie|\bkcal\b|\b\d+(?:[.,]\d+)?\s?(?:kg|kgs|kilos?|kilograms?|lbs?|pounds?|stone)\b|\bweigh(?:t|ts|ed|ing|s)?\b|\bbmi\b|\bbody ?fat\b|\bfat loss\b|\bbefore[- ]and[- ]after\b|\blost \d|\bslimm?|\bskinny\b|\bstarv|\bpurg|\bfast(?:ed|ing)\b|\bblood (?:pressure|sugar)\b|\bcholesterol\b|\bdiabet|\btransform(?:ed|ation) my body\b/i;
    for (const line of demoExploreText()) expect(line, line).not.toMatch(banned);
    for (const row of await t.db.select().from(lifeStories)) {
      expect(riskyClaims(storyText(row)), row.title).toEqual([]);
      // Milestones never carry body data.
      for (const ms of row.milestones) expect(`${ms.title} ${ms.detail ?? ''}`, row.title).not.toMatch(banned);
    }
  });
});
