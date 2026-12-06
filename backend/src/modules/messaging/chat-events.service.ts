import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ChatStreamEvent } from '@fitcraft/shared';
import { CHAT_HUB, type ChatHub, type Delivery } from './hub';
import { MessagingStore } from './messaging.store';
import { isCurrent, messageAudience, readAudience, typingAudience, unreadAudience } from './rules';
import { viewMessage } from './views';

/**
 * Builds each realtime event from the receiving member's point of view and
 * hands it to the hub. Only members with an open stream get a view built.
 * Runs after the write has committed and never throws: a realtime problem
 * must not fail the request that caused it.
 */
@Injectable()
export class ChatEvents {
  private readonly logger = new Logger('ChatEvents');

  constructor(
    private readonly store: MessagingStore,
    @Inject(CHAT_HUB) private readonly hub: ChatHub,
  ) {}

  /**
   * A new message (`message`) or a changed one (`message_updated`: edit,
   * delete, reaction). Every current member who could see it gets their view;
   * with `inbox`, also their inbox row; with `unread`, members other than the
   * actor also get their new counts.
   */
  message(conversationId: string, messageId: string, opts: { created: boolean; actorId: string | null; inbox: boolean; unread: boolean }): Promise<void> {
    return this.safely(async () => {
      const members = await this.store.members([conversationId]);
      const listening = members.filter((m) => this.hub.isListening(m.userId));
      if (!listening.length) return;
      const [record, fan] = await Promise.all([this.store.loadMessage(messageId), this.store.fanoutMembers(members)]);
      if (!record) return;
      const audience = new Set(messageAudience(fan));
      const unreadFor = new Set(opts.unread ? unreadAudience(fan, opts.actorId) : []);
      const deliveries: Delivery[] = [];
      for (const m of listening) {
        // Messages from before someone joined are not theirs to see.
        if (!audience.has(m.userId) || record.createdAt.getTime() < m.joinedAt.getTime()) continue;
        const blocked = fan.find((f) => f.userId === m.userId)?.blocked;
        deliveries.push({ userId: m.userId, event: { type: opts.created ? 'message' : 'message_updated', message: viewMessage(record, m.userId, blocked) } });
        if (opts.inbox) deliveries.push(...(await this.inboxRow(m.userId, conversationId)));
        if (unreadFor.has(m.userId)) deliveries.push(await this.unreadEvent(m.userId));
      }
      this.hub.publish(deliveries);
    });
  }

  /** The chat changed (accepted, renamed, people added or removed): inbox rows and counts for these members (default: everyone in it). */
  conversation(conversationId: string, userIds?: readonly string[]): Promise<void> {
    return this.safely(async () => {
      const ids = userIds ?? (await this.store.members([conversationId])).filter((m) => isCurrent(m.status)).map((m) => m.userId);
      const deliveries: Delivery[] = [];
      for (const id of ids) {
        if (!this.hub.isListening(id)) continue;
        deliveries.push(...(await this.inboxRow(id, conversationId)), await this.unreadEvent(id));
      }
      this.hub.publish(deliveries);
    });
  }

  /** Someone left, was removed or declined: the chat disappears from their inbox. */
  removed(userId: string, conversationId: string): Promise<void> {
    return this.safely(async () => {
      if (!this.hub.isListening(userId)) return;
      this.hub.publish([{ userId, event: { type: 'conversation_removed', conversationId } }, await this.unreadEvent(userId)]);
    });
  }

  /** `typing`, to the other active members only (never to someone who blocked the typist). */
  typing(conversationId: string, typistId: string): Promise<void> {
    return this.safely(async () => {
      const members = await this.store.members([conversationId]);
      if (!members.some((m) => m.userId !== typistId && this.hub.isListening(m.userId))) return;
      const typist = members.find((m) => m.userId === typistId);
      if (!typist) return;
      const fan = await this.store.fanoutMembers(members);
      const event: ChatStreamEvent = { type: 'typing', conversationId, user: typist.user };
      this.hub.publish(typingAudience(fan, typistId).map((userId) => ({ userId, event })));
    });
  }

  /**
   * The reader's own streams get their new inbox row and counts; `read` goes
   * to the others only when the reader and that member both have read receipts on.
   */
  read(conversationId: string, readerId: string, messageId: string, at: Date): Promise<void> {
    return this.safely(async () => {
      const members = await this.store.members([conversationId]);
      const event: ChatStreamEvent = { type: 'read', conversationId, userId: readerId, messageId, at: at.toISOString() };
      const deliveries: Delivery[] = readAudience(
        members.map((m) => ({ ...m, blocked: new Set<string>() })),
        readerId,
      ).map((userId) => ({ userId, event }));
      if (this.hub.isListening(readerId)) deliveries.push(...(await this.inboxRow(readerId, conversationId)), await this.unreadEvent(readerId));
      this.hub.publish(deliveries);
    });
  }

  private async inboxRow(userId: string, conversationId: string): Promise<Delivery[]> {
    const summary = await this.store.summaryFor(userId, conversationId);
    return [{ userId, event: summary ? { type: 'conversation', conversation: summary } : { type: 'conversation_removed', conversationId } }];
  }

  private async unreadEvent(userId: string): Promise<Delivery> {
    return { userId, event: { type: 'unread', counts: await this.store.unreadCounts(userId) } };
  }

  private async safely(fn: () => Promise<void>): Promise<void> {
    try {
      await fn();
    } catch (err) {
      this.logger.warn(`Chat event failed: ${(err as Error).message}`);
    }
  }
}
