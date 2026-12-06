import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  bodyMetricsSchema,
  consentUpdateSchema,
  demoToolsSchema,
  handleSchema,
  momentsSchema,
  onboardingSchema,
  premiumSchema,
  updateProfileSchema,
  type BodyMetricsInput,
  type ConsentUpdateInput,
  type DemoToolsInput,
  type OnboardingInput,
  type PremiumInput,
  type UpdateProfileInput,
} from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { MeService } from './me.service';
import { MomentsService } from './moments.service';

const privacyZoneSchema = z.object({
  label: z.string().trim().min(1).max(40),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  radiusM: z.number().int().min(100).max(1000),
});

@Controller('me')
export class MeController {
  constructor(
    private readonly me: MeService,
    private readonly moments: MomentsService,
  ) {}

  @Get()
  get(@CurrentUser() user: AuthUser) {
    return this.me.get(user.id);
  }

  @Post('onboarding')
  @HttpCode(200)
  onboard(@CurrentUser() user: AuthUser, @Body(zod(onboardingSchema)) body: OnboardingInput) {
    return this.me.onboard(user.id, body);
  }

  @Patch()
  update(@CurrentUser() user: AuthUser, @Body(zod(updateProfileSchema)) body: UpdateProfileInput) {
    return this.me.update(user.id, body);
  }

  @Put('body-metrics')
  bodyMetrics(@CurrentUser() user: AuthUser, @Body(zod(bodyMetricsSchema)) body: BodyMetricsInput) {
    return this.me.setBodyMetrics(user.id, body);
  }

  /** Premium (demo): a switch with no payment. Returns the new state. */
  @Put('premium')
  premium(@CurrentUser() user: AuthUser, @Body(zod(premiumSchema)) body: PremiumInput) {
    return this.me.setPremium(user.id, body.active);
  }

  /** Demo tools for sample clubs (Expert view). */
  @Put('demo')
  demo(@CurrentUser() user: AuthUser, @Body(zod(demoToolsSchema)) body: DemoToolsInput) {
    return this.me.setDemoTools(user.id, body.expertView);
  }

  @Post('consents')
  @HttpCode(200)
  consent(@CurrentUser() user: AuthUser, @Body(zod(consentUpdateSchema)) body: ConsentUpdateInput) {
    return this.me.setConsent(user.id, body);
  }

  @Post('deletion')
  @HttpCode(200)
  deletion(@CurrentUser() user: AuthUser) {
    return this.me.requestDeletion(user.id);
  }

  /** My Moments: up to five of your own photo posts, in order. Returns them as your profile shows them. */
  @Patch('moments')
  setMoments(@CurrentUser() user: AuthUser, @Body(zod(momentsSchema)) body: z.infer<typeof momentsSchema>) {
    return this.moments.set(user.id, body.postIds);
  }

  @Get('handle-available')
  async handleAvailable(@CurrentUser() user: AuthUser, @Query('handle', zod(handleSchema)) handle: string) {
    return { available: await this.me.isHandleAvailable(handle, user.id) };
  }

  @Get('privacy-zones')
  zones(@CurrentUser() user: AuthUser) {
    return this.me.listPrivacyZones(user.id);
  }

  @Post('privacy-zones')
  addZone(@CurrentUser() user: AuthUser, @Body(zod(privacyZoneSchema)) body: z.infer<typeof privacyZoneSchema>) {
    return this.me.addPrivacyZone(user.id, body);
  }

  @Delete('privacy-zones/:id')
  @HttpCode(204)
  async deleteZone(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.me.deletePrivacyZone(user.id, id);
  }
}
