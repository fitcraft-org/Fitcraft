import { Injectable } from '@nestjs/common';
import {
  AWARENESS_SECTIONS,
  type AwarenessCard,
  type AwarenessCatalogue,
  type AwarenessChapter,
  type AwarenessHome,
  type AwarenessItem,
  type AwarenessSearch,
  type AwarenessSection,
  type AwarenessSpeaker,
  type AwarenessTopic,
  type TopicPlan,
} from '@fitcraft/shared';
import { and, asc, count, desc, eq, exists, inArray, isNotNull } from 'drizzle-orm';
import { notFound } from '../../common/errors';
import { mediaUrl } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { type AwarenessTopicRole, awItems, awSpeakers, awTopicItems, awTopics, clubs, programs, users } from '../../db/schema';
import { ACCESS_OF } from '../clubs/rules';
import { featureConference, matchConcern, suggestTopics, type TopicRef } from './rules';

type ItemRow = typeof awItems.$inferSelect;
type TopicRow = typeof awTopics.$inferSelect;

/** Recent conferences and podcasts on the page. */
export const RECENT_LIMIT = 10;
/** Items shown per section on the page; the section page shows them all. */
export const SECTION_PREVIEW = 2;
/** Popular topics on the page (the search suggestions). */
export const POPULAR_LIMIT = 6;
const CATALOGUE_LIMIT = 200;

const isSection = (s: string): s is AwarenessSection => (AWARENESS_SECTIONS as readonly string[]).includes(s);

/** Links leave as absolute https URLs only; anything else is treated as missing. */
const httpsOrNull = (url: string | null | undefined): string | null => (url && /^https:\/\/\S+$/.test(url) ? url : null);

function validChapter(c: unknown): AwarenessChapter | null {
  const x = c as Partial<AwarenessChapter> | null;
  return x && typeof x.title === 'string' && typeof x.atSeconds === 'number' && x.atSeconds >= 0 ? { title: x.title, atSeconds: x.atSeconds } : null;
}

const validChapters = (cs: unknown): AwarenessChapter[] =>
  (Array.isArray(cs) ? cs : [])
    .map(validChapter)
    .filter((c): c is AwarenessChapter => !!c)
    .sort((a, b) => a.atSeconds - b.atSeconds);

/**
 * Awareness (Home → fourth dot): a curated health-knowledge page, never a
 * diagnosis. Content only: nothing is read or written per member. A search is
 * matched in memory against the topics' stored aliases (rules.ts); the query
 * never goes into SQL, a table or a log.
 */
@Injectable()
export class AwarenessService {
  constructor(@InjectDb() private readonly db: Database) {}

  // ================================================================ cards

  private async speakersById(ids: readonly (string | null)[]): Promise<Map<string, AwarenessSpeaker>> {
    const wanted = [...new Set(ids.filter((x): x is string => !!x))];
    if (!wanted.length) return new Map();
    const rows = await this.db.select().from(awSpeakers).where(inArray(awSpeakers.id, wanted));
    return new Map(rows.map((s) => [s.id, { id: s.id, name: s.name, role: s.role, credentials: s.credentials, avatarUrl: mediaUrl(s.avatarKey), sample: s.isDemo }]));
  }

  private toCard(i: ItemRow, speakers: Map<string, AwarenessSpeaker>): AwarenessCard {
    return {
      id: i.id,
      kind: i.kind,
      format: i.format,
      section: i.section ?? null,
      title: i.title,
      subject: i.subject,
      speaker: (i.speakerId && speakers.get(i.speakerId)) || null,
      durationSeconds: i.durationSeconds,
      language: i.language,
      posterUrl: mediaUrl(i.posterKey),
      organiser: i.organiser,
      date: i.date,
      publication: i.publication,
      year: i.year,
      source: i.sourceName ? { name: i.sourceName, url: httpsOrNull(i.sourceUrl) } : null,
      study: i.studyName ? { name: i.studyName, url: httpsOrNull(i.studyUrl) } : null,
      sample: i.isDemo,
    };
  }

  private async cards(rows: ItemRow[]): Promise<AwarenessCard[]> {
    const speakers = await this.speakersById(rows.map((r) => r.speakerId));
    return rows.map((r) => this.toCard(r, speakers));
  }

  // ================================================================ browse

