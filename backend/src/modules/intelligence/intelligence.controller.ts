import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import {
  insightFeedbackSchema,
  intelPermissionsSchema,
  planAcceptSchema,
  planItemPatchSchema,
  planPreviewSchema,
} from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { INTEL_EVENT_KINDS, IntelligenceService } from './intelligence.service';

const eventSchema = z.object({ kind: z.enum(INTEL_EVENT_KINDS), insightId: z.string().uuid().optional() });

/** FitCraft Intelligence for the signed-in member. Every route is owner-only; other members' ids are 404. */
@Controller('intelligence')
export class IntelligenceController {
  constructor(private readonly intel: IntelligenceService) {}

  @Get('pulse')
  pulse(@CurrentUser() user: AuthUser) {
    return this.intel.pulse(user.id);
  }

  @Get('insights/:id')
  insight(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.intel.insight(user.id, id);
  }

  @Post('insights/:id/feedback')
  @HttpCode(204)
  async feedback(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(insightFeedbackSchema)) body: z.infer<typeof insightFeedbackSchema>,
  ) {
    await this.intel.feedback(user.id, id, body.kind);
  }

  @Post('plan/preview')
  @HttpCode(200)
  preview(@CurrentUser() user: AuthUser, @Body(zod(planPreviewSchema)) body: z.infer<typeof planPreviewSchema>) {
    return this.intel.planPreview(user.id, body);
  }

  @Get('plan')
  plan(@CurrentUser() user: AuthUser) {
    return this.intel.listPlan(user.id);
  }

  @Post('plan')
  accept(@CurrentUser() user: AuthUser, @Body(zod(planAcceptSchema)) body: z.infer<typeof planAcceptSchema>) {
    return this.intel.acceptPlan(user.id, body);
  }

  @Patch('plan/:id')
  patchItem(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(planItemPatchSchema)) body: z.infer<typeof planItemPatchSchema>,
  ) {
    return this.intel.patchPlanItem(user.id, id, body);
  }

  @Get('permissions')
  permissions(@CurrentUser() user: AuthUser) {
    return this.intel.permissions(user.id);
  }

  @Patch('permissions')
  updatePermissions(@CurrentUser() user: AuthUser, @Body(zod(intelPermissionsSchema)) body: z.infer<typeof intelPermissionsSchema>) {
    return this.intel.updatePermissions(user.id, body.domains);
  }

  @Delete('history')
  @HttpCode(204)
  async deleteHistory(@CurrentUser() user: AuthUser) {
    await this.intel.deleteHistory(user.id);
  }

  /** Privacy-safe usage events (what was seen and opened). Never health values. */
  @Post('events')
  @HttpCode(204)
  async event(@CurrentUser() user: AuthUser, @Body(zod(eventSchema)) body: z.infer<typeof eventSchema>) {
    await this.intel.logEvent(user.id, body.kind, body.insightId);
  }
}
