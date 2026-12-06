import { Injectable } from '@nestjs/common';
import {
  GPS_SPORTS,
  localDateOf,
  SPORT_INFO,
  SPORTS,
  type Activity,
  type ActivityStreams,
  type ActivityTotals,
  type CreateActivityInput,
  type Page,
  type DeviceKind,
  type Sport,
  type SportCategory,
  type TrustLevel,
  type Visibility,
} from '@fitcraft/shared';
import { cleanTrack, haversine, processTrack, simplify, type TrackPoint } from '@fitcraft/geo';
import { estimateActivityKcal, type Sex } from '@fitcraft/nutrition';
import { and, desc, eq, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { beforeCursor, decodeCursor, toPage } from '../../common/cursor';
import { badRequest, notFound } from '../../common/errors';
import { toUserSummary, userSummaryColumns } from '../../common/views';
import { VisibilityService, visibleTo } from '../../common/visibility';
import { type Database, InjectDb } from '../../db/db.module';
import {
  activities,
  activityStreams,
  exerciseSets,
  experts,
  gear,
  healthProfiles,
  privacyZones,
  users,
  weightLogs,
} from '../../db/schema';
import { ProgressService } from '../clubs/progress.service';
import { GoalsService } from '../goals/goals.service';
import { VaultService } from '../vault/vault.service';
import { proofFlags, rewardEligible, trustFor } from './proof';

type ActivityRow = typeof activities.$inferSelect;

export interface CreateResult {
  activity: Activity;
  created: boolean;
}

/** History and totals filters: one sport, one sport category, or both (both apply). */
export interface ActivityFilter {
  sport?: Sport;
  category?: SportCategory;
}

/** The sports a filter allows; null when it allows every sport. */
export function sportsFor(f: ActivityFilter): Sport[] | null {
  let sports: Sport[] | null = null;
  if (f.category) sports = SPORTS.filter((s) => SPORT_INFO[s].category === f.category);
  if (f.sport) sports = sports ? sports.filter((s) => s === f.sport) : [f.sport];
  return sports;
}

function sportFilter(f: ActivityFilter): SQL | undefined {
  const sports = sportsFor(f);
  if (!sports) return undefined;
  return sports.length ? inArray(activities.sport, sports) : sql`false`;
}

/** Title words for default activity names ("Morning Run"); short forms for a few sports. */
const TITLE_WORD: Partial<Record<Sport, string>> = { gym: 'Workout', other: 'Activity' };
const titleWord = (sport: Sport) => TITLE_WORD[sport] ?? SPORT_INFO[sport].label;

function defaultTitle(sport: Sport, startedAt: Date, timeZone: string): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(startedAt));
  const part = hour < 5 ? 'Night' : hour < 12 ? 'Morning' : hour < 17 ? 'Afternoon' : hour < 21 ? 'Evening' : 'Night';
  return `${part} ${titleWord(sport)}`;
}

@Injectable()
export class ActivitiesService {
  constructor(
    @InjectDb() private readonly db: Database,
    private readonly visibility: VisibilityService,
    private readonly progress: ProgressService,
    private readonly vault: VaultService,
    private readonly goals: GoalsService,
  ) {}

