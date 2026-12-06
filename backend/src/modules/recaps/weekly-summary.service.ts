import { Injectable, Logger } from '@nestjs/common';
import { localDateOf, type Units, type WeeklySummary } from '@fitcraft/shared';
import { and, count, eq, gte, isNull, lte } from 'drizzle-orm';
import { notFound } from '../../common/errors';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, users, weeklySummaries } from '../../db/schema';
import { AiService } from '../ai/ai.service';
import { loadRecapSessions } from './recap-data';
import {
  factLines,
  lastCompletedWeek,
  rulesSummary,
  SUMMARY_SYSTEM_PROMPT,
  summaryPrompt,
  validateAiSummary,
  weekFacts,
  type WeekFacts,
} from './summary';

type SummaryRow = typeof weeklySummaries.$inferSelect;

/** After a failed or skipped assistant attempt, wait this long before trying the same week again. */
const AI_RETRY_MS = 6 * 3600_000;

const toDto = (r: SummaryRow): WeeklySummary => ({
  weekStart: r.weekStart,
  text: r.text,
  source: r.source === 'ai' ? 'ai' : 'rules',
  createdAt: r.createdAt.toISOString(),
});

/**
 * GET /me/weekly-summary: a short read of the last finished Monday–Sunday week
 * in the member's time zone, written once and cached in `weekly_summaries`.
 *
 * The assistant writes it only with the member's `ai_context` consent, when AI
 * is on and today's chat quota has room (it counts as one chat use); anything
 * else, or any failure, falls back to plain rules. The Monday job stores
 * rules-only rows in bulk; the first open afterwards may upgrade one to an
 * assistant-written note.
 */
@Injectable()
export class WeeklySummaryService {
  private readonly logger = new Logger('WeeklySummary');
  /** `${userId}:${weekStart}` → when the assistant was last tried (per process; resets on deploy). */
  private readonly aiTriedAt = new Map<string, number>();

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly ai: AiService,
  ) {}

  async get(userId: string): Promise<WeeklySummary> {
    const [u] = await this.db.select({ timeZone: users.timeZone, units: users.units }).from(users).where(eq(users.id, userId));
    if (!u) throw notFound('Account');
    const week = lastCompletedWeek(localDateOf(new Date(), u.timeZone));
    const cached = await this.cached(userId, week.start);

    if (cached) {
      if (cached.source === 'ai') return toDto(cached);
      if (!(await this.ai.canAssist(userId)) || !this.mayTryAi(userId, week.start)) return toDto(cached);
      // A quiet week stays with the rules; only load the full history when there is something to write about.
      if (!(await this.hasSessions(userId, week.start, week.end))) return toDto(cached);
      const text = await this.tryAi(userId, weekFacts(await loadRecapSessions(this.db, userId, week.end), week.start), u.units);
      if (!text) return toDto(cached);
      const [upgraded] = await this.db
        .update(weeklySummaries)
        .set({ text, source: 'ai', createdAt: new Date() })
        .where(and(eq(weeklySummaries.userId, userId), eq(weeklySummaries.weekStart, week.start), eq(weeklySummaries.source, 'rules')))
        .returning();
      return toDto(upgraded ?? (await this.cached(userId, week.start)) ?? cached);
    }

    const facts = weekFacts(await loadRecapSessions(this.db, userId, week.end), week.start);
    let text: string | null = null;
    if (facts.sessions > 0 && (await this.ai.canAssist(userId)) && this.mayTryAi(userId, week.start)) {
      text = await this.tryAi(userId, facts, u.units);
    }
    return toDto(await this.store(userId, week.start, text ?? rulesSummary(facts, u.units), text ? 'ai' : 'rules'));
  }

  /**
   * For the Monday job: makes sure the week's row exists, written by rules
   * only (no assistant calls in bulk). Returns its text and whether it was new.
   */
  async ensureRules(userId: string, units: Units, week: { start: string; end: string }): Promise<{ text: string; created: boolean }> {
    const cached = await this.cached(userId, week.start);
    if (cached) return { text: cached.text, created: false };
    const facts = weekFacts(await loadRecapSessions(this.db, userId, week.end), week.start);
    const [row] = await this.db
      .insert(weeklySummaries)
      .values({ userId, weekStart: week.start, text: rulesSummary(facts, units), source: 'rules' })
      .onConflictDoNothing()
      .returning();
    if (row) return { text: row.text, created: true };
    const again = await this.cached(userId, week.start);
    return { text: again?.text ?? rulesSummary(facts, units), created: false };
  }

  // ---------------------------------------------------------------- internals

  private async cached(userId: string, weekStart: string): Promise<SummaryRow | undefined> {
    const [row] = await this.db
      .select()
      .from(weeklySummaries)
      .where(and(eq(weeklySummaries.userId, userId), eq(weeklySummaries.weekStart, weekStart)));
    return row;
  }

  /** Inserts once; a concurrent first open keeps whichever row landed first. */
  private async store(userId: string, weekStart: string, text: string, source: 'ai' | 'rules'): Promise<SummaryRow> {
    const [row] = await this.db.insert(weeklySummaries).values({ userId, weekStart, text, source }).onConflictDoNothing().returning();
    if (row) return row;
    const existing = await this.cached(userId, weekStart);
    if (!existing) throw new Error('Weekly summary insert conflicted but no row found');
    return existing;
  }

  private async hasSessions(userId: string, from: string, to: string): Promise<boolean> {
    const [r] = await this.db
      .select({ n: count() })
      .from(activities)
      .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), gte(activities.localDate, from), lte(activities.localDate, to)));
    return (r?.n ?? 0) > 0;
  }

  /** At most one assistant attempt per member and week every few hours, so a failing provider is not hammered. */
  private mayTryAi(userId: string, weekStart: string): boolean {
    const key = `${userId}:${weekStart}`;
    const last = this.aiTriedAt.get(key);
    if (last != null && Date.now() - last < AI_RETRY_MS) return false;
    if (this.aiTriedAt.size > 10_000) this.aiTriedAt.clear();
    this.aiTriedAt.set(key, Date.now());
    return true;
  }

  /** The assistant's note, checked against the facts; null on any problem (the caller uses the rules). */
  private async tryAi(userId: string, facts: WeekFacts, units: Units): Promise<string | null> {
    try {
      const raw = await this.ai.writeShort(userId, {
        system: SUMMARY_SYSTEM_PROMPT,
        prompt: summaryPrompt(facts, units),
        maxTokens: 220,
        timeoutMs: 20_000,
      });
      const text = validateAiSummary(raw, factLines(facts, units));
      if (!text) this.logger.warn('Assistant weekly summary failed validation; using rules');
      return text;
    } catch (err) {
      this.logger.warn(`Assistant weekly summary failed: ${(err as Error).message}`);
      return null;
    }
  }
}
