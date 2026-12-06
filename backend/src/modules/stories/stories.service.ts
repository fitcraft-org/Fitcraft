import { Injectable } from '@nestjs/common';
import type { CreateStoryInput, Story, StoryGroup, UserSummary } from '@fitcraft/shared';
import { and, asc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import { badRequest, forbidden, notFound } from '../../common/errors';
import { assertOwnMediaKey } from '../../common/media';
import { mediaUrl, toUserSummary, userSummaryColumns } from '../../common/views';
import { visibleTo } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, experts, stories, storyViews, users } from '../../db/schema';

const STORY_HOURS = 24;
/** At most this many people in the stories row. */
const MAX_GROUPS = 30;

type StoryRow = typeof stories.$inferSelect;

@Injectable()
export class StoriesService {
  constructor(@InjectDb() private readonly db: Database) {}

  /**
   * Active stories the viewer may see, one group per person: yours first, then
   * people with unseen stories (newest first), then the rest. Includes public
   * stories from people you don't follow yet, so a new member's row isn't empty.
   */
  async feed(viewerId: string): Promise<StoryGroup[]> {
    const rows = await this.db
      .select({
        s: stories,
        author: userSummaryColumns,
        viewed: sql<boolean>`exists (select 1 from ${storyViews} v where v.story_id = ${stories.id} and v.viewer_id = ${viewerId})`,
        actTitle: activities.title,
        actSport: activities.sport,
        actDistance: activities.distanceM,
        actMoving: activities.movingSeconds,
        actPolyline: activities.polyline,
        actHideMap: activities.hideMap,
      })
      .from(stories)
      .innerJoin(users, eq(users.id, stories.authorId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .leftJoin(activities, and(eq(activities.id, stories.activityId), isNull(activities.deletedAt)))
      .where(
        and(
          gt(stories.expiresAt, new Date()),
          eq(stories.moderation, 'visible'),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          visibleTo(viewerId, stories.authorId, stories.visibility, users.isPrivate),
        ),
      )
      .orderBy(asc(stories.createdAt))
      .limit(500);

    const counts = await this.viewCounts(rows.filter((r) => r.s.authorId === viewerId).map((r) => r.s.id));
    const groups = new Map<string, StoryGroup>();
    for (const r of rows) {
      const isMine = r.s.authorId === viewerId;
      const story = this.toStory(r.s, {
        viewed: isMine || r.viewed,
        isMine,
        viewCount: isMine ? (counts.get(r.s.id) ?? 0) : null,
        activity:
          r.s.activityId && r.actTitle != null
            ? { id: r.s.activityId, title: r.actTitle, sport: r.actSport!, distanceM: r.actDistance ?? 0, movingSeconds: r.actMoving ?? 0, polyline: r.actHideMap ? null : r.actPolyline }
            : null,
      });
      const g = groups.get(r.s.authorId) ?? { author: toUserSummary(r.author), stories: [], hasUnseen: false, latestAt: story.createdAt, isMine };
      g.stories.push(story);
      g.hasUnseen ||= !story.viewed;
      g.latestAt = story.createdAt;
      groups.set(r.s.authorId, g);
    }
    return [...groups.values()]
      .sort((a, b) => Number(b.isMine) - Number(a.isMine) || Number(b.hasUnseen) - Number(a.hasUnseen) || b.latestAt.localeCompare(a.latestAt))
      .slice(0, MAX_GROUPS);
  }

  async create(userId: string, input: CreateStoryInput): Promise<Story> {
    if (input.mediaKey) assertOwnMediaKey(userId, input.mediaKey, 'story');
    if (input.activityId) {
      const [a] = await this.db.select({ owner: activities.ownerId }).from(activities).where(and(eq(activities.id, input.activityId), isNull(activities.deletedAt)));
      if (!a) throw notFound('Activity');
      if (a.owner !== userId) throw forbidden('You can only share your own activities');
    }
    const [row] = await this.db
      .insert(stories)
      .values({
        authorId: userId,
        kind: input.kind,
        mediaKey: input.kind === 'photo' ? input.mediaKey : null,
        body: input.body,
        background: input.kind === 'text' ? (input.background ?? 'bloom') : null,
        activityId: input.kind === 'activity' ? input.activityId : null,
        visibility: input.visibility,
        expiresAt: new Date(Date.now() + STORY_HOURS * 3600_000),
      })
      .returning();
    if (!row) throw badRequest('story_failed', 'Could not save the story');
    const group = (await this.feed(userId)).find((g) => g.isMine);
    return group?.stories.find((s) => s.id === row.id) ?? this.toStory(row, { viewed: true, isMine: true, viewCount: 0, activity: null });
  }

  /** Records that the viewer saw a story (once; your own views are not counted). */
  async view(viewerId: string, id: string): Promise<void> {
    const [s] = await this.db.select({ author: stories.authorId }).from(stories).where(eq(stories.id, id));
    if (!s) throw notFound('Story');
    if (s.author === viewerId) return;
    await this.db.insert(storyViews).values({ storyId: id, viewerId }).onConflictDoNothing();
  }

  async remove(userId: string, id: string): Promise<void> {
    const deleted = await this.db.delete(stories).where(and(eq(stories.id, id), eq(stories.authorId, userId))).returning({ id: stories.id });
    if (!deleted.length) throw notFound('Story');
  }

  async viewers(userId: string, id: string): Promise<{ count: number; viewers: UserSummary[] }> {
    const [s] = await this.db.select({ author: stories.authorId }).from(stories).where(eq(stories.id, id));
    if (!s) throw notFound('Story');
    if (s.author !== userId) throw forbidden('Only the author can see who viewed a story');
    const rows = await this.db
      .select(userSummaryColumns)
      .from(storyViews)
      .innerJoin(users, eq(users.id, storyViews.viewerId))
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(eq(storyViews.storyId, id))
      .orderBy(asc(storyViews.viewedAt));
    return { count: rows.length, viewers: rows.map((r) => toUserSummary(r)) };
  }

  private async viewCounts(ids: string[]): Promise<Map<string, number>> {
    const map = new Map<string, number>();
    if (!ids.length) return map;
    const rows = await this.db
      .select({ id: storyViews.storyId, n: sql<number>`count(*)::int` })
      .from(storyViews)
      .where(inArray(storyViews.storyId, ids))
      .groupBy(storyViews.storyId);
    for (const r of rows) map.set(r.id, r.n);
    return map;
  }

  private toStory(s: StoryRow, extra: Pick<Story, 'viewed' | 'isMine' | 'viewCount' | 'activity'>): Story {
    return {
      id: s.id,
      kind: s.kind as Story['kind'],
      mediaUrl: mediaUrl(s.mediaKey),
      body: s.body,
      background: s.background,
      createdAt: s.createdAt.toISOString(),
      expiresAt: s.expiresAt.toISOString(),
      isDemo: s.isDemo,
      ...extra,
    };
  }
}
