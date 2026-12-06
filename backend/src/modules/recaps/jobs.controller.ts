import { Controller, Headers, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import { Public } from '../../common/auth';
import { AppError, forbidden } from '../../common/errors';
import { env } from '../../config/env';
import { jobSecretMatches } from './job-secret';
import { WeeklyRecapJob } from './weekly-recap.job';

/**
 * Scheduled jobs, called by an external scheduler with `x-job-secret`. No
 * member sign-in: the shared secret is the only key. Without JOB_SECRET set,
 * the routes do not exist (404).
 */
@Controller('internal/jobs')
export class JobsController {
  constructor(private readonly weeklyRecap: WeeklyRecapJob) {}

  @Public()
  @Post('weekly-recap')
  @HttpCode(200)
  @RouteConfig({ rateLimit: { max: 6, timeWindow: '1 minute' } })
  weekly(@Headers('x-job-secret') secret: unknown) {
    const expected = env().JOB_SECRET;
    if (!expected) throw new AppError(HttpStatus.NOT_FOUND, 'not_found', 'Not found');
    if (!jobSecretMatches(secret, expected)) throw forbidden('Invalid job secret');
    return this.weeklyRecap.run();
  }
}
