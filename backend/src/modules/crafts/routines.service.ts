import { Injectable } from '@nestjs/common';
import type { SavedRoutine } from '@fitcraft/shared';
import { and, desc, eq } from 'drizzle-orm';
import { notFound } from '../../common/errors';
import { userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { experts, savedRoutines, sessions, users } from '../../db/schema';
import { SessionsService } from '../sessions/sessions.service';

/** GymCraft "Save this routine": guided sessions a member keeps for later. Private to them. */
@Injectable()
export class RoutinesService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly sessions: SessionsService,
  ) {}

  /** Your saved routines that are still published, newest first. */
  async list(userId: string): Promise<SavedRoutine[]> {
    const rows = await this.db
      .select({ s: sessions, savedAt: savedRoutines.createdAt, instructor: userSummaryColumns })
      .from(savedRoutines)
      .innerJoin(sessions, eq(sessions.id, savedRoutines.sessionId))
      .leftJoin(users, eq(users.id, sessions.instructorId))
      .leftJoin(experts, eq(experts.userId, sessions.instructorId))
      .where(and(eq(savedRoutines.userId, userId), eq(sessions.state, 'published')))
      .orderBy(desc(savedRoutines.createdAt), desc(savedRoutines.sessionId));
    return rows.map((r) => ({ session: this.sessions.toSummary(r.s, r.instructor), savedAt: r.savedAt.toISOString() }));
  }

  /** Saves a published session (404 otherwise), or forgets it. Idempotent both ways. */
  async save(userId: string, sessionId: string, on: boolean): Promise<{ saved: boolean }> {
    if (!on) {
      await this.db.delete(savedRoutines).where(and(eq(savedRoutines.userId, userId), eq(savedRoutines.sessionId, sessionId)));
      return { saved: false };
    }
    const [s] = await this.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), eq(sessions.state, 'published')));
    if (!s) throw notFound('Session');
    await this.db.insert(savedRoutines).values({ userId, sessionId }).onConflictDoNothing();
    return { saved: true };
  }
}
