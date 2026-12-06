import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { InsightsService } from './insights.service';
import { UsersService } from './users.service';

@Controller()
export class UsersController {
  constructor(
    private readonly users: UsersService,
    private readonly insights: InsightsService,
  ) {}

  @Get('users/:handle')
  profile(@CurrentUser() user: AuthUser, @Param('handle') handle: string) {
    return this.users.profile(user.id, handle);
  }

  @Get('users/:id/insights')
  profileInsights(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.insights.get(user.id, id);
  }

  @Post('users/:id/follow')
  @HttpCode(200)
  follow(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.follow(user.id, id);
  }

  @Delete('users/:id/follow')
  @HttpCode(204)
  async unfollow(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.users.unfollow(user.id, id);
  }

  @Post('users/:id/block')
  @HttpCode(204)
  async block(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.users.block(user.id, id);
  }

  @Delete('users/:id/block')
  @HttpCode(204)
  async unblock(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.users.unblock(user.id, id);
  }

  @Get('me/blocks')
  blocks(@CurrentUser() user: AuthUser) {
    return this.users.listBlocks(user.id);
  }

  @Get('search/users')
  search(@CurrentUser() user: AuthUser, @Query('q') q = '') {
    return this.users.search(user.id, q);
  }
}
