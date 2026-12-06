import { Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { PeopleService } from './people.service';

const peoplePageSchema = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(30),
});
const suggestedSchema = z.object({ limit: z.coerce.number().int().min(1).max(20).default(10) });

@Controller()
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get('users/:id/followers')
  followers(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(zod(peoplePageSchema)) q: z.infer<typeof peoplePageSchema>,
  ) {
    return this.people.followers(user.id, id, q.cursor, q.limit);
  }

  @Get('users/:id/following')
  following(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(zod(peoplePageSchema)) q: z.infer<typeof peoplePageSchema>,
  ) {
    return this.people.following(user.id, id, q.cursor, q.limit);
  }

  @Get('me/follow-requests')
  requests(@CurrentUser() user: AuthUser, @Query(zod(peoplePageSchema)) q: z.infer<typeof peoplePageSchema>) {
    return this.people.followRequests(user.id, q.cursor, q.limit);
  }

  @Post('me/follow-requests/:userId/accept')
  @HttpCode(204)
  async accept(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string) {
    await this.people.acceptRequest(user.id, userId);
  }

  @Delete('me/follow-requests/:userId')
  @HttpCode(204)
  async decline(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string) {
    await this.people.declineRequest(user.id, userId);
  }

  @Delete('me/followers/:userId')
  @HttpCode(204)
  async removeFollower(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) userId: string) {
    await this.people.removeFollower(user.id, userId);
  }

  @Get('people/suggested')
  suggested(@CurrentUser() user: AuthUser, @Query(zod(suggestedSchema)) q: z.infer<typeof suggestedSchema>) {
    return this.people.suggested(user.id, q.limit);
  }
}
