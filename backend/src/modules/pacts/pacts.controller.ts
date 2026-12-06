import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { createPactSchema, joinPactSchema, type CreatePactInput } from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { PactsService } from './pacts.service';

@Controller('pacts')
export class PactsController {
  constructor(private readonly pacts: PactsService) {}

  @Get()
  mine(@CurrentUser() user: AuthUser) {
    return this.pacts.mine(user.id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zod(createPactSchema)) body: CreatePactInput) {
    return this.pacts.create(user.id, body);
  }

  @Post('join')
  @HttpCode(200)
  join(@CurrentUser() user: AuthUser, @Body(zod(joinPactSchema)) body: z.infer<typeof joinPactSchema>) {
    return this.pacts.join(user.id, body.code);
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.pacts.get(user.id, id);
  }

  @Post(':id/nudge/:userId')
  @HttpCode(204)
  async nudge(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) target: string) {
    await this.pacts.nudge(user.id, id, target);
  }

  @Post(':id/leave')
  @HttpCode(204)
  async leave(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.pacts.leave(user.id, id);
  }
}
