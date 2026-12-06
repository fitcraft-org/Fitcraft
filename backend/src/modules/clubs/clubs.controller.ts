import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  checkinSchema,
  checkpointSchema,
  clubEnrolSchema,
  clubMembershipSchema,
  createCircleSchema,
  createClubSchema,
  createSessionSchema,
  cursorQuerySchema,
  timeZoneSchema,
  type CheckinInput,
  type CheckpointDay,
  type CheckpointInput,
  type ClubEnrolInput,
  type ClubMembershipInput,
  type CreateCircleInput,
  type CreateClubInput,
  type CreateSessionInput,
  type CursorQuery,
} from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { CatalogService } from './catalog.service';
import { ChallengesService } from './challenges.service';
import { CheckpointsService } from './checkpoints.service';
import { CirclesService } from './circles.service';
import { ClubSessionsService } from './club-sessions.service';
import { ClubsService } from './clubs.service';
import { checkpointDayParam } from './rules';

const joinSchema = z.object({ timeZone: timeZoneSchema });

/**
 * Clubs and their programs. Static routes (`clubs/home`, `clubs/discover`) are
 * declared before `clubs/:slug`; those slugs are reserved. The older routes
 * (list, join, members, board, milestones) stay for earlier app builds.
 */
@Controller()
export class ClubsController {
  constructor(
    private readonly clubs: ClubsService,
    private readonly catalog: CatalogService,
    private readonly checkpoints: CheckpointsService,
    private readonly circles: CirclesService,
    private readonly sessions: ClubSessionsService,
    private readonly challenges: ChallengesService,
  ) {}

  // ---------------------------------------------------------------- clubs

  /** Older app builds. */
  @Get('clubs')
  list(@CurrentUser() user: AuthUser) {
    return this.clubs.list(user.id);
  }

  @Get('clubs/home')
  home(@CurrentUser() user: AuthUser) {
    return this.catalog.home(user.id);
  }

  @Get('clubs/discover')
  discover(@CurrentUser() user: AuthUser) {
    return this.catalog.discover(user.id);
  }

  /** FitCraft (admins) and verified experts. */
  @Post('clubs')
  create(@CurrentUser() user: AuthUser, @Body(zod(createClubSchema)) body: CreateClubInput) {
    return this.catalog.create(user.id, body);
  }

  @Get('clubs/:slug')
  get(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.catalog.detail(user.id, slug);
  }

  @Get('clubs/:slug/program')
  program(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.catalog.program(user.id, slug);
  }

  @Get('clubs/:slug/members')
  members(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Query(zod(cursorQuerySchema)) q: CursorQuery) {
    return this.clubs.members(user.id, slug, q.cursor, q.limit);
  }

  @Get('clubs/:slug/board')
  board(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.clubs.board(user.id, slug);
  }

  /** Older app builds: start the free program (also makes you a member). */
  @Post('clubs/:slug/join')
  join(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(joinSchema)) body: z.infer<typeof joinSchema>) {
    return this.clubs.join(user.id, slug, body.timeZone);
  }

  /** "Join discussion": free membership. */
  @Post('clubs/:slug/membership')
  joinClub(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(clubMembershipSchema)) body: ClubMembershipInput) {
    return this.catalog.joinClub(user.id, slug, body.timeZone);
  }

  @Delete('clubs/:slug/membership')
  @HttpCode(204)
  async leaveClub(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    await this.catalog.leaveClub(user.id, slug);
  }

  /** Premium enrolment (expert-led program or a 40-day cohort). */
  @Post('clubs/:slug/enrol')
  enrol(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(clubEnrolSchema)) body: ClubEnrolInput) {
    return this.catalog.enrol(user.id, slug, body);
  }

  @Post('clubs/:slug/circles')
  createCircle(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(createCircleSchema)) body: CreateCircleInput) {
    return this.circles.create(user.id, slug, body);
  }

  @Post('clubs/:slug/sessions')
  createSession(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(createSessionSchema)) body: CreateSessionInput) {
    return this.sessions.create(user.id, slug, body);
  }

  // ---------------------------------------------------------------- enrolments

  @Get('enrolments/:id/today')
  today(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.clubs.today(user.id, id);
  }

  @Post('enrolments/:id/checkins')
  @HttpCode(200)
  checkin(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(checkinSchema)) body: CheckinInput,
  ) {
    return this.clubs.checkin(user.id, id, body);
  }

  @Get('enrolments/:id/milestones')
  milestones(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.clubs.milestones(user.id, id);
  }

  @Post('enrolments/:id/leave')
  @HttpCode(204)
  async leave(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.clubs.leave(user.id, id);
  }

  /** Demo, sample clubs only: move to the next checkpoint day. */
  @Post('enrolments/:id/jump')
  @HttpCode(200)
  jump(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.clubs.jump(user.id, id);
  }

  @Get('enrolments/:id/checkpoints/:day')
  checkpoint(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Param('day', zod(checkpointDayParam)) day: CheckpointDay) {
    return this.checkpoints.get(user.id, id, day);
  }

  @Put('enrolments/:id/checkpoints/:day')
  saveCheckpoint(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('day', zod(checkpointDayParam)) day: CheckpointDay,
    @Body(zod(checkpointSchema)) body: CheckpointInput,
  ) {
    return this.checkpoints.put(user.id, id, day, body);
  }

  // ---------------------------------------------------------------- challenges (older)

  @Get('challenges')
  challengesList(@CurrentUser() user: AuthUser) {
    return this.challenges.list(user.id);
  }

  @Get('challenges/:slug')
  challenge(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.challenges.get(user.id, slug);
  }

  @Get('challenges/:slug/board')
  challengeBoard(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.challenges.board(user.id, slug);
  }

  @Post('challenges/:slug/join')
  @HttpCode(200)
  joinChallenge(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.challenges.join(user.id, slug);
  }
}
