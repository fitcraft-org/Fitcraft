import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { FastifyReply } from 'fastify';
import { type AuthUser, CurrentUser } from '../../common/auth';
import { CHAT_HUB, sseFrame, type ChatHub } from './hub';
import { MessagingStore } from './messaging.store';

/**
 * GET /me/stream: the signed-in member's chat events as server-sent events
 * (`ChatStreamEvent`, one `event:` per type, the event as JSON in `data:`).
 * Starts with `retry: 5000` and the current `unread` counts; a `: ping`
 * comment follows every 25 seconds. Auth errors happen before the stream
 * opens, as normal JSON errors.
 */
@Controller('me')
export class ChatStreamController {
  constructor(
    @Inject(CHAT_HUB) private readonly hub: ChatHub,
    private readonly store: MessagingStore,
  ) {}

  @Get('stream')
  async stream(@CurrentUser() user: AuthUser, @Res() reply: FastifyReply) {
    const counts = await this.store.unreadCounts(user.id); // fails before headers are sent

    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      ...(reply.getHeaders() as Record<string, string>),
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    raw.write('retry: 5000\n\n');
    raw.write(sseFrame({ type: 'unread', counts }));

    const off = this.hub.connect(user.id, {
      write: (frame) => {
        if (raw.destroyed || raw.writableEnded) throw new Error('Stream closed');
        raw.write(frame);
      },
      close: () => raw.end(),
    });
    raw.on('close', off);
    raw.on('error', off);
  }
}