  /** GET /awareness/home: recent conferences and podcasts, two items of each section with its total, popular topics. */
  async home(): Promise<AwarenessHome> {
    const [recentRows, totals, popular, ...previews] = await Promise.all([
      this.recentRows(),
      this.db.select({ section: awItems.section, n: count() }).from(awItems).where(isNotNull(awItems.section)).groupBy(awItems.section),
      // A popular topic is offered only once it has content: a suggestion never opens an empty page.
      this.db
        .select({ slug: awTopics.slug, title: awTopics.title })
        .from(awTopics)
        .where(and(eq(awTopics.popular, true), exists(this.db.select({ id: awTopicItems.itemId }).from(awTopicItems).where(eq(awTopicItems.topicId, awTopics.id)))))
        .orderBy(asc(awTopics.position), asc(awTopics.title))
        .limit(POPULAR_LIMIT),
      ...AWARENESS_SECTIONS.map((s) => this.sectionRows(s, null, SECTION_PREVIEW)),
    ]);
    const speakers = await this.speakersById([...recentRows, ...previews.flat()].map((r) => r.speakerId));
    const total = new Map(totals.map((r) => [r.section, r.n]));
    return {
      recent: recentRows.map((r) => this.toCard(r, speakers)),
      sections: AWARENESS_SECTIONS.map((section, i) => ({ section, items: previews[i]!.map((r) => this.toCard(r, speakers)), total: total.get(section) ?? 0 })),
      popular,
    };
  }

  /** Newest first, the newest conference in front (featured), even when it is older than the podcasts on the list. */
  private async recentRows(): Promise<ItemRow[]> {
    let rows = await this.db
      .select()
      .from(awItems)
      .where(inArray(awItems.kind, ['conference', 'podcast']))
      .orderBy(desc(awItems.publishedAt), asc(awItems.title))
      .limit(RECENT_LIMIT);
    if (!rows.some((r) => r.kind === 'conference')) {
      const [conference] = await this.db.select().from(awItems).where(eq(awItems.kind, 'conference')).orderBy(desc(awItems.publishedAt), asc(awItems.title)).limit(1);
      if (conference) rows = [conference, ...rows.slice(0, RECENT_LIMIT - 1)];
    }
    return featureConference(rows);
  }

  private sectionRows(section: AwarenessSection, topicId: string | null, limit = CATALOGUE_LIMIT): Promise<ItemRow[]> {
    const inTopic = topicId ? inArray(awItems.id, this.db.select({ id: awTopicItems.itemId }).from(awTopicItems).where(eq(awTopicItems.topicId, topicId))) : undefined;
    return this.db
      .select()
      .from(awItems)
      .where(and(eq(awItems.section, section), inTopic))
      .orderBy(asc(awItems.position), asc(awItems.title))
      .limit(limit);
  }

  /** Topics with at least one item in the section: its filter chips. */
  private async sectionTopics(section: AwarenessSection): Promise<TopicRef[]> {
    const rows = await this.db
      .selectDistinct({ slug: awTopics.slug, title: awTopics.title, position: awTopics.position })
      .from(awTopics)
      .innerJoin(awTopicItems, eq(awTopicItems.topicId, awTopics.id))
      .innerJoin(awItems, eq(awItems.id, awTopicItems.itemId))
      .where(eq(awItems.section, section))
      .orderBy(asc(awTopics.position), asc(awTopics.title));
    return rows.map(({ slug, title }) => ({ slug, title }));
  }

  /** GET /awareness/sections/:section?topic=: every item of a section, optionally only one topic's. 404 for an unknown section. */
  async catalogue(section: string, topicSlug: string | null): Promise<AwarenessCatalogue> {
    if (!isSection(section)) throw notFound('Section');
    let topicId: string | null = null;
    if (topicSlug) {
      const [t] = await this.db.select({ id: awTopics.id }).from(awTopics).where(eq(awTopics.slug, topicSlug));
      // An unknown topic filters everything out.
      if (!t) return { section, items: [], topics: await this.sectionTopics(section) };
      topicId = t.id;
    }
    const [rows, topics] = await Promise.all([this.sectionRows(section, topicId), this.sectionTopics(section)]);
    return { section, items: await this.cards(rows), topics };
  }

  // ================================================================ search and topics

