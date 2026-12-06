import { Injectable } from '@nestjs/common';
import {
  addDays,
  CHALLENGE_TEMPLATES,
  localDateOf,
  type ChallengeDefinition,
  type ChallengeFriend,
  type ChallengeLog,
  type ChallengeLogInput,
  type ChallengePreview,
  type ChallengeSuggestion,
  type JoinChallengeInput,
  type MyChallenge,
  type MyChallengeDetail,
  type StartChallengeInput,
  type UserSummary,
} from '@fitcraft/shared';
import { and, count, eq, gte, inArray, isNotNull, isNull, lte, ne, sql, type SQL } from 'drizzle-orm';
import { badRequest, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { notBlocked, VisibilityService } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import {
  activities,
  challengeDefs,
  challengeInvites,
  challengeLogs,
  challengeRuns,
  exerciseSets,
  experts,
  follows,
  healthProfiles,
  notifications,
  sessions,
  users,
} from '../../db/schema';
import { isRealDate } from '../goals/goals';
import { normalizeDomains } from '../intelligence/pulse';
import type { FactPersonalChallenge } from '../intelligence/rules';
import { PostsService } from '../social/posts.service';
import {
  checkLogValue,
  checkRunStart,
  checkStart,
  computeProgress,
  friendLine,
  isAdult,
  isBodyGoal,
  logKindFor,
  logLabelFor,
  readsActivities,
  suggestChallenges,
  usesGymcraftSets,
  winConditionOf,
  winResultOf,
  winTitleOf,
  type ActivityFact,
  type DefFacts,
  type LogFact,
  type RunFacts,
  type RunProgress,
  type SetFact,
} from './rules';
import { WinsService } from './wins.service';

type DefRow = typeof challengeDefs.$inferSelect;
type RunRow = typeof challengeRuns.$inferSelect;
type LogRow = typeof challengeLogs.$inferSelect;

/** A run with its definition and its progress, worked out in the owner's time zone. */
interface Evaluated {
  run: RunRow;
  def: DefRow;
  facts: RunFacts;
  result: RunProgress;
  logs: LogRow[];
  /** The owner's local today. */
  today: string;
}

const MAX_FRIENDS = 50;
const RECENT_RUNS = 20;

export const defFactsOf = (d: DefRow): DefFacts => ({
  goal: d.goal,
  rule: d.rule,
  unit: d.unit,
  target: d.target,
  targetIsChange: d.targetIsChange,
  perWeek: d.perWeek,
  weeks: d.weeks,
  days: d.days,
  variation: d.variation,
});

const toLogFact = (l: LogRow): LogFact => ({
  id: l.id,
  kind: l.kind,
  value: l.value,
  localDate: l.localDate,
  source: l.source,
  note: l.note,
  createdAt: l.createdAt,
});

const toLogDto = (l: LogRow): ChallengeLog => ({
  id: l.id,
  kind: l.kind,
  value: l.value,
  localDate: l.localDate,
  source: l.source,
  activityId: l.activityId,
  note: l.note,
  createdAt: l.createdAt.toISOString(),
});

/**
 * Personalised challenges: your own goal, schedule and completion rule,
 * alone or with friends (slides 3 and 4). Progress is computed on read from
 * the member's own logs and recorded sessions in their time zone; a run is
 * marked `won` (with its badge in My Wins) the moment its condition is met,
 * on a log or on a read, and `ended` once its last day has passed. Runs are
 * owner-only: anyone else's run id is 404. Body numbers never leave the run.
 */
@Injectable()
export class PersonalChallengesService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly visibility: VisibilityService,
    private readonly posts: PostsService,
    private readonly wins: WinsService,
  ) {}

  // ---------------------------------------------------------------- member

  private async member(userId: string, now = new Date()) {
    const [u] = await this.db
      .select({ timeZone: users.timeZone, domains: users.intelDomains, birthYear: healthProfiles.birthYear })
      .from(users)
      .leftJoin(healthProfiles, eq(healthProfiles.userId, users.id))
      .where(eq(users.id, userId));
    if (!u) throw notFound('Account');
    const today = safeLocalDate(now, u.timeZone);
    return { timeZone: u.timeZone, today, year: Number(today.slice(0, 4)), birthYear: u.birthYear ?? null, domains: normalizeDomains(u.domains) };
  }

  // ---------------------------------------------------------------- start

  /**
   * Creates the definition and the creator's run from one setup screen.
   * Invites go only to people the creator follows (accepted, no block either
   * way); anyone else in `invite` is skipped.
   */
  async start(userId: string, input: StartChallengeInput): Promise<MyChallenge> {
    const m = await this.member(userId);
    const checked = checkStart(input, { today: m.today, birthYear: m.birthYear, year: m.year });
    if (!checked.ok) throw badRequest(checked.code, checked.message, checked.details);
    const { def, run } = checked.value;
    const invitees = await this.invitable(userId, input.invite);

    const runId = await this.db.transaction(async (tx) => {
      const [d] = await tx
        .insert(challengeDefs)
        .values({
          creatorId: userId,
          goal: def.goal,
          title: def.title,
          rule: def.rule,
          unit: def.unit,
          target: def.target,
          targetIsChange: def.targetIsChange,
          perWeek: def.perWeek,
          weeks: def.weeks,
          days: def.days,
          variation: def.variation,
          bodyData: def.bodyData,
          winCondition: winConditionOf(def, run.endDate),
        })
        .returning({ id: challengeDefs.id });
      const [r] = await tx
        .insert(challengeRuns)
        .values({
          defId: d!.id,
          userId,
          startValue: run.start,
          goalValue: run.goalValue,
          startDate: run.startDate,
          endDate: run.endDate,
          days: run.days,
          startedFrom: input.startedFrom,
          withFriends: input.withFriends || invitees.length > 0,
        })
        .returning({ id: challengeRuns.id });
      if (invitees.length) {
        await tx
          .insert(challengeInvites)
          .values(invitees.map((to) => ({ defId: d!.id, fromUser: userId, toUser: to })))
          .onConflictDoNothing();
        await tx
          .insert(notifications)
          .values(invitees.map((to) => ({ userId: to, actorId: userId, kind: 'challenge_invite', targetType: 'personal_challenge', targetId: d!.id })));
      }
      return r!.id;
    });
    return this.myRun(userId, runId);
  }

  /** The people in `ids` the member may invite: accepted follows, no block, not deleted, not themselves. */
  private async invitable(userId: string, ids: readonly string[]): Promise<string[]> {
    const wanted = [...new Set(ids)].filter((id) => id !== userId);
    if (!wanted.length) return [];
    const rows = await this.db
      .select({ id: users.id })
      .from(follows)
      .innerJoin(users, eq(users.id, follows.followeeId))
      .where(
        and(
          eq(follows.followerId, userId),
          eq(follows.status, 'accepted'),
          inArray(follows.followeeId, wanted),
          isNull(users.deletedAt),
          notBlocked(userId, users.id),
        ),
      );
    return rows.map((r) => r.id);
  }

  // ---------------------------------------------------------------- reading your runs

  /** Your runs: active first (ending soonest first), then the most recent won or ended ones. Left runs are not listed. */
  async mine(userId: string): Promise<MyChallenge[]> {
    const rows = await this.rows(and(eq(challengeRuns.userId, userId), ne(challengeRuns.state, 'left'))!);
    const evaluated = await this.evaluate(rows);
    const active = evaluated.filter((e) => e.run.state === 'active').sort((a, b) => cmp(a.run.endDate, b.run.endDate) || cmp(a.run.id, b.run.id));
    const recent = evaluated
      .filter((e) => e.run.state !== 'active')
      .sort((a, b) => cmp(b.run.wonOn ?? b.run.endDate, a.run.wonOn ?? a.run.endDate) || cmp(a.run.id, b.run.id))
      .slice(0, RECENT_RUNS);
    return this.toMine(userId, [...active, ...recent]);
  }

  /** Your active runs (the Challenges hub). */
  async active(userId: string): Promise<MyChallenge[]> {
    return (await this.mine(userId)).filter((r) => r.state === 'active');
  }

  async detail(userId: string, runId: string): Promise<MyChallengeDetail> {
    const e = await this.own(userId, runId);
    const [mine] = await this.toMine(userId, [e]);
    const logs = [...e.logs.map(toLogDto), ...e.result.counted].sort((a, b) => cmp(b.localDate, a.localDate) || cmp(b.createdAt, a.createdAt));
    return { ...mine!, logs, friends: await this.friends(userId, e) };
  }

  private async myRun(userId: string, runId: string): Promise<MyChallenge> {
    const e = await this.own(userId, runId);
    const [mine] = await this.toMine(userId, [e]);
    return mine!;
  }

  /** The member's own run, evaluated; anyone else's is 404. */
  private async own(userId: string, runId: string): Promise<Evaluated> {
    const rows = await this.rows(and(eq(challengeRuns.id, runId), eq(challengeRuns.userId, userId))!);
    if (!rows.length) throw notFound('Challenge');
    const [e] = await this.evaluate(rows);
    return e!;
  }

  /**
   * Everyone else taking part (not left, no block with you), against their
   * own start: share and a short line, never body numbers.
   */
  private async friends(viewerId: string, e: Evaluated): Promise<ChallengeFriend[]> {
    const rows = await this.db
      .select({ run: challengeRuns, def: challengeDefs })
      .from(challengeRuns)
      .innerJoin(challengeDefs, eq(challengeDefs.id, challengeRuns.defId))
      .innerJoin(users, eq(users.id, challengeRuns.userId))
      .where(
        and(
          eq(challengeRuns.defId, e.def.id),
          ne(challengeRuns.state, 'left'),
          ne(challengeRuns.userId, viewerId),
          isNull(users.deletedAt),
          isNull(users.suspendedAt),
          notBlocked(viewerId, users.id),
        ),
      )
      .orderBy(challengeRuns.createdAt)
      .limit(MAX_FRIENDS - 1);
    const others = await this.evaluate(rows);
    const people = await this.summaries([viewerId, ...others.map((o) => o.run.userId)]);
    const all = [e, ...others];
    return all
      .map(
        (x): ChallengeFriend => ({
          user: people.get(x.run.userId)!,
          share: x.result.progress.share,
          state: x.run.state,
          isMe: x.run.userId === viewerId,
          line: friendLine(x.facts.def, x.result.progress),
        }),
      )
      .filter((f) => !!f.user)
      .sort((a, b) => b.share - a.share || (a.isMe === b.isMe ? 0 : a.isMe ? -1 : 1));
  }

  // ---------------------------------------------------------------- logs

  /**
   * Adds a set, a check-in or a session. Daily step goals take the phone's
   * count (`source: 'health'`): one per day, replaced on each post, never
   * added; a step count you type replaces your earlier one for that day.
   */
  async log(userId: string, runId: string, input: ChallengeLogInput): Promise<MyChallengeDetail> {
    const e = await this.own(userId, runId);
    if (e.run.state !== 'active') throw badRequest('challenge_not_active', 'This challenge is no longer active');
    const def = e.facts.def;
    const localDate = input.localDate ?? e.today;
    if (!isRealDate(localDate)) throw badRequest('invalid_date', 'That is not a real date');
    if (localDate > e.today) throw badRequest('invalid_date', "You can't log a day that hasn't happened yet");
    if (localDate < e.run.startDate || localDate > e.run.endDate) throw badRequest('outside_challenge', 'That day is outside this challenge');

    const steps = def.rule === 'daily_target' && def.unit === 'steps';
    if (input.source === 'health' && !steps) throw badRequest('health_steps_only', "Your phone's step count only counts for a daily step goal");
    if (!steps) {
      const expected = logKindFor(def);
      if (expected == null) throw badRequest('recorded_sessions_count', 'Recorded walks and hikes count by themselves for this challenge');
      if (input.kind !== expected) throw badRequest('wrong_log_kind', `This challenge takes "${expected}" logs`);
    }
    const problem = checkLogValue(def, input.value);
    if (problem) throw badRequest('invalid_value', problem);

    const values = { runId, kind: input.kind, value: input.value, localDate, source: input.source, note: input.note ?? null };
    if (steps && input.source === 'health') {
      await this.db
        .insert(challengeLogs)
        .values(values)
        .onConflictDoUpdate({
          target: [challengeLogs.runId, challengeLogs.localDate],
          targetWhere: sql`source = 'health'`,
          set: { value: input.value, kind: input.kind, note: input.note ?? null, createdAt: new Date() },
        });
    } else if (steps) {
      await this.db.transaction(async (tx) => {
        await tx
          .delete(challengeLogs)
          .where(and(eq(challengeLogs.runId, runId), eq(challengeLogs.localDate, localDate), eq(challengeLogs.source, 'manual')));
        await tx.insert(challengeLogs).values(values);
      });
    } else {
      await this.db.insert(challengeLogs).values(values);
    }
    return this.detail(userId, runId);
  }

  /** Removes one of your own manual logs from an active run. */
  async deleteLog(userId: string, runId: string, logId: string): Promise<void> {
    const e = await this.own(userId, runId);
    const log = e.logs.find((l) => l.id === logId);
    if (!log) throw notFound('Log');
    if (log.source !== 'manual') throw badRequest('not_manual', 'Only logs you added yourself can be removed');
    if (e.run.state !== 'active') throw badRequest('challenge_not_active', 'This challenge is no longer active');
    await this.db.delete(challengeLogs).where(and(eq(challengeLogs.id, logId), eq(challengeLogs.runId, runId)));
  }

  /** Leaves an active run. When the creator leaves, nobody new can join (`open: false`); others carry on. */
  async leave(userId: string, runId: string): Promise<void> {
    const [row] = await this.rows(and(eq(challengeRuns.id, runId), eq(challengeRuns.userId, userId))!);
    if (!row) throw notFound('Challenge');
    if (row.run.state !== 'active') return;
    await this.db.transaction(async (tx) => {
      await tx.update(challengeRuns).set({ state: 'left' }).where(and(eq(challengeRuns.id, runId), eq(challengeRuns.state, 'active')));
      if (row.def.creatorId === userId) await tx.update(challengeDefs).set({ state: 'closed' }).where(eq(challengeDefs.id, row.def.id));
    });
  }

  // ---------------------------------------------------------------- preview and join

  /**
   * Who may open a definition: its creator, anyone with a run in it, anyone
   * invited, or anyone who can see a post carrying it (the post rules: its
   * visibility, private accounts, blocks). Nobody with a block either way
   * with the creator. Otherwise 404.
   */
  private async access(viewerId: string, defId: string, postId?: string) {
    const [row] = await this.db
      .select({ def: challengeDefs, creator: userSummaryColumns })
      .from(challengeDefs)
      .innerJoin(users, eq(users.id, challengeDefs.creatorId))
      .leftJoin(experts, eq(experts.userId, challengeDefs.creatorId))
      .where(eq(challengeDefs.id, defId));
    if (!row) throw notFound('Challenge');
    const creatorId = row.def.creatorId;
    if (creatorId !== viewerId && (await this.visibility.relationship(viewerId, creatorId)).blocked) throw notFound('Challenge');

    let fromPost: ChallengePreview['fromPost'] = null;
    if (postId) {
      const post = await this.posts.get(viewerId, postId).catch(() => null);
      if (post?.challenge?.kind === 'personal' && post.challenge.id === defId) fromPost = { id: post.id, author: post.author };
    }
    if (!fromPost && creatorId !== viewerId) {
      const [[run], [invite]] = await Promise.all([
        this.db.select({ id: challengeRuns.id }).from(challengeRuns).where(and(eq(challengeRuns.defId, defId), eq(challengeRuns.userId, viewerId))),
        this.db.select({ to: challengeInvites.toUser }).from(challengeInvites).where(and(eq(challengeInvites.defId, defId), eq(challengeInvites.toUser, viewerId))),
      ]);
      if (!run && !invite) throw notFound('Challenge');
    }
    return { def: row.def, creator: toUserSummary(row.creator), fromPost };
  }

  /** What the swords button on a post opens: the challenge and the viewer's own run, never anyone's body numbers. */
  async preview(viewerId: string, defId: string, postId?: string): Promise<ChallengePreview> {
    const { def, creator, fromPost } = await this.access(viewerId, defId, postId);
    const m = await this.member(viewerId);
    const rows = await this.rows(and(eq(challengeRuns.defId, defId), eq(challengeRuns.userId, viewerId), ne(challengeRuns.state, 'left'))!);
    const mine = rows.length ? (await this.toMine(viewerId, await this.evaluate(rows)))[0]! : null;
    const t = CHALLENGE_TEMPLATES[def.goal];
    const adultOk = !t.adultOnly || isAdult(m.birthYear, m.year);
    const participants = await this.participants([def.id]);
    const takesStart = def.rule === 'best_set' || def.rule === 'reach_down';
    const closed = def.state !== 'open' && def.creatorId !== viewerId;
    return {
      challenge: this.toDefinition(def, creator, participants.get(def.id) ?? 0, mine?.endDate ?? null),
      fromPost,
      mine,
      open: !closed && adultOk,
      closedReason: closed ? 'The creator has left this challenge, so nobody new can join.' : !adultOk ? 'This challenge is for adults (18+).' : null,
      startQuestion: takesStart ? t.startQuestion : null,
    };
  }

  /**
   * Joins someone's challenge with your own starting point. From a post you
   * may see (`sourcePostId`), the join counts toward that post. Already in it
   * (active or won): returned as it is, not counted again. After leaving or
   * an ended run you start afresh. The creator gets `challenge_joined`.
   */
  async join(viewerId: string, defId: string, input: JoinChallengeInput): Promise<MyChallenge> {
    const { def, fromPost } = await this.access(viewerId, defId, input.sourcePostId);
    const [existing] = await this.db.select().from(challengeRuns).where(and(eq(challengeRuns.defId, defId), eq(challengeRuns.userId, viewerId)));
    if (existing && (existing.state === 'active' || existing.state === 'won')) return this.myRun(viewerId, existing.id);

    // Closed once its creator left; the creator coming back opens it again.
    if (def.state !== 'open' && def.creatorId !== viewerId) throw badRequest('challenge_closed', 'The creator has left this challenge, so it can no longer be joined');
    const m = await this.member(viewerId);
    const t = CHALLENGE_TEMPLATES[def.goal];
    if (t.adultOnly && !isAdult(m.birthYear, m.year)) {
      throw badRequest('adult_only', `${t.title} challenges are for adults (18+). Add your birth year in your profile to join.`);
    }
    const checked = checkRunStart(defFactsOf(def), { start: input.start, startDate: input.startDate, days: input.days }, m.today, 'join');
    if (!checked.ok) throw badRequest(checked.code, checked.message, checked.details);
    const run = checked.value;
    const sourcePostId = fromPost?.id ?? null;

    const runId = await this.db.transaction(async (tx) => {
      const fields = {
        startValue: run.start,
        goalValue: run.goalValue,
        startDate: run.startDate,
        endDate: run.endDate,
        days: run.days,
        state: 'active' as const,
        sourcePostId,
        withFriends: true,
        wonOn: null,
      };
      let id: string;
      if (existing) {
        // Starting afresh after leaving or an ended run: earlier logs go with the old attempt.
        await tx.delete(challengeLogs).where(eq(challengeLogs.runId, existing.id));
        await tx
          .update(challengeRuns)
          .set({ ...fields, startedFrom: sourcePostId ? 'post' : existing.startedFrom, createdAt: new Date() })
          .where(eq(challengeRuns.id, existing.id));
        id = existing.id;
      } else {
        const [r] = await tx
          .insert(challengeRuns)
          .values({ defId, userId: viewerId, ...fields, startedFrom: sourcePostId ? 'post' : 'invite' })
          .onConflictDoNothing({ target: [challengeRuns.defId, challengeRuns.userId] })
          .returning({ id: challengeRuns.id });
        if (!r) {
          // A second tap won the race: return the run it made, not counted twice.
          const [raced] = await tx.select({ id: challengeRuns.id }).from(challengeRuns).where(and(eq(challengeRuns.defId, defId), eq(challengeRuns.userId, viewerId)));
          return raced!.id;
        }
        id = r.id;
      }
      if (def.creatorId !== viewerId) {
        await tx.insert(notifications).values({ userId: def.creatorId, actorId: viewerId, kind: 'challenge_joined', targetType: 'personal_challenge', targetId: defId });
      } else if (def.state !== 'open') {
        await tx.update(challengeDefs).set({ state: 'open' }).where(eq(challengeDefs.id, defId));
      }
      return id;
    });
    return this.myRun(viewerId, runId);
  }

  // ---------------------------------------------------------------- suggestions and Pulse

  /**
   * "Suggested for me": fixed rules over your own sessions and GymCraft sets
   * (see `suggestChallenges`). Nothing when Intelligence may not read your
   * activity. Never weight or body-fat goals.
   */
  async suggestions(userId: string): Promise<ChallengeSuggestion[]> {
    const m = await this.member(userId);
    if (!m.domains.activity) return [];
    const [acts, sets, runs] = await Promise.all([
      this.db
        .select({ sport: activities.sport, localDate: activities.localDate, movingSeconds: activities.movingSeconds, sessionKind: sessions.kind })
        .from(activities)
        .leftJoin(sessions, eq(sessions.id, activities.sessionId))
        .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), gte(activities.localDate, addDays(m.today, -27)), lte(activities.localDate, m.today))),
      this.db
        .select({ exercise: exerciseSets.exercise, reps: exerciseSets.reps, localDate: activities.localDate })
        .from(exerciseSets)
        .innerJoin(activities, eq(activities.id, exerciseSets.activityId))
        .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), gte(activities.localDate, addDays(m.today, -89)), isNotNull(exerciseSets.reps))),
      this.db
        .select({ goal: challengeDefs.goal })
        .from(challengeRuns)
        .innerJoin(challengeDefs, eq(challengeDefs.id, challengeRuns.defId))
        .where(and(eq(challengeRuns.userId, userId), eq(challengeRuns.state, 'active'))),
    ]);
    return suggestChallenges({ today: m.today, activities: acts, sets, activeGoals: runs.map((r) => r.goal) });
  }

  /** For the Pulse: the member's active runs without body measurements, with progress. */
  async pulseFacts(userId: string, now = new Date()): Promise<FactPersonalChallenge[]> {
    const rows = await this.rows(and(eq(challengeRuns.userId, userId), eq(challengeRuns.state, 'active'), eq(challengeDefs.bodyData, false))!);
    const evaluated = await this.evaluate(rows, now);
    return evaluated
      .filter((e) => e.run.state === 'active' && !isBodyGoal(e.def.goal))
      .map((e) => ({
        runId: e.run.id,
        title: e.def.title,
        goal: e.def.goal,
        unit: e.def.unit,
        startDate: e.run.startDate,
        endDate: e.run.endDate,
        progress: e.result.progress,
        activityIds: e.result.activityIds,
        countsGymcraft: usesGymcraftSets(e.def),
      }));
  }

  // ---------------------------------------------------------------- evaluation

  private rows(where: SQL) {
    return this.db
      .select({ run: challengeRuns, def: challengeDefs })
      .from(challengeRuns)
      .innerJoin(challengeDefs, eq(challengeDefs.id, challengeRuns.defId))
      .where(where);
  }

  /**
   * Progress for each run from its owner's records, in the owner's time zone.
   * An active run whose condition is met becomes `won` (with its badge and a
   * `challenge_won` notification); one past its last day becomes `ended`.
   */
  private async evaluate(rows: { run: RunRow; def: DefRow }[], now = new Date()): Promise<Evaluated[]> {
    if (!rows.length) return [];
    const owners = [...new Set(rows.map((r) => r.run.userId))];
    const zones = new Map(
      (await this.db.select({ id: users.id, tz: users.timeZone }).from(users).where(inArray(users.id, owners))).map((u) => [u.id, u.tz]),
    );
    const logRows = await this.db
      .select()
      .from(challengeLogs)
      .where(inArray(challengeLogs.runId, rows.map((r) => r.run.id)));

    const out: Evaluated[] = [];
    for (const owner of owners) {
      const mine = rows.filter((r) => r.run.userId === owner);
      const today = safeLocalDate(now, zones.get(owner) ?? 'UTC');
      const { acts, sets } = await this.records(owner, mine);
      for (const { run, def } of mine) {
        const facts: RunFacts = { def: defFactsOf(def), start: run.startValue, goalValue: run.goalValue, startDate: run.startDate, endDate: run.endDate, days: run.days };
        const logs = logRows.filter((l) => l.runId === run.id);
        const result = computeProgress(facts, logs.map(toLogFact), acts, sets, today);
        const e: Evaluated = { run: { ...run }, def, facts, result, logs, today };
        await this.settleRun(e);
        out.push(e);
      }
    }
    return out;
  }

  /** The owner's recorded sessions and GymCraft sets over the runs' dates, read only when a run counts them. */
  private async records(owner: string, rows: { run: RunRow; def: DefRow }[]): Promise<{ acts: ActivityFact[]; sets: SetFact[] }> {
    const needs = rows.filter((r) => readsActivities(defFactsOf(r.def)));
    if (!needs.length) return { acts: [], sets: [] };
    const from = needs.map((r) => r.run.startDate).sort()[0]!;
    const to = needs.map((r) => r.run.endDate).sort().pop()!;
    const range = and(eq(activities.ownerId, owner), isNull(activities.deletedAt), gte(activities.localDate, from), lte(activities.localDate, to));
    const [acts, sets] = await Promise.all([
      this.db
        .select({
          id: activities.id,
          sport: activities.sport,
          title: activities.title,
          localDate: activities.localDate,
          startedAt: activities.startedAt,
          movingSeconds: activities.movingSeconds,
          distanceM: activities.distanceM,
          sessionKind: sessions.kind,
          sessionFocus: sessions.focus,
        })
        .from(activities)
        .leftJoin(sessions, eq(sessions.id, activities.sessionId))
        .where(range),
      needs.some((r) => usesGymcraftSets(r.def))
        ? this.db
            .select({
              id: exerciseSets.id,
              activityId: exerciseSets.activityId,
              exercise: exerciseSets.exercise,
              reps: exerciseSets.reps,
              localDate: activities.localDate,
              startedAt: activities.startedAt,
            })
            .from(exerciseSets)
            .innerJoin(activities, eq(activities.id, exerciseSets.activityId))
            .where(range)
        : Promise.resolve([]),
    ]);
    return { acts, sets };
  }

  /** Moves an active run to `won` or `ended` once, here on read or after a log. */
  private async settleRun(e: Evaluated): Promise<void> {
    if (e.run.state !== 'active') return;
    const metOn = e.result.metOn;
    if (metOn) {
      const won = await this.db.transaction(async (tx) => {
        const [row] = await tx
          .update(challengeRuns)
          .set({ state: 'won', wonOn: metOn })
          .where(and(eq(challengeRuns.id, e.run.id), eq(challengeRuns.state, 'active')))
          .returning({ id: challengeRuns.id });
        if (!row) return false;
        await this.wins.award(tx, {
          userId: e.run.userId,
          kind: 'personal',
          title: winTitleOf(e.def.title),
          result: winResultOf(e.facts, e.result.progress),
          completedOn: metOn,
          refId: e.run.id,
          marathon: null,
          bodyData: e.def.bodyData,
          target: { type: 'challenge_run', id: e.run.id },
        });
        return true;
      });
      if (won) {
        e.run.state = 'won';
        e.run.wonOn = metOn;
      } else {
        const [fresh] = await this.db.select().from(challengeRuns).where(eq(challengeRuns.id, e.run.id));
        if (fresh) e.run = fresh;
      }
    } else if (e.today > e.run.endDate) {
      await this.db.update(challengeRuns).set({ state: 'ended' }).where(and(eq(challengeRuns.id, e.run.id), eq(challengeRuns.state, 'active')));
      e.run.state = 'ended';
    }
  }

  // ---------------------------------------------------------------- views

  private async toMine(userId: string, list: Evaluated[]): Promise<MyChallenge[]> {
    if (!list.length) return [];
    const [creators, participants, winIds] = await Promise.all([
      this.summaries(list.map((e) => e.def.creatorId)),
      this.participants(list.map((e) => e.def.id)),
      this.wins.forRuns(userId, list.filter((e) => e.run.state === 'won').map((e) => e.run.id)),
    ]);
    return list.map((e) => ({
      id: e.run.id,
      challenge: this.toDefinition(e.def, creators.get(e.def.creatorId)!, participants.get(e.def.id) ?? 0, e.run.endDate),
      start: e.run.startValue,
      goalValue: e.run.goalValue,
      startDate: e.run.startDate,
      endDate: e.run.endDate,
      days: e.run.days,
      state: e.run.state,
      startedFrom: e.run.startedFrom,
      sourcePostId: e.run.sourcePostId,
      withFriends: e.run.withFriends,
      progress: e.result.progress,
      logLabel: logLabelFor(e.def),
      wonOn: e.run.wonOn,
      winId: winIds.get(e.run.id) ?? null,
      createdAt: e.run.createdAt.toISOString(),
    }));
  }

  /** The shared definition. `endDate` dates the win condition (a viewer who hasn't joined gets it in weeks from their start). */
  private toDefinition(def: DefRow, creator: UserSummary, participants: number, endDate: string | null): ChallengeDefinition {
    return {
      id: def.id,
      creator,
      goal: def.goal,
      title: def.title,
      rule: def.rule,
      unit: def.unit,
      target: def.target,
      targetIsChange: def.targetIsChange,
      perWeek: def.perWeek,
      weeks: def.weeks,
      days: def.days,
      variation: def.variation,
      bodyData: def.bodyData,
      winCondition: winConditionOf(defFactsOf(def), endDate),
      participants,
      createdAt: def.createdAt.toISOString(),
    };
  }

  private async summaries(ids: readonly string[]): Promise<Map<string, UserSummary>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await this.db.select(userSummaryColumns).from(users).leftJoin(experts, eq(experts.userId, users.id)).where(inArray(users.id, unique));
    return new Map(rows.map((r) => [r.id, toUserSummary(r)]));
  }

  /** People in each definition (left runs not counted). */
  private async participants(defIds: readonly string[]): Promise<Map<string, number>> {
    const unique = [...new Set(defIds)];
    if (!unique.length) return new Map();
    const rows = await this.db
      .select({ defId: challengeRuns.defId, n: count() })
      .from(challengeRuns)
      .where(and(inArray(challengeRuns.defId, unique), ne(challengeRuns.state, 'left')))
      .groupBy(challengeRuns.defId);
    return new Map(rows.map((r) => [r.defId, r.n]));
  }
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** The member's local date; UTC if the stored zone is unknown. */
function safeLocalDate(now: Date, timeZone: string): string {
  try {
    return localDateOf(now, timeZone);
  } catch {
    return localDateOf(now, 'UTC');
  }
}
