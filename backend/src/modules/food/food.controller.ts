import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Res } from '@nestjs/common';
import {
  createFoodEntrySchema,
  localDateSchema,
  updateFoodEntrySchema,
  waterLogSchema,
  type CreateFoodEntryInput,
  type UpdateFoodEntryInput,
  type WaterLogInput,
} from '@fitcraft/shared';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { FoodService } from './food.service';

@Controller()
export class FoodController {
  constructor(private readonly food: FoodService) {}

  @Get('foods/search')
  search(@Query('q') q = '') {
    return this.food.search(q.slice(0, 80));
  }

  @Get('foods/barcode/:code')
  barcode(@Param('code', zod(z.string().regex(/^\d{8,14}$/))) code: string) {
    return this.food.byBarcode(code);
  }

  /** Meals you logged at least three times in 30 days, for one-tap logging. */
  @Get('food/usual-meals')
  usualMeals(@CurrentUser() user: AuthUser) {
    return this.food.usualMeals(user.id);
  }

  @Get('foods/recent')
  recent(@CurrentUser() user: AuthUser) {
    return this.food.recent(user.id);
  }

  @Post('food-entries')
  async create(
    @CurrentUser() user: AuthUser,
    @Body(zod(createFoodEntrySchema)) body: CreateFoodEntryInput,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { entry, created } = await this.food.createEntry(user.id, body);
    reply.status(created ? 201 : 200);
    return entry;
  }

  @Patch('food-entries/:id')
  update(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(updateFoodEntrySchema)) body: UpdateFoodEntryInput,
  ) {
    return this.food.updateEntry(user.id, id, body);
  }

  @Delete('food-entries/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.food.deleteEntry(user.id, id);
  }

  @Post('water')
  async water(
    @CurrentUser() user: AuthUser,
    @Body(zod(waterLogSchema)) body: WaterLogInput,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const created = await this.food.addWater(user.id, body);
    reply.status(created ? 201 : 200);
    return { ok: true };
  }

  @Delete('water/:id')
  @HttpCode(204)
  async removeWater(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.food.deleteWater(user.id, id);
  }

  @Get('days/:localDate')
  day(@CurrentUser() user: AuthUser, @Param('localDate', zod(localDateSchema)) localDate: string) {
    return this.food.day(user.id, localDate);
  }
}
