import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  collectionSchema,
  createReelSchema,
  cursorQuerySchema,
  REEL_FEEDS,
  reelDecisionSchema,
  reelHideSchema,
  reelViewSchema,
  saveReelSchema,
  updateReelSchema,
  type AdminReelItem,
  type CollectionInput,
  type CreateReelInput,
  type Page,
  type Reel,
  type ReelCollection,
  type ReelDecisionInput,
  type ReelHideInput,
  type ReelInsights,
  type ReelViewInput,
  type RemovedFiles,
  type SaveReelInput,
  type SaveReelResult,
  type UpdateReelInput,
} from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser, Roles } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { ReelsService } from './reels.service';

const emptyAsMissing = (v: unknown) => (v === '' ? undefined : v);
const listQuerySchema = cursorQuerySchema.extend({
  topic: z.preprocess(emptyAsMissing, z.enum(REEL_FEEDS).optional()),
  /** With `topic=saved`: one of your collections. */
  collection: z.preprocess(emptyAsMissing, z.uuid().optional()),
});
/** No body (or an empty one) saves to "All saved" only. */
const saveBodySchema = z.preprocess((v) => v ?? {}, saveReelSchema);

/**
 * Explore › Reels. A reel is a post (`type: 'reel'`): cheers and comments use
 * `/posts/:id/cheer` and `/posts/:id/comments`, reports `POST /reports` with
 * `targetType: 'post'`. Every route needs sign-in; a reel you may not see is 404.
 */
@Controller('reels')
export class ReelsController {
  constructor(private readonly reels: ReelsService) {}

  /** For you (no topic), a topic, or `saved` (optionally one `collection`). */
  @Get()
  list(@CurrentUser() user: AuthUser, @Query(zod(listQuerySchema)) q: z.infer<typeof listQuerySchema>): Promise<Page<Reel>> {
    return this.reels.list(user.id, q.topic, q.cursor, q.limit, q.topic === 'saved' ? q.collection : undefined);
  }

  @Get('featured')
  featured(@CurrentUser() user: AuthUser): Promise<Reel | null> {
    return this.reels.featured(user.id);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<Reel> {
    return this.reels.get(user.id, id);
  }

  /** Verified experts' form checks on this reel, newest first. */
  @Get(':id/replies')
  replies(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query(zod(cursorQuerySchema)) q: z.infer<typeof cursorQuerySchema>): Promise<Page<Reel>> {
    return this.reels.replies(user.id, id, q.cursor, q.limit);
  }

  /** The creator's insights (404 for anyone else). */
  @Get(':id/insights')
  insights(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<ReelInsights> {
    return this.reels.insightsOf(user.id, id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zod(createReelSchema)) body: CreateReelInput): Promise<Reel> {
    return this.reels.create(user.id, body);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(updateReelSchema)) body: UpdateReelInput): Promise<Reel> {
    return this.reels.update(user.id, id, body);
  }

  /** Soft-deletes the reel and lists the member's own stored files for the app to delete. */
  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<RemovedFiles> {
    return this.reels.remove(user.id, id);
  }

  @Post(':id/view')
  @HttpCode(204)
  async view(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(reelViewSchema)) body: ReelViewInput) {
    await this.reels.view(user.id, id, body);
  }

  @Post(':id/save')
  @HttpCode(200)
  save(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(saveBodySchema)) body: SaveReelInput): Promise<SaveReelResult> {
    return this.reels.save(user.id, id, body.collectionIds);
  }

  @Delete(':id/save')
  unsave(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<SaveReelResult> {
    return this.reels.unsave(user.id, id);
  }

  @Post(':id/hide')
  @HttpCode(204)
  async hide(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(reelHideSchema)) body: ReelHideInput) {
    await this.reels.hide(user.id, id, body.scope);
  }
}

/** Saved reels in named groups ("Save to"). Private to the member; anyone else's collection is 404. */
@Controller('me/collections')
export class ReelCollectionsController {
  constructor(private readonly reels: ReelsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser): Promise<ReelCollection[]> {
    return this.reels.collections(user.id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zod(collectionSchema)) body: CollectionInput): Promise<ReelCollection> {
    return this.reels.createCollection(user.id, body.name);
  }

  @Patch(':id')
  rename(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(collectionSchema)) body: CollectionInput): Promise<ReelCollection> {
    return this.reels.renameCollection(user.id, id, body.name);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.reels.deleteCollection(user.id, id);
  }
}

const reelQueueSchema = z.object({ state: z.preprocess(emptyAsMissing, z.enum(['pending', 'held']).default('pending')) });

/** Explore review for reels (admin or moderator). Every decision is audited. */
@Controller('admin/reels')
@Roles('admin', 'moderator')
export class ReelsAdminController {
  constructor(private readonly reels: ReelsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query(zod(reelQueueSchema)) q: z.infer<typeof reelQueueSchema>): Promise<AdminReelItem[]> {
    return this.reels.forReview(user.id, q.state);
  }

  @Post(':id/decision')
  @HttpCode(200)
  decide(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(reelDecisionSchema)) body: ReelDecisionInput): Promise<AdminReelItem> {
    return this.reels.decide(user.id, id, body);
  }
}
