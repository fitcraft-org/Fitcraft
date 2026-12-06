import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  challengeLogSchema,
  joinChallengeSchema,
  shareWinSchema,
  startChallengeSchema,
  type ChallengeLogInput,
  type ChallengesHub,
  type JoinChallengeInput,
  type ShareWinInput,
  type StartChallengeInput,
} from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { VaultService } from '../vault/vault.service';
import { PersonalChallengesService } from './personal.service';
import { WinsService } from './wins.service';

const previewQuerySchema = z.object({ post: z.string().uuid().optional() });

/**
 * Challenges (FitCraft 2.0): the hub, personalised challenges and My Wins.
 * Every route needs a signed-in member; runs and wins are owner-only and
 * anyone else's id is 404. Marathons are in MarathonsController.
 */
@Controller()
export class ChallengesController {
  constructor(
    private readonly personal: PersonalChallengesService,
    private readonly wins: WinsService,
    private readonly vault: VaultService,
  ) {}

  /** The Challenges tab in one request: the four current marathons, your active runs, your latest wins and whether you hold a sneaker. */
  @Get('challenges/hub')
  async hub(@CurrentUser() user: AuthUser): Promise<ChallengesHub> {
    // One after the other: each may settle something (a marathon, a won run) the next part reads.
    const marathons = await this.vault.marathons(user.id);
    const personal = await this.personal.active(user.id);
    const wins = await this.wins.mine(user.id, 6);
    const hasSneaker = await this.vault.hasSneaker(user.id);
    return { marathons, personal, wins, hasSneaker };
  }

  @Get('challenges/suggestions')
  suggestions(@CurrentUser() user: AuthUser) {
    return this.personal.suggestions(user.id);
  }

  // ---------------------------------------------------------------- personalised challenges

  @Post('challenges/personal')
  start(@CurrentUser() user: AuthUser, @Body(zod(startChallengeSchema)) body: StartChallengeInput) {
    return this.personal.start(user.id, body);
  }

  @Get('challenges/personal/mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.personal.mine(user.id);
  }

  @Get('challenges/personal/defs/:defId/preview')
  preview(
    @CurrentUser() user: AuthUser,
    @Param('defId', ParseUUIDPipe) defId: string,
    @Query(zod(previewQuerySchema)) q: z.infer<typeof previewQuerySchema>,
  ) {
    return this.personal.preview(user.id, defId, q.post);
  }

  @Post('challenges/personal/defs/:defId/join')
  @HttpCode(200)
  join(@CurrentUser() user: AuthUser, @Param('defId', ParseUUIDPipe) defId: string, @Body(zod(joinChallengeSchema)) body: JoinChallengeInput) {
    return this.personal.join(user.id, defId, body);
  }

  @Get('challenges/personal/:runId')
  detail(@CurrentUser() user: AuthUser, @Param('runId', ParseUUIDPipe) runId: string) {
    return this.personal.detail(user.id, runId);
  }

  @Post('challenges/personal/:runId/logs')
  @HttpCode(200)
  log(@CurrentUser() user: AuthUser, @Param('runId', ParseUUIDPipe) runId: string, @Body(zod(challengeLogSchema)) body: ChallengeLogInput) {
    return this.personal.log(user.id, runId, body);
  }

  @Delete('challenges/personal/:runId/logs/:logId')
  @HttpCode(204)
  async deleteLog(
    @CurrentUser() user: AuthUser,
    @Param('runId', ParseUUIDPipe) runId: string,
    @Param('logId', ParseUUIDPipe) logId: string,
  ) {
    await this.personal.deleteLog(user.id, runId, logId);
  }

  @Post('challenges/personal/:runId/leave')
  @HttpCode(204)
  async leave(@CurrentUser() user: AuthUser, @Param('runId', ParseUUIDPipe) runId: string) {
    await this.personal.leave(user.id, runId);
  }

  // ---------------------------------------------------------------- My Wins

  @Get('me/wins')
  myWins(@CurrentUser() user: AuthUser) {
    return this.wins.mine(user.id);
  }

  @Post('me/wins/:id/share')
  share(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(shareWinSchema)) body: ShareWinInput) {
    return this.wins.share(user.id, id, body);
  }

  @Get('users/:handle/wins')
  userWins(@CurrentUser() user: AuthUser, @Param('handle') handle: string) {
    return this.wins.forProfile(user.id, handle);
  }
}
