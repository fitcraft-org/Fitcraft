import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { goalInputSchema, goalPatchSchema, type GoalInput, type GoalPatch } from '@fitcraft/shared';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { GoalsService } from './goals.service';

/** The signed-in member's own goals. Nobody else can read them. */
@Controller('me/goals')
export class GoalsController {
  constructor(private readonly goals: GoalsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.goals.list(user.id, user.timeZone);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(zod(goalInputSchema)) body: GoalInput) {
    return this.goals.create(user.id, user.timeZone, body);
  }

  @Patch(':id')
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(goalPatchSchema)) body: GoalPatch) {
    return this.goals.update(user.id, user.timeZone, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.goals.remove(user.id, id);
  }
}
