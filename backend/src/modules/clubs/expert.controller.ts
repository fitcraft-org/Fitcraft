import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { expertNoteSchema, toggleSchema, type CheckpointDay, type ExpertNoteInput, type ToggleInput } from '@fitcraft/shared';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { ClubSessionsService } from './club-sessions.service';
import { ExpertReviewService } from './expert.service';
import { checkpointDayParam } from './rules';

/** The expert's review (and Expert view, demo) and live expert sessions. */
@Controller()
export class ExpertController {
  constructor(
    private readonly expert: ExpertReviewService,
    private readonly sessions: ClubSessionsService,
  ) {}

  @Get('expert/home')
  home(@CurrentUser() user: AuthUser) {
    return this.expert.home(user.id);
  }

  @Get('expert/clubs/:slug/members')
  members(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.expert.members(user.id, slug);
  }

  @Get('expert/enrolments/:id')
  enrolment(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.expert.enrolment(user.id, id);
  }

  @Put('expert/enrolments/:id/checkpoints/:day/note')
  note(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('day', zod(checkpointDayParam)) day: CheckpointDay,
    @Body(zod(expertNoteSchema)) body: ExpertNoteInput,
  ) {
    return this.expert.note(user.id, id, day, body.body);
  }

  // ---------------------------------------------------------------- live sessions

  @Get('club-sessions/:id')
  session(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.sessions.get(user.id, id);
  }

  @Put('club-sessions/:id/reminder')
  remind(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(toggleSchema)) body: ToggleInput) {
    return this.sessions.remind(user.id, id, body.on);
  }

  /** Cancel a session. */
  @Delete('club-sessions/:id')
  @HttpCode(204)
  async cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.sessions.cancel(user.id, id);
  }
}
