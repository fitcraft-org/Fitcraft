import { Injectable } from '@nestjs/common';
import type { CompleteSessionInput, Experience, SessionDetail, SessionStep, SessionSummary } from '@fitcraft/shared';
import { and, asc, eq, lte, sql } from 'drizzle-orm';
import { notFound } from '../../common/errors';
import { mediaUrl, toUserSummaryOrNull, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { experts, sessions, users } from '../../db/schema';
import { ActivitiesService } from '../activities/activities.service';

export interface SessionFilters {
  kind?: 'gym' | 'yoga';
  level?: Experience;
  maxMinutes?: number;
  equipment?: 'none';
}

@Injectable()
export class SessionsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly activities: ActivitiesService,
  ) {}

  async list(f: SessionFilters): Promise<SessionSummary[]> {
    const rows = await this.db
      .select({ s: sessions, instructor: userSummaryColumns })
      .from(sessions)
      .leftJoin(users, eq(users.id, sessions.instructorId))
      .leftJoin(experts, eq(experts.userId, sessions.instructorId))
      .where(
        and(
          eq(sessions.state, 'published'),
          f.kind ? eq(sessions.kind, f.kind) : undefined,
          f.level ? eq(sessions.level, f.level) : undefined,
          f.maxMinutes ? lte(sessions.durationMinutes, f.maxMinutes) : undefined,
          f.equipment === 'none' ? sql`cardinality(${sessions.equipment}) = 0` : undefined,
        ),
      )
      .orderBy(asc(sessions.durationMinutes), asc(sessions.title));
    return rows.map((r) => this.toSummary(r.s, r.instructor));
  }

  async get(id: string): Promise<SessionDetail> {
    const s = await this.loadPublished(id);
    const [instructor] = s.instructorId
      ? await this.db
          .select(userSummaryColumns)
          .from(users)
          .leftJoin(experts, eq(experts.userId, users.id))
          .where(eq(users.id, s.instructorId))
      : [];
    return {
      ...this.toSummary(s, instructor ?? null),
      goal: s.goal,
      prerequisites: s.prerequisites,
      steps: (s.steps as (SessionStep & { mediaKey?: string })[]).map(({ mediaKey, ...step }) => ({
        ...step,
        ...(mediaKey ? { mediaUrl: mediaUrl(mediaKey) ?? undefined } : {}),
      })),
      state: s.state,
    };
  }

  /** One completed session produces exactly one activity, even after retries. */
  async complete(userId: string, id: string, input: CompleteSessionInput) {
    const s = await this.loadPublished(id);
    return this.activities.create(
      userId,
      {
        idempotencyKey: input.idempotencyKey,
        sport: s.kind === 'yoga' ? 'yoga' : 'gym',
        source: 'session',
        title: s.title,
        startedAt: input.startedAt,
        timeZone: input.timeZone,
        elapsedSeconds: input.elapsedSeconds,
        perceivedEffort: input.perceivedEffort,
        visibility: 'followers',
        hideMap: true,
        sessionId: s.id,
      },
      { sets: input.sets },
    );
  }

  private async loadPublished(id: string) {
    const [s] = await this.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, id), eq(sessions.state, 'published')));
    if (!s) throw notFound('Session');
    return s;
  }

  toSummary(
    s: typeof sessions.$inferSelect,
    instructor: Parameters<typeof toUserSummaryOrNull>[0],
  ): SessionSummary {
    return {
      id: s.id,
      kind: s.kind === 'yoga' ? 'yoga' : 'gym',
      title: s.title,
      summary: s.summary,
      level: s.level,
      durationMinutes: s.durationMinutes,
      equipment: s.equipment,
      focus: s.focus,
      coverUrl: mediaUrl(s.coverKey),
      instructor: toUserSummaryOrNull(instructor),
      isDemo: s.isDemo,
    };
  }
}
