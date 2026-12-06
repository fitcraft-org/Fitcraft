import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  localDateOf,
  ROUTE_PLANS_PER_DAY,
  type PersonalHeatmap,
  type PlannedRoute,
  type PlanRouteInput,
  type SavedRoute,
  type SaveRouteInput,
} from '@fitcraft/shared';
import { decodePolyline, encodePolyline, pathLength, simplify, trimPrivacyZones, type LatLng } from '@fitcraft/geo';
import { and, desc, eq, gte, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { badRequest, notFound } from '../../common/errors';
import { type Database, InjectDb } from '../../db/db.module';
import { activities, privacyZones, routePlanCache, routePlanUsage, routes, users } from '../../db/schema';
import { MAPS_FETCH, parsePolyline, planKey, snapWithValhalla, toPolyline, waypoints, type FetchFn } from './routing';
import { climbFrom, TerrainSampler } from './terrain';

type RouteRow = typeof routes.$inferSelect;

const CACHE_DAYS = 7;
const MAX_ROUTES = 200;
/** Most recent activities drawn on the personal heatmap. */
const HEATMAP_MAX = 1000;
/** Douglas–Peucker tolerance for the heatmap lines (metres). */
const HEATMAP_TOLERANCE_M = 15;

/**
 * Maps in Record: saved routes (private), the route planner (Valhalla on
 * the FOSSGIS server through this proxy, cached 7 days, 30 plans per member
 * per day, straight lines when routing is unavailable) and the personal
 * heatmap. Lines from activities are the stored privacy-trimmed lines,
 * trimmed again with the member's current privacy zones.
 */
@Injectable()
export class RoutesService {
  private readonly logger = new Logger('Routes');
  private readonly terrain: TerrainSampler;

  constructor(
    @InjectDb() private readonly db: Database,
    @Inject(MAPS_FETCH) private readonly fetchFn: FetchFn | null,
  ) {
    this.terrain = new TerrainSampler(fetchFn);
  }

  async list(userId: string): Promise<SavedRoute[]> {
    const rows = await this.db
      .select()
      .from(routes)
      .where(eq(routes.ownerId, userId))
      .orderBy(desc(routes.createdAt), desc(routes.id))
      .limit(MAX_ROUTES);
    return rows.map(toRoute);
  }

  async get(userId: string, id: string): Promise<SavedRoute> {
    return toRoute(await this.own(userId, id));
  }

  async create(userId: string, input: SaveRouteInput): Promise<SavedRoute> {
    const [{ n } = { n: 0 }] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(routes)
      .where(eq(routes.ownerId, userId));
    if (n >= MAX_ROUTES) throw badRequest('route_limit', `You can keep up to ${MAX_ROUTES} routes. Delete one to save another.`);

    let points: LatLng[];
    let sport = input.sport ?? null;
    let climbM: number | null = null;
    let activityId: string | null = null;
    let elevation: number[] | null = null;

    if (input.source === 'activity') {
      if (!input.activityId) throw badRequest('activity_required', 'Choose the activity to save as a route');
      const [a] = await this.db
        .select({ id: activities.id, polyline: activities.polyline, sport: activities.sport, gain: activities.elevationGainM })
        .from(activities)
        .where(and(eq(activities.id, input.activityId), eq(activities.ownerId, userId), isNull(activities.deletedAt)));
      if (!a) throw notFound('Activity');
      if (!a.polyline) throw badRequest('no_route', 'This activity has no route to save');
      points = await this.trimmed(userId, decodePolyline(a.polyline, 5));
      if (points.length < 2) throw badRequest('no_route', 'This route is inside your privacy zones, so there is nothing to save');
      sport = input.sport ?? a.sport;
      activityId = a.id;
      climbM = a.gain != null ? Math.round(a.gain) : null;
    } else {
      const parsed = input.polyline ? parsePolyline(input.polyline) : null;
      if (!parsed) throw badRequest('invalid_route', 'This route could not be read. Plan it again.');
      points = parsed;
      elevation = cleanElevation(input.elevation);
    }

    const line = toPolyline(points);
    elevation ??= await this.terrain.elevations(points);
    climbM ??= climbFrom(elevation);

    const [row] = await this.db
      .insert(routes)
      .values({
        ownerId: userId,
        name: input.name,
        polyline: line.polyline,
        distanceM: line.distanceM,
        climbM,
        sport,
        source: input.source,
        activityId,
        elevation,
      })
      .returning();
    return toRoute(row!);
  }

  async rename(userId: string, id: string, name: string): Promise<SavedRoute> {
    const [row] = await this.db
      .update(routes)
      .set({ name })
      .where(and(eq(routes.id, id), eq(routes.ownerId, userId)))
      .returning();
    if (!row) throw notFound('Route');
    return toRoute(row);
  }

  async remove(userId: string, id: string) {
    const res = await this.db
      .delete(routes)
      .where(and(eq(routes.id, id), eq(routes.ownerId, userId)))
      .returning({ id: routes.id });
    if (!res.length) throw notFound('Route');
  }

  /**
   * Snaps the points to paths. Order: the 7-day cache (free), then the
   * member's daily limit, then Valhalla (8 s). Anything that fails gives
   * straight lines with `snapped: false` and the reason, so planning always
   * works. Only snapped plans are cached.
   */
  async plan(userId: string, input: PlanRouteInput): Promise<PlannedRoute> {
    const key = planKey(input);
    const [cached] = await this.db
      .select({ result: routePlanCache.result })
      .from(routePlanCache)
      .where(and(eq(routePlanCache.key, key), gte(routePlanCache.createdAt, new Date(Date.now() - CACHE_DAYS * 86_400_000))));
    if (cached) return cached.result as PlannedRoute;

    const pts = waypoints(input);
    if (!this.fetchFn) return this.straight(pts, 'unavailable');
    if (!(await this.takePlan(userId))) return this.straight(pts, 'limit');

    const snapped = await snapWithValhalla(this.fetchFn, pts, input.profile);
    if (!snapped) {
      this.logger.warn('Routing unavailable; answered with straight lines');
      return this.straight(pts, 'unavailable');
    }
    const line = toPolyline(snapped);
    const elevation = await this.terrain.elevations(line.points);
    const result: PlannedRoute = {
      polyline: line.polyline,
      distanceM: line.distanceM,
      climbM: climbFrom(elevation),
      elevation,
      snapped: true,
    };
    await this.db
      .insert(routePlanCache)
      .values({ key, result })
      .onConflictDoUpdate({ target: routePlanCache.key, set: { result, createdAt: new Date() } });
    // Now and then, forget plans older than a week.
    if (Math.random() < 0.05) {
      await this.db.delete(routePlanCache).where(lt(routePlanCache.createdAt, new Date(Date.now() - CACHE_DAYS * 86_400_000)));
    }
    return result;
  }

  /** Your own routes for the heatmap: privacy-trimmed and simplified, newest first. */
  async heatmap(userId: string, months: number): Promise<PersonalHeatmap> {
    const [u] = await this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId));
    const since = new Date();
    since.setUTCMonth(since.getUTCMonth() - months);
    const rows = await this.db
      .select({ polyline: activities.polyline, distanceM: activities.distanceM })
      .from(activities)
      .where(and(eq(activities.ownerId, userId), isNull(activities.deletedAt), isNotNull(activities.polyline), gte(activities.startedAt, since)))
      .orderBy(desc(activities.startedAt))
      .limit(HEATMAP_MAX);
    const zones = await this.zones(userId);
    const polylines: string[] = [];
    let distanceM = 0;
    for (const r of rows) {
      const pts = trimPrivacyZones(decodePolyline(r.polyline!, 5), zones);
      if (pts.length < 2) continue;
      polylines.push(encodePolyline(simplify(pts, HEATMAP_TOLERANCE_M), 5));
      distanceM += r.distanceM;
    }
    return { polylines, activities: polylines.length, distanceM: Math.round(distanceM), since: localDateOf(since, u?.tz ?? 'UTC') };
  }

  // ---------------------------------------------------------------- internals

  private straight(pts: LatLng[], reason: 'unavailable' | 'limit'): PlannedRoute {
    const line = toPolyline(pts);
    return { polyline: line.polyline, distanceM: Math.round(pathLength(pts)), climbM: null, elevation: null, snapped: false, fallbackReason: reason };
  }

  /** Counts one routing call against today's limit (member's time zone); false when it is used up. */
  private async takePlan(userId: string): Promise<boolean> {
    const [u] = await this.db.select({ tz: users.timeZone }).from(users).where(eq(users.id, userId));
    const localDate = localDateOf(new Date(), u?.tz ?? 'UTC');
    const [row] = await this.db
      .insert(routePlanUsage)
      .values({ userId, localDate, requests: 1 })
      .onConflictDoUpdate({
        target: [routePlanUsage.userId, routePlanUsage.localDate],
        set: { requests: sql`${routePlanUsage.requests} + 1` },
        setWhere: sql`${routePlanUsage.requests} < ${ROUTE_PLANS_PER_DAY}`,
      })
      .returning({ requests: routePlanUsage.requests });
    return !!row;
  }

  private async zones(userId: string) {
    return this.db
      .select({ lat: privacyZones.lat, lng: privacyZones.lng, radiusM: privacyZones.radiusM })
      .from(privacyZones)
      .where(eq(privacyZones.ownerId, userId));
  }

  private async trimmed(userId: string, pts: LatLng[]): Promise<LatLng[]> {
    return trimPrivacyZones(pts, await this.zones(userId));
  }

  private async own(userId: string, id: string): Promise<RouteRow> {
    const [row] = await this.db
      .select()
      .from(routes)
      .where(and(eq(routes.id, id), eq(routes.ownerId, userId)));
    if (!row) throw notFound('Route');
    return row;
  }
}

/** Plausible terrain heights only; anything else is dropped (the server then reads the terrain itself). */
function cleanElevation(e: number[] | undefined): number[] | null {
  if (!e || e.length < 2) return null;
  if (!e.every((v) => Number.isFinite(v) && v > -500 && v < 9000)) return null;
  return e.map((v) => Math.round(v * 10) / 10);
}

function toRoute(r: RouteRow): SavedRoute {
  return {
    id: r.id,
    name: r.name,
    polyline: r.polyline,
    distanceM: Math.round(r.distanceM),
    climbM: r.climbM == null ? null : Math.round(r.climbM),
    sport: r.sport,
    source: r.source === 'activity' ? 'activity' : 'planned',
    activityId: r.activityId,
    elevation: r.elevation ?? null,
    createdAt: r.createdAt.toISOString(),
  };
}
