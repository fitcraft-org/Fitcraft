import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { marathonEntryBody } from '../vault/vault.controller';
import { VaultService } from '../vault/vault.service';

/**
 * Marathons, under Challenges: TGIF (every Friday) and Mandala (a 24-day
 * cycle), each a free Mission and a paid Ambition, in each member's own time
 * zone. The ledger work (fees, rewards, prizes) stays in the Vault;
 * `/vault/marathons*` are aliases of these routes.
 */
@Controller()
export class MarathonsController {
  constructor(private readonly vault: VaultService) {}

  @Get('marathons')
  list(@CurrentUser() user: AuthUser) {
    return this.vault.marathons(user.id);
  }

  @Get('marathons/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.vault.marathon(user.id, id);
  }

  @Post('marathons/:id/join')
  @HttpCode(200)
  join(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(marathonEntryBody)) body: z.infer<typeof marathonEntryBody>) {
    return this.vault.join(user.id, id, body.acceptTerms === true);
  }

  @Get('me/marathon-history')
  history(@CurrentUser() user: AuthUser) {
    return this.vault.marathonHistory(user.id);
  }
}
