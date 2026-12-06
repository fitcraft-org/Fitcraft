import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  heatmapQuerySchema,
  planRouteSchema,
  renameRouteSchema,
  saveRouteSchema,
  type HeatmapQuery,
  type PlanRouteInput,
  type SaveRouteInput,
} from '@fitcraft/shared';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { zod } from '../../common/zod.pipe';
import { RoutesService } from './routes.service';

/** Maps in Record: saved routes, the route planner and the personal heatmap. All private to the member. */
@Controller()
export class RoutesController {
  constructor(private readonly routes: RoutesService) {}

  @Get('routes')
  list(@CurrentUser() user: AuthUser) {
    return this.routes.list(user.id);
  }

  /** Declared before `routes/:id`. */
  @Post('routes/plan')
  @HttpCode(200)
  plan(@CurrentUser() user: AuthUser, @Body(zod(planRouteSchema)) body: PlanRouteInput) {
    return this.routes.plan(user.id, body);
  }

  @Post('routes')
  create(@CurrentUser() user: AuthUser, @Body(zod(saveRouteSchema)) body: SaveRouteInput) {
    return this.routes.create(user.id, body);
  }

  @Get('routes/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.routes.get(user.id, id);
  }

  @Patch('routes/:id')
  rename(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(renameRouteSchema)) body: z.infer<typeof renameRouteSchema>,
  ) {
    return this.routes.rename(user.id, id, body.name);
  }

  @Delete('routes/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.routes.remove(user.id, id);
  }

  @Get('me/heatmap')
  heatmap(@CurrentUser() user: AuthUser, @Query(zod(heatmapQuerySchema)) q: HeatmapQuery) {
    return this.routes.heatmap(user.id, q.months);
  }
}
