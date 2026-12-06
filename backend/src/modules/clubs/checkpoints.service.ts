import { Injectable } from '@nestjs/common';
import {
  addDays,
  CHECKPOINT_DAYS,
  CHECKPOINT_TITLES,
  programDay,
  type CheckpointAnswers,
  type CheckpointDay,
  type CheckpointDetail,
  type CheckpointInput,
  type UserSummary,
} from '@fitcraft/shared';
import { and, desc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { badRequest, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import {
  activities,
  challengeLogs,
  challengeRuns,
  checkins,
  clubCheckpoints,
  clubs,
  enrolments,
  experts,
  programTasks,
  programs,
  sleepLogs,
  users,
  weightLogs,
} from '../../db/schema';
import { WinsService } from '../challenges/wins.service';
import { day as dayLabel } from '../intelligence/format';
import { nightsOf } from '../intelligence/rules';
import { todayIn, type ClubRow, type EnrolmentRow } from './access';
import { ClubsService } from './clubs.service';
import {
  CHECKPOINT_PURPOSE,
  checkpointEditable,
  checkpointOpensOn,
  checkpointStatus,
  checkpointWindow,
  comparisonRows,
  finisherResult,
  finisherTitle,
  isMeasured,
  planSuggestion,
  sampleExpertNote,
  SUGGEST_WINDOW_DAYS,
  suggestMeasures,
  summarize,
} from './rules';

type CheckpointRow = typeof clubCheckpoints.$inferSelect;
type ProgramRow = typeof programs.$inferSelect;

/** Who is reading: the member (everything of theirs) or their expert (weight only when shared, no prefill). */
export type Reader = 'member' | 'expert';

/** Everything a checkpoint is worked out from: one enrolment's own records. */
export interface EnrolmentFacts {
  e: EnrolmentRow;
  club: ClubRow;
  program: ProgramRow;
  member: UserSummary & { isDemo: boolean };
  /** Premium enrolments: the club's expert. */
  reviewer: UserSummary | null;
  rows: Map<CheckpointDay, CheckpointRow>;
  people: Map<string, UserSummary>;
  today: string;
  /** Calendar day of the program: 0 before the start; keeps counting after the end. */
  rawDay: number;
  /** One per checked-in task: the program day it belongs to. */
  checkinDays: number[];
  /** Program day of every task. */
  taskDays: number[];
  /** The member's own activities from the start (or the last 14 days, whichever is earlier). */
  activity: { localDate: string; movingSeconds: number }[];
  /** Step counts from the member's phone, by local date. */
  steps: Map<string, number>;
}

/**
 * Program checkpoints (Day 0, 10, 20 and 40) for every program enrolment.
 * Summaries and prefills use only the member's own records; weight stays
 * private (the expert sees it only when the member shares it). Day 20 sets
 * the plan; Day 40 adds a finisher badge to My Wins.
 */
@Injectable()
export class CheckpointsService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly clubs: ClubsService,
    private readonly wins: WinsService,
  ) {}

  async get(userId: string, enrolmentId: string, day: CheckpointDay): Promise<CheckpointDetail> {
    const e = await this.clubs.ownEnrolment(userId, enrolmentId);
    return this.build(await this.facts(e), day, 'member');
  }

  /**
   * Saves the answers (again, while the window is open). 400 `day_mismatch`,
   * `enrolment_inactive`, `checkpoint_not_open`, `checkpoint_closed`.
   */
  async put(userId: string, enrolmentId: string, day: CheckpointDay, input: CheckpointInput): Promise<CheckpointDetail> {
    if (input.day !== day) throw badRequest('day_mismatch', 'The day in the answers must match the checkpoint');
    const e = await this.clubs.ownEnrolment(userId, enrolmentId);
    if (e.state !== 'active') throw badRequest('enrolment_inactive', 'This enrolment is not active');
    const f = await this.facts(e);
    const w = checkpointWindow(day, f.program.durationDays);
    if (f.rawDay < w.opens) {
      throw badRequest('checkpoint_not_open', `The Day ${day} checkpoint opens on ${dayLabel(checkpointOpensOn(day, e.startLocalDate, todayIn(e.timeZone, e.createdAt)))}`);
    }
    if (f.rawDay > w.closes) throw badRequest('checkpoint_closed', `The Day ${day} checkpoint has closed`);

    const answers = cleanAnswers(input);
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx
        .insert(clubCheckpoints)
        .values({ enrolmentId: e.id, day, answers, submittedAt: now, updatedAt: now })
        .onConflictDoUpdate({ target: [clubCheckpoints.enrolmentId, clubCheckpoints.day], set: { answers, updatedAt: now } });
      if (answers.day === 20) await tx.update(enrolments).set({ plan: answers.plan }).where(eq(enrolments.id, e.id));
      if (answers.day === 40) {
        // One badge per enrolment: submitting again never adds another.
        await this.wins.award(tx, {
          userId,
          kind: 'club',
          title: finisherTitle(f.club.kind, f.club.name),
          result: finisherResult(this.checkinDayCount(f), f.program.durationDays),
          completedOn: f.today,
          refId: e.id,
          marathon: null,
          bodyData: false,
          target: { type: 'enrolment', id: e.id },
          notify: false,
        });
      }
    });

    // Demo: in a sample club, the club's sample expert answers a premium checkpoint straight away (never notified).
    if (e.premium && f.club.isDemo && f.club.organiserId) await this.writeSampleNote(e, day, f.club.organiserId);
    return this.get(userId, enrolmentId, day);
  }

  /** All four checkpoints of an enrolment, as `reader` sees them. */
  async buildAll(f: EnrolmentFacts, reader: Reader): Promise<CheckpointDetail[]> {
    return Promise.all(CHECKPOINT_DAYS.map((d) => this.build(f, d, reader)));
  }

  /** One checkpoint as `reader` sees it. */
  async build(f: EnrolmentFacts, day: CheckpointDay, reader: Reader): Promise<CheckpointDetail> {
    const { e, program } = f;
    const duration = program.durationDays;
    const row = f.rows.get(day);
    const state = checkpointStatus(day, f.rawDay, duration, !!row);
    const windowOpen = checkpointEditable(day, f.rawDay, duration);
    const canEdit = reader === 'member' ? windowOpen && e.state === 'active' : windowOpen;
    const asOf = this.asOf(f, day, row);

    const summary = (day === 10 || day === 20 || day === 40) && asOf ? this.summaryAsOf(f, asOf) : null;
    let suggestion: CheckpointDetail['suggestion'] = null;
    if (day === 20 && asOf && (state === 'open' || state === 'done')) {
      const s = summary ?? this.summaryAsOf(f, asOf);
      const latest = f.rows.get(10)?.answers ?? f.rows.get(0)?.answers;
      suggestion = planSuggestion({ daysCheckedIn: s.daysCheckedIn, daysSoFar: s.daysSoFar, latestEnergy: latest && 'energy' in latest ? latest.energy : null });
    }

    const day0 = f.rows.get(0)?.answers;
    const day40 = f.rows.get(40)?.answers;
    const comparison =
      day === 40 && row
        ? comparisonRows(isMeasured(day0) ? day0 : null, isMeasured(day40) ? day40 : null, {
            day0: reader === 'member' || weightShared(day0),
            day40: reader === 'member' || weightShared(day40),
          })
        : null;

    const note = e.premium && row?.noteBody && row.noteAt ? row : null;
    const author = note?.noteAuthorId ? (f.people.get(note.noteAuthorId) ?? f.reviewer) : f.reviewer;
    return {
      enrolmentId: e.id,
      day,
      title: CHECKPOINT_TITLES[day],
      purpose: CHECKPOINT_PURPOSE[day],
      state,
      canEdit,
      suggested: reader === 'member' && (day === 0 || day === 40) && canEdit ? await this.suggested(f) : null,
      answers: row ? (reader === 'member' ? row.answers : forExpert(row.answers)) : null,
      summary,
      suggestion,
      comparison,
      expertNote: note && author ? { body: note.noteBody!, author, at: note.noteAt!.toISOString(), sample: note.noteSample } : null,
      reviewer: e.premium ? f.reviewer : null,
    };
  }

  /** Loads one enrolment's own records for its checkpoints. */
  async facts(e: EnrolmentRow): Promise<EnrolmentFacts> {
    const [club] = await this.db.select().from(clubs).where(eq(clubs.id, e.clubId));
    const [program] = await this.db.select().from(programs).where(eq(programs.id, e.programId));
    if (!club || !program) throw notFound('Programme');
    const today = todayIn(e.timeZone);
    const from = [e.startLocalDate, addDays(today, -(SUGGEST_WINDOW_DAYS - 1))].sort()[0]!;

    const [rows, checkinRows, taskRows, acts, stepRows] = await Promise.all([
      this.db.select().from(clubCheckpoints).where(eq(clubCheckpoints.enrolmentId, e.id)),
      this.db.select({ dayIndex: checkins.dayIndex }).from(checkins).where(eq(checkins.enrolmentId, e.id)),
      this.db
        .select({ dayIndex: programTasks.dayIndex })
        .from(programTasks)
        .where(and(eq(programTasks.programId, e.programId), eq(programTasks.programVersion, e.programVersion))),
      this.db
        .select({ localDate: activities.localDate, movingSeconds: activities.movingSeconds })
        .from(activities)
        .where(and(eq(activities.ownerId, e.userId), isNull(activities.deletedAt), gte(activities.localDate, from), lte(activities.localDate, today))),
      // The phone's daily step counts (sent for daily step challenges).
      this.db
        .select({ localDate: challengeLogs.localDate, value: challengeLogs.value })
        .from(challengeLogs)
        .innerJoin(challengeRuns, eq(challengeRuns.id, challengeLogs.runId))
        .where(and(eq(challengeRuns.userId, e.userId), eq(challengeLogs.source, 'health'), gte(challengeLogs.localDate, from), lte(challengeLogs.localDate, today))),
    ]);

    const ids = [...new Set([e.userId, club.organiserId, ...rows.map((r) => r.noteAuthorId)].filter((x): x is string => !!x))];
    const people = await this.db
      .select({ user: userSummaryColumns, isDemo: users.isDemo })
      .from(users)
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(inArray(users.id, ids));
    const byId = new Map(people.map((p) => [p.user.id, toUserSummary(p.user)]));
    const me = people.find((p) => p.user.id === e.userId);
    if (!me) throw notFound('Enrolment');

    const steps = new Map<string, number>();
    for (const s of stepRows) steps.set(s.localDate, Math.max(steps.get(s.localDate) ?? 0, s.value));

    return {
      e,
      club,
      program,
      member: { ...toUserSummary(me.user), isDemo: me.isDemo },
      reviewer: club.organiserId ? (byId.get(club.organiserId) ?? null) : null,
      rows: new Map(rows.map((r) => [r.day, r])),
      people: byId,
      today,
      rawDay: programDay(e.startLocalDate, today),
      checkinDays: checkinRows.map((c) => c.dayIndex),
      taskDays: taskRows.map((t) => t.dayIndex),
      activity: acts,
      steps,
    };
  }

  /** Program days with at least one check-in. */
  checkinDayCount(f: EnrolmentFacts): number {
    return new Set(f.checkinDays.filter((d) => d <= f.program.durationDays)).size;
  }

  /**
   * The local date a checkpoint's summary is worked out to: the day it was
   * last saved, today while open, the last day of its window once missed;
   * none before it opens.
   */
  private asOf(f: EnrolmentFacts, day: CheckpointDay, row: CheckpointRow | undefined): string | null {
    const w = checkpointWindow(day, f.program.durationDays);
    if (!row && f.rawDay < w.opens) return null;
    const closesOn = addDays(f.e.startLocalDate, w.closes - 1);
    const saved = row ? todayIn(f.e.timeZone, row.updatedAt) : f.today;
    return [saved, closesOn, f.today].sort()[0]!;
  }

  private summaryAsOf(f: EnrolmentFacts, asOf: string) {
    const start = f.e.startLocalDate;
    const daysSoFar = Math.min(Math.max(programDay(start, asOf), 0), f.program.durationDays);
    const end = addDays(start, daysSoFar - 1);
    const inRange = (d: string) => daysSoFar > 0 && d >= start && d <= end;
    const done = f.checkinDays.filter((d) => d <= daysSoFar);
    const acts = f.activity.filter((a) => inRange(a.localDate));
    return summarize({
      daysCheckedIn: new Set(done).size,
      daysSoFar,
      tasksDone: done.length,
      tasksAvailable: f.taskDays.filter((d) => d <= daysSoFar).length,
      movingMinutes: acts.length ? acts.reduce((s, a) => s + a.movingSeconds, 0) / 60 : null,
      stepDays: [...f.steps].filter(([d]) => inRange(d)).map(([, v]) => v),
    });
  }

  /** Day 0 and 40 prefill from the member's last 14 days. */
  private async suggested(f: EnrolmentFacts) {
    const from = addDays(f.today, -(SUGGEST_WINDOW_DAYS - 1));
    const inWindow = (d: string) => d >= from && d <= f.today;
    const [sleep, [weight]] = await Promise.all([
      this.db
        .select({ id: sleepLogs.id, localDate: sleepLogs.localDate, minutes: sleepLogs.minutes, bedtime: sleepLogs.bedtime, wakeTime: sleepLogs.wakeTime, source: sleepLogs.source })
        .from(sleepLogs)
        .where(and(eq(sleepLogs.ownerId, f.e.userId), gte(sleepLogs.localDate, from), lte(sleepLogs.localDate, f.today))),
      this.db
        .select({ weightKg: weightLogs.weightKg })
        .from(weightLogs)
        .where(and(eq(weightLogs.ownerId, f.e.userId), gte(weightLogs.localDate, from), lte(weightLogs.localDate, f.today)))
        .orderBy(desc(weightLogs.localDate))
        .limit(1),
    ]);
    const acts = f.activity.filter((a) => inWindow(a.localDate));
    return suggestMeasures({
      movingMinutes: acts.length ? acts.reduce((s, a) => s + a.movingSeconds, 0) / 60 : null,
      stepDays: [...f.steps].filter(([d]) => inWindow(d)).map(([, v]) => v),
      sleepMinutes: nightsOf(sleep).map((n) => n.minutes),
      latestWeightKg: weight?.weightKg ?? null,
    });
  }

  /** Demo: the sample expert's note from short templates and the member's own numbers. Never replaces a real note. */
  private async writeSampleNote(e: EnrolmentRow, day: CheckpointDay, expertId: string): Promise<void> {
    const f = await this.facts(e);
    const row = f.rows.get(day);
    if (!row || (row.noteBody && !row.noteSample)) return;
    const detail = await this.build(f, day, 'member');
    const body = sampleExpertNote({ name: f.member.displayName, answers: row.answers, summary: detail.summary, comparison: detail.comparison });
    await this.db
      .update(clubCheckpoints)
      .set({ noteBody: body, noteAuthorId: expertId, noteAt: new Date(), noteSample: true })
      .where(eq(clubCheckpoints.id, row.id));
  }
}

/** Shared weight only when the member turned it on for that checkpoint. */
const weightShared = (a: CheckpointAnswers | undefined) => !!a && 'shareWeight' in a && a.shareWeight === true;

/** Answers as the expert sees them: weight hidden unless shared. */
function forExpert(a: CheckpointAnswers): CheckpointAnswers {
  if ((a.day === 0 || a.day === 40) && !weightShared(a)) return { ...a, weightKg: null };
  return a;
}

/** Answers as stored: notes trimmed, empty notes dropped. */
function cleanAnswers(input: CheckpointInput): CheckpointInput {
  const note = input.note?.trim();
  return { ...input, note: note ? note : undefined };
}
