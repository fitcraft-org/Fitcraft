import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { RouteConfig } from '@nestjs/platform-fastify';
import { enquirySchema, type EnquiryInput } from '@fitcraft/shared';
import { sql } from 'drizzle-orm';
import { Public } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { type Database, InjectDb } from '../../db/db.module';
import { enquiries } from '../../db/schema';

@Controller()
export class PublicController {
  constructor(@InjectDb() private readonly db: Database) {}

  @Public()
  @Get('health')
  async health() {
    try {
      await this.db.execute(sql`select 1`);
      return { status: 'ok', db: 'ok' };
    } catch {
      return { status: 'degraded', db: 'unreachable' };
    }
  }

  /** Website enquiry form. Strictly rate-limited per IP. */
  @Public()
  @Post('enquiries')
  @HttpCode(201)
  @RouteConfig({ rateLimit: { max: 5, timeWindow: '10 minutes' } })
  async enquiry(@Body(zod(enquirySchema)) body: EnquiryInput) {
    await this.db.insert(enquiries).values(body);
    return { ok: true };
  }
}
