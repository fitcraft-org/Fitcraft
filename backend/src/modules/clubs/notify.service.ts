import { Injectable, Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { type Database, InjectDb } from '../../db/db.module';
import { devices, notifications, users } from '../../db/schema';
import { isExpoPushToken, sendExpoPush, type PushMessage } from '../recaps/push';

export interface ClubNotice {
  userId: string;
  actorId: string | null;
  /** circle_request | circle_approved | club_note */
  kind: 'circle_request' | 'circle_approved' | 'club_note';
  /** `circle` (the Circle id) or `enrolment` (the enrolment id). */
  targetType: 'circle' | 'enrolment';
  targetId: string;
  push: { title: string; body: string; url: string };
}

/**
 * Club notifications: a row in the notifications list and a best-effort Expo
 * push to the member's devices. Sample (demo) members are never notified, and
 * a failed push never fails the request that caused it.
 */
@Injectable()
export class ClubNotifier {
  private readonly logger = new Logger('ClubNotifier');

  constructor(@InjectDb() private readonly db: Database) {}

  async notify(n: ClubNotice): Promise<void> {
    const [to] = await this.db.select({ isDemo: users.isDemo, deletedAt: users.deletedAt }).from(users).where(eq(users.id, n.userId));
    if (!to || to.isDemo || to.deletedAt) return;
    await this.db.insert(notifications).values({ userId: n.userId, actorId: n.actorId, kind: n.kind, targetType: n.targetType, targetId: n.targetId });
    void this.push(n);
  }

  private async push(n: ClubNotice): Promise<void> {
    try {
      const tokens = (await this.db.select({ token: devices.token }).from(devices).where(eq(devices.userId, n.userId)))
        .map((d) => d.token)
        .filter(isExpoPushToken);
      if (!tokens.length) return;
      const messages: PushMessage[] = tokens.map((to) => ({ to, title: n.push.title, body: n.push.body, data: { url: n.push.url }, sound: 'default' }));
      await sendExpoPush(messages);
    } catch (err) {
      this.logger.warn(`Club push failed: ${(err as Error).message}`);
    }
  }
}
