import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import {
  circleCheckinSchema,
  circleRequestSchema,
  toggleSchema,
  type CircleCheckinInput,
  type CircleRequestInput,
  type ToggleInput,
} from '@fitcraft/shared';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { CirclesService } from './circles.service';

/**
 * Circles inside clubs. Anyone signed in can read a Circle's summary; the
 * members, check-ins, chat and requests are only filled in for those inside.
 */
@Controller('circles')
export class CirclesController {
  constructor(private readonly circles: CirclesService) {}

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.circles.get(user.id, id);
  }

  @Post(':id/requests')
  request(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(circleRequestSchema)) body: CircleRequestInput) {
    return this.circles.request(user.id, id, body);
  }

  @Delete(':id/requests/mine')
  @HttpCode(204)
  async cancelRequest(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.circles.cancelRequest(user.id, id);
  }

  @Post(':id/requests/:userId/approve')
  @HttpCode(200)
  approve(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.circles.approve(user.id, id, userId);
  }

  @Post(':id/requests/:userId/decline')
  @HttpCode(200)
  decline(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.circles.decline(user.id, id, userId);
  }

  @Post(':id/leave')
  @HttpCode(204)
  async leave(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.circles.leave(user.id, id);
  }

  @Delete(':id/members/:userId')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string) {
    await this.circles.remove(user.id, id, userId);
  }

  /** Close the Circle (organiser). */
  @Delete(':id')
  @HttpCode(204)
  async close(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.circles.close(user.id, id);
  }

  @Post(':id/checkins')
  checkin(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(circleCheckinSchema)) body: CircleCheckinInput) {
    return this.circles.checkin(user.id, id, body);
  }

  @Put(':id/checkins/:checkinId/cheer')
  cheer(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('checkinId', ParseUUIDPipe) checkinId: string,
    @Body(zod(toggleSchema)) body: ToggleInput,
  ) {
    return this.circles.cheer(user.id, id, checkinId, body.on);
  }

  @Delete(':id/checkins/:checkinId')
  @HttpCode(204)
  async deleteCheckin(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('checkinId', ParseUUIDPipe) checkinId: string) {
    await this.circles.deleteCheckin(user.id, id, checkinId);
  }
}
