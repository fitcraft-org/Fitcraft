import { Injectable } from '@nestjs/common';
import { addDays, CLASS_LANGUAGES, type Craft, type CraftSchedule, type LiveClass, type ScheduleQuery } from '@fitcraft/shared';
import { and, asc, eq, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm';
import { badRequest, notFound } from '../../common/errors';
import { mediaUrl } from '../../common/views';
import { type Database, InjectDb } from '../../db/db.module';
import { liveClasses, liveClassReminders, liveClassSeries } from '../../db/schema';
import { CraftContext, teacherFrom, type CraftViewer } from './context';
import {
  classAccessLine,
  classEligibility,
  classFromSeries,
  classJoinUrl,
  classReplayUrl,
  classState,
  homeClass,
  isRealDate,
  safeLocalDate,
  scheduleDates,
  SERIES_AHEAD_DAYS,
  seriesLine,
  seriesStarts,
  zonedInstant,
} from './rules';

export type LiveClassRow = typeof liveClasses.$inferSelect;

const DAY_MS = 86_400_000;

/** Not cancelled and not over yet. */
const notOver = (now: Date) =>
  and(isNull(liveClasses.cancelledAt), sql`${liveClasses.startsAt} + (${liveClasses.durationMin} * interval '1 minute') > ${now.toISOString()}::timestamptz`);

/**
 * Live yoga and gym classes on the teacher's own meeting link. Anyone signed
 * in sees every class; the link is only returned to eligible members while a
 * class is open (10 minutes before) or live, and a replay only once it has
 * ended. Weekly series make their classes ahead. Reminders are stored here and
 * the app schedules the local notification.
 */
@Injectable()
export class LiveClassesService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly ctx: CraftContext,
  ) {}

  async get(userId: string, id: string): Promise<LiveClass> {
    const v = await this.ctx.viewer(userId);
    return this.one(v, await this.row(id));
  }

  /** Your reminder for one class, on or off. 400 `class_over` when turning it on for an ended or cancelled class. */
  async remind(userId: string, id: string, on: boolean): Promise<LiveClass> {
    const v = await this.ctx.viewer(userId);
    const row = await this.row(id);
    if (on) {
      const state = classState(row, new Date());
      if (state === 'ended' || state === 'cancelled') throw badRequest('class_over', 'This class is over');
      await this.db.insert(liveClassReminders).values({ userId: v.id, classId: row.id }).onConflictDoNothing();
    } else {
      await this.db.delete(liveClassReminders).where(and(eq(liveClassReminders.userId, v.id), eq(liveClassReminders.classId, row.id)));
    }
    return this.one(v, row);
  }

  /** Your reminder for every class of a weekly series, on or off. Returns the series' next class (404 when it has none). */
  async remindSeries(userId: string, seriesId: string, on: boolean): Promise<LiveClass> {
    const v = await this.ctx.viewer(userId);
    const [series] = await this.db.select({ id: liveClassSeries.id }).from(liveClassSeries).where(eq(liveClassSeries.id, seriesId));
    if (!series) throw notFound('Class series');
    if (on) await this.db.insert(liveClassReminders).values({ userId: v.id, seriesId }).onConflictDoNothing();
    else await this.db.delete(liveClassReminders).where(and(eq(liveClassReminders.userId, v.id), eq(liveClassReminders.seriesId, seriesId)));
    await this.ensureFromSeries({ seriesId });
    const [next] = await this.db
      .select()
      .from(liveClasses)
      .where(and(eq(liveClasses.seriesId, seriesId), notOver(new Date())))
      .orderBy(asc(liveClasses.startsAt), asc(liveClasses.id))
      .limit(1);
    if (!next) throw notFound('Class');
    return this.one(v, next);
  }

  /**
   * A craft's classes, day by day in the member's time zone (the query's, else
   * their own), from `from` (default today) for `days` days. Filters: language,
   * level, access; `languages` lists every language in the range.
   */
  async schedule(userId: string, craft: Craft, q: ScheduleQuery): Promise<CraftSchedule> {
    const v = await this.ctx.viewer(userId);
    const now = new Date();
    const timeZone = q.timeZone ?? v.timeZone;
    const from = q.from ?? safeLocalDate(now, timeZone);
    if (!isRealDate(from)) throw badRequest('invalid_date', 'Choose a real date');
    await this.ensureFromSeries({ craft });
    const rows = await this.db
      .select()
      .from(liveClasses)
      .where(
        and(
          eq(liveClasses.craft, craft),
          gte(liveClasses.startsAt, zonedInstant(from, '00:00', timeZone)),
          lt(liveClasses.startsAt, zonedInstant(addDays(from, q.days), '00:00', timeZone)),
        ),
      )
      .orderBy(asc(liveClasses.startsAt), asc(liveClasses.id));
    const shown = rows.filter((r) => (!q.language || r.language === q.language) && (!q.level || r.level === q.level) && (!q.access || r.access === q.access));
    const byDate = new Map<string, LiveClass[]>();
    for (const c of await this.views(v, shown, timeZone, now)) {
      const day = safeLocalDate(new Date(c.startsAt), timeZone);
      byDate.set(day, [...(byDate.get(day) ?? []), c]);
    }
    return {
      craft,
      timeZone,
      days: scheduleDates(from, q.days).map((localDate) => ({ localDate, classes: byDate.get(localDate) ?? [] })),
      languages: CLASS_LANGUAGES.filter((l) => rows.some((r) => r.language === l)),
    };
  }

  /** A craft's home: live now, else the next class today, else the next one this week; and how many more are left today. */
  async forHome(v: CraftViewer, craft: Craft): Promise<{ live: LiveClass | null; laterToday: number }> {
    const now = new Date();
    await this.ensureFromSeries({ craft });
    const rows = await this.db
      .select()
      .from(liveClasses)
      .where(and(eq(liveClasses.craft, craft), notOver(now), lte(liveClasses.startsAt, new Date(now.getTime() + 7 * DAY_MS))))
      .orderBy(asc(liveClasses.startsAt), asc(liveClasses.id))
      .limit(200);
    const pick = homeClass(rows, now, v.timeZone);
    const row = pick.id ? rows.find((r) => r.id === pick.id) : undefined;
    const [live] = row ? await this.views(v, [row], v.timeZone, now) : [];
    return { live: live ?? null, laterToday: pick.laterToday };
  }

  /**
   * Makes the classes of weekly series from today to SERIES_AHEAD_DAYS ahead
   * (each series' own dates). A class that already exists, cancelled or not,
   * is kept as it is.
   */
  async ensureFromSeries(where: { craft?: Craft; seriesId?: string } = {}): Promise<void> {
    const series = await this.db
      .select()
      .from(liveClassSeries)
      .where(and(where.craft ? eq(liveClassSeries.craft, where.craft) : undefined, where.seriesId ? eq(liveClassSeries.id, where.seriesId) : undefined));
    if (!series.length) return;
    const now = new Date();
    const wanted = series.flatMap((s) => {
      const today = safeLocalDate(now, s.timeZone);
      return seriesStarts(s, today, addDays(today, SERIES_AHEAD_DAYS)).map((startsAt) => ({ s, startsAt }));
    });
    if (!wanted.length) return;
    const times = wanted.map((w) => w.startsAt.getTime());
    const existing = await this.db
      .select({ seriesId: liveClasses.seriesId, startsAt: liveClasses.startsAt })
      .from(liveClasses)
      .where(
        and(
          inArray(
            liveClasses.seriesId,
            series.map((s) => s.id),
          ),
          gte(liveClasses.startsAt, new Date(Math.min(...times))),
          lte(liveClasses.startsAt, new Date(Math.max(...times))),
        ),
      );
    const have = new Set(existing.map((e) => `${e.seriesId}|${e.startsAt.getTime()}`));
    const missing = wanted.filter((w) => !have.has(`${w.s.id}|${w.startsAt.getTime()}`));
    if (missing.length) await this.db.insert(liveClasses).values(missing.map((w) => classFromSeries(w.s, w.startsAt))).onConflictDoNothing();
  }

  /** Classes as this viewer sees them: eligibility, state, the link and replay only when they may be used, and their reminders. */
  async views(v: CraftViewer, rows: readonly LiveClassRow[], timeZone: string, now = new Date()): Promise<LiveClass[]> {
    if (!rows.length) return [];
    const seriesIds = [...new Set(rows.map((r) => r.seriesId).filter((x): x is string => !!x))];
    const [teachers, classReminders, series, seriesReminders] = await Promise.all([
      this.ctx.teachers(
        v.id,
        rows.map((r) => r.teacherId),
      ),
      this.db
        .select({ id: liveClassReminders.classId })
        .from(liveClassReminders)
        .where(
          and(
            eq(liveClassReminders.userId, v.id),
            inArray(
              liveClassReminders.classId,
              rows.map((r) => r.id),
            ),
          ),
        ),
      seriesIds.length ? this.db.select().from(liveClassSeries).where(inArray(liveClassSeries.id, seriesIds)) : [],
      seriesIds.length
        ? this.db
            .select({ id: liveClassReminders.seriesId })
            .from(liveClassReminders)
            .where(and(eq(liveClassReminders.userId, v.id), inArray(liveClassReminders.seriesId, seriesIds)))
        : [],
    ]);
    const remindedClasses = new Set(classReminders.map((r) => r.id));
    const remindedSeries = new Set(seriesReminders.map((r) => r.id));
    const seriesById = new Map(series.map((s) => [s.id, s]));
    return rows.map((r): LiveClass => {
      const state = classState(r, now);
      const { eligible, reason } = classEligibility(r.access, { premium: v.premium, isTeacher: r.teacherId === v.id });
      const s = r.seriesId ? seriesById.get(r.seriesId) : undefined;
      return {
        id: r.id,
        craft: r.craft,
        title: r.title,
        teacher: teacherFrom(teachers, r.teacherId),
        startsAt: r.startsAt.toISOString(),
        durationMin: r.durationMin,
        language: r.language,
        level: r.level,
        access: r.access,
        accessLine: classAccessLine(r.access),
        eligible,
        ineligibleReason: reason,
        state,
        joinUrl: classJoinUrl(state, eligible, r.meetingUrl),
        replayUrl: classReplayUrl(state, eligible, mediaUrl(r.replayUrl)),
        reminded: remindedClasses.has(r.id),
        series: s ? { id: s.id, line: seriesLine(s, timeZone, now), reminded: remindedSeries.has(s.id) } : null,
        sample: r.isDemo,
      };
    });
  }

  private async one(v: CraftViewer, row: LiveClassRow): Promise<LiveClass> {
    const [view] = await this.views(v, [row], v.timeZone);
    if (!view) throw notFound('Class');
    return view;
  }

  private async row(id: string): Promise<LiveClassRow> {
    const [row] = await this.db.select().from(liveClasses).where(eq(liveClasses.id, id));
    if (!row) throw notFound('Class');
    return row;
  }
}