  /**
   * POST /awareness/search { q }: the curated topic a concern means, else up
   * to four suggestions. Matched in memory: the query is not sent to the
   * database, stored or logged.
   */
  async search(q: string): Promise<AwarenessSearch> {
    const query = q.trim();
    const [topics, filled] = await Promise.all([
      this.db.select({ id: awTopics.id, slug: awTopics.slug, title: awTopics.title, aliases: awTopics.aliases, popular: awTopics.popular, position: awTopics.position }).from(awTopics),
      this.db.selectDistinct({ topicId: awTopicItems.topicId }).from(awTopicItems),
    ]);
    const match = matchConcern(query, topics);
    if (match) return { matched: true, query, topic: await this.topic(match.slug) };
    // A close spelling may still be offered before its topic has content (the page then says it is in preparation); the popular fill has content.
    const withContent = new Set(filled.map((f) => f.topicId));
    return { matched: false, query, suggestions: suggestTopics(query, topics.map((t) => ({ ...t, popular: t.popular && withContent.has(t.id) }))) };
  }

  /**
   * GET /awareness/topics/:slug. The page reads in this order: modern
   * medicine, when to see a doctor, research, Ayurveda and yoga (labelled
   * perspectives), food science, the podcast chapter that answers it,
   * recipes, and last the plan in Clubs. Empty parts are [] or null.
   */
  async topic(slug: string): Promise<AwarenessTopic> {
    const [t] = await this.db.select().from(awTopics).where(eq(awTopics.slug, slug));
    if (!t) throw notFound('Topic');
    const links = await this.db
      .select({ role: awTopicItems.role, chapter: awTopicItems.chapter, item: awItems })
      .from(awTopicItems)
      .innerJoin(awItems, eq(awItems.id, awTopicItems.itemId))
      .where(eq(awTopicItems.topicId, t.id))
      .orderBy(asc(awTopicItems.position), asc(awItems.title));
    const [speakers, plan] = await Promise.all([this.speakersById(links.map((l) => l.item.speakerId)), this.plan(t)]);
    const of = (role: AwarenessTopicRole) => links.filter((l) => l.role === role).map((l) => this.toCard(l.item, speakers));
    const podcast = links.find((l) => l.role === 'podcast');
    return {
      slug: t.slug,
      title: t.title,
      summary: t.summary,
      medicine: of('medicine'),
      redFlags: t.redFlags,
      research: of('research'),
      ayurveda: of('ayurveda'),
      yoga: of('yoga'),
      foodScience: of('food_science'),
      podcast: podcast ? { episode: this.toCard(podcast.item, speakers), chapter: validChapter(podcast.chapter) } : null,
      recipes: of('recipe'),
      plan,
    };
  }

  /**
   * The topic's plan in Clubs: a published club with a programme. Programmes
   * have no slug of their own; a programme page is addressed by its club
   * (`/clubs/:slug/program`), so `programSlug` is the club's slug when the
   * topic links straight to that page, else null.
   */
  private async plan(t: TopicRow): Promise<TopicPlan | null> {
    if (!t.planClubSlug) return null;
    const [row] = await this.db
      .select({ slug: clubs.slug, name: clubs.name, goal: clubs.goal, kind: clubs.kind, title: programs.title, days: programs.durationDays, expert: users.displayName })
      .from(clubs)
      .innerJoin(programs, eq(programs.id, clubs.programId))
      .leftJoin(users, eq(users.id, clubs.organiserId))
      .where(and(eq(clubs.slug, t.planClubSlug), eq(clubs.state, 'published')));
    if (!row) return null;
    return {
      clubSlug: row.slug,
      programSlug: t.planProgramSlug === row.slug ? row.slug : null,
      title: row.title,
      focus: row.goal || row.name,
      expert: row.expert ?? 'FitCraft',
      days: row.days,
      access: ACCESS_OF[row.kind] ?? 'free',
    };
  }

  /** GET /awareness/items/:id: the item with its summary, video, chapters, recipe, panel and topics. */
  async item(id: string): Promise<AwarenessItem> {
    const [i] = await this.db.select().from(awItems).where(eq(awItems.id, id));
    if (!i) throw notFound('Item');
    const [speakers, topics] = await Promise.all([
      this.speakersById([i.speakerId, ...i.panel]),
      this.db
        .select({ slug: awTopics.slug, title: awTopics.title })
        .from(awTopicItems)
        .innerJoin(awTopics, eq(awTopics.id, awTopicItems.topicId))
        .where(eq(awTopicItems.itemId, i.id))
        .orderBy(asc(awTopics.position), asc(awTopics.title)),
    ]);
    return {
      ...this.toCard(i, speakers),
      summary: i.summary,
      videoUrl: mediaUrl(i.videoKey),
      chapters: validChapters(i.chapters),
      recipe: i.recipe ?? null,
      panel: i.panel.map((p) => speakers.get(p)).filter((s): s is AwarenessSpeaker => !!s && s.id !== i.speakerId),
      topics,
    };
  }
}
