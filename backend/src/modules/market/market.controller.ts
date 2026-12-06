import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import { buySchema, modelsQuerySchema, orderSchema, SHOP_CATEGORIES, WINNER_KINDS, type BuyInput, type ModelsQuery, type OrderInput, type PurchaseReceipt } from '@fitcraft/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { MarketService } from './market.service';
import { ShopService } from './shop.service';
import { WinnersService } from './winners.service';

const emptyAsMissing = (v: unknown) => (v === '' ? undefined : v);
const winnersQuerySchema = z.object({ kind: z.enum(WINNER_KINDS).default('marathons') });
const productsQuerySchema = z.object({ category: z.preprocess(emptyAsMissing, z.enum(SHOP_CATEGORIES).optional()) });
const productQuoteSchema = z.object({ qty: z.coerce.number().int().min(1).max(5).default(1) });
/** The app may send `class=` with no value for "all classes". */
const modelsQuery = z.preprocess((v) => (v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '')) : v), modelsQuerySchema);

/** 201 the first time, 200 with the same receipt when the key is sent again. */
function idempotent(reply: FastifyReply, r: { receipt: PurchaseReceipt; created: boolean }): PurchaseReceipt {
  reply.status(r.created ? 201 : 200);
  return r.receipt;
}

/**
 * The Marketplace (Home → third dot): NFTs (the FitCraft Sneakers collection
 * and members' listings), Buy $FTC, Winners & Earners and the Fitness Shop.
 * Everything runs on the FitCraft Demo Chain: no real money, tokens or deliveries.
 */
@Controller('market')
export class MarketController {
  constructor(
    private readonly market: MarketService,
    private readonly shop: ShopService,
    private readonly winnersFeed: WinnersService,
  ) {}

  // ---------------------------------------------------------------- NFTs

  @Get('home')
  home(@CurrentUser() user: AuthUser) {
    return this.market.home(user.id);
  }

  @Get('models')
  models(@CurrentUser() user: AuthUser, @Query(zod(modelsQuery)) q: ModelsQuery) {
    return this.market.models(user.id, q);
  }

  @Get('models/:slug')
  model(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.market.model(user.id, slug);
  }

  @Get('models/:slug/quote')
  modelQuote(@CurrentUser() user: AuthUser, @Param('slug') slug: string) {
    return this.market.modelQuote(user.id, slug);
  }

  @Post('models/:slug/buy')
  async buyModel(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(buySchema)) body: BuyInput, @Res({ passthrough: true }) reply: FastifyReply) {
    return idempotent(reply, await this.market.buyModel(user.id, slug, body.idempotencyKey));
  }

  @Get('listings/:id/quote')
  listingQuote(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.market.listingQuote(user.id, id);
  }

  @Post('listings/:id/buy')
  async buyListing(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(buySchema)) body: BuyInput, @Res({ passthrough: true }) reply: FastifyReply) {
    return idempotent(reply, await this.market.buyListing(user.id, id, body.idempotencyKey));
  }

  // ---------------------------------------------------------------- Buy $FTC (demo)

  @Get('ftc')
  ftc(@CurrentUser() user: AuthUser) {
    return this.market.ftcHome(user.id);
  }

  @Get('ftc/:packId/quote')
  packQuote(@Param('packId') packId: string) {
    return this.market.packQuote(packId);
  }

  @Post('ftc/:packId/buy')
  async buyPack(@CurrentUser() user: AuthUser, @Param('packId') packId: string, @Body(zod(buySchema)) body: BuyInput, @Res({ passthrough: true }) reply: FastifyReply) {
    return idempotent(reply, await this.market.buyPack(user.id, packId, body.idempotencyKey));
  }

  // ---------------------------------------------------------------- Winners & Earners

  @Get('winners')
  winners(@CurrentUser() user: AuthUser, @Query(zod(winnersQuerySchema)) q: z.infer<typeof winnersQuerySchema>) {
    return this.winnersFeed.feed(user.id, q.kind);
  }

  // ---------------------------------------------------------------- Fitness Shop (demo)

  @Get('products')
  products(@Query(zod(productsQuerySchema)) q: z.infer<typeof productsQuerySchema>) {
    return this.shop.products(q.category);
  }

  @Get('products/:slug')
  product(@Param('slug') slug: string) {
    return this.shop.product(slug);
  }

  @Get('products/:slug/quote')
  productQuote(@Param('slug') slug: string, @Query(zod(productQuoteSchema)) q: z.infer<typeof productQuoteSchema>) {
    return this.shop.quote(slug, q.qty);
  }

  @Post('products/:slug/order')
  async order(@CurrentUser() user: AuthUser, @Param('slug') slug: string, @Body(zod(orderSchema)) body: OrderInput, @Res({ passthrough: true }) reply: FastifyReply) {
    return idempotent(reply, await this.shop.order(user.id, slug, body));
  }
}
