import { Injectable } from '@nestjs/common';
import type { Notification, Page } from '@fitcraft/shared';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { beforeCursor, decodeCursor, toPage } from '../../common/cursor';
import { toUserSummaryOrNull, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { devices, experts, notifications, users } from '../../db/schema';

@Injectable()
export class NotificationsService {
  constructor(@InjectDb() private readonly db: Database) {}

  async list(userId: string, cursorRaw: string | undefined, limit: number): Promise<Page<Notification>> {
    const cursor = decodeCursor(cursorRaw);
    const rows = await this.db
      .select({ n: notifications, actor: userSummaryColumns })
      .from(notifications)
      .leftJoin(users, eq(users.id, notifications.actorId))
      .leftJoin(experts, eq(experts.userId, notifications.actorId))
      .where(and(eq(notifications.userId, userId), beforeCursor(notifications.createdAt, notifications.id, cursor)))
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(limit + 1);
    return toPage(
      rows.map((r) => ({ ...r, id: r.n.id, createdAt: r.n.createdAt })),
      limit,
      (r) => ({
        id: r.n.id,
        kind: r.n.kind,
        actor: toUserSummaryOrNull(r.actor),
        targetType: r.n.targetType,
        targetId: r.n.targetId,
        read: r.n.readAt != null,
        createdAt: r.n.createdAt.toISOString(),
      }),
    );
  }

  async markRead(userId: string, ids?: string[]) {
    await this.db
      .update(notifications)
      .set({ readAt: new Date() })
      .where(
        and(
          eq(notifications.userId, userId),
          isNull(notifications.readAt),
          ids?.length ? inArray(notifications.id, ids) : undefined,
        ),
      );
  }

  async registerDevice(userId: string, token: string, platform: string) {
    await this.db
      .insert(devices)
      .values({ token, userId, platform })
      .onConflictDoUpdate({ target: devices.token, set: { userId, platform } });
  }
}
