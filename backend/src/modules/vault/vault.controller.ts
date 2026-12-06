import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  buyItemSchema,
  claimStarterSchema,
  createProposalSchema,
  cursorQuerySchema,
  ledgerQuerySchema,
  listSneakerSchema,
  marathonEntrySchema,
  projenateSchema,
  sendTokensSchema,
  stakeSchema,
  useItemSchema,
  voteSchema,
  type ClaimStarterInput,
  type CreateProposalInput,
  type CursorQuery,
  type ProjenateInput,
  type SendTokensInput,
} from '@fitcraft/shared';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { VaultService } from './vault.service';

const quoteQuerySchema = z.object({ a: z.string().uuid(), b: z.string().uuid() });
const marketQuerySchema = z.object({
  rarity: z.string().optional(),
  class: z.string().optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc']).optional(),
  mine: z.coerce.boolean().optional(),
});
const repairSchema = z.object({ useKit: z.boolean().default(false) });
/** A join with no body is a join without accepting terms (fine for a Mission; Ambition answers 400 `terms_required`). */
export const marathonEntryBody = marathonEntrySchema.default({});

/** The FitCraft Vault: the Web3 layer, simulated on the FitCraft Demo Chain. */
@Controller('vault')
export class VaultController {
  constructor(private readonly vault: VaultService) {}

  @Get()
  summary(@CurrentUser() user: AuthUser) {
    return this.vault.summary(user.id);
  }

  @Post('starter')
  claimStarter(@CurrentUser() user: AuthUser, @Body(zod(claimStarterSchema)) body: ClaimStarterInput) {
    return this.vault.claimStarter(user.id, body.class);
  }

  @Post('faucet')
  @HttpCode(200)
  faucet(@CurrentUser() user: AuthUser) {
    return this.vault.faucet(user.id);
  }

  // ---------------------------------------------------------------- sneakers

  @Get('sneakers')
  sneakers(@CurrentUser() user: AuthUser) {
    return this.vault.sneakers(user.id);
  }

  @Get('sneakers/:id')
  sneaker(@Param('id', ParseUUIDPipe) id: string) {
    return this.vault.sneaker(id);
  }

  @Post('sneakers/:id/equip')
  @HttpCode(200)
  equip(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.vault.equip(user.id, id);
  }

  @Post('sneakers/:id/level-up')
  @HttpCode(200)
  levelUp(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.vault.levelUp(user.id, id);
  }

  @Post('sneakers/:id/repair')
  @HttpCode(200)
  repair(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(repairSchema)) body: z.infer<typeof repairSchema>) {
    return this.vault.repair(user.id, id, body.useKit);
  }

  @Post('sneakers/:id/list')
  list(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(listSneakerSchema)) body: z.infer<typeof listSneakerSchema>) {
    return this.vault.list(user.id, id, body.priceFtc);
  }

  // ---------------------------------------------------------------- Projenation

  @Get('projenation/quote')
  quote(@CurrentUser() user: AuthUser, @Query(zod(quoteQuerySchema)) q: z.infer<typeof quoteQuerySchema>) {
    return this.vault.projenationQuote(user.id, q.a, q.b);
  }

  @Post('projenation')
  projenate(@CurrentUser() user: AuthUser, @Body(zod(projenateSchema)) body: ProjenateInput) {
    return this.vault.projenate(user.id, body);
  }

  // ---------------------------------------------------------------- marketplace

  @Get('market')
  market(@CurrentUser() user: AuthUser, @Query(zod(marketQuerySchema)) q: z.infer<typeof marketQuerySchema>) {
    return this.vault.market(user.id, q);
  }

  @Post('market/:id/buy')
  @HttpCode(200)
  buy(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.vault.buy(user.id, id);
  }

  @Delete('market/:id')
  @HttpCode(204)
  async cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.vault.cancelListing(user.id, id);
  }

  // ---------------------------------------------------------------- shop, items, transfers

  @Get('shop')
  shop() {
    return this.vault.shop();
  }

  @Post('shop/buy')
  @HttpCode(200)
  buyItem(@CurrentUser() user: AuthUser, @Body(zod(buyItemSchema)) body: z.infer<typeof buyItemSchema>) {
    return this.vault.buyItem(user.id, body.kind, body.qty);
  }

  @Post('items/use')
  @HttpCode(200)
  useItem(@CurrentUser() user: AuthUser, @Body(zod(useItemSchema)) body: z.infer<typeof useItemSchema>) {
    return this.vault.useItem(user.id, body.kind, body.sneakerId);
  }

  @Post('send')
  @HttpCode(200)
  send(@CurrentUser() user: AuthUser, @Body(zod(sendTokensSchema)) body: SendTokensInput) {
    return this.vault.send(user.id, body);
  }

  // ---------------------------------------------------------------- Craftians and governance

  @Get('craftian')
  craftian(@CurrentUser() user: AuthUser) {
    return this.vault.craftian(user.id);
  }

  @Post('stake')
  @HttpCode(200)
  stake(@CurrentUser() user: AuthUser, @Body(zod(stakeSchema)) body: z.infer<typeof stakeSchema>) {
    return this.vault.stake(user.id, body.amount);
  }

  @Post('unstake')
  @HttpCode(200)
  unstake(@CurrentUser() user: AuthUser, @Body(zod(stakeSchema)) body: z.infer<typeof stakeSchema>) {
    return this.vault.unstake(user.id, body.amount);
  }

  @Get('proposals')
  proposals(@CurrentUser() user: AuthUser) {
    return this.vault.proposals(user.id);
  }

  @Post('proposals')
  createProposal(@CurrentUser() user: AuthUser, @Body(zod(createProposalSchema)) body: CreateProposalInput) {
    return this.vault.createProposal(user.id, body);
  }

  @Post('proposals/:id/vote')
  @HttpCode(200)
  vote(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(voteSchema)) body: z.infer<typeof voteSchema>) {
    return this.vault.vote(user.id, id, body.choice);
  }

  // ---------------------------------------------------------------- marathons
  // Aliases of /marathons (marathons now live under Challenges; see MarathonsController).

  @Get('marathons')
  marathons(@CurrentUser() user: AuthUser) {
    return this.vault.marathons(user.id);
  }

  @Get('marathons/:id')
  marathon(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.vault.marathon(user.id, id);
  }

  @Post('marathons/:id/join')
  @HttpCode(200)
  join(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(marathonEntryBody)) body: z.infer<typeof marathonEntryBody>) {
    return this.vault.join(user.id, id, body.acceptTerms === true);
  }

  // ---------------------------------------------------------------- history

  @Get('ledger')
  ledger(@CurrentUser() user: AuthUser, @Query(zod(ledgerQuerySchema)) q: z.infer<typeof ledgerQuerySchema>) {
    return this.vault.ledger(user.id, q.cursor, q.limit, q.asset);
  }

  @Get('txs')
  txs(@CurrentUser() user: AuthUser, @Query(zod(cursorQuerySchema)) q: CursorQuery) {
    return this.vault.txs(user.id, q.cursor, q.limit);
  }

  @Get('txs/:hash')
  tx(@Param('hash') hash: string) {
    return this.vault.tx(hash);
  }

  @Get('earnings/:activityId')
  earning(@CurrentUser() user: AuthUser, @Param('activityId', ParseUUIDPipe) activityId: string) {
    return this.vault.earning(user.id, activityId);
  }
}
