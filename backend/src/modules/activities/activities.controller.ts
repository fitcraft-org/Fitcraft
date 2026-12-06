import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import {
  activityHistorySchema,
  createActivitySchema,
  cursorQuerySchema,
  VISIBILITY,
  type ActivityHistoryQuery,
  type CreateActivityInput,
  type CursorQuery,
} from '@fitcraft/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { ActivitiesService } from './activities.service';

const updateActivitySchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  description: z.string().max(2000).optional(),
  visibility: z.enum(VISIBILITY).optional(),
  hideMap: z.boolean().optional(),
  perceivedEffort: z.number().int().min(1).max(10).optional(),
});

/** GET /activities/totals: the same filters as the history. */
const totalsQuerySchema = activityHistorySchema.pick({ sport: true, category: true });

@Controller()
export class ActivitiesController {
  constructor(private readonly activities: ActivitiesService) {}

  @Post('activities')
  async create(
    @CurrentUser() user: AuthUser,
    @Body(zod(createActivitySchema)) body: CreateActivityInput,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { activity, created } = await this.activities.create(user.id, body);
    reply.status(created ? 201 : 200);
    return activity;
  }

  /** Your history, newest first; optionally one sport or one sport category. */
  @Get('activities')
  list(@CurrentUser() user: AuthUser, @Query(zod(activityHistorySchema)) q: ActivityHistoryQuery) {
    return this.activities.listMine(user.id, q.cursor, q.limit, { sport: q.sport, category: q.category });
  }

  /** Your lifetime and this month's totals (your time zone), for the same filters. Declared before `activities/:id`. */
  @Get('activities/totals')
  totals(@CurrentUser() user: AuthUser, @Query(zod(totalsQuerySchema)) q: z.infer<typeof totalsQuerySchema>) {
    return this.activities.totals(user.id, q);
  }

  @Get('activities/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.activities.get(user.id, id);
  }

  @Get('activities/:id/streams')
  streams(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.activities.streams(user.id, id);
  }

  @Patch('activities/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(updateActivitySchema)) body: z.infer<typeof updateActivitySchema>,
  ) {
    return this.activities.update(user.id, id, body);
  }

  @Delete('activities/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.activities.remove(user.id, id);
  }

  @Get('users/:id/activities')
  forUser(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(zod(cursorQuerySchema)) q: CursorQuery,
  ) {
    return this.activities.listForUser(user.id, id, q.cursor, q.limit);
  }
}
