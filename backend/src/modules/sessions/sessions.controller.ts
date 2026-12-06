import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { completeSessionSchema, EXPERIENCE, type CompleteSessionInput } from '@fitcraft/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { SessionsService } from './sessions.service';

const filtersSchema = z.object({
  kind: z.enum(['gym', 'yoga']).optional(),
  level: z.enum(EXPERIENCE).optional(),
  maxMinutes: z.coerce.number().int().min(1).max(240).optional(),
  equipment: z.enum(['none']).optional(),
});

@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get()
  list(@Query(zod(filtersSchema)) q: z.infer<typeof filtersSchema>) {
    return this.sessions.list(q);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.get(id);
  }

  @Post(':id/complete')
  async complete(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(completeSessionSchema)) body: CompleteSessionInput,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { activity, created } = await this.sessions.complete(user.id, id, body);
    reply.status(created ? 201 : 200);
    return activity;
  }
}
