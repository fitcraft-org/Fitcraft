import { Injectable, Logger } from '@nestjs/common';
import { addDays, localDateOf, type Units } from '@fitcraft/shared';
import { and, eq, gte, inArray, isNull, sql } from 'drizzle-orm';
import { conflict } from '../../common/errors';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, devices, notifications, users } from '../../db/schema';
import { recapDue } from './due';
import { chunk, isExpoPushToken, sendExpoPush, type PushMessage } from './push';
import { firstSentence, lastCompletedWeek } from './summary';
import { WeeklySummaryService } from './weekly-summary.service';

export const WEEKLY_RECAP_TITLE = 'Your week in short';
/** Members with a session in this many days get a recap. */
const ACTIVE_DAYS = 28;
/** Members handled at once. */
const CONCURRENCY = 5;

export interface WeeklyRecapResult {
  /** Members with at least one session in the last 28 days. */
  members: number;
  /** Of those, members whose Monday 07:00 has not come yet (or has passed) where they live. */
  notDue: number;
  /** Weekly summary rows written by this run (the rest already existed). */
  summariesCreated: number;
  notified: number;
  /** Skipped: already sent a `weekly_recap` for this week. */
  alreadyNotified: number;
  /** Members whose recap failed (logged; the run carries on). */
  failed: number;
  push: { messages: number; sent: number; failed: number; skippedTokens: number; tokensRemoved: number };
}

/**
 * POST /internal/jobs/weekly-recap, called by an external scheduler every
 * hour. Members live in every time zone, so each one is handled from 07:00
 * on their own Monday (Tuesday catches up a missed run). For each recently
 * active member who is due: make sure last week's summary
 * exists (rules only: the assistant is used lazily when they open it), add a
 * `weekly_recap` notification once per week, and send an Expo push to their
 * devices. Push problems never fail the run.
 */
@Injectable()
export class WeeklyRecapJob {
  private readonly logger = new Logger('WeeklyRecapJob');
  private running = false;

  constructor(
    @InjectDb() private readonly db: Database,
    private readonly summaries: WeeklySummaryService,
  ) {}

  async run(now = new Date()): Promise<WeeklyRecapResult> {
    if (this.running) throw conflict('job_running', 'The weekly recap is already running');
    this.running = true;
    try {
      return await this.runOnce(now);
    } finally {
      this.running = false;
    }
  }

  private async runOnce(now: Date): Promise<WeeklyRecapResult> {
    const since = new Date(now.getTime() - ACTIVE_DAYS * 86_400_000);
    const active = await this.db
      .selectDistinct({ id: users.id, timeZone: users.timeZone, units: users.units })
      .from(users)
      .innerJoin(activities, eq(activities.ownerId, users.id))
      .where(and(isNull(users.deletedAt), isNull(users.suspendedAt), isNull(activities.deletedAt), gte(activities.startedAt, since)));
    const members = active.filter((m) => recapDue(now, m.timeZone));

    const result: WeeklyRecapResult = {
      members: active.length,
      notDue: active.length - members.length,
      summariesCreated: 0,
      notified: 0,
      alreadyNotified: 0,
      failed: 0,
      push: { messages: 0, sent: 0, failed: 0, skippedTokens: 0, tokensRemoved: 0 },
    };
    const bodies = new Map<string, string>();

    for (const group of chunk(members, CONCURRENCY)) {
      await Promise.all(
        group.map(async (m) => {
          try {
            const r = await this.recapFor(m, now);
            if (r.status === 'already') {
              result.alreadyNotified += 1;
              return;
            }
            result.notified += 1;
            if (r.created) result.summariesCreated += 1;
            bodies.set(m.id, r.body);
          } catch (err) {
            result.failed += 1;
            this.logger.warn(`Weekly recap failed for a member: ${(err as Error).message}`);
          }
        }),
      );
    }

    if (bodies.size) result.push = await this.push(bodies);
    this.logger.log(`Weekly recap: ${JSON.stringify(result)}`);
    return result;
  }

  /** One member: summary row, then the notification (skipped when this week's was already sent). */
  private async recapFor(
    m: { id: string; timeZone: string; units: Units },
    now: Date,
  ): Promise<{ status: 'already' } | { status: 'notified'; created: boolean; body: string }> {
    const week = lastCompletedWeek(localDateOf(now, m.timeZone));
    // The notice for a week is sent on or after the Monday that follows it.
    const after = addDays(week.start, 7);
    const [sent] = await this.db
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, m.id),
          eq(notifications.kind, 'weekly_recap'),
          sql`(${notifications.createdAt} at time zone ${m.timeZone})::date >= ${after}::date`,
        ),
      )
      .limit(1);
    if (sent) return { status: 'already' };

    const summary = await this.summaries.ensureRules(m.id, m.units, week);
    await this.db.insert(notifications).values({ userId: m.id, kind: 'weekly_recap', targetType: 'weekly_summary' });
    return { status: 'notified', created: summary.created, body: firstSentence(summary.text) };
  }

  /** Expo pushes to every registered device of the notified members; tokens Expo no longer knows are removed. */
  private async push(bodies: Map<string, string>): Promise<WeeklyRecapResult['push']> {
    const out: WeeklyRecapResult['push'] = { messages: 0, sent: 0, failed: 0, skippedTokens: 0, tokensRemoved: 0 };
    try {
      const rows: { token: string; userId: string }[] = [];
      for (const ids of chunk([...bodies.keys()], 500)) {
        rows.push(...(await this.db.select({ token: devices.token, userId: devices.userId }).from(devices).where(inArray(devices.userId, ids))));
      }
      const messages: PushMessage[] = [];
      for (const r of rows) {
        if (!isExpoPushToken(r.token)) {
          out.skippedTokens += 1;
          continue;
        }
        messages.push({ to: r.token, title: WEEKLY_RECAP_TITLE, body: bodies.get(r.userId)!, data: { url: '/progress' }, sound: 'default' });
      }
      out.messages = messages.length;
      if (!messages.length) return out;

      const sent = await sendExpoPush(messages);
      out.sent = sent.sent;
      out.failed = sent.failed;
      if (sent.unregistered.length) {
        const removed = await this.db.delete(devices).where(inArray(devices.token, sent.unregistered)).returning({ token: devices.token });
        out.tokensRemoved = removed.length;
      }
    } catch (err) {
      this.logger.warn(`Weekly recap push failed: ${(err as Error).message}`);
    }
    return out;
  }
}
