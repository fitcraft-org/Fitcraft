import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { sleepLogSchema, sleepQuerySchema, type SleepLogInput } from '@fitcraft/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { SleepService } from './sleep.service';

/** The signed-in member's own sleep logs. Nobody else can read them. */
@Controller('sleep')
export class SleepController {
  constructor(private readonly sleep: SleepService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query(zod(sleepQuerySchema)) q: z.infer<typeof sleepQuerySchema>) {
    return this.sleep.list(user.id, user.timeZone, q.days);
  }

  /** Upserts on (night, source): logging the same night again replaces it. */
  @Post()
  @HttpCode(200)
  upsert(@CurrentUser() user: AuthUser, @Body(zod(sleepLogSchema)) body: SleepLogInput) {
    return this.sleep.upsert(user.id, user.timeZone, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.sleep.remove(user.id, id);
  }
}
