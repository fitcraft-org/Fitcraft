import { Module } from '@nestjs/common';
import { MyProgressController } from './progress.controller';
import { MyProgressService } from './progress.service';

/**
 * GET /me/progress. Named "MyProgress" so it is not confused with the club
 * programme `ProgressService` in modules/clubs. The database comes from the global DbModule.
 */
@Module({
  controllers: [MyProgressController],
  providers: [MyProgressService],
})
export class MyProgressModule {}
