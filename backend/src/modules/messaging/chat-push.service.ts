import { Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { type Database, InjectDb } from '../../db/db.module';
import { conversationMembers, conversations, devices, messages } from '../../db/schema';
import { isExpoPushToken, sendExpoPush, type PushMessage } from '../recaps/push';
import { MessagingStore } from './messaging.store';
import { isCurrent, planMessagePush, pushPreview } from './rules';

/**
 * Expo push for new chat messages, through the free Expo push API (the same
 * helpers as the weekly recap). Best effort: it runs after the send has
 * committed and never throws.
 */
@Injectable()
export class ChatPush {
  private readonly logger = new Logger('ChatPush');

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly store: MessagingStore,
  ) {}

  /** `shareNoun` ("run", "post"…) is worked out when the share card is built. */
  async newMessage(conversationId: string, messageId: string, shareNoun: string | null): Promise<void> {
    try {
      const [msg] = await this.db
        .select({ senderId: messages.senderId, kind: messages.kind, body: messages.body, photoCount: sql<number>`cardinality(${messages.photoKeys})::int` })
        .from(messages)
        .where(eq(messages.id, messageId));
      if (!msg?.senderId || msg.kind === 'system') return;
      const [conv] = await this.db.select({ kind: conversations.kind, title: conversations.title }).from(conversations).where(eq(conversations.id, conversationId));
      if (!conv) return;

      const members = await this.store.members([conversationId]);
      const sender = members.find((m) => m.userId === msg.senderId);
      if (!sender) return;
      const recipients = members.filter((m) => m.userId !== msg.senderId && isCurrent(m.status));
      if (!recipients.length) return;
      const blocked = await this.store.blockedBy(recipients.map((r) => r.userId));

      const plans = planMessagePush(
        {
          conversationId,
          senderId: msg.senderId,
          senderName: sender.user.displayName,
          groupTitle: conv.kind === 'direct' ? null : (conv.title ?? 'Group'),
          preview: pushPreview({ kind: msg.kind, body: msg.body, photoCount: msg.photoCount, shareNoun }),
        },
        recipients.map((r) => ({
          userId: r.userId,
          status: r.status,
          muted: r.muted,
          previews: r.previews,
          requestNotified: r.requestNotifiedAt != null,
          blockedSender: blocked.get(r.userId)?.has(msg.senderId!) ?? false,
        })),
      );

      // Claim the one request push in the update itself, so two quick messages cannot both send it.
      const requestIds = plans.filter((p) => p.markRequestNotified).map((p) => p.userId);
      const claimed = new Set<string>();
      if (requestIds.length) {
        const rows = await this.db
          .update(conversationMembers)
          .set({ requestNotifiedAt: new Date() })
          .where(and(eq(conversationMembers.conversationId, conversationId), inArray(conversationMembers.userId, requestIds), isNull(conversationMembers.requestNotifiedAt)))
          .returning({ userId: conversationMembers.userId });
        for (const r of rows) claimed.add(r.userId);
      }
      const final = plans.filter((p) => !p.markRequestNotified || claimed.has(p.userId));
      if (!final.length) return;

      const byUser = new Map(final.map((p) => [p.userId, p]));
      const tokens = await this.db.select({ token: devices.token, userId: devices.userId }).from(devices).where(inArray(devices.userId, [...byUser.keys()]));
      const out: PushMessage[] = [];
      for (const t of tokens) {
        const p = byUser.get(t.userId);
        if (p && isExpoPushToken(t.token)) out.push({ to: t.token, title: p.title, body: p.body, data: p.data, sound: 'default' });
      }
      if (!out.length) return;

      const result = await sendExpoPush(out);
      if (result.unregistered.length) await this.db.delete(devices).where(inArray(devices.token, result.unregistered));
    } catch (err) {
      this.logger.warn(`Chat push failed: ${(err as Error).message}`);
    }
  }
}
