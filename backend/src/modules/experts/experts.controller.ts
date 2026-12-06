import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { expertRequestSchema, type ExpertRequestInput } from '@fitcraft/shared';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { ExpertsService } from './experts.service';

@Controller()
export class ExpertsController {
  constructor(private readonly experts: ExpertsService) {}

  @Get('experts')
  list(@Query('discipline') discipline?: string, @Query('language') language?: string) {
    return this.experts.list({ discipline, language });
  }

  @Get('experts/:userId')
  get(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.experts.get(userId);
  }

  @Post('experts/:userId/requests')
  request(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(zod(expertRequestSchema)) body: ExpertRequestInput,
  ) {
    return this.experts.request(user.id, userId, body);
  }

  @Get('me/expert-requests')
  mine(@CurrentUser() user: AuthUser) {
    return this.experts.mine(user.id);
  }
}
