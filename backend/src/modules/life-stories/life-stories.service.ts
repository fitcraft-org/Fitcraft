import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  CRAFT_LABEL,
  LIFE_STORY_INVITE_ACTIVE_DAYS,
  localDateOf,
  programDay,
  addDays,
  type AdminLifeStoryItem,
  type AdminStoryUpdateItem,
  type DayCount,
  type LifeStoriesHome,
  type LifeStory,
  type LifeStoryCandidates,
  type LifeStoryCard,
  type LifeStoryDecisionInput,
  type LifeStoryInsights,
  type LifeStoryKindWord,
  type LifeStoryTheme,
  type LifeStoryUpdate,
  type LifeStoryUpdateInput,
  type MyLifeStoryStatus,
  type Page,
  type RemovedFiles,
  type SaveLifeStoryInput,
  type ShapedLifeStory,
  type ShapeLifeStoryInput,
  type Sport,
  type TranslatedLifeStory,
  type UpdateDecisionInput,
  type UpdateLifeStoryInput,
} from '@fitcraft/shared';
import { createHash } from 'node:crypto';
import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { AppError, badRequest, conflict, notFound, unavailable } from '../../common/errors';
import { decodeCursor, encodeCursor } from '../../common/cursor';
import { assertOwnMediaKey } from '../../common/media';
import { startedAfter, type Startable } from '../../common/started';
import { iso, mediaUrl, toUserSummary, userSummaryColumns } from '../../common/views';
import { notBlocked, visibleTo } from '../../common/visibility';
import { env } from '../../config/env';
import { type Database, InjectDb } from '../../db/db.module';
import {
  activities,
  adminAudit,
  challengeDefs,
  challengeEntries,
  challengeRuns,
  challenges,
  clubMembers,
  clubs,
  courseProgress,
  courses,
  enrolments,
  experts,
  follows,
  healthProfiles,
  blocks,
  lifeStories,
  lifeStoryKindWords,
  lifeStoryReactions,
  lifeStoryReads,
  lifeStoryTranslations,
  lifeStoryUpdates,
  notifications,
  pactMembers,
  pacts,
  programs,
  reports,
  users,
  web3MarathonEntries,
  web3Marathons,
  wins,
  type StoredLifeStoryHelped,
  type StoredLifeStoryMilestone,
  type StoredLifeStorySection,
} from '../../db/schema';
import { AiService } from '../ai/ai.service';
import { ContentCheckService, reviewFlags } from '../ai/content-check';
import { ownFiles } from '../reels/rules';
import { normalizePrivacy, sectionVisible } from '../users/privacy';
import { computeMilestones, journeyOf } from './milestones';
import {
  ageRange,
  checkTranslation,
  firstSentence,
  highlightOf,
  languageName,
  missingForSubmit,
  newFacts,
  normalizeLanguage,
  orderedSections,
  parseShaped,
  parseTranslated,
  primaryLanguage,
  quoteOf,
  readMinutes,
  riskyClaims,
  SHAPE_SYSTEM_PROMPT,
  shapeCorrection,
  stateOnEdit,
  stateOnSubmit,
  storyInsightsSummary,
  storyText,
  translateSystemPrompt,
  updateStateOnCreate,
  type ShapedReply,
  type TranslationSource,
} from './rules';

type StoryRow = typeof lifeStories.$inferSelect;
type UpdateRow = typeof lifeStoryUpdates.$inferSelect;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Updates per story. */
const MAX_UPDATES = 20;
/** Days in the insights chart. */
const INSIGHT_DAYS = 14;

/** Stories in "Stories like yours". */
const FOR_YOU_SIZE = 5;
/** Kind words returned to the author, newest first. */
const KIND_WORDS_LIMIT = 200;

/** Your relationship to a story's author, for section privacy (Records, Insights). */
interface Loaded {
  s: StoryRow;
  author: Parameters<typeof toUserSummary>[0];
  authorPrivacy: unknown;
  authorJoined: Date;
  birthYear: number | null;
  following: boolean;
  hasHelped: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Real stories ("Real stories" in the app, `LifeStory` in code): one long-form
 * story per member about how FitCraft changed their life. Stories for
 * Everyone are read by a moderator before they appear in Explore; flagged
 * health claims always are. Readers can say "This helped me" (no public
 * count) and send a private kind word; reads and helped counts are the
 * author's only. Milestones come from the member's own records, tagged by
 * how they are known, and follow their Records and Insights privacy.
 */
@Injectable()
export class LifeStoriesService {
  private readonly logger = new Logger('LifeStories');

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly ai: AiService,
    private readonly check: ContentCheckService,
  ) {}

  // ================================================================ reads

  /** `GET /life-stories/home`: Story of the week, "Stories like yours" and your own status. */
  async home(viewerId: string): Promise<LifeStoriesHome> {
    const [featuredRows, mine] = await Promise.all([
      this.rows(viewerId, and(this.listed(viewerId), isNotNull(lifeStories.featuredAt))!, [desc(lifeStories.featuredAt), desc(lifeStories.id)], 1),
      this.status(viewerId),
    ]);
    const featured = featuredRows[0] ? this.toCard(featuredRows[0], viewerId) : null;
    return { featured, forYou: await this.forYou(viewerId, featured?.id ?? null), mine };
  }

  /** `GET /life-stories`: published stories for Everyone (approved), newest first; optionally one theme. */
  async list(viewerId: string, theme: LifeStoryTheme | undefined, cursorRaw: string | undefined, limit: number): Promise<Page<LifeStoryCard>> {
    const cursor = decodeCursor(cursorRaw);
    const page = cursor
      ? sql`(${lifeStories.publishedAt}, ${lifeStories.id}) < (${cursor.at.toISOString()}::timestamptz, ${cursor.id}::uuid)`
      : undefined;
    const rows = await this.rows(
      viewerId,
      and(this.listed(viewerId), theme ? eq(lifeStories.theme, theme) : undefined, page)!,
      [desc(lifeStories.publishedAt), desc(lifeStories.id)],
      limit + 1,
    );
    const hasMore = rows.length > limit;
    const slice = rows.slice(0, limit);
    const last = slice[slice.length - 1];
    return {
      items: slice.map((r) => this.toCard(r, viewerId)),
      nextCursor: hasMore && last?.s.publishedAt ? encodeCursor({ at: last.s.publishedAt, id: last.s.id }) : null,
    };
  }

  /** Published Explore stories whose title or summary matches (Explore search). Never stored or logged. */
  async search(viewerId: string, q: string, limit: number): Promise<LifeStoryCard[]> {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const rows = await this.rows(
      viewerId,
      and(this.listed(viewerId), sql`(${lifeStories.title} ilike ${like} or ${lifeStories.summary} ilike ${like})`)!,
      [desc(lifeStories.publishedAt), desc(lifeStories.id)],
      limit,
    );
    return rows.map((r) => this.toCard(r, viewerId));
  }

  /** `GET /life-stories/mine`: your story in any state, or null. */
  async mine(viewerId: string): Promise<LifeStory | null> {
    const [row] = await this.rows(viewerId, eq(lifeStories.authorId, viewerId), [], 1);
    return row ? this.toStory(row, viewerId) : null;
  }

  /** `GET /life-stories/:id`: yours in any state; others' when published and visible to you. */
  async get(viewerId: string, id: string): Promise<LifeStory> {
    const [row] = await this.rows(viewerId, and(eq(lifeStories.id, id), this.readable(viewerId))!, [], 1);
    if (!row) throw notFound('Story');
    return this.toStory(row, viewerId);
  }

