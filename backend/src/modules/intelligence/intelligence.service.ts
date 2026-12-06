import { Injectable } from '@nestjs/common';
import {
  addDays,
  INTEL_DOMAINS,
  type EnrolmentToday,
  type InsightDetail,
  type InsightFeedback,
  type IntelDomain,
  type IntelPermissions,
  type PlanItem,
  type PlanItemKind,
  type PlanPreview,
  type Pulse,
} from '@fitcraft/shared';
import { createHash } from 'node:crypto';
import { and, arrayOverlaps, asc, count, desc, eq, gte, isNull, lte, sql } from 'drizzle-orm';
import { badRequest, notFound } from '../../common/errors';
import { type Database, InjectDb } from '../../db/db.module';
import {
  activities,
  aiConversations,
  challengeEntries,
  challengeLogs,
  challengeRuns,
  challenges,
  checkins,
  consents,
  enrolments,
  foodEntries,
  goals,
  healthProfiles,
  intelEvents,
  intelFeedback,
  intelInsights,
  intelPlanItems,
  intelPulses,
  sleepLogs,
  targets,
  users,
  waterLogs,
} from '../../db/schema';
import { PersonalChallengesService } from '../challenges/personal.service';
import { ChallengesService } from '../clubs/challenges.service';
import { ClubsService } from '../clubs/clubs.service';
import { GoalsService } from '../goals/goals.service';
import { isRealDate } from '../goals/goals';
import { SleepService } from '../sleep/sleep.service';
import { clockFor } from './format';
import { buildPlanPreview, PLAN_LOOKBACK_DAYS } from './plan';
import {
  decidePulse,
  isNewUser,
  needsRecompute,
  normalizeDomains,
  REPEAT_COOLDOWN_DAYS,
  REVIEW_DAYS,
  statePulse,
  usesDisabledDomain,
  NOT_USEFUL_DAYS,
  type PulseHistory,
  type ScoredCandidate,
} from './pulse';
import { runRules, THRESHOLDS, type FactChallenge, type IntelFacts } from './rules';

type InsightRow = typeof intelInsights.$inferSelect;
type PlanRow = typeof intelPlanItems.$inferSelect;

export const INTEL_EVENT_KINDS = ['pulse_view', 'pulse_open', 'action', 'feedback'] as const;
export type IntelEventKind = (typeof INTEL_EVENT_KINDS)[number];

const DAY_MS = 86_400_000;

export interface Member {
  timeZone: string;
  domains: Record<IntelDomain, boolean>;
}

