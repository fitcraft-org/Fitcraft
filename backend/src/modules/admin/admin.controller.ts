import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { CONTENT_STATES, EXPERT_REQUEST_STATES, USER_ROLES } from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser, Roles } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { AdminService } from './admin.service';

const reportActionSchema = z.object({ action: z.enum(['hide', 'remove', 'dismiss', 'suspend_user']) });
const enquiryPatchSchema = z.object({
  state: z.enum(['new', 'in_progress', 'closed']),
  ownerAdminId: z.uuid().nullable().optional(),
});
const requestPatchSchema = z.object({ state: z.enum(EXPERT_REQUEST_STATES), responseNote: z.string().max(2000).optional() });
const noteSchema = z.object({ note: z.string().trim().min(5).max(1000) });
const sessionStateSchema = z.object({ state: z.enum(CONTENT_STATES) });
const memberQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(['all', 'active', 'suspended']).default('all'),
});
const roleSchema = z.object({ role: z.enum(USER_ROLES) });
const suspendSchema = z.object({ suspended: z.boolean(), note: z.string().trim().min(5).max(1000) });

@Controller('admin')
@Roles('admin', 'moderator')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('stats')
  stats() {
    return this.admin.stats();
  }

  /** Counts for the review queue: stories and updates in review, reels waiting for Explore, open reports. */
  @Get('review')
  review() {
    return this.admin.reviewCounts();
  }

  @Get('reports')
  reports(@Query('state', zod(z.enum(['open', 'actioned', 'dismissed']).default('open'))) state: 'open' | 'actioned' | 'dismissed') {
    return this.admin.listReports(state);
  }

  @Post('reports/:id/action')
  @HttpCode(204)
  async reportAction(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(reportActionSchema)) body: z.infer<typeof reportActionSchema>,
  ) {
    await this.admin.actOnReport(user.id, id, body.action);
  }

  @Get('enquiries')
  enquiries() {
    return this.admin.listEnquiries();
  }

  @Patch('enquiries/:id')
  @HttpCode(204)
  async updateEnquiry(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(enquiryPatchSchema)) body: z.infer<typeof enquiryPatchSchema>,
  ) {
    await this.admin.updateEnquiry(user.id, id, body);
  }

  @Get('expert-requests')
  expertRequests() {
    return this.admin.listExpertRequests();
  }

  @Patch('expert-requests/:id')
  @HttpCode(204)
  async updateRequest(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(requestPatchSchema)) body: z.infer<typeof requestPatchSchema>,
  ) {
    await this.admin.updateExpertRequest(user.id, id, body.state, body.responseNote);
  }

  @Get('experts')
  experts() {
    return this.admin.listExperts();
  }

  @Post('experts/:userId/verify')
  @Roles('admin')
  @HttpCode(204)
  async verify(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(zod(noteSchema)) body: z.infer<typeof noteSchema>,
  ) {
    await this.admin.verifyExpert(user.id, userId, body.note);
  }

  @Post('experts/:userId/unverify')
  @Roles('admin')
  @HttpCode(204)
  async unverify(
    @CurrentUser() user: AuthUser,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body(zod(noteSchema)) body: z.infer<typeof noteSchema>,
  ) {
    await this.admin.unverifyExpert(user.id, userId, body.note);
  }

  @Get('sessions')
  sessions(@Query('state', zod(z.enum(CONTENT_STATES).optional())) state?: (typeof CONTENT_STATES)[number]) {
    return this.admin.listSessions(state);
  }

  @Patch('sessions/:id')
  @Roles('admin')
  @HttpCode(204)
  async sessionState(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(sessionStateSchema)) body: z.infer<typeof sessionStateSchema>,
  ) {
    await this.admin.setSessionState(user.id, id, body.state);
  }

  @Get('members')
  members(@Query(zod(memberQuerySchema)) query: z.infer<typeof memberQuerySchema>) {
    return this.admin.listMembers({ q: query.q || undefined, role: query.role, status: query.status });
  }

  @Patch('members/:id/role')
  @Roles('admin')
  @HttpCode(204)
  async memberRole(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(roleSchema)) body: z.infer<typeof roleSchema>,
  ) {
    await this.admin.setMemberRole(user, id, body.role);
  }

  @Patch('members/:id/suspension')
  @HttpCode(204)
  async memberSuspension(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(suspendSchema)) body: z.infer<typeof suspendSchema>,
  ) {
    await this.admin.setMemberSuspended(user, id, body.suspended, body.note);
  }

  @Get('clubs')
  clubs() {
    return this.admin.listClubs();
  }

  @Patch('clubs/:id')
  @Roles('admin')
  @HttpCode(204)
  async clubState(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(sessionStateSchema)) body: z.infer<typeof sessionStateSchema>,
  ) {
    await this.admin.setClubState(user.id, id, body.state);
  }

  @Get('challenges')
  challenges() {
    return this.admin.listChallenges();
  }

  @Patch('challenges/:id')
  @Roles('admin')
  @HttpCode(204)
  async challengeState(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(sessionStateSchema)) body: z.infer<typeof sessionStateSchema>,
  ) {
    await this.admin.setChallengeState(user.id, id, body.state);
  }

  @Get('audit')
  @Roles('admin')
  audit(@Query('limit', zod(z.coerce.number().int().min(1).max(500).default(200))) limit: number) {
    return this.admin.listAudit(limit);
  }
}