  /** `GET /users/:id/life-story`: a member's published story you may see, as a card (null when none). */
  async byAuthor(viewerId: string, authorId: string): Promise<LifeStoryCard | null> {
    const [author] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, authorId), isNull(users.deletedAt), notBlocked(viewerId, users.id)));
    if (!author) throw notFound('Member');
    const [row] = await this.rows(viewerId, and(eq(lifeStories.authorId, authorId), eq(lifeStories.state, 'published'), this.readable(viewerId))!, [], 1);
    return row ? this.toCard(row, viewerId) : null;
  }

  /** `GET /life-stories/milestones`: what the composer can include, from your own records. */
  async candidates(viewerId: string): Promise<LifeStoryCandidates> {
    const { milestones, helped, journey } = await this.loadCandidates(viewerId);
    return { milestones: milestones.map(stripSection), helped, activeDays: journey.activeDays, since: journey.since };
  }

  /** `GET /life-stories/:id/kind-words`: the author only, newest first. */
  async kindWords(viewerId: string, id: string): Promise<LifeStoryKindWord[]> {
    await this.own(viewerId, id);
    const rows = await this.db
      .select({ k: lifeStoryKindWords, from: userSummaryColumns })
      .from(lifeStoryKindWords)
      .innerJoin(users, eq(users.id, lifeStoryKindWords.fromId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(
        and(
          eq(lifeStoryKindWords.storyId, id),
          eq(lifeStoryKindWords.moderation, 'visible'),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          notBlocked(viewerId, lifeStoryKindWords.fromId),
        ),
      )
      .orderBy(desc(lifeStoryKindWords.createdAt), desc(lifeStoryKindWords.id))
      .limit(KIND_WORDS_LIMIT);
    return rows.map((r) => ({ id: r.k.id, from: toUserSummary(r.from), body: r.k.body, createdAt: r.k.createdAt.toISOString() }));
  }

  // ================================================================ writes

  /** `POST /life-stories`: starts your story as a draft. One story per member (409 `life_story_exists`). */
  async create(viewerId: string, input: SaveLifeStoryInput): Promise<LifeStory> {
    const [existing] = await this.db.select({ id: lifeStories.id }).from(lifeStories).where(eq(lifeStories.authorId, viewerId));
    if (existing) throw new AppError(HttpStatus.CONFLICT, 'life_story_exists', 'You already have a story', { id: existing.id });
    const values = await this.prepare(viewerId, input, null);
    const [row] = await this.db
      .insert(lifeStories)
      .values({ ...values, authorId: viewerId, state: 'draft' })
      .onConflictDoNothing()
      .returning({ id: lifeStories.id });
    if (!row) throw conflict('life_story_exists', 'You already have a story');
    return this.get(viewerId, row.id);
  }

  /**
   * `PATCH /life-stories/:id`: saves only the fields sent. A published story
   * goes back to review when it ends up for Everyone and something changed,
   * or when changed words are flagged; making it more private keeps it published.
   */
  async update(viewerId: string, id: string, input: UpdateLifeStoryInput): Promise<LifeStory> {
    const current = await this.own(viewerId, id);
    if (current.state === 'removed') throw badRequest('story_removed', 'This story was removed by our team');
    const values = await this.prepare(viewerId, input, current);
    const next = { ...current, ...values } as StoryRow;
    const contentChanged = Object.keys(values).some((k) => k !== 'visibility' && k !== 'aiEdited');
    // The AI part of the check runs again only when a published story's words change (drafts autosave often).
    const aiFlags = !contentChanged
      ? current.flags.filter((f) => f.startsWith('ai:'))
      : current.state === 'published'
        ? await this.check.aiFlags(storyText(next))
        : [];
    const flags = [...riskyClaims(storyText(next)), ...aiFlags];
    const set: Partial<typeof lifeStories.$inferInsert> = { ...values, flags };
    if (current.state === 'published') {
      const state = stateOnEdit({ visibility: next.visibility, wasVisibility: current.visibility, contentChanged, flagged: flags.length > 0 });
      if (state === 'in_review') Object.assign(set, { state, submittedAt: new Date() });
    }
    // Leaving Everyone also leaves Story of the week.
    if (next.visibility !== 'everyone' || set.state === 'in_review') set.featuredAt = null;
    await this.db.update(lifeStories).set(set).where(eq(lifeStories.id, id));
    return this.get(viewerId, id);
  }

  /**
   * Deletes your story with its reads, marks, kind words, updates and
   * translations, and lists the photos in your own folder for the app to
   * delete with your token (never sample URLs).
   */
  async remove(viewerId: string, id: string): Promise<RemovedFiles> {
    const s = await this.own(viewerId, id);
    await this.db.delete(lifeStories).where(and(eq(lifeStories.id, id), eq(lifeStories.authorId, viewerId)));
    return {
      removed: true,
      files: ownFiles(viewerId, [
        { bucket: 'media', key: s.coverKey },
        ...s.sections.flatMap((x) => x.photos.map((p) => ({ bucket: 'media' as const, key: p.key }))),
      ]),
    };
  }

  /**
   * `POST /life-stories/:id/submit`: Everyone → in_review; Followers or Only
   * me → published, unless the risky-claims check flags it (then in_review).
   * Needs a title and two answered prompts (400 `story_incomplete`).
   */
  async submit(viewerId: string, id: string): Promise<LifeStory> {
    const s = await this.own(viewerId, id);
    if (s.state === 'removed') throw badRequest('story_removed', 'This story was removed by our team');
    if (s.state === 'in_review' || s.state === 'published') return this.get(viewerId, id);
    const missing = missingForSubmit(s);
    if (missing.length) throw badRequest('story_incomplete', 'Add a title and answer at least two prompts', { missing });
    const text = storyText(s);
    const flags = [...riskyClaims(text), ...(await this.check.aiFlags(text))];
    const state = stateOnSubmit(s.visibility, flags.length > 0);
    const now = new Date();
    await this.db
      .update(lifeStories)
      .set({
        state,
        flags,
        submittedAt: now,
        reviewNote: state === 'published' ? null : s.reviewNote,
        ...(state === 'published' ? { publishedAt: s.publishedAt ?? now } : {}),
      })
      .where(eq(lifeStories.id, id));
    return this.get(viewerId, id);
  }

  /** "This helped me" on or off. Notifies the author at most once per story a day (in their time zone). */
  async helped(viewerId: string, id: string, on: boolean): Promise<{ hasHelped: boolean }> {
    const s = await this.visible(viewerId, id);
    if (s.authorId === viewerId) throw badRequest('own_story', "You can't mark your own story");
    await this.db.transaction(async (tx) => {
      if (on) {
        const added = await tx.insert(lifeStoryReactions).values({ storyId: id, userId: viewerId, kind: 'helped' }).onConflictDoNothing().returning();
        if (!added.length) return;
        await tx.update(lifeStories).set({ helpedCount: sql`${lifeStories.helpedCount} + 1` }).where(eq(lifeStories.id, id));
        const [author] = await tx.select({ isDemo: users.isDemo, tz: users.timeZone }).from(users).where(eq(users.id, s.authorId));
        if (!author || author.isDemo) return;
        const [already] = await tx
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.userId, s.authorId),
              eq(notifications.kind, 'life_story_helped'),
              eq(notifications.targetId, id),
              sql`(${notifications.createdAt} at time zone ${author.tz})::date = (now() at time zone ${author.tz})::date`,
            ),
          )
          .limit(1);
        if (!already) {
          await tx.insert(notifications).values({ userId: s.authorId, actorId: viewerId, kind: 'life_story_helped', targetType: 'life_story', targetId: id });
        }
      } else {
        const removed = await tx
          .delete(lifeStoryReactions)
          .where(and(eq(lifeStoryReactions.storyId, id), eq(lifeStoryReactions.userId, viewerId), eq(lifeStoryReactions.kind, 'helped')))
          .returning();
        if (removed.length) await tx.update(lifeStories).set({ helpedCount: sql`greatest(0, ${lifeStories.helpedCount} - 1)` }).where(eq(lifeStories.id, id));
      }
    });
    return { hasHelped: on };
  }

  /** Records a read once per reader (the author's own reads are not counted). */
  async read(viewerId: string, id: string): Promise<void> {
    const s = await this.visible(viewerId, id);
    if (s.authorId === viewerId) return;
    await this.db.transaction(async (tx) => {
      const added = await tx.insert(lifeStoryReads).values({ storyId: id, readerId: viewerId }).onConflictDoNothing().returning();
      if (added.length) await tx.update(lifeStories).set({ readCount: sql`${lifeStories.readCount} + 1` }).where(eq(lifeStories.id, id));
    });
  }

  /** A private kind word to the author. Only they will see it. */
  async sendKindWord(viewerId: string, id: string, body: string): Promise<LifeStoryKindWord> {
    const s = await this.visible(viewerId, id);
    if (s.authorId === viewerId) throw badRequest('own_story', "You can't send a kind word to yourself");
    const row = await this.db.transaction(async (tx) => {
      const [k] = await tx.insert(lifeStoryKindWords).values({ storyId: id, fromId: viewerId, body }).returning();
      await tx.update(lifeStories).set({ kindWordCount: sql`${lifeStories.kindWordCount} + 1` }).where(eq(lifeStories.id, id));
      const [author] = await tx.select({ isDemo: users.isDemo }).from(users).where(eq(users.id, s.authorId));
      if (author && !author.isDemo) {
        await tx.insert(notifications).values({ userId: s.authorId, actorId: viewerId, kind: 'life_story_kind_word', targetType: 'life_story', targetId: id });
      }
      return k!;
    });
    const [from] = await this.db.select(userSummaryColumns).from(users).leftJoin(experts, eq(experts.userId, users.id)).where(eq(users.id, viewerId));
    return { id: row.id, from: toUserSummary(from!), body: row.body, createdAt: row.createdAt.toISOString() };
  }

  /**
   * "Help me shape this": tidies the member's words and suggests a title and
   * summary. Grounded: a part that adds a number, date, name or risky claim
   * the member never wrote is retried once, then falls back to their own
   * words. Never saved; the composer decides. 503 `ai_unavailable` when AI is off.
   */
  async shape(viewerId: string, input: ShapeLifeStoryInput): Promise<ShapedLifeStory> {
    const original = [input.title, ...input.sections.map((s) => s.body)].join('\n');
    const prompt = JSON.stringify({
      title: input.title,
      sections: input.sections.map((s) => ({ promptKey: s.promptKey, heading: orderedSections([{ ...s, photos: [] }])[0]?.heading ?? '', body: s.body })),
    });
    const ask = async (note?: string): Promise<ShapedReply | null> => {
      try {
        const raw = await this.ai.writeShort(viewerId, {
          system: note ? `${SHAPE_SYSTEM_PROMPT}\n${note}` : SHAPE_SYSTEM_PROMPT,
          prompt,
          maxTokens: 2500,
          timeoutMs: 45_000,
        });
        return parseShaped(raw);
      } catch (err) {
        if (err instanceof AppError) throw err;
        this.logger.warn(`Story shaping failed: ${(err as Error).name}`);
        return null;
      }
    };

    const first = await ask();
    if (!first) throw unavailable('ai_unavailable', "Writing help isn't available right now.");
    let result = this.checkShaped(input, original, first);
    if (result.added.length) {
      const second = await ask(shapeCorrection(result.added));
      if (second) {
        const retry = this.checkShaped(input, original, second);
        // Parts that passed the first time stay; the retry only fills the parts that didn't.
        const was = result;
        result = {
          added: retry.added,
          title: was.okTitle ? was.title : retry.title,
          okTitle: was.okTitle || retry.okTitle,
          summary: was.okSummary ? was.summary : retry.summary,
          okSummary: was.okSummary || retry.okSummary,
          sections: input.sections.map((_, i) => (was.okSections[i] ? was.sections[i]! : retry.sections[i]!)),
          okSections: input.sections.map((_, i) => was.okSections[i]! || retry.okSections[i]!),
        };
      }
    }
    return {
      title: result.okTitle ? result.title : input.title,
      summary: result.okSummary ? result.summary : firstSentence(input.sections[0]?.body ?? ''),
      sections: input.sections.map((s, i) => ({ promptKey: s.promptKey, body: result.okSections[i] ? result.sections[i]!.body : s.body })),
    };
  }

  /** Which parts of a model answer only reshape the member's words (no new numbers, names or claims). */
  private checkShaped(input: ShapeLifeStoryInput, original: string, reply: ShapedReply) {
    const added: string[] = [];
    const check = (text: string, max: number) => {
      const t = text.trim();
      if (!t || t.length > max) return false;
      const extra = newFacts(original, t);
      added.push(...extra);
      return extra.length === 0;
    };
    const title = reply.title.trim();
    const summary = reply.summary.trim();
    const sections = input.sections.map((s) => {
      const found = reply.sections.find((x) => x.promptKey === s.promptKey);
      return { promptKey: s.promptKey, body: (found?.body ?? '').trim() };
    });
    const okTitle = check(title, 120);
    const okSummary = check(summary, 240);
    const okSections = sections.map((s) => check(s.body, 4000));
    return { added: [...new Set(added)], title, okTitle, summary, okSummary, sections, okSections };
  }

  // ================================================================ updates

  /**
   * `POST /life-stories/:id/updates`: a chapter added to your published
   * story. For Everyone (or when the check flags it) a moderator reads it
   * first; otherwise it is published at once and readers who said the story
   * helped them are told (at most once per story a day).
   */
  async addUpdate(viewerId: string, id: string, input: LifeStoryUpdateInput): Promise<LifeStoryUpdate> {
    const s = await this.own(viewerId, id);
    if (s.state !== 'published') throw badRequest('not_published', 'You can add updates once your story is published');
    const [n] = await this.db.select({ n: sql<number>`count(*)::int` }).from(lifeStoryUpdates).where(eq(lifeStoryUpdates.storyId, id));
    if ((n?.n ?? 0) >= MAX_UPDATES) throw badRequest('too_many_updates', `A story can have up to ${MAX_UPDATES} updates`);
    const text = `${input.title}\n${input.body}`;
    const flags = [...riskyClaims(text), ...(await this.check.aiFlags(text))];
    const state = updateStateOnCreate(s.visibility, flags.length > 0);
    const now = new Date();
    const row = await this.db.transaction(async (tx) => {
      const [u] = await tx
        .insert(lifeStoryUpdates)
        .values({ storyId: id, title: input.title, body: input.body, state, flags, publishedAt: state === 'published' ? now : null })
        .returning();
      if (state === 'published') await this.notifyHelpers(tx, s);
      return u!;
    });
    return toUpdate(row, true);
  }

  /** Deletes one of your story's updates (404 for anyone else's). */
  async deleteUpdate(viewerId: string, id: string, updateId: string): Promise<void> {
    await this.own(viewerId, id);
    const gone = await this.db
      .delete(lifeStoryUpdates)
      .where(and(eq(lifeStoryUpdates.id, updateId), eq(lifeStoryUpdates.storyId, id)))
      .returning({ id: lifeStoryUpdates.id });
    if (!gone.length) throw notFound('Update');
  }

  /** `GET /admin/life-story-updates`: updates waiting for review, oldest first, with why. */
  async updatesForReview(): Promise<AdminStoryUpdateItem[]> {
    const rows = await this.db
      .select({ u: lifeStoryUpdates, storyTitle: lifeStories.title, author: userSummaryColumns })
      .from(lifeStoryUpdates)
      .innerJoin(lifeStories, eq(lifeStories.id, lifeStoryUpdates.storyId))
      .innerJoin(users, eq(users.id, lifeStories.authorId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(and(eq(lifeStoryUpdates.state, 'in_review'), isNull(users.deletedAt)))
      .orderBy(asc(lifeStoryUpdates.createdAt), asc(lifeStoryUpdates.id))
      .limit(200);
    return rows.map((r) => ({ storyId: r.u.storyId, storyTitle: r.storyTitle, author: toUserSummary(r.author), update: toUpdate(r.u, true), flags: reviewFlags(r.u.flags) }));
  }

  /**
   * A moderator's decision on an update in review: `approve` (published;
   * helpers of a published story are told) or `needs_changes` (with a note
   * the author sees; required). Audited.
   */
  async decideUpdate(actorId: string, updateId: string, input: UpdateDecisionInput): Promise<AdminStoryUpdateItem> {
    const [row] = await this.db
      .select({ u: lifeStoryUpdates, s: lifeStories })
      .from(lifeStoryUpdates)
      .innerJoin(lifeStories, eq(lifeStories.id, lifeStoryUpdates.storyId))
      .where(eq(lifeStoryUpdates.id, updateId));
    if (!row) throw notFound('Update');
    if (row.u.state !== 'in_review') throw badRequest('invalid_transition', `An update that is ${row.u.state.replace('_', ' ')} cannot be decided`);
    if (input.decision === 'needs_changes' && !input.note) throw badRequest('note_required', 'Tell the author what to change');
    const now = new Date();
    await this.db.transaction(async (tx) => {
      const reviewed = { reviewedBy: actorId, reviewedAt: now };
      if (input.decision === 'approve') {
        await tx
          .update(lifeStoryUpdates)
          .set({ ...reviewed, state: 'published', publishedAt: now, reviewNote: null })
          .where(eq(lifeStoryUpdates.id, updateId));
        if (row.s.state === 'published') await this.notifyHelpers(tx, row.s);
      } else {
        await tx
          .update(lifeStoryUpdates)
          .set({ ...reviewed, state: 'needs_changes', reviewNote: input.note! })
          .where(eq(lifeStoryUpdates.id, updateId));
      }
      await tx.insert(adminAudit).values({ actorId, action: `life_story_update.${input.decision}`, targetType: 'life_story_update', targetId: updateId, detail: { storyId: row.s.id, note: input.note ?? null } });
    });
    const [fresh] = await this.db
      .select({ u: lifeStoryUpdates, author: userSummaryColumns })
      .from(lifeStoryUpdates)
      .innerJoin(lifeStories, eq(lifeStories.id, lifeStoryUpdates.storyId))
      .innerJoin(users, eq(users.id, lifeStories.authorId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(eq(lifeStoryUpdates.id, updateId));
    return { storyId: row.s.id, storyTitle: row.s.title, author: toUserSummary(fresh!.author), update: toUpdate(fresh!.u, true), flags: reviewFlags(fresh!.u.flags) };
  }

  /**
   * Tells readers who said the story helped them that it has a new update:
   * not the author, not sample members, no block either way, only readers
   * who can still read it, and at most once per story a day in each reader's time zone.
   */
  private async notifyHelpers(tx: Tx, s: StoryRow) {
    const [author] = await tx.select({ isPrivate: users.isPrivate }).from(users).where(eq(users.id, s.authorId));
    if (!author || s.visibility === 'only_me') return;
    const following = sql`exists (select 1 from ${follows} f where f.follower_id = r.user_id and f.followee_id = ${s.authorId} and f.status = 'accepted')`;
    const canRead = s.visibility === 'followers' || author.isPrivate ? following : sql`true`;
    await tx.execute(sql`
      insert into ${notifications} (user_id, actor_id, kind, target_type, target_id)
      select r.user_id, ${s.authorId}::uuid, 'life_story_update', 'life_story', ${s.id}::uuid
      from ${lifeStoryReactions} r
      join ${users} u on u.id = r.user_id
      where r.story_id = ${s.id} and r.kind = 'helped' and r.user_id <> ${s.authorId}
        and not u.is_demo and u.deleted_at is null and u.suspended_at is null
        and ${canRead}
        and not exists (select 1 from ${blocks} b where (b.blocker_id = r.user_id and b.blocked_id = ${s.authorId}) or (b.blocker_id = ${s.authorId} and b.blocked_id = r.user_id))
        and not exists (
          select 1 from ${notifications} n
          where n.user_id = r.user_id and n.kind = 'life_story_update' and n.target_id = ${s.id}
            and (n.created_at at time zone u.time_zone)::date = (now() at time zone u.time_zone)::date
        )`);
  }

  // ================================================================ translation and insights

  /**
   * `POST /life-stories/:id/translate`: the story (title, summary, sections
   * and published updates) in another language, by AI, cached per language
   * until the words change. Grounded: every part must keep exactly the
   * original's numbers; a part that doesn't is asked for once more, then the
   * request fails (503 `translation_failed`) rather than show changed facts.
   * 503 `ai_unavailable` when AI is off; 400 `invalid_language` / `same_language`.
   */
  async translate(viewerId: string, id: string, language: string): Promise<TranslatedLifeStory> {
    if (!this.check.aiEnabled) throw unavailable('ai_unavailable', "Translation isn't available right now.");
    // The phone sends `es` or `en-GB`: translations are made and cached per base language.
    const tag = normalizeLanguage(language);
    const lang = tag ? primaryLanguage(tag) : null;
    const target = lang ? languageName(lang) : null;
    if (!lang || !target) throw badRequest('invalid_language', 'Choose a language to translate into');
    const s = await this.visible(viewerId, id);
    if (lang === primaryLanguage(s.language)) throw badRequest('same_language', 'This story is already in that language');
    const from = languageName(primaryLanguage(s.language)) ?? s.language;
    const updates = await this.db
      .select()
      .from(lifeStoryUpdates)
      .where(and(eq(lifeStoryUpdates.storyId, id), eq(lifeStoryUpdates.state, 'published')))
      .orderBy(asc(lifeStoryUpdates.createdAt), asc(lifeStoryUpdates.id));
    const source: TranslationSource = {
      title: s.title,
      summary: s.summary,
      sections: orderedSections(s.sections).map((x) => ({ promptKey: x.promptKey, heading: x.heading, body: x.body })),
      updates: updates.map((u) => ({ id: u.id, title: u.title, body: u.body })),
    };
    const hash = createHash('sha256').update(JSON.stringify(source)).digest('hex');
    const [cached] = await this.db
      .select()
      .from(lifeStoryTranslations)
      .where(and(eq(lifeStoryTranslations.storyId, id), eq(lifeStoryTranslations.language, lang)));
    if (cached && cached.contentHash === hash) return cached.payload;

    const ask = async (note?: string) => {
      try {
        const raw = await this.ai.writeShort(viewerId, {
          system: note ? `${translateSystemPrompt(target, from)}\n${note}` : translateSystemPrompt(target, from),
          prompt: JSON.stringify(source),
          maxTokens: 6000,
          timeoutMs: 60_000,
        });
        return parseTranslated(raw);
      } catch (err) {
        if (err instanceof AppError) throw err;
        this.logger.warn(`Story translation failed: ${(err as Error).name}`);
        return null;
      }
    };
    const first = checkTranslation(source, await ask());
    let ok = first.ok;
    if (first.bad.length) {
      const retry = checkTranslation(
        source,
        await ask(`Correction: some parts of your previous answer were missing or changed a number (${first.bad.slice(0, 8).join(', ')}). Keep every number exactly as written.`),
      );
      ok = new Map([...retry.ok, ...first.ok]);
      if (retry.bad.some((k) => !first.ok.has(k))) throw unavailable('translation_failed', "We couldn't translate this story right now.");
    }
    const payload: TranslatedLifeStory = {
      language: lang,
      note: `Translated from ${from} with AI`,
      title: ok.get('title') ?? '',
      summary: ok.get('summary') ?? '',
      sections: source.sections.map((x) => ({ promptKey: x.promptKey, heading: ok.get(`section:${x.promptKey}:heading`) ?? x.heading, body: ok.get(`section:${x.promptKey}`) ?? '' })),
      updates: source.updates.map((u) => ({ id: u.id, title: ok.get(`update:${u.id}:title`) ?? '', body: ok.get(`update:${u.id}`) ?? '' })),
    };
    await this.db
      .insert(lifeStoryTranslations)
      .values({ storyId: id, language: lang, contentHash: hash, payload })
      .onConflictDoUpdate({ target: [lifeStoryTranslations.storyId, lifeStoryTranslations.language], set: { contentHash: hash, payload, createdAt: new Date() } });
    return payload;
  }

  /** `GET /life-stories/:id/insights`: your story's reads (by day, last 14 days in your time zone), helped, inspired and kind words. */
  async insightsOf(viewerId: string, id: string): Promise<LifeStoryInsights> {
    const s = await this.own(viewerId, id);
    const [me] = await this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, viewerId));
    const tz = me?.tz ?? 'UTC';
    const today = localDateOf(new Date(), tz);
    const from = addDays(today, -(INSIGHT_DAYS - 1));
    const day = sql<string>`to_char(${lifeStoryReads.readAt} at time zone ${tz}, 'YYYY-MM-DD')`;
    const [byDay, inspired] = await Promise.all([
      this.db
        .select({ d: day, n: sql<number>`count(*)::int` })
        .from(lifeStoryReads)
        .where(and(eq(lifeStoryReads.storyId, id), gte(lifeStoryReads.readAt, new Date(Date.now() - (INSIGHT_DAYS + 1) * 86_400_000))))
        // By position: the time zone is a parameter, so the expression can't be repeated here.
        .groupBy(sql`1`),
      this.inspired(s),
    ]);
    const readsByDay: DayCount[] = Array.from({ length: INSIGHT_DAYS }, (_, i) => {
      const date = addDays(from, i);
      return { date, n: byDay.find((x) => x.d === date)?.n ?? 0 };
    });
    return {
      reads: s.readCount,
      helped: s.helpedCount,
      inspired,
      kindWords: s.kindWordCount,
      readsByDay,
      summary: storyInsightsSummary({
        published: s.state === 'published',
        reads: s.readCount,
        helped: s.helpedCount,
        inspired,
        kindWords: s.kindWordCount,
        onlyHelpedTitle: s.helped.length === 1 ? s.helped[0]!.title : null,
      }),
    };
  }

  // ================================================================ moderation

  /** `GET /admin/life-stories?state=`: stories in a state, oldest submitted first, with why they are there. */
  async forReview(moderatorId: string, state: StoryRow['state']): Promise<AdminLifeStoryItem[]> {
    const rows = await this.rows(moderatorId, eq(lifeStories.state, state), [asc(lifeStories.submittedAt), asc(lifeStories.id)], 200);
    const ids = rows.map((r) => r.s.id);
    const open = ids.length
      ? await this.db
          .select({ id: reports.targetId, n: sql<number>`count(*)::int` })
          .from(reports)
          .where(and(eq(reports.targetType, 'life_story'), inArray(reports.targetId, ids), eq(reports.state, 'open')))
          .groupBy(reports.targetId)
      : [];
    return Promise.all(
      rows.map(async (r) => ({
        story: await this.toStory(r, moderatorId, true),
        flags: reviewFlags(r.s.flags, { openReports: open.find((o) => o.id === r.s.id)?.n ?? 0 }),
        submittedAt: iso(r.s.submittedAt),
      })),
    );
  }

  /**
   * A moderator's decision: approve (in review → published), needs_changes
   * (with a note for the author), feature / unfeature (published stories for
   * Everyone) or remove. Each is audited and the author is told (except removal).
   */
  async decide(actorId: string, id: string, input: LifeStoryDecisionInput): Promise<LifeStory> {
    const [s] = await this.db.select().from(lifeStories).where(eq(lifeStories.id, id));
    if (!s) throw notFound('Story');
    const now = new Date();
    let set: Partial<typeof lifeStories.$inferInsert> = {};
    let notify: string | null = null;
    switch (input.decision) {
      case 'approve':
        if (s.state !== 'in_review') throw badRequest('invalid_transition', `A ${s.state} story cannot be approved`);
        set = { state: 'published', approvedAt: s.visibility === 'everyone' ? now : s.approvedAt, publishedAt: s.publishedAt ?? now, reviewNote: null };
        notify = 'life_story_published';
        break;
      case 'needs_changes':
        if (!input.note) throw badRequest('note_required', 'Tell the author what to change');
        if (s.state !== 'in_review' && s.state !== 'published') throw badRequest('invalid_transition', `A ${s.state} story cannot be sent back`);
        set = { state: 'needs_changes', reviewNote: input.note, featuredAt: null };
        notify = 'life_story_needs_changes';
        break;
      case 'feature':
        if (s.state !== 'published' || s.visibility !== 'everyone' || !s.approvedAt) throw badRequest('not_published', 'Only published stories for Everyone can be featured');
        set = { featuredAt: now };
        notify = 'life_story_featured';
        break;
      case 'unfeature':
        set = { featuredAt: null };
        break;
      case 'remove':
        set = { state: 'removed', featuredAt: null, reviewNote: input.note ?? s.reviewNote };
        break;
    }
    await this.db.transaction(async (tx) => {
      await tx
        .update(lifeStories)
        .set({ ...set, reviewedBy: actorId, reviewedAt: now })
        .where(eq(lifeStories.id, id));
      const [author] = await tx.select({ isDemo: users.isDemo }).from(users).where(eq(users.id, s.authorId));
      if (notify && author && !author.isDemo) {
        await tx.insert(notifications).values({ userId: s.authorId, kind: notify, targetType: 'life_story', targetId: id });
      }
      await tx.insert(adminAudit).values({ actorId, action: `life_story.${input.decision}`, targetType: 'life_story', targetId: id, detail: { from: s.state, note: input.note ?? null } });
    });
    const [row] = await this.rows(actorId, eq(lifeStories.id, id), [], 1);
    return this.toStory(row!, actorId, true);
  }

  // ================================================================ internals

  /** Explore lists: published for Everyone, approved, public accounts only, no block either way. Expects `users` joined. */
  private listed(viewerId: string): SQL {
    return and(
      eq(lifeStories.state, 'published'),
      eq(lifeStories.visibility, 'everyone'),
      isNotNull(lifeStories.approvedAt),
      eq(users.isPrivate, false),
      isNull(users.deletedAt),
      isNull(users.suspendedAt),
      notBlocked(viewerId, lifeStories.authorId),
    )!;
  }

  /** One story: yours in any state; others' when published, visible to you (as posts) and, for Everyone, approved. */
  private readable(viewerId: string): SQL {
    return or(
      eq(lifeStories.authorId, viewerId),
      and(
        eq(lifeStories.state, 'published'),
        isNull(users.deletedAt),
        isNull(users.suspendedAt),
        visibleTo(viewerId, lifeStories.authorId, lifeStories.visibility, users.isPrivate),
        or(ne(lifeStories.visibility, 'everyone'), isNotNull(lifeStories.approvedAt)),
      ),
    )!;
  }

  private async rows(viewerId: string, where: SQL, orderBy: SQL[], limit: number): Promise<Loaded[]> {
    return this.db
      .select({
        s: lifeStories,
        author: userSummaryColumns,
        authorPrivacy: users.profilePrivacy,
        authorJoined: users.createdAt,
        birthYear: healthProfiles.birthYear,
        following: sql<boolean>`exists (select 1 from ${follows} f where f.follower_id = ${viewerId} and f.followee_id = ${lifeStories.authorId} and f.status = 'accepted')`,
        hasHelped: sql<boolean>`exists (select 1 from ${lifeStoryReactions} r where r.story_id = ${lifeStories.id} and r.user_id = ${viewerId} and r.kind = 'helped')`,
      })
      .from(lifeStories)
      .innerJoin(users, eq(users.id, lifeStories.authorId))
      .leftJoin(experts, eq(experts.userId, lifeStories.authorId))
      .leftJoin(healthProfiles, eq(healthProfiles.userId, lifeStories.authorId))
      .where(where)
      .orderBy(...orderBy)
      .limit(limit);
  }

  /** Milestones the viewer may see: the author's Records and Insights privacy (moderators see all). */
  private milestonesFor(r: Loaded, viewerId: string, moderator = false): StoredLifeStoryMilestone[] {
    if (moderator) return r.s.milestones;
    const privacy = normalizePrivacy(r.authorPrivacy);
    const viewer = { self: r.s.authorId === viewerId, following: r.following };
    return r.s.milestones.filter((m) => m.section == null || sectionVisible(privacy[m.section], viewer));
  }

  private toCard(r: Loaded, viewerId: string, moderator = false): LifeStoryCard {
    const s = r.s;
    return {
      id: s.id,
      author: {
        ...toUserSummary(r.author),
        place: s.place || null,
        ageRange: s.showAgeRange ? ageRange(r.birthYear, new Date().getUTCFullYear()) : null,
        memberSince: r.authorJoined.toISOString().slice(0, 10),
      },
      title: s.title,
      summary: s.summary,
      coverUrl: mediaUrl(s.coverKey),
      theme: s.theme,
      readMinutes: readMinutes(s),
      quote: quoteOf(s.sections),
      highlight: highlightOf(this.milestonesFor(r, viewerId, moderator)),
      publishedAt: iso(s.publishedAt),
      featured: s.featuredAt != null,
      isDemo: s.isDemo,
    };
  }

  private async toStory(r: Loaded, viewerId: string, moderator = false): Promise<LifeStory> {
    const s = r.s;
    const isMine = s.authorId === viewerId;
    // Readers see published updates only; the author and moderators see every one, with its state.
    const updates = await this.db
      .select()
      .from(lifeStoryUpdates)
      .where(and(eq(lifeStoryUpdates.storyId, s.id), isMine || moderator ? undefined : eq(lifeStoryUpdates.state, 'published')))
      .orderBy(asc(lifeStoryUpdates.createdAt), asc(lifeStoryUpdates.id));
    return {
      ...this.toCard(r, viewerId, moderator),
      sections: orderedSections(s.sections).map((x) => ({
        promptKey: x.promptKey,
        heading: x.heading,
        body: x.body,
        photos: x.photos.map((p) => ({ url: mediaUrl(p.key) ?? '', caption: p.caption, alt: p.alt, beforeAfter: p.beforeAfter })).filter((p) => p.url),
      })),
      milestones: this.milestonesFor(r, viewerId, moderator).map(stripSection),
      helped: s.helped.map(({ key: _key, ...h }) => h),
      contentNote: s.contentNote,
      language: s.language,
      visibility: s.visibility,
      state: s.state,
      aiEdited: s.aiEdited,
      hasHelped: r.hasHelped,
      isMine,
      mine: isMine
        ? {
            reviewNote: s.reviewNote,
            reads: s.readCount,
            helpedCount: s.helpedCount,
            inspiredCount: await this.inspired(s),
            kindWords: s.kindWordCount,
            submittedAt: iso(s.submittedAt),
          }
        : null,
      updates: updates.map((u) => toUpdate(u, isMine || moderator)),
      canTranslate: this.check.aiEnabled,
      updatedAt: s.updatedAt.toISOString(),
    };
  }

  /** Readers who started one of the helped items after reading. */
  private async inspired(s: StoryRow): Promise<number> {
    const items: Startable[] = s.helped.map((h) => ({ type: h.type, id: h.id }));
    if (!items.length) return 0;
    const [row] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(lifeStoryReads)
      .where(and(eq(lifeStoryReads.storyId, s.id), startedAfter(items, lifeStoryReads.readerId, lifeStoryReads.readAt)));
    return row?.n ?? 0;
  }

  /** The story when the viewer may read it (as `get`); 404 otherwise. */
  private async visible(viewerId: string, id: string): Promise<StoryRow> {
    const [row] = await this.db
      .select({ s: lifeStories })
      .from(lifeStories)
      .innerJoin(users, eq(users.id, lifeStories.authorId))
      .where(and(eq(lifeStories.id, id), this.readable(viewerId)));
    if (!row) throw notFound('Story');
    return row.s;
  }

  /** Your own story; anyone else's id is 404. */
  private async own(viewerId: string, id: string): Promise<StoryRow> {
    const [s] = await this.db
      .select()
      .from(lifeStories)
      .where(and(eq(lifeStories.id, id), eq(lifeStories.authorId, viewerId)));
    if (!s) throw notFound('Story');
    return s;
  }

  /** Columns to write for the fields sent: keys checked, sections tidied, milestones and helped items re-checked and snapshotted. */
  private async prepare(viewerId: string, input: UpdateLifeStoryInput, current: StoryRow | null): Promise<Partial<typeof lifeStories.$inferInsert>> {
    const out: Partial<typeof lifeStories.$inferInsert> = {};
    if (input.title !== undefined) out.title = input.title;
    if (input.summary !== undefined) out.summary = input.summary;
    if (input.theme !== undefined) out.theme = input.theme;
    if (input.visibility !== undefined) out.visibility = input.visibility;
    if (input.place !== undefined) out.place = input.place || null;
    if (input.showAgeRange !== undefined) out.showAgeRange = input.showAgeRange;
    if (input.contentNote !== undefined) out.contentNote = input.contentNote || null;
    // Once a suggestion was used, the story stays "Edited with AI help".
    if (input.aiEdited !== undefined) out.aiEdited = input.aiEdited || (current?.aiEdited ?? false);
    // Keys the story already holds (an edit sends them back, sample https URLs included) are kept as they are;
    // anything new must be the member's own `life_story` upload. A full public URL is read as its key.
    const held = new Set([current?.coverKey, ...(current?.sections ?? []).flatMap((x) => x.photos.map((p) => p.key))].filter((k): k is string => !!k));
    const photoKey = (raw: string) => {
      const key = asMediaKey(raw);
      if (!held.has(key)) assertOwnMediaKey(viewerId, key, 'life_story');
      return key;
    };
    if (input.coverKey !== undefined) out.coverKey = input.coverKey ? photoKey(input.coverKey) : null;
    if (input.sections !== undefined) {
      const seen = new Set<string>();
      const sections: StoredLifeStorySection[] = [];
      for (const s of input.sections) {
        if (seen.has(s.promptKey)) continue;
        seen.add(s.promptKey);
        sections.push({ promptKey: s.promptKey, body: s.body, photos: s.photos.map((p) => ({ key: photoKey(p.key), caption: p.caption, alt: p.alt, beforeAfter: p.beforeAfter })) });
      }
      out.sections = sections;
    }
    if (input.milestoneKeys !== undefined || input.helpedKeys !== undefined) {
      const { milestones, helped } = await this.loadCandidates(viewerId);
      if (input.milestoneKeys !== undefined) {
        // Re-checked and snapshotted again; a milestone no longer in the records is dropped.
        const keys = new Set(input.milestoneKeys);
        out.milestones = milestones.filter((m) => keys.has(m.key));
      }
      if (input.helpedKeys !== undefined) {
        // Current candidates first; an item already on the story that is no longer a candidate (`type:id`) stays.
        const keys = new Set(input.helpedKeys);
        const fresh = helped.filter((h) => keys.has(h.key));
        const kept = (current?.helped ?? []).filter((h) => keys.has(h.key) && !fresh.some((f) => f.key === h.key));
        const order = [...keys];
        out.helped = [...fresh, ...kept].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
      }
    }
    return out;
  }

  /** Your status for the Explore row and your profile. */
  private async status(viewerId: string): Promise<MyLifeStoryStatus> {
    const [[s], acts] = await Promise.all([
      this.db
        .select({ id: lifeStories.id, state: lifeStories.state, reads: lifeStories.readCount, helped: lifeStories.helpedCount, updatedAt: lifeStories.updatedAt })
        .from(lifeStories)
        .where(eq(lifeStories.authorId, viewerId)),
      this.db
        .selectDistinct({ localDate: activities.localDate })
        .from(activities)
        .where(and(eq(activities.ownerId, viewerId), isNull(activities.deletedAt))),
    ]);
    const journey = journeyOf(acts);
    return {
      storyId: s?.id ?? null,
      state: s?.state ?? 'none',
      activeDays: journey.activeDays,
      since: journey.since,
      eligible: journey.activeDays >= LIFE_STORY_INVITE_ACTIVE_DAYS,
      reads: s?.reads ?? 0,
      helpedCount: s?.helped ?? 0,
      updatedAt: iso(s?.updatedAt),
    };
  }

  /**
   * "Stories like yours": the first theme that matches you and has stories
   * (new members, runners, strength, your goal, over 50, mind), else the most
   * read. Your own story and the featured one are left out.
   */
  private async forYou(viewerId: string, featuredId: string | null): Promise<LifeStoriesHome['forYou']> {
    const since = new Date(Date.now() - 90 * 86_400_000);
    const [sports, [profile], [total]] = await Promise.all([
      this.db
        .selectDistinct({ sport: activities.sport })
        .from(activities)
        .where(and(eq(activities.ownerId, viewerId), isNull(activities.deletedAt), gte(activities.startedAt, since))),
      this.db.select({ goal: healthProfiles.goal, birthYear: healthProfiles.birthYear }).from(healthProfiles).where(eq(healthProfiles.userId, viewerId)),
      this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(activities)
        .where(and(eq(activities.ownerId, viewerId), isNull(activities.deletedAt))),
    ]);
    const did = new Set(sports.map((s) => s.sport as Sport));
    const age = profile?.birthYear ? new Date().getUTCFullYear() - profile.birthYear : null;
    const wanted: [LifeStoryTheme, string][] = [];
    if ((total?.n ?? 0) < 10) wanted.push(['first_steps', 'For people starting out']);
    if (['run', 'trail_run', 'treadmill'].some((x) => did.has(x as Sport))) wanted.push(['running', 'Because you run']);
    if (['gym', 'strength', 'calisthenics', 'hiit', 'circuit'].some((x) => did.has(x as Sport)) || profile?.goal === 'build_strength') {
      wanted.push(['strength', 'Because you train strength']);
    }
    if (profile?.goal === 'lose_weight') wanted.push(['weight_health', 'Because of your goal']);
    if (profile?.goal === 'build_consistency') wanted.push(['comebacks', 'Because you want to keep going']);
    if (age != null && age >= 50) wanted.push(['over_50', 'Stories from people over 50']);
    if (['yoga', 'meditation', 'breathwork'].some((x) => did.has(x as Sport)) || profile?.goal === 'reduce_stress') wanted.push(['mind', 'Because you look after your mind']);

    const notThese = and(ne(lifeStories.authorId, viewerId), featuredId ? ne(lifeStories.id, featuredId) : undefined);
    for (const [theme, reason] of wanted) {
      const rows = await this.rows(viewerId, and(this.listed(viewerId), notThese, eq(lifeStories.theme, theme))!, [desc(lifeStories.publishedAt), desc(lifeStories.id)], FOR_YOU_SIZE);
      if (rows.length) return { reason, items: rows.map((r) => this.toCard(r, viewerId)) };
    }
    const rows = await this.rows(viewerId, and(this.listed(viewerId), notThese)!, [desc(lifeStories.readCount), desc(lifeStories.publishedAt), desc(lifeStories.id)], FOR_YOU_SIZE);
    return { reason: 'Most read stories', items: rows.map((r) => this.toCard(r, viewerId)) };
  }

  /** Milestones and helped candidates from your own records (no body data). */
  private async loadCandidates(viewerId: string): Promise<{ milestones: StoredLifeStoryMilestone[]; helped: StoredLifeStoryHelped[]; journey: { activeDays: number; since: string | null } }> {
    const [me] = await this.db.select({ createdAt: users.createdAt, tz: users.timeZone }).from(users).where(eq(users.id, viewerId));
    const tz = me?.tz ?? 'UTC';
    const today = localDateOf(new Date(), tz);
    const [acts, enrolled, members, entries, runs, progress, pactRows, marathonRows, winRows] = await Promise.all([
      this.db
        .select({
          id: activities.id,
          sport: activities.sport,
          startedAt: activities.startedAt,
          localDate: activities.localDate,
          distanceM: activities.distanceM,
          elevationGainM: activities.elevationGainM,
          bestEfforts: activities.bestEfforts,
          movingSeconds: activities.movingSeconds,
          trustLevel: activities.trustLevel,
          proofFlags: activities.proofFlags,
          verification: activities.verification,
        })
        .from(activities)
        .where(and(eq(activities.ownerId, viewerId), isNull(activities.deletedAt))),
      this.db
        .select({ e: enrolments, slug: clubs.slug, name: clubs.name, goal: clubs.goal, days: programs.durationDays })
        .from(enrolments)
        .innerJoin(clubs, eq(clubs.id, enrolments.clubId))
        .innerJoin(programs, eq(programs.id, enrolments.programId))
        .where(and(eq(enrolments.userId, viewerId), eq(clubs.state, 'published')))
        .orderBy(asc(enrolments.createdAt)),
      this.db
        .select({ clubId: clubs.id, slug: clubs.slug, name: clubs.name, goal: clubs.goal })
        .from(clubMembers)
        .innerJoin(clubs, eq(clubs.id, clubMembers.clubId))
        .where(and(eq(clubMembers.userId, viewerId), eq(clubs.state, 'published')))
        .orderBy(asc(clubMembers.joinedAt)),
      this.db
        .select({ id: challenges.id, slug: challenges.slug, title: challenges.title, organiser: challenges.organiser })
        .from(challengeEntries)
        .innerJoin(challenges, eq(challenges.id, challengeEntries.challengeId))
        .where(and(eq(challengeEntries.userId, viewerId), eq(challenges.state, 'published')))
        .orderBy(asc(challengeEntries.joinedAt)),
      this.db
        .select({ defId: challengeDefs.id, title: challengeDefs.title, state: challengeRuns.state })
        .from(challengeRuns)
        .innerJoin(challengeDefs, eq(challengeDefs.id, challengeRuns.defId))
        // Weight and body challenges never travel into a story.
        .where(and(eq(challengeRuns.userId, viewerId), eq(challengeDefs.bodyData, false), ne(challengeRuns.state, 'left')))
        .orderBy(asc(challengeRuns.createdAt)),
      this.db
        .select({ id: courses.id, slug: courses.slug, title: courses.title, craft: courses.craft, finishedAt: courseProgress.finishedAt })
        .from(courseProgress)
        .innerJoin(courses, eq(courses.id, courseProgress.courseId))
        .where(and(eq(courseProgress.userId, viewerId), eq(courses.state, 'published')))
        .orderBy(asc(courseProgress.startedAt)),
      this.db
        .select({ id: pacts.id, name: pacts.name, daysPerWeek: pacts.daysPerWeek })
        .from(pactMembers)
        .innerJoin(pacts, eq(pacts.id, pactMembers.pactId))
        .where(eq(pactMembers.userId, viewerId)),
      this.db
        .select({
          id: web3Marathons.id,
          slug: web3Marathons.slug,
          title: web3Marathons.title,
          endsAt: web3Marathons.endsAt,
          settledAt: web3Marathons.settledAt,
          rank: web3MarathonEntries.rank,
          completed: web3MarathonEntries.completed,
          entrants: sql<number>`(select count(*)::int from ${web3MarathonEntries} e2 where e2.marathon_id = ${web3Marathons.id})`,
        })
        .from(web3MarathonEntries)
        .innerJoin(web3Marathons, eq(web3Marathons.id, web3MarathonEntries.marathonId))
        .where(eq(web3MarathonEntries.userId, viewerId)),
      this.db
        .select({ id: wins.id, title: wins.title, completedOn: wins.completedOn })
        .from(wins)
        .where(and(eq(wins.userId, viewerId), eq(wins.kind, 'personal'), eq(wins.bodyData, false))),
    ]);

    // A finished programme: completed, or active and past its last day (as the club pages read it).
    const clubsFinished = enrolled.flatMap(({ e, name, days }) => {
      const tzToday = localDateOf(new Date(), e.timeZone);
      const done = e.state === 'completed' || (e.state === 'active' && programDay(e.startLocalDate, tzToday) > days);
      if (!done) return [];
      const lastDay = addDays(e.startLocalDate, Math.max(0, days - 1));
      return [{ enrolmentId: e.id, name, days, on: lastDay < tzToday ? lastDay : tzToday }];
    });
    const milestones = computeMilestones({
      joinedOn: localDateOf(me?.createdAt ?? new Date(), tz),
      today,
      activities: acts.map((a) => ({ ...a, sport: a.sport as Sport, proofFlags: a.proofFlags ?? [] })),
      clubsFinished,
      coursesFinished: progress.filter((c) => c.finishedAt).map((c) => ({ courseId: c.id, title: c.title, on: localDateOf(c.finishedAt!, tz) })),
      marathons: marathonRows
        .filter((m) => m.settledAt)
        .map((m) => ({ marathonId: m.id, title: m.title, rank: m.rank, entrants: m.entrants, completed: m.completed, on: localDateOf(m.endsAt, tz) })),
      wins: winRows.map((w) => ({ winId: w.id, title: w.title, on: w.completedOn })),
    });

    const helped: StoredLifeStoryHelped[] = [];
    const add = (h: Omit<StoredLifeStoryHelped, 'key'>) => {
      const key = `${h.type}:${h.id}`;
      const at = helped.findIndex((x) => x.key === key);
      if (at === -1) helped.push({ ...h, key });
      else if (h.finished && !helped[at]!.finished) helped[at] = { ...h, key };
    };
    for (const { e, slug, name, days } of enrolled) {
      add({ type: 'club', id: e.clubId, slug, title: name, subtitle: `${days}-day programme`, finished: clubsFinished.some((c) => c.enrolmentId === e.id) });
    }
    for (const m of members) add({ type: 'club', id: m.clubId, slug: m.slug, title: m.name, subtitle: m.goal || null, finished: false });
    for (const c of entries) add({ type: 'challenge', id: c.id, slug: c.slug, title: c.title, subtitle: c.organiser, finished: false });
    for (const r of runs) add({ type: 'personal_challenge', id: r.defId, slug: null, title: r.title, subtitle: null, finished: r.state === 'won' });
    for (const c of progress) add({ type: 'course', id: c.id, slug: c.slug, title: c.title, subtitle: CRAFT_LABEL[c.craft] ?? null, finished: c.finishedAt != null });
    for (const p of pactRows) add({ type: 'pact', id: p.id, slug: null, title: p.name, subtitle: `${p.daysPerWeek} days a week`, finished: false });
    for (const m of marathonRows) add({ type: 'marathon', id: m.id, slug: m.slug, title: m.title, subtitle: null, finished: m.completed });

    return { milestones, helped: helped.filter((h) => UUID.test(h.id)), journey: journeyOf(acts) };
  }
}

const stripSection = ({ section: _section, ...m }: StoredLifeStoryMilestone) => m;

/** An update as the app sees it; the review note only for the author and moderators. */
function toUpdate(u: UpdateRow, reviewer: boolean): LifeStoryUpdate {
  return { id: u.id, title: u.title, body: u.body, state: u.state, reviewNote: reviewer ? u.reviewNote : null, createdAt: u.createdAt.toISOString() };
}

/** A photo key as stored: a public URL under MEDIA_BASE_URL is read back as its key; anything else as sent. */
function asMediaKey(raw: string): string {
  const base = env().MEDIA_BASE_URL.replace(/\/$/, '');
  return base && raw.startsWith(`${base}/`) ? raw.slice(base.length + 1) : raw;
}

