import { Controller, Get, Param } from '@nestjs/common';
import { recapMonthSchema } from '@fitcraft/shared';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { RecapsService } from './recaps.service';
import { WeeklySummaryService } from './weekly-summary.service';

/** The signed-in member's own weekly summary and monthly recaps. There is no route for anyone else's. */
@Controller('me')
export class RecapsController {
  constructor(
    private readonly summaries: WeeklySummaryService,
    private readonly recaps: RecapsService,
  ) {}

  @Get('weekly-summary')
  weeklySummary(@CurrentUser() user: AuthUser) {
    return this.summaries.get(user.id);
  }

  @Get('recaps')
  list(@CurrentUser() user: AuthUser) {
    return this.recaps.list(user.id, user.timeZone);
  }

  @Get('recaps/:month')
  month(@CurrentUser() user: AuthUser, @Param('month', zod(recapMonthSchema)) month: string) {
    return this.recaps.get(user.id, user.timeZone, month);
  }
}
