import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { createStorySchema, type CreateStoryInput } from '@fitcraft/shared';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { StoriesService } from './stories.service';

@Controller('stories')
export class StoriesController {
  constructor(private readonly stories: StoriesService) {}

  @Get()
  feed(@CurrentUser() user: AuthUser) {
    return this.stories.feed(user.id);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zod(createStorySchema)) body: CreateStoryInput) {
    return this.stories.create(user.id, body);
  }

  @Post(':id/view')
  @HttpCode(204)
  async view(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.stories.view(user.id, id);
  }

  @Get(':id/viewers')
  viewers(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.stories.viewers(user.id, id);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.stories.remove(user.id, id);
  }
}
