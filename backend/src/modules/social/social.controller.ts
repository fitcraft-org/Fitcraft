import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  createCommentSchema,
  createPostSchema,
  cursorQuerySchema,
  reportSchema,
  type CreateCommentInput,
  type CreatePostInput,
  type CursorQuery,
  type ReportInput,
} from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { NotificationsService } from './notifications.service';
import { PostsService } from './posts.service';

const editPostSchema = z.object({ body: z.string().trim().max(5000) });
const markReadSchema = z.object({ ids: z.array(z.uuid()).max(100).optional() });
const deviceSchema = z.object({ token: z.string().min(10).max(300), platform: z.enum(['ios', 'android', 'web']) });

const feedQuerySchema = cursorQuerySchema.extend({ tab: z.enum(['for_you', 'following', 'clubs']).default('following') });

@Controller()
export class SocialController {
  constructor(
    private readonly posts: PostsService,
    private readonly notifications: NotificationsService,
  ) {}

  @Get('feed')
  feed(@CurrentUser() user: AuthUser, @Query(zod(feedQuerySchema)) q: z.infer<typeof feedQuerySchema>) {
    return this.posts.feed(user.id, q.cursor, q.limit, q.tab);
  }

  @Get('clubs/:slug/posts')
  clubPosts(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Query(zod(cursorQuerySchema)) q: CursorQuery) {
    return this.posts.clubPosts(user.id, slug, q.cursor, q.limit);
  }

  @Get('users/:id/posts')
  userPosts(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(zod(cursorQuerySchema)) q: CursorQuery,
  ) {
    return this.posts.authorPosts(user.id, id, q.cursor, q.limit);
  }

  @Post('posts')
  create(@CurrentUser() user: AuthUser, @Body(zod(createPostSchema)) body: CreatePostInput) {
    return this.posts.create(user.id, body);
  }

  @Get('posts/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.posts.get(user.id, id);
  }

  @Patch('posts/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(editPostSchema)) body: z.infer<typeof editPostSchema>,
  ) {
    return this.posts.update(user.id, id, body.body);
  }

  @Delete('posts/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.posts.remove(user.id, id);
  }

  @Post('posts/:id/kudos')
  @HttpCode(200)
  kudos(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.posts.addKudos(user.id, id);
  }

  @Delete('posts/:id/kudos')
  unkudos(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.posts.removeKudos(user.id, id);
  }

  @Post('posts/:id/cheer')
  @HttpCode(200)
  cheer(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.posts.addCheer(user.id, id);
  }

  @Delete('posts/:id/cheer')
  uncheer(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.posts.removeCheer(user.id, id);
  }

  /** Join the challenge the post carries. Leaving goes through the challenge itself. */
  @Post('posts/:id/challenge')
  @HttpCode(200)
  takeChallenge(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.posts.takeChallenge(user.id, id);
  }

  @Get('posts/:id/comments')
  comments(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(zod(cursorQuerySchema)) q: CursorQuery,
  ) {
    return this.posts.listComments(user.id, id, q.cursor, q.limit);
  }

  @Post('posts/:id/comments')
  comment(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(createCommentSchema)) body: CreateCommentInput,
  ) {
    return this.posts.addComment(user.id, id, body);
  }

  @Delete('comments/:id')
  @HttpCode(204)
  async removeComment(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.posts.removeComment(user.id, id);
  }

  @Post('reports')
  @HttpCode(201)
  async report(@CurrentUser() user: AuthUser, @Body(zod(reportSchema)) body: ReportInput) {
    await this.posts.report(user.id, body);
  }

  @Get('notifications')
  notificationsList(@CurrentUser() user: AuthUser, @Query(zod(cursorQuerySchema)) q: CursorQuery) {
    return this.notifications.list(user.id, q.cursor, q.limit);
  }

  @Post('notifications/read')
  @HttpCode(204)
  async markRead(@CurrentUser() user: AuthUser, @Body(zod(markReadSchema)) body: z.infer<typeof markReadSchema>) {
    await this.notifications.markRead(user.id, body.ids);
  }

  @Post('devices')
  @HttpCode(204)
  async device(@CurrentUser() user: AuthUser, @Body(zod(deviceSchema)) body: z.infer<typeof deviceSchema>) {
    await this.notifications.registerDevice(user.id, body.token, body.platform);
  }
}
