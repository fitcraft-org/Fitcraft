import { Injectable } from '@nestjs/common';
import type { ExpertDetail, ExpertRequest, ExpertRequestInput, ExpertSummary } from '@fitcraft/shared';
import { and, arrayContains, desc, eq, isNotNull } from 'drizzle-orm';
import { badRequest, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { expertRequests, experts, notifications, users } from '../../db/schema';

@Injectable()
export class ExpertsService {
  constructor(@InjectDb() private readonly db: Database) {}

  /** Only listed, admin-verified experts are shown to members. */
  async list(filters: { discipline?: string; language?: string }): Promise<ExpertSummary[]> {
    const rows = await this.db
      .select({ e: experts, u: userSummaryColumns })
      .from(experts)
      .innerJoin(users, eq(users.id, experts.userId))
      .where(
        and(
          eq(experts.isListed, true),
          isNotNull(experts.verifiedAt),
          filters.discipline ? eq(experts.discipline, filters.discipline) : undefined,
          filters.language ? arrayContains(experts.languages, [filters.language]) : undefined,
        ),
      );
    return rows.map((r) => this.toSummary(r.e, r.u));
  }

  async get(userId: string): Promise<ExpertDetail> {
    const r = await this.loadListed(userId);
    return {
      ...this.toSummary(r.e, r.u),
      biography: r.e.biography,
      services: r.e.services,
      credentials: r.e.credentials,
      availabilityNote: r.e.availabilityNote,
      verifiedAt: r.e.verifiedAt?.toISOString() ?? null,
    };
  }

  /** A request is an enquiry, not a booking: it starts as `submitted` and is owned by an admin. */
  async request(requesterId: string, expertId: string, input: ExpertRequestInput): Promise<ExpertRequest> {
    if (requesterId === expertId) throw badRequest('self_request', 'You cannot send a request to yourself');
    await this.loadListed(expertId);
    const [row] = await this.db
      .insert(expertRequests)
      .values({ requesterId, expertId, question: input.question, contactPref: input.contactPref })
      .returning();
    await this.db.insert(notifications).values({
      userId: expertId,
      actorId: requesterId,
      kind: 'expert_request',
      targetType: 'expert_request',
      targetId: row!.id,
    });
    return (await this.mine(requesterId)).find((r) => r.id === row!.id)!;
  }

  async mine(requesterId: string): Promise<ExpertRequest[]> {
    const rows = await this.db
      .select({ r: expertRequests, u: userSummaryColumns })
      .from(expertRequests)
      .innerJoin(users, eq(users.id, expertRequests.expertId))
      .leftJoin(experts, eq(experts.userId, expertRequests.expertId))
      .where(eq(expertRequests.requesterId, requesterId))
      .orderBy(desc(expertRequests.createdAt));
    return rows.map((x) => ({
      id: x.r.id,
      expert: toUserSummary(x.u),
      question: x.r.question,
      contactPref: x.r.contactPref,
      state: x.r.state,
      responseNote: x.r.responseNote,
      createdAt: x.r.createdAt.toISOString(),
      updatedAt: x.r.updatedAt.toISOString(),
    }));
  }

  private async loadListed(userId: string) {
    const [r] = await this.db
      .select({ e: experts, u: userSummaryColumns })
      .from(experts)
      .innerJoin(users, eq(users.id, experts.userId))
      .where(and(eq(experts.userId, userId), eq(experts.isListed, true), isNotNull(experts.verifiedAt)));
    if (!r) throw notFound('Expert');
    return r;
  }

  private toSummary(e: typeof experts.$inferSelect, u: Parameters<typeof toUserSummary>[0]): ExpertSummary {
    return {
      user: toUserSummary(u),
      discipline: e.discipline,
      headline: e.headline,
      languages: e.languages,
      areas: e.areas,
      isVerified: e.verifiedAt != null,
    };
  }
}
