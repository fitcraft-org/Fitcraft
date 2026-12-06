import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { badRequest } from '../../common/errors';
import { zod } from '../../common/zod.pipe';
import { leftoversSchema, mealAnswersSchema, mealPhotoSchema, type LeftoversInput, type MealAnswersInput, type MealPhotoInput } from '@fitcraft/shared';
import { AiService } from './ai.service';
import { MealPhotoService } from './meal-photo.service';

const estimateSchema = z
  .object({
    text: z.string().trim().min(2).max(500).optional(),
    // ~6 MB of base64; the app compresses to ≤1280 px JPEG first.
    imageBase64: z.string().max(8_000_000).optional(),
    mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']).optional(),
  })
  .refine((v) => v.text || v.imageBase64, { message: 'Provide a photo or a description' });

const messageSchema = z.object({ text: z.string().trim().min(1).max(2000) });

/** Optional: start the chat from a Pulse insight so it uses the same facts. */
const createSchema = z.object({ insightId: z.string().uuid().optional() }).nullish();

@Controller('ai')
export class AiController {
  constructor(
    private readonly ai: AiService,
    private readonly meals: MealPhotoService,
  ) {}

  @Get('status')
  status(@CurrentUser() user: AuthUser) {
    return this.ai.status(user.id);
  }

  @Post('food/estimate')
  @HttpCode(200)
  estimate(@CurrentUser() user: AuthUser, @Body(zod(estimateSchema)) body: z.infer<typeof estimateSchema>) {
    return this.ai.estimateFood(user.id, body);
  }

  /** Precise meal photos: one top photo, optionally one from the side. 501 when the AI adapter has no meal recognition (the app then uses /food/estimate). */
  @Post('food/photo')
  @HttpCode(200)
  photo(@CurrentUser() user: AuthUser, @Body(zod(mealPhotoSchema)) body: MealPhotoInput) {
    return this.meals.photo(user.id, body);
  }

  @Post('food/photo/:id/answers')
  @HttpCode(200)
  answers(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(mealAnswersSchema)) body: MealAnswersInput) {
    return this.meals.answers(user.id, id, body);
  }

  @Post('food/photo/:id/leftovers')
  @HttpCode(200)
  leftovers(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(zod(leftoversSchema)) body: LeftoversInput) {
    return this.meals.leftovers(user.id, id, body);
  }

  @Post('conversations')
  create(@CurrentUser() user: AuthUser, @Body(zod(createSchema)) body: z.infer<typeof createSchema>) {
    return this.ai.createConversation(user.id, body?.insightId);
  }

  @Get('conversations/:id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.ai.getConversation(user.id, id);
  }

  @Delete('conversations/:id')
  @HttpCode(204)
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.ai.deleteConversation(user.id, id);
  }

  /**
   * Server-sent events: `text`, `based_on`, `done`, `error`. Validation, quota and
   * availability errors are raised before the stream opens, as normal JSON errors.
   */
  @Post('conversations/:id/messages')
  async message(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(zod(messageSchema)) body: z.infer<typeof messageSchema>,
    @Res() reply: FastifyReply,
  ) {
    const stream = this.ai.sendMessage(user.id, id, body.text)[Symbol.asyncIterator]();
    const first = await stream.next(); // throws before headers are sent
    if (first.done) throw badRequest('empty_reply', 'No reply was produced');

    reply.hijack();
    reply.raw.writeHead(200, {
      ...(reply.getHeaders() as Record<string, string>),
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const send = (event: { type: string }) => {
      const { type, ...data } = event;
      // Tool calls are internal; only member-facing events are streamed.
      if (type === 'tool_call') return;
      reply.raw.write(`event: ${type}\ndata: ${JSON.stringify(type === 'done' ? {} : data)}\n\n`);
    };

    try {
      send(first.value);
      for (let next = await stream.next(); !next.done; next = await stream.next()) send(next.value);
    } catch {
      reply.raw.write(`event: error\ndata: ${JSON.stringify({ message: 'FitCraft AI is temporarily unavailable.' })}\n\n`);
    } finally {
      reply.raw.end();
    }
  }

  @Post('actions/:id/confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.ai.confirmAction(user.id, id);
  }

  @Post('actions/:id/reject')
  @HttpCode(204)
  async reject(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.ai.rejectAction(user.id, id);
  }
}
