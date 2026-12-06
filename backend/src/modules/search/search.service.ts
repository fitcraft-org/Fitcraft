import { Injectable } from '@nestjs/common';
import type { ExploreSearchResult, FollowStatus } from '@fitcraft/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { type Database, InjectDb } from '../../db/db.module';
import { follows } from '../../db/schema';
import { LifeStoriesService } from '../life-stories/life-stories.service';
import { ReelsService } from '../reels/reels.service';
import { UsersService } from '../users/users.service';

/** Results per group. People come from the people search (up to 20). */
export const SEARCH_STORIES = 10;
export const SEARCH_REELS = 12;
export const SEARCH_MIN_LENGTH = 2;

/**
 * Explore search: people, real stories and reels in one request. The query
 * is used only to match; it is never stored, and the route is private in the
 * logs (see common/redact.ts). Each group follows its own visibility rules:
 * people without blocks, stories and reels as Explore lists them.
 */
@Injectable()
export class SearchService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly users: UsersService,
    private readonly stories: LifeStoriesService,
    private readonly reels: ReelsService,
  ) {}

  async search(viewerId: string, q: string): Promise<ExploreSearchResult> {
    const term = q.trim();
    if (term.length < SEARCH_MIN_LENGTH) return { people: [], stories: [], reels: [] };
    const [people, stories, reels] = await Promise.all([
      this.users.search(viewerId, term),
      this.stories.search(viewerId, term, SEARCH_STORIES),
      this.reels.search(viewerId, term, SEARCH_REELS),
    ]);
    const status = await this.followStatuses(
      viewerId,
      people.map((p) => p.id),
    );
    return {
      people: people.map((p) => ({ ...p, followStatus: p.id === viewerId ? null : (status.get(p.id) ?? 'none') })),
      stories,
      reels,
    };
  }

  /** Your follow state towards each person: following, pending (a request) or none. */
  private async followStatuses(viewerId: string, ids: string[]): Promise<Map<string, FollowStatus>> {
    const out = new Map<string, FollowStatus>();
    if (!ids.length) return out;
    const rows = await this.db
      .select({ id: follows.followeeId, status: follows.status })
      .from(follows)
      .where(and(eq(follows.followerId, viewerId), inArray(follows.followeeId, ids)));
    for (const r of rows) out.set(r.id, r.status === 'accepted' ? 'following' : 'pending');
    return out;
  }
}
