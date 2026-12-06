import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import {
  cursorQuerySchema,
  kindWordSchema,
  LIFE_STORY_STATES,
  LIFE_STORY_THEMES,
  lifeStoryDecisionSchema,
  lifeStoryUpdateSchema,
  saveLifeStorySchema,
  shapeLifeStorySchema,
  translateSchema,
  updateDecisionSchema,
  updateLifeStorySchema,
  type KindWordInput,
  type LifeStoryDecisionInput,
  type LifeStoryState,
  type LifeStoryUpdateInput,
  type SaveLifeStoryInput,
  type ShapeLifeStoryInput,
  type TranslateInput,
  type UpdateDecisionInput,
  type UpdateLifeStoryInput,
} from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser, Roles } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { LifeStoriesService } from './life-stories.service';

const emptyAsMissing = (v: unknown) => (v === '' ? undefined : v);
const listQuerySchema = cursorQuerySchema.extend({ theme: z.preprocess(emptyAsMissing, z.enum(LIFE_STORY_THEMES).optional()) });

/**
 * Explore › Real stories (`LifeStory` in code). Every route needs sign-in. A
 * story you may not read is 404; your own is readable in any state. Reads,
 * "helped" counts and kind words are the author's only.
 */
@Controller()
export class LifeStoriesController {
  constructor(private readonly stories: LifeStoriesService) {}

  @Get('life-stories/home')
  home(@CurrentUser() user: AuthUser) {
    return this.stories.home(user.id);
  }

  @Get('life-stories/mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.stories.mine(user.id);
  }

  @Get('life-stories/milestones')
  milestones(@CurrentUser() user: AuthUser) {
    return this.stories.candidates(user.id);
  }

  @Get('life-stories')
  list(@CurrentUser() user: AuthUser, @Query(zod(listQuerySchema)) q: z.infer<typeof listQuerySchema>) {
    return this.stories.list(user.id, q.theme, q.cursor, q.limit);
  }

  @Post('life-stories')
  create(@CurrentUser() user: AuthUser, @Body(zod(saveLifeStorySchema)) body: SaveLifeStoryInput) {
    return this.stories.create(user.id, body);
  }

  /** "Help me shape this": suggestions only, never saved. 503 `ai_unavailable` when AI is off. */
  @Post('life-stories/shape')
  @HttpCode(200)
  @RouteConfig({ rateLimit: { max: 10, timeWindow: '1 minute' } })
  shape(@CurrentUser() user: AuthUser, @Body(zod(shapeLifeStorySchema)) body: ShapeLifeStoryInput) {
    return this.stories.shape(user.id, body);
  }

  @Get('life-stories/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.stories.get(user.id, id);
  }

  @Patch('life-stories/:id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(updateLifeStorySchema)) body: UpdateLifeStoryInput) {
    return this.stories.update(user.id, id, body);
  }

  /** Deletes your story and lists your own stored photos for the app to delete. */
  @Delete('life-stories/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.stories.remove(user.id, id);
  }

  /** Your story's insights (404 for anyone else). */
  @Get('life-stories/:id/insights')
  insights(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.stories.insightsOf(user.id, id);
  }

  @Post('life-stories/:id/updates')
  @HttpCode(201)
  addUpdate(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(lifeStoryUpdateSchema)) body: LifeStoryUpdateInput) {
    return this.stories.addUpdate(user.id, id, body);
  }

  @Delete('life-stories/:id/updates/:updateId')
  @HttpCode(204)
  async deleteUpdate(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('updateId', ParseUUIDPipe) updateId: string) {
    await this.stories.deleteUpdate(user.id, id, updateId);
  }

  /** The story in another language (AI; cached). 503 `ai_unavailable` when AI is off. */
  @Post('life-stories/:id/translate')
  @HttpCode(200)
  @RouteConfig({ rateLimit: { max: 10, timeWindow: '1 minute' } })
  translate(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(translateSchema)) body: TranslateInput) {
    return this.stories.translate(user.id, id, body.language);
  }

  @Post('life-stories/:id/submit')
  @HttpCode(200)
  submit(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.stories.submit(user.id, id);
  }

  @Post('life-stories/:id/helped')
  @HttpCode(200)
  helped(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.stories.helped(user.id, id, true);
  }

  @Delete('life-stories/:id/helped')
  unhelped(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.stories.helped(user.id, id, false);
  }

  @Post('life-stories/:id/read')
  @HttpCode(204)
  async read(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.stories.read(user.id, id);
  }

  @Post('life-stories/:id/kind-words')
  @HttpCode(201)
  @RouteConfig({ rateLimit: { max: 10, timeWindow: '1 minute' } })
  kindWord(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(kindWordSchema)) body: KindWordInput) {
    return this.stories.sendKindWord(user.id, id, body.body);
  }

  @Get('life-stories/:id/kind-words')
  kindWords(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.stories.kindWords(user.id, id);
  }

  @Get('users/:id/life-story')
  byAuthor(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.stories.byAuthor(user.id, id);
  }
}

/** Drafts stay the author's own: moderators see stories once sent. */
const REVIEWABLE = LIFE_STORY_STATES.filter((s) => s !== 'draft') as [Exclude<LifeStoryState, 'draft'>, ...Exclude<LifeStoryState, 'draft'>[]];
const reviewQuerySchema = z.object({ state: z.preprocess(emptyAsMissing, z.enum(REVIEWABLE).default('in_review')) });

/** The review queue for real stories (admin or moderator). Every decision is audited. */
@Controller('admin/life-stories')
@Roles('admin', 'moderator')
export class LifeStoriesAdminController {
  constructor(private readonly stories: LifeStoriesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query(zod(reviewQuerySchema)) q: { state: LifeStoryState }) {
    return this.stories.forReview(user.id, q.state);
  }

  @Post(':id/decision')
  @HttpCode(200)
  decide(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(lifeStoryDecisionSchema)) body: LifeStoryDecisionInput) {
    return this.stories.decide(user.id, id, body);
  }
}

/** The review queue for story updates (admin or moderator). Every decision is audited. */
@Controller('admin/life-story-updates')
@Roles('admin', 'moderator')
export class LifeStoryUpdatesAdminController {
  constructor(private readonly stories: LifeStoriesService) {}

  @Get()
  list() {
    return this.stories.updatesForReview();
  }

  @Post(':id/decision')
  @HttpCode(200)
  decide(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(updateDecisionSchema)) body: UpdateDecisionInput) {
    return this.stories.decideUpdate(user.id, id, body);
  }
}
