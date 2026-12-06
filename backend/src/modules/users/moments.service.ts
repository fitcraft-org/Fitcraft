import { Injectable } from '@nestjs/common';
import type { Moment } from '@fitcraft/shared';
import { eq } from 'drizzle-orm';
import { badRequest, notFound } from '../../common/errors';
import { mediaUrl } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { users } from '../../db/schema';
import { PostsService } from '../social/posts.service';
import { MOMENTS_MAX, resolveMoments, uniqueIds } from './moments';

/** My Moments on profiles (`PublicProfile.moments`) and `PATCH /me/moments`. */
@Injectable()
export class MomentsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly posts: PostsService,
  ) {}

  /** What `viewerId` sees on `ownerId`'s profile; only posts the viewer may see. */
  async forProfile(viewerId: string, ownerId: string, chosenIds: readonly string[]): Promise<Moment[]> {
    const chosen = uniqueIds(chosenIds).slice(0, MOMENTS_MAX);
    // Which chosen posts still exist with a photo (as the owner sees them), and which of those this viewer may see.
    const ownerValid = chosen.length ? await this.posts.photoPosts(ownerId, ownerId, chosen, MOMENTS_MAX) : [];
    const visibleChosen = !ownerValid.length ? [] : viewerId === ownerId ? ownerValid : await this.posts.photoPosts(viewerId, ownerId, chosen, MOMENTS_MAX);
    const newest = ownerValid.length ? [] : await this.posts.photoPosts(viewerId, ownerId, null, MOMENTS_MAX);
    return resolveMoments({ chosen, ownerValid: new Set(ownerValid.map((p) => p.id)), visibleChosen, newest, urlOf: mediaUrl });
  }

  /** Sets the member's moments: only their own posts with a photo. An empty list goes back to their newest photos. */
  async set(userId: string, postIds: readonly string[]): Promise<Moment[]> {
    const ids = uniqueIds(postIds).slice(0, MOMENTS_MAX);
    const own = await this.posts.photoPosts(userId, userId, ids, MOMENTS_MAX);
    if (own.length !== ids.length) throw badRequest('invalid_moment', 'Moments must be your own posts with a photo');
    const [row] = await this.db.update(users).set({ momentPostIds: ids }).where(eq(users.id, userId)).returning({ id: users.id });
    if (!row) throw notFound('Account');
    return this.forProfile(userId, userId, ids);
  }
}