const toPlanItem = (r: PlanRow): PlanItem => ({
  id: r.id,
  kind: r.kind,
  title: r.title,
  detail: r.detail,
  localDate: r.localDate,
  minutes: r.minutes,
  state: r.state,
  sourceInsightId: r.sourceInsightId,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

/** The Pulse for a stored insight. */
export function insightPulse(row: InsightRow, at: Date): Pulse {
  return {
    id: row.id,
    state: 'INSIGHT_READY',
    category: row.category as Pulse['category'],
    ruleKey: row.ruleKey,
    title: row.title,
    observation: row.observation,
    meaning: row.meaning,
    action: row.action,
    observedWindow: { start: row.windowStart, end: row.windowEnd },
    dataConfidence: row.confidence as Pulse['dataConfidence'],
    updatedAt: at.toISOString(),
  };
}

/**
 * FitCraft Intelligence: the Profile Pulse, the evidence behind it, the plan
 * and what Intelligence may read. Facts come only from the fixed rules in
 * `rules.ts` over the member's own records; nothing here calls a model.
 * Everything is owner-only: another member's ids answer 404.
 */
@Injectable()
export class IntelligenceService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly goals: GoalsService,
    private readonly clubs: ClubsService,
    private readonly challenges: ChallengesService,
    private readonly sleep: SleepService,
    private readonly personal: PersonalChallengesService,
  ) {}

  // ---------------------------------------------------------------- member

  async member(userId: string): Promise<Member> {
    const [u] = await this.db.select({ tz: users.timeZone, domains: users.intelDomains }).from(users).where(eq(users.id, userId));
    if (!u) throw notFound('Account');
    return { timeZone: u.tz, domains: normalizeDomains(u.domains) };
  }

  // ---------------------------------------------------------------- pulse

  /**
   * The stored Pulse while it is fresh (under 24 h and no source record or
   * local day changed since), otherwise a recomputed one.
   */
  async pulse(userId: string, now = new Date()): Promise<Pulse> {
    const member = await this.member(userId);
    const stamp = await this.stampOf(userId, member, now);
    const [stored] = await this.db.select().from(intelPulses).where(eq(intelPulses.ownerId, userId));
    if (stored && !needsRecompute(stored, stamp, now)) {
      if (stored.state !== 'INSIGHT_READY') return stored.pulse as Pulse;
      if (stored.insightId) {
        const row = await this.insightRow(userId, stored.insightId);
        if (row && !usesDisabledDomain(row.domains, member.domains)) return insightPulse(row, stored.computedAt);
      }
    }
    return this.recompute(userId, member, stamp, now);
  }

  private async recompute(userId: string, member: Member, stamp: string, now: Date): Promise<Pulse> {
    const [facts, setup, history] = await Promise.all([this.loadFacts(userId, member, now), this.setupCounts(userId), this.history(userId, now)]);
    const decision = decidePulse({ domains: member.domains, newUser: isNewUser(setup), candidates: runRules(facts), history, now });

    let pulse: Pulse;
    let insightId: string | null = null;
    if (decision.state === 'INSIGHT_READY') {
      const row = await this.storeInsight(userId, decision.pick, now);
      insightId = row.id;
      pulse = insightPulse(row, now);
    } else {
      pulse = statePulse(decision, now);
    }
    const set = { state: pulse.state, insightId, pulse, stamp, computedAt: now };
    await this.db
      .insert(intelPulses)
      .values({ ownerId: userId, ...set })
      .onConflictDoUpdate({ target: intelPulses.ownerId, set });
    return pulse;
  }

  /**
   * Saves the chosen candidate. An identical one (same fingerprint) is
   * refreshed, never created twice. It is marked shown the first time, or
   * again once its cool-down is over.
   */
  private async storeInsight(userId: string, pick: ScoredCandidate, now: Date): Promise<InsightRow> {
    const c = pick.candidate;
    const content = {
      ruleKey: c.ruleKey,
      category: c.category,
      title: c.title,
      observation: c.observation,
      meaning: c.meaning,
      action: c.action,
      evidence: c.evidence,
      why: c.why,
      limits: c.limits,
      windowStart: c.window.start,
      windowEnd: c.window.end,
      confidence: c.confidence,
      score: pick.score,
      domains: c.domains,
    };
    const [row] = await this.db
      .insert(intelInsights)
      .values({ ownerId: userId, fingerprint: pick.fingerprint, ...content })
      .onConflictDoUpdate({ target: [intelInsights.ownerId, intelInsights.fingerprint], set: { ...content, withdrawnAt: null } })
      .returning();
    const shownAt = row!.shownAt;
    if (shownAt && now.getTime() < shownAt.getTime() + REPEAT_COOLDOWN_DAYS * DAY_MS) return row!;
    const [shown] = await this.db
      .update(intelInsights)
      .set({ shownAt: now, reviewAfter: new Date(now.getTime() + REVIEW_DAYS * DAY_MS) })
      .where(eq(intelInsights.id, row!.id))
      .returning();
    return shown!;
  }

  /**
   * A short summary of every source record the rules read (counts and the
   * latest change, per table), the member's local day and evening flag, and
   * their domains. Any change means the stored Pulse is out of date; deletes
   * change the counts, so they are caught too.
   */
  private async stampOf(userId: string, member: Member, now: Date): Promise<string> {
    const { today, hour } = clockFor(now, member.timeZone);
    const [row] = await this.db
      .select({
        s: sql<string>`concat_ws('|',
          (select count(*) filter (where a.deleted_at is null) || ':' || coalesce(max(a.updated_at)::text, '') from ${activities} a where a.owner_id = ${userId}),
          (select count(*) || ':' || coalesce(max(f.updated_at)::text, '') from ${foodEntries} f where f.owner_id = ${userId}),
          (select count(*) || ':' || coalesce(sum(w.ml), 0) || ':' || coalesce(max(w.created_at)::text, '') from ${waterLogs} w where w.owner_id = ${userId}),
          (select coalesce(sum(t.value), 0) || ':' || coalesce(max(t.created_at)::text, '') from ${targets} t where t.owner_id = ${userId} and t.metric = 'water_ml'),
          (select count(*) || ':' || coalesce(max(s.updated_at)::text, '') from ${sleepLogs} s where s.owner_id = ${userId}),
          (select count(*) || ':' || coalesce(max(c.completed_at)::text, '') from ${checkins} c join ${enrolments} e on e.id = c.enrolment_id where e.user_id = ${userId}),
          (select count(*) || ':' || count(*) filter (where e.state = 'active') || ':' || coalesce(max(coalesce(e.left_at, e.created_at))::text, '') from ${enrolments} e where e.user_id = ${userId}),
          (select coalesce(md5(string_agg(g.id::text || ':' || g.target || ':' || coalesce(g.ends_on::text, '') || ':' || coalesce(g.archived_at::text, '') || ':' || coalesce(g.completed_at::text, ''), ',' order by g.id)), '') from ${goals} g where g.user_id = ${userId}),
          (select count(*) || ':' || coalesce(max(x.joined_at)::text, '') from ${challengeEntries} x where x.user_id = ${userId}),
          (select count(*) || ':' || coalesce(string_agg(r.state, ',' order by r.id), '') || ':' || coalesce(max(r.created_at)::text, '') from ${challengeRuns} r where r.user_id = ${userId}),
          (select count(*) || ':' || coalesce(sum(l.value), 0) || ':' || coalesce(max(l.created_at)::text, '') from ${challengeLogs} l join ${challengeRuns} r on r.id = l.run_id where r.user_id = ${userId})
        )`,
      })
      .from(users)
      .where(eq(users.id, userId));
    const domains = INTEL_DOMAINS.map((d) => (member.domains[d] ? '1' : '0')).join('');
    return createHash('sha256')
      .update(`${today}|${hour >= THRESHOLDS.streakHour ? 'pm' : 'am'}|${domains}|${row?.s ?? ''}`)
      .digest('hex')
      .slice(0, 40);
  }

  /** Loads what the rules read. A domain that is off is not read at all. */
  async loadFacts(userId: string, member: Member, now: Date): Promise<IntelFacts> {
    const { today, hour } = clockFor(now, member.timeZone);
    const d = member.domains;
    const none = <T>(v: T) => Promise.resolve(v);
    const [recent, all, checkinDays, enrolmentsToday, myGoals, foodDays, waterDays, waterTarget, sleep, myChallenges, personal] = await Promise.all([
      d.activity
        ? this.db
            .select({
              id: activities.id,
              sport: activities.sport,
              source: activities.source,
              trustLevel: activities.trustLevel,
              startedAt: activities.startedAt,
              localDate: activities.localDate,
              movingSeconds: activities.movingSeconds,
              distanceM: activities.distanceM,
            })
            .from(activities)
            .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), gte(activities.localDate, addDays(today, -34))))
        : none([]),
      d.activity
        ? this.db
            .select({
              id: activities.id,
              sport: activities.sport,
              source: activities.source,
              trustLevel: activities.trustLevel,
              startedAt: activities.startedAt,
              localDate: activities.localDate,
              distanceM: activities.distanceM,
              elevationGainM: activities.elevationGainM,
              bestEfforts: activities.bestEfforts,
            })
            .from(activities)
            .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt)))
        : none([]),
      d.community
        ? this.db
            .selectDistinct({ day: sql<string>`to_char(${checkins.completedAt} at time zone ${member.timeZone}, 'YYYY-MM-DD')` })
            .from(checkins)
            .innerJoin(enrolments, eq(enrolments.id, checkins.enrolmentId))
            .where(and(eq(enrolments.userId, userId), gte(checkins.completedAt, new Date(now.getTime() - 400 * DAY_MS))))
        : none([]),
      d.community ? this.activeEnrolments(userId) : none([]),
      d.activity ? this.goals.list(userId, member.timeZone) : none([]),
      d.nutrition
        ? this.db
            .select({ localDate: foodEntries.localDate, entries: count() })
            .from(foodEntries)
            .where(and(eq(foodEntries.ownerId, userId), gte(foodEntries.localDate, addDays(today, -13)), lte(foodEntries.localDate, today)))
            .groupBy(foodEntries.localDate)
        : none([]),
      d.sleep_water
        ? this.db
            .select({ localDate: waterLogs.localDate, ml: sql<number>`sum(${waterLogs.ml})::int` })
            .from(waterLogs)
            .where(and(eq(waterLogs.ownerId, userId), gte(waterLogs.localDate, addDays(today, -6)), lte(waterLogs.localDate, today)))
            .groupBy(waterLogs.localDate)
        : none([]),
      d.sleep_water ? this.waterTarget(userId) : none(null),
      d.sleep_water ? this.sleep.between(userId, addDays(today, -13), today) : none([]),
      d.community && d.activity ? this.activeChallenges(userId, now) : none([]),
      // Personalised challenges read activity; body goals (weight, body fat) are never loaded.
      d.activity ? this.personal.pulseFacts(userId, now).catch(() => []) : none([]),
    ]);
    const since = addDays(today, -400);
    return {
      now,
      timeZone: member.timeZone,
      today,
      localHour: hour,
      domains: d,
      activities: recent,
      recordActivities: all,
      activityDates: [...new Set(all.map((a) => a.localDate).filter((x) => x >= since))],
      checkinDays: checkinDays.map((c) => c.day),
      enrolments: enrolmentsToday,
      goals: myGoals,
      foodDays,
      waterDays,
      waterTargetMl: waterTarget,
      sleep,
      challenges: myChallenges,
      personalChallenges: personal,
    };
  }

  private async activeEnrolments(userId: string): Promise<EnrolmentToday[]> {
    const rows = await this.db
      .select({ id: enrolments.id })
      .from(enrolments)
      .where(and(eq(enrolments.userId, userId), eq(enrolments.state, 'active')))
      .orderBy(asc(enrolments.id));
    // An enrolment whose club or programme is gone is skipped rather than failing the Pulse.
    const all = await Promise.all(rows.map((r) => this.clubs.today(userId, r.id).catch(() => null)));
    return all.filter((e): e is EnrolmentToday => e != null);
  }

  private async activeChallenges(userId: string, now: Date): Promise<FactChallenge[]> {
    const rows = await this.db
      .select({ slug: challenges.slug, joinedAt: challengeEntries.joinedAt })
      .from(challengeEntries)
      .innerJoin(challenges, eq(challenges.id, challengeEntries.challengeId))
      .where(and(eq(challengeEntries.userId, userId), eq(challenges.state, 'published'), lte(challenges.startsAt, now), gte(challenges.endsAt, now)));
    const out: FactChallenge[] = [];
    for (const r of rows) {
      const c = await this.challenges.get(userId, r.slug).catch(() => null);
      if (!c?.progress) continue;
      out.push({
        id: c.id,
        slug: c.slug,
        title: c.title,
        organiser: c.organiser,
        startsAt: new Date(c.startsAt),
        endsAt: new Date(c.endsAt),
        joinedAt: r.joinedAt,
        qualifyingDays: c.progress.qualifyingDays,
        targetDays: c.progress.targetDays,
        qualifyingActivityIds: c.progress.qualifyingActivityIds,
      });
    }
    return out;
  }

  private async waterTarget(userId: string): Promise<number | null> {
    const [t] = await this.db
      .select({ value: targets.value })
      .from(targets)
      .where(and(eq(targets.ownerId, userId), eq(targets.metric, 'water_ml')));
    return t?.value ?? null;
  }

  /** What decides NEW_USER. Counts only; nothing about the records themselves. */
  private async setupCounts(userId: string) {
    const [[a], [g], [e]] = await Promise.all([
      this.db
        .select({ n: count() })
        .from(activities)
        .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt))),
      this.db
        .select({ n: count() })
        .from(goals)
        .where(and(eq(goals.userId, userId), isNull(goals.archivedAt))),
      this.db
        .select({ n: count() })
        .from(enrolments)
        .where(and(eq(enrolments.userId, userId), eq(enrolments.state, 'active'))),
    ]);
    return { activitiesEver: a?.n ?? 0, activeGoals: g?.n ?? 0, activeEnrolments: e?.n ?? 0 };
  }

  private async history(userId: string, now: Date): Promise<PulseHistory> {
    const since = new Date(now.getTime() - Math.max(NOT_USEFUL_DAYS, REPEAT_COOLDOWN_DAYS) * DAY_MS);
    const [shown, feedback] = await Promise.all([
      this.db
        .select({ fingerprint: intelInsights.fingerprint, ruleKey: intelInsights.ruleKey, shownAt: intelInsights.shownAt, reviewAfter: intelInsights.reviewAfter })
        .from(intelInsights)
        .where(and(eq(intelInsights.ownerId, userId), isNull(intelInsights.withdrawnAt), gte(intelInsights.shownAt, since))),
      this.db
        .select({ ruleKey: intelInsights.ruleKey, fingerprint: intelInsights.fingerprint, kind: intelFeedback.kind, at: intelFeedback.createdAt })
        .from(intelFeedback)
        .innerJoin(intelInsights, eq(intelInsights.id, intelFeedback.insightId))
        .where(and(eq(intelFeedback.ownerId, userId), gte(intelFeedback.createdAt, since))),
    ]);
    return { insights: shown, feedback: feedback.map((f) => ({ ...f, kind: f.kind as InsightFeedback })) };
  }

  // ---------------------------------------------------------------- insights

  /** An insight of this member that is not withdrawn, or null. */
  private async insightRow(userId: string, id: string): Promise<InsightRow | null> {
    const [row] = await this.db
      .select()
      .from(intelInsights)
      .where(and(eq(intelInsights.id, id), eq(intelInsights.ownerId, userId), isNull(intelInsights.withdrawnAt)));
    return row ?? null;
  }

  private async ownInsight(userId: string, id: string): Promise<InsightRow> {
    const row = await this.insightRow(userId, id);
    if (!row) throw notFound('Insight');
    return row;
  }

  async insight(userId: string, id: string): Promise<InsightDetail> {
    const row = await this.ownInsight(userId, id);
    const member = await this.member(userId);
    if (usesDisabledDomain(row.domains, member.domains)) throw notFound('Insight');
    const [latest] = await this.db
      .select({ kind: intelFeedback.kind })
      .from(intelFeedback)
      .where(and(eq(intelFeedback.insightId, id), eq(intelFeedback.ownerId, userId)))
      .orderBy(desc(intelFeedback.createdAt))
      .limit(1);
    return {
      ...insightPulse(row, row.shownAt ?? row.createdAt),
      evidence: row.evidence,
      why: row.why,
      limits: row.limits,
      myFeedback: (latest?.kind as InsightFeedback | undefined) ?? null,
    };
  }

  /** The insight for chat context, or null when it is not this member's, withdrawn or reads a domain now off. */
  async insightContext(userId: string, id: string): Promise<InsightDetail | null> {
    try {
      return await this.insight(userId, id);
    } catch {
      return null;
    }
  }

  async assertOwnInsight(userId: string, id: string): Promise<void> {
    await this.insight(userId, id);
  }

  async feedback(userId: string, id: string, kind: InsightFeedback): Promise<void> {
    const row = await this.ownInsight(userId, id);
    await this.db.transaction(async (tx) => {
      await tx.insert(intelFeedback).values({ insightId: id, ownerId: userId, kind });
      await tx.insert(intelEvents).values({ ownerId: userId, kind: 'feedback', insightId: id, ruleKey: row.ruleKey });
      // Dismissed or unhelpful: the next Pulse is worked out afresh.
      if (kind === 'dismissed' || kind === 'not_useful') await tx.delete(intelPulses).where(eq(intelPulses.ownerId, userId));
    });
  }

  /** A privacy-safe usage event: kind, insight and rule only. */
  async logEvent(userId: string, kind: IntelEventKind, insightId: string | undefined): Promise<void> {
    let ruleKey: string | null = null;
    if (insightId) {
      const [row] = await this.db
        .select({ ruleKey: intelInsights.ruleKey })
        .from(intelInsights)
        .where(and(eq(intelInsights.id, insightId), eq(intelInsights.ownerId, userId)));
      if (!row) throw notFound('Insight');
      ruleKey = row.ruleKey;
    }
    await this.db.insert(intelEvents).values({ ownerId: userId, kind, insightId: insightId ?? null, ruleKey });
  }

  // ---------------------------------------------------------------- plan

  async planPreview(userId: string, input: { kind: PlanItemKind; insightId?: string }): Promise<PlanPreview> {
    const insight = input.insightId ? await this.ownInsight(userId, input.insightId) : null;
    const member = await this.member(userId);
    const now = new Date();
    const { today } = clockFor(now, member.timeZone);
    const d = member.domains;
    const [acts, profile, waterTarget, sleep, enrolled] = await Promise.all([
      input.kind === 'activity' && d.activity
        ? this.db
            .select({ localDate: activities.localDate, sport: activities.sport, movingSeconds: activities.movingSeconds })
            .from(activities)
            .where(
              and(
                eq(activities.ownerId, userId),
                isNull(activities.deletedAt),
                gte(activities.localDate, addDays(today, -(PLAN_LOOKBACK_DAYS - 1))),
                lte(activities.localDate, today),
              ),
            )
        : Promise.resolve([]),
      this.db.select({ minutesPerDay: healthProfiles.minutesPerDay }).from(healthProfiles).where(eq(healthProfiles.userId, userId)),
      input.kind === 'water' && d.sleep_water ? this.waterTarget(userId) : Promise.resolve(null),
      input.kind === 'sleep' && d.sleep_water ? this.sleep.between(userId, addDays(today, -13), today) : Promise.resolve([]),
      input.kind === 'club' && d.community ? this.activeEnrolments(userId) : Promise.resolve([]),
    ]);
    return buildPlanPreview({
      kind: input.kind,
      today,
      domains: d,
      sourceInsightId: insight?.id ?? null,
      activities: acts,
      sport: insight?.ruleKey === 'walk_consistency' ? 'walk' : null,
      minutesPerDay: profile[0]?.minutesPerDay ?? null,
      waterTargetMl: waterTarget,
      sleep,
      enrolments: enrolled
        .filter((e) => e.state === 'active')
        .map((e) => ({ enrolmentId: e.enrolmentId, clubName: e.club.name, dayIndex: e.dayIndex, durationDays: e.durationDays })),
    });
  }

  /** Upcoming steps and those from the last 7 days, soonest first. */
  async listPlan(userId: string): Promise<PlanItem[]> {
    const member = await this.member(userId);
    const { today } = clockFor(new Date(), member.timeZone);
    const rows = await this.db
      .select()
      .from(intelPlanItems)
      .where(and(eq(intelPlanItems.ownerId, userId), gte(intelPlanItems.localDate, addDays(today, -7))))
      .orderBy(asc(intelPlanItems.localDate), asc(intelPlanItems.createdAt), asc(intelPlanItems.id))
      .limit(100);
    return rows.map(toPlanItem);
  }

  async acceptPlan(
    userId: string,
    input: { sourceInsightId?: string | null; items: { kind: PlanItemKind; title: string; detail?: string | null; localDate: string; minutes?: number | null }[] },
  ): Promise<PlanItem[]> {
    const source = input.sourceInsightId ? await this.ownInsight(userId, input.sourceInsightId) : null;
    for (const i of input.items) if (!isRealDate(i.localDate)) throw badRequest('invalid_date', 'One of the dates is not a valid date');
    const rows = await this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(intelPlanItems)
        .values(
          input.items.map((i) => ({
            ownerId: userId,
            kind: i.kind,
            title: i.title,
            detail: i.detail ?? null,
            localDate: i.localDate,
            minutes: i.minutes ?? null,
            sourceInsightId: source?.id ?? null,
          })),
        )
        .returning();
      if (source) await tx.insert(intelFeedback).values({ insightId: source.id, ownerId: userId, kind: 'accepted' });
      return inserted;
    });
    return rows.sort((a, b) => (a.localDate < b.localDate ? -1 : a.localDate > b.localDate ? 1 : 0)).map(toPlanItem);
  }

  async patchPlanItem(
    userId: string,
    id: string,
    patch: Partial<{ state: PlanItem['state']; title: string; localDate: string; minutes: number | null }>,
  ): Promise<PlanItem> {
    if (patch.localDate !== undefined && !isRealDate(patch.localDate)) throw badRequest('invalid_date', 'That is not a valid date');
    const [row] = await this.db
      .update(intelPlanItems)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(intelPlanItems.id, id), eq(intelPlanItems.ownerId, userId)))
      .returning();
    if (!row) throw notFound('Plan item');
    return toPlanItem(row);
  }

  // ---------------------------------------------------------------- permissions

  async hasAiContextConsent(userId: string): Promise<boolean> {
    const [latest] = await this.db
      .select({ granted: consents.granted })
      .from(consents)
      .where(and(eq(consents.userId, userId), eq(consents.purpose, 'ai_context')))
      .orderBy(desc(consents.createdAt))
      .limit(1);
    return latest?.granted === true;
  }

  async permissions(userId: string): Promise<IntelPermissions> {
    const [member, aiContext] = await Promise.all([this.member(userId), this.hasAiContextConsent(userId)]);
    return { domains: member.domains, aiContext };
  }

  /**
   * Merges the change into the stored domains. Insights that read a domain
   * that is now off are withdrawn, and the Pulse is worked out afresh.
   */
  async updatePermissions(userId: string, domains: Partial<Record<IntelDomain, boolean>>): Promise<IntelPermissions> {
    const change = Object.fromEntries(Object.entries(domains).filter(([, v]) => typeof v === 'boolean'));
    await this.db.transaction(async (tx) => {
      if (Object.keys(change).length) {
        await tx
          .update(users)
          .set({ intelDomains: sql`${users.intelDomains} || ${JSON.stringify(change)}::jsonb` })
          .where(eq(users.id, userId));
      }
      const [u] = await tx.select({ domains: users.intelDomains }).from(users).where(eq(users.id, userId));
      const after = normalizeDomains(u?.domains);
      const off = INTEL_DOMAINS.filter((d) => !after[d]);
      if (off.length) {
        await tx
          .update(intelInsights)
          .set({ withdrawnAt: new Date() })
          .where(and(eq(intelInsights.ownerId, userId), isNull(intelInsights.withdrawnAt), arrayOverlaps(intelInsights.domains, off)));
      }
      await tx.delete(intelPulses).where(eq(intelPulses.ownerId, userId));
    });
    return this.permissions(userId);
  }

  /**
   * Deletes this member's Intelligence history: insights, feedback, plan,
   * events, the stored Pulse, and their AI conversations (messages and the
   * suggestions made in them go with them).
   */
  async deleteHistory(userId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.delete(intelPulses).where(eq(intelPulses.ownerId, userId));
      await tx.delete(intelEvents).where(eq(intelEvents.ownerId, userId));
      await tx.delete(intelFeedback).where(eq(intelFeedback.ownerId, userId));
      await tx.delete(intelPlanItems).where(eq(intelPlanItems.ownerId, userId));
      await tx.delete(aiConversations).where(eq(aiConversations.ownerId, userId));
      await tx.delete(intelInsights).where(eq(intelInsights.ownerId, userId));
    });
  }
}
