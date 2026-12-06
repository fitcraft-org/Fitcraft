import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { liveHeartbeatSchema, type LiveHeartbeat } from '@fitcraft/shared';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { LiveService } from './live.service';

@Controller()
export class LiveController {
  constructor(private readonly live: LiveService) {}

  @Put('me/live')
  @HttpCode(204)
  async heartbeat(@CurrentUser() user: AuthUser, @Body(zod(liveHeartbeatSchema)) body: LiveHeartbeat) {
    await this.live.heartbeat(user.id, body);
  }

  @Delete('me/live')
  @HttpCode(204)
  async stop(@CurrentUser() user: AuthUser) {
    await this.live.stop(user.id);
  }

  @Get('live')
  now(@CurrentUser() user: AuthUser) {
    return this.live.now(user.id);
  }

  @Post('live/:userId/cheer')
  @HttpCode(204)
  async cheer(@CurrentUser() user: AuthUser, @Param('userId', ParseUUIDPipe) target: string) {
    await this.live.cheer(user.id, target);
  }
}
