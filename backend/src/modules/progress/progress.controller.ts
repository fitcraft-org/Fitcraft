import { Controller, Get, Query } from '@nestjs/common';
import { progressQuerySchema, type ProgressQuery } from '@fitcraft/shared';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { MyProgressService } from './progress.service';

/** The signed-in member's own progress. There is deliberately no route for anyone else's. */
@Controller('me/progress')
export class MyProgressController {
  constructor(private readonly progress: MyProgressService) {}

  @Get()
  get(@CurrentUser() user: AuthUser, @Query(zod(progressQuerySchema)) q: ProgressQuery) {
    return this.progress.get(user.id, user.timeZone, q);
  }
}