  async create(
    userId: string,
    input: CreateActivityInput,
    extra?: { sets?: { exercise: string; setNo: number; reps?: number; weightKg?: number; durationSeconds?: number }[] },
  ): Promise<CreateResult> {
    const existing = await this.findByKey(userId, input.idempotencyKey);
    if (existing) return { activity: await this.toDto(existing, userId), created: false };

    const startedAt = new Date(input.startedAt);
    if (startedAt.getTime() > Date.now() + 5 * 60_000) throw badRequest('future_start', 'Start time is in the future');

    // An import already received from the same source is returned, not duplicated.
    if (input.externalId) {
      const [imported] = await this.db
        .select()
        .from(activities)
        .where(and(eq(activities.ownerId, userId), eq(activities.source, input.source), eq(activities.externalId, input.externalId)));
      if (imported) return { activity: await this.toDto(imported, userId), created: false };
    }

    const metrics = await this.computeMetrics(userId, input);
    const body = await this.bodyFacts(userId);
    const kcal = estimateActivityKcal({
      sport: input.sport,
      minutes: metrics.movingSeconds / 60,
      weightKg: body.weightKg,
      age: body.age,
      sex: body.sex,
      avgHr: metrics.avgHr,
      avgSpeedKmh: metrics.avgSpeedMps != null ? metrics.avgSpeedMps * 3.6 : undefined,
    });

    const energy = input.deviceKcal != null ? { kcal: Math.round(input.deviceKcal), method: 'device' } : kcal;
    const trust = trustFor(input.source);
    const flags = proofFlags({
      sport: input.sport,
      source: input.source,
      elapsedSeconds: metrics.elapsedSeconds,
      movingSeconds: metrics.movingSeconds,
      distanceM: metrics.distanceM,
      avgSpeedMps: metrics.avgSpeedMps,
      avgHr: metrics.avgHr,
      maxHr: metrics.maxHr,
      overlapMinutes: await this.overlapMinutes(userId, input.source, startedAt, metrics.elapsedSeconds),
      hrCoverage: metrics.hrCoverage,
    });

    const created = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .insert(activities)
        .values({
          ownerId: userId,
          idempotencyKey: input.idempotencyKey,
          sport: input.sport,
          source: input.source,
          title: input.title?.trim() || defaultTitle(input.sport, startedAt, input.timeZone),
          description: input.description,
          startedAt,
          timeZone: input.timeZone,
          localDate: localDateOf(startedAt, input.timeZone),
          elapsedSeconds: metrics.elapsedSeconds,
          movingSeconds: metrics.movingSeconds,
          distanceM: metrics.distanceM,
          elevationGainM: metrics.elevationGainM,
          elevationLossM: metrics.elevationLossM,
          avgSpeedMps: metrics.avgSpeedMps,
          maxSpeedMps: metrics.maxSpeedMps,
          avgHr: metrics.avgHr,
          maxHr: metrics.maxHr,
          kcalEstimate: energy.kcal,
          kcalMethod: energy.method === 'none' ? null : energy.method,
          perceivedEffort: input.perceivedEffort,
          visibility: input.visibility,
          hideMap: input.hideMap,
          polyline: metrics.polyline,
          route: metrics.routeWkt ? sql`ST_GeogFromText(${metrics.routeWkt})` : null,
          splits: metrics.splits,
          bestEfforts: metrics.bestEfforts,
          gearId: input.gearId,
          sessionId: input.sessionId,
          externalId: input.externalId,
          deviceName: input.device?.name,
          deviceModel: input.device?.model ?? input.device?.manufacturer,
          deviceKind: input.device?.kind,
          trustLevel: trust,
          proofFlags: flags,
          pointsRejected: metrics.pointsRejected,
        } as typeof activities.$inferInsert)
        .onConflictDoNothing({ target: [activities.ownerId, activities.idempotencyKey] })
        .returning();
      if (!row) return null; // a concurrent retry won the race

      if (input.points?.length) {
        const p = [...input.points].sort((a, b) => a.t - b.t);
        await tx.insert(activityStreams).values({
          activityId: row.id,
          data: {
            t: p.map((x) => x.t),
            lat: p.map((x) => x.lat),
            lng: p.map((x) => x.lng),
            alt: p.map((x) => x.alt ?? null),
            acc: p.map((x) => x.acc ?? null),
            hr: p.map((x) => x.hr ?? null),
          },
        });
      }
      const sets = extra?.sets ?? input.sets;
      if (sets?.length) {
        await tx.insert(exerciseSets).values(sets.map((s) => ({ activityId: row.id, ...s })));
      }
      if (input.gearId && row.distanceM > 0) {
        await tx
          .update(gear)
          .set({ distanceM: sql`${gear.distanceM} + ${row.distanceM}` })
          .where(and(eq(gear.id, input.gearId), eq(gear.ownerId, userId)));
      }
      return row;
    });

    if (!created) {
      const raced = await this.findByKey(userId, input.idempotencyKey);
      if (!raced) throw new Error('Activity insert conflicted but no row found');
      return { activity: await this.toDto(raced, userId), created: false };
    }

    // Credit eligible club tasks once (idempotent per activity).
    await this.progress.creditActivity(userId, created);
    // Vault rewards for verified movement (FitCraft Demo Chain).
    await this.vault.earnForActivity(userId, created);
    // Personal goals this session completes (never throws; a failure must not fail the save).
    await this.goals.onActivityCreated(userId, { localDate: created.localDate, sport: created.sport });
    return { activity: await this.toDto(created, userId), created: true };
  }

  /** Your own activities, newest first; optionally only one sport or one sport category (both: both apply). */
  async listMine(userId: string, cursorRaw: string | undefined, limit: number, filter: ActivityFilter = {}): Promise<Page<Activity>> {
    const cursor = decodeCursor(cursorRaw);
    const rows = await this.db
      .select()
      .from(activities)
      .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), sportFilter(filter), beforeCursor(activities.createdAt, activities.id, cursor)))
      .orderBy(desc(activities.createdAt), desc(activities.id))
      .limit(limit + 1);
    const owner = await this.ownerSummary(userId);
    return toPage(rows, limit, (r) => this.toDtoSync(r, owner, userId));
  }

  /**
   * Your own totals, lifetime and this month (the calendar month of today in
   * your time zone, by each activity's local date), for the same filters as the
   * history. Deleted activities never count.
   */
  async totals(userId: string, filter: ActivityFilter = {}): Promise<ActivityTotals> {
    const [u] = await this.db.select({ timeZone: users.timeZone }).from(users).where(eq(users.id, userId));
    let today: string;
    try {
      today = localDateOf(new Date(), u?.timeZone ?? 'UTC');
    } catch {
      today = localDateOf(new Date(), 'UTC');
    }
    const monthStart = `${today.slice(0, 7)}-01`;
    const nextMonth = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7), 1)).toISOString().slice(0, 10);
    const inMonth = sql`${activities.localDate} >= ${monthStart}::date and ${activities.localDate} < ${nextMonth}::date`;
    const [row] = await this.db
      .select({
        activities: sql<number>`count(*)::int`,
        movingSeconds: sql<number>`coalesce(sum(${activities.movingSeconds}), 0)::float8`,
        distanceM: sql<number>`coalesce(sum(${activities.distanceM}), 0)::float8`,
        elevationGainM: sql<number>`coalesce(sum(${activities.elevationGainM}), 0)::float8`,
        kcal: sql<number | null>`sum(${activities.kcalEstimate})::float8`,
        monthActivities: sql<number>`(count(*) filter (where ${inMonth}))::int`,
        monthMoving: sql<number>`coalesce(sum(${activities.movingSeconds}) filter (where ${inMonth}), 0)::float8`,
        monthDistance: sql<number>`coalesce(sum(${activities.distanceM}) filter (where ${inMonth}), 0)::float8`,
      })
      .from(activities)
      .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), sportFilter(filter)));
    const round1 = (n: unknown) => Math.round(Number(n ?? 0) * 10) / 10;
    return {
      activities: Number(row?.activities ?? 0),
      movingSeconds: Math.round(Number(row?.movingSeconds ?? 0)),
      distanceM: round1(row?.distanceM),
      elevationGainM: round1(row?.elevationGainM),
      kcalEstimate: row?.kcal == null ? null : Math.round(Number(row.kcal)),
      month: { activities: Number(row?.monthActivities ?? 0), movingSeconds: Math.round(Number(row?.monthMoving ?? 0)), distanceM: round1(row?.monthDistance) },
    };
  }

  async listForUser(viewerId: string, ownerId: string, cursorRaw: string | undefined, limit: number): Promise<Page<Activity>> {
    const cursor = decodeCursor(cursorRaw);
    const rows = await this.db
      .select({ a: activities })
      .from(activities)
      .innerJoin(users, eq(users.id, activities.ownerId))
      .where(
        and(
          eq(activities.ownerId, ownerId),
          isNull(activities.deletedAt),
          visibleTo(viewerId, activities.ownerId, activities.visibility, users.isPrivate),
          beforeCursor(activities.createdAt, activities.id, cursor),
        ),
      )
      .orderBy(desc(activities.createdAt), desc(activities.id))
      .limit(limit + 1);
    const owner = await this.ownerSummary(ownerId);
    const flat = rows.map((r) => r.a);
    return toPage(flat, limit, (r) => this.toDtoSync(r, owner, viewerId));
  }

  async get(viewerId: string, id: string): Promise<Activity> {
    const row = await this.loadVisible(viewerId, id);
    return this.toDto(row, viewerId);
  }

  /** Chart samples for an activity the viewer may see; empty when it has no recorded track. */
  async streams(viewerId: string, id: string): Promise<ActivityStreams> {
    const row = await this.loadVisible(viewerId, id);
    const [s] = await this.db.select({ data: activityStreams.data }).from(activityStreams).where(eq(activityStreams.activityId, row.id));
    const data = s?.data as { t: number[]; lat: number[]; lng: number[]; alt: (number | null)[]; hr: (number | null)[] } | undefined;
    if (!data || data.t.length < 2) return { t: [], d: [], alt: [], hr: [], speed: [] };
    const n = data.t.length;
    const t0 = data.t[0]!;
    const dist: number[] = [0];
    for (let i = 1; i < n; i++) {
      const step = haversine({ lat: data.lat[i - 1]!, lng: data.lng[i - 1]! }, { lat: data.lat[i]!, lng: data.lng[i]! });
      dist.push(dist[i - 1]! + (step < 200 ? step : 0)); // ignore GPS jumps
    }
    const every = Math.max(1, Math.ceil(n / 400));
    const out: ActivityStreams = { t: [], d: [], alt: [], hr: [], speed: [] };
    for (let i = 0; i < n; i += every) {
      // Speed over a ~10 s window around the sample.
      let j = i;
      while (j > 0 && data.t[i]! - data.t[j]! < 5000) j--;
      let k = i;
      while (k < n - 1 && data.t[k]! - data.t[i]! < 5000) k++;
      const dt = (data.t[k]! - data.t[j]!) / 1000;
      out.t.push(Math.round((data.t[i]! - t0) / 1000));
      out.d.push(Math.round(dist[i]!));
      out.alt.push(data.alt[i] == null ? null : Math.round(data.alt[i]! * 10) / 10);
      out.hr.push(data.hr[i] ?? null);
      out.speed.push(dt > 0 ? Math.round(((dist[k]! - dist[j]!) / dt) * 100) / 100 : null);
    }
    return out;
  }

  async update(
    userId: string,
    id: string,
    patch: { title?: string; description?: string; visibility?: Visibility; hideMap?: boolean; perceivedEffort?: number },
  ): Promise<Activity> {
    const [row] = await this.db
      .update(activities)
      .set(patch)
      .where(and(eq(activities.id, id), eq(activities.ownerId, userId), isNull(activities.deletedAt)))
      .returning();
    if (!row) throw notFound('Activity');
    return this.toDto(row, userId);
  }

  async remove(userId: string, id: string) {
    const [row] = await this.db
      .update(activities)
      .set({ deletedAt: new Date() })
      .where(and(eq(activities.id, id), eq(activities.ownerId, userId), isNull(activities.deletedAt)))
      .returning({ id: activities.id, gearId: activities.gearId, distanceM: activities.distanceM });
    if (!row) throw notFound('Activity');
    if (row.gearId && row.distanceM > 0) {
      await this.db
        .update(gear)
        .set({ distanceM: sql`greatest(0, ${gear.distanceM} - ${row.distanceM})` })
        .where(eq(gear.id, row.gearId));
    }
  }

  /** Loads an activity only if the viewer may see it; otherwise 404. */
  async loadVisible(viewerId: string, id: string): Promise<ActivityRow> {
    const [row] = await this.db
      .select()
      .from(activities)
      .where(and(eq(activities.id, id), isNull(activities.deletedAt)));
    if (!row || !(await this.visibility.canView(viewerId, row.ownerId, row.visibility))) throw notFound('Activity');
    return row;
  }

  // ---------------------------------------------------------------- internals

  private async findByKey(userId: string, key: string) {
    const [row] = await this.db
      .select()
      .from(activities)
      .where(and(eq(activities.ownerId, userId), eq(activities.idempotencyKey, key)));
    return row;
  }

  private async computeMetrics(userId: string, input: CreateActivityInput) {
    const hasTrack = input.source === 'recorded' && (input.points?.length ?? 0) >= 2;

    if (input.source === 'recorded' && !hasTrack && GPS_SPORTS.includes(input.sport)) {
      throw badRequest('track_required', 'A recorded GPS activity needs at least two track points');
    }

    if (hasTrack) {
      const zones = await this.db
        .select({ lat: privacyZones.lat, lng: privacyZones.lng, radiusM: privacyZones.radiusM })
        .from(privacyZones)
        .where(eq(privacyZones.ownerId, userId));
      const [u] = await this.db.select({ units: users.units }).from(users).where(eq(users.id, userId));
      const points = input.points as TrackPoint[];
      const s = processTrack(points, {
        sport: input.sport,
        privacyZones: zones,
        splitLengthM: u?.units === 'imperial' ? 1609.344 : 1000,
      });
      // Private full route (for future segment matching), simplified to ~10 m.
      const full = simplify(cleanTrack(points, input.sport).points, 10);
      const routeWkt = full.length >= 2 ? `LINESTRING(${full.map((p) => `${p.lng} ${p.lat}`).join(',')})` : null;
      return {
        elapsedSeconds: Math.max(1, Math.round(s.elapsedSeconds)),
        movingSeconds: Math.round(s.movingSeconds),
        distanceM: Math.round(s.distanceM * 10) / 10,
        elevationGainM: points.some((p) => p.alt != null) ? s.elevationGainM : null,
        elevationLossM: points.some((p) => p.alt != null) ? s.elevationLossM : null,
        avgSpeedMps: s.avgSpeedMps,
        maxSpeedMps: s.maxSpeedMps,
        avgHr: s.avgHr,
        maxHr: s.maxHr,
        polyline: s.polyline || null,
        routeWkt,
        splits: s.splits,
        bestEfforts: s.bestEfforts.map((b) => ({ distanceM: b.distanceM, seconds: Math.round(b.seconds) })),
        pointsRejected: s.pointsRejected,
        hrCoverage: null,
      };
    }

    if (!input.elapsedSeconds) throw badRequest('duration_required', 'Duration is required for this activity');
    const distance = input.distanceMeters ?? 0;
    // Live sensor workouts send heart-rate samples: the server works out the average, peak and coverage itself.
    const samples = (input.heartRate ?? []).filter((h) => h.bpm >= 25 && h.bpm <= 250);
    const avgHr = samples.length ? Math.round(samples.reduce((a, h) => a + h.bpm, 0) / samples.length) : (input.avgHr ?? null);
    const maxHr = samples.length ? Math.max(...samples.map((h) => h.bpm)) : (input.maxHr ?? null);
    const coveredSeconds = new Set(samples.map((h) => Math.floor(h.t / 5000))).size * 5;
    const hrCoverage = input.heartRate ? Math.min(1, coveredSeconds / input.elapsedSeconds) : null;
    return {
      elapsedSeconds: input.elapsedSeconds,
      movingSeconds: input.elapsedSeconds,
      distanceM: distance,
      elevationGainM: null,
      elevationLossM: null,
      avgSpeedMps: distance > 0 ? distance / input.elapsedSeconds : null,
      maxSpeedMps: null,
      avgHr,
      maxHr,
      polyline: null,
      routeWkt: null,
      splits: [],
      bestEfforts: [],
      pointsRejected: null,
      hrCoverage,
    };
  }

  /** Minutes an activity overlaps the member's activities from other sources (likely the same workout twice). */
  private async overlapMinutes(userId: string, source: string, startedAt: Date, elapsedSeconds: number): Promise<number> {
    const end = new Date(startedAt.getTime() + elapsedSeconds * 1000);
    const [row] = await this.db
      .select({
        seconds: sql<number>`coalesce(max(extract(epoch from least(${activities.startedAt} + make_interval(secs => ${activities.elapsedSeconds}), ${end.toISOString()}::timestamptz) - greatest(${activities.startedAt}, ${startedAt.toISOString()}::timestamptz))), 0)`,
      })
      .from(activities)
      .where(
        and(
          eq(activities.ownerId, userId),
          isNull(activities.deletedAt),
          sql`${activities.source} <> ${source}`,
          sql`${activities.startedAt} < ${end.toISOString()}::timestamptz`,
          sql`${activities.startedAt} + make_interval(secs => ${activities.elapsedSeconds}) > ${startedAt.toISOString()}::timestamptz`,
        ),
      );
    return Math.max(0, Number(row?.seconds ?? 0)) / 60;
  }

  /** Body facts for energy estimates; only what the member chose to provide. */
  private async bodyFacts(userId: string): Promise<{ weightKg?: number; age?: number; sex?: Sex }> {
    const [h] = await this.db
      .select({ birthYear: healthProfiles.birthYear, sex: healthProfiles.sex })
      .from(healthProfiles)
      .where(eq(healthProfiles.userId, userId));
    const [w] = await this.db
      .select({ weightKg: weightLogs.weightKg })
      .from(weightLogs)
      .where(eq(weightLogs.ownerId, userId))
      .orderBy(desc(weightLogs.localDate))
      .limit(1);
    return {
      weightKg: w?.weightKg,
      age: h?.birthYear ? new Date().getFullYear() - h.birthYear : undefined,
      sex: (h?.sex as Sex | null) ?? undefined,
    };
  }

  private async ownerSummary(userId: string) {
    const [row] = await this.db
      .select(userSummaryColumns)
      .from(users)
      .leftJoin(experts, eq(experts.userId, users.id))
      .where(eq(users.id, userId));
    if (!row) throw notFound('Member');
    return toUserSummary(row);
  }

  async toDto(row: ActivityRow, viewerId: string): Promise<Activity> {
    return this.toDtoSync(row, await this.ownerSummary(row.ownerId), viewerId);
  }

  toDtoSync(row: ActivityRow, owner: Activity['owner'], viewerId: string): Activity {
    const isMine = row.ownerId === viewerId;
    return {
      id: row.id,
      owner,
      sport: row.sport,
      source: row.source,
      verification: row.verification,
      proof: {
        trust: row.trustLevel as TrustLevel,
        flags: row.proofFlags ?? [],
        rewardEligible: rewardEligible(row.trustLevel as TrustLevel, row.proofFlags ?? []),
        device: row.deviceName ? { name: row.deviceName, model: row.deviceModel, kind: (row.deviceKind as DeviceKind | null) ?? null } : null,
      },
      title: row.title,
      description: row.description,
      startedAt: row.startedAt.toISOString(),
      timeZone: row.timeZone,
      localDate: row.localDate,
      elapsedSeconds: row.elapsedSeconds,
      movingSeconds: row.movingSeconds,
      distanceM: row.distanceM,
      elevationGainM: row.elevationGainM,
      avgSpeedMps: row.avgSpeedMps,
      maxSpeedMps: row.maxSpeedMps,
      avgHr: row.avgHr,
      maxHr: row.maxHr,
      kcalEstimate: row.kcalEstimate,
      kcalMethod: row.kcalMethod,
      perceivedEffort: row.perceivedEffort,
      visibility: row.visibility,
      hideMap: row.hideMap,
      polyline: row.hideMap && !isMine ? null : row.polyline,
      splits: (row.splits ?? []) as Activity['splits'],
      bestEfforts: (row.bestEfforts ?? []) as Activity['bestEfforts'],
      sessionId: row.sessionId,
      isMine,
      createdAt: row.createdAt.toISOString(),
    };
  }
}

