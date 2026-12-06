/**
 * A year of history for two sample members, so their personal heatmap
 * (`GET /me/heatmap`), records and streaks look like a real member's:
 *
 * - Karan (Delhi, training for his first marathon in January): joined 400
 *   days ago; three short runs a week at first, then four with a weekend long
 *   run, three days off with a cold ten weeks ago, and since then the
 *   marathon block, active almost every day (easy runs, a track session, a
 *   tempo run, strength and mobility in the app, a long run every seventh
 *   day). His long runs stay under 21.1 km: his story's first half marathon
 *   distance is the 21.2 km run in demo.ts. The track session two days ago is
 *   the "6 × 800 m" his post and story mention.
 * - Ananya (Bengaluru, chasing a sub-50 10K): joined 380 days ago; four runs
 *   a week around Cubbon Park, Lalbagh and Ulsoor Lake (easy, tempo, the
 *   Saturday run club, a Sunday tempo or long run) and a 10 km time trial
 *   every six weeks, from about 58 minutes down to about 52; plus the slow
 *   walk with her mother that her Circle check-in mentions.
 *
 * Their sample TGIF results (demo-market.ts) are backed by their rows: on
 * the marathon's Friday the planned runs give way to one GPS "TGIF run" whose
 * accepted km (with any walk that day) is the recorded score, so Karan's
 * first place is what `scoreTgif` gives on his own activities.
 *
 * GPS tracks run laps of real paths in their cities (demo-paths.ts) with a
 * little GPS wobble, at paces that fit each run. Nothing here is a body
 * number. Runs after the Marketplace (so its "this week" earnings stay on
 * the recent sample activities) and before Explore (the real stories'
 * milestones are worked out from these rows). Ids are stable (`demoId`),
 * times relative to the run.
 */
import { decodePolyline, encodePolyline, pathLength, type LatLng } from '@fitcraft/geo';
import { localDateOf, type Sport } from '@fitcraft/shared';
import { and, eq, like } from 'drizzle-orm';
import type { Database } from '../db.module';
import { activities, web3MarathonEntries, web3Marathons } from '../schema';
import { SAMPLE_MARATHON_PREFIX } from './demo-market';
import { DEMO_PATHS, type DemoPathKey } from './demo-paths';
import { demoId, rng } from './demo-util';

type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const TZ = 'Asia/Kolkata';

/** Days ago each member joined (demo.ts uses it for their account). */
export const DEMO_HISTORY_JOINED: Record<string, number> = { 'karan.marathon': 400, 'ananya.runs': 380 };

export interface HistoryActivity {
  daysAgo: number;
  sport: Sport;
  title: string;
  /** GPS: laps of a real path, `km` long at `pace` seconds per km. */
  path?: DemoPathKey;
  km?: number;
  pace?: number;
  /** In-app sessions: minutes. */
  minutes?: number;
  /** Ends at least this many hours before the run of the seed (a post or check-in mentions it). */
  endsHoursAgo?: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Karan's year, oldest first. */
export function karanHistory(): HistoryActivity[] {
  const r = rng('history:karan');
  const out: HistoryActivity[] = [];
  // Getting started (392–190 days ago): three runs a week, 3–6 km, slowly.
  for (let d = 392; d >= 190; d--) {
    if (![0, 2, 4].includes(d % 7) || r() < 0.12) continue;
    const progress = (392 - d) / 202;
    const km = r2(3 + progress * 3 + r() * 0.8);
    out.push({ daysAgo: d, sport: 'run', title: 'Morning run', path: km < 4.2 ? 'delhi-lodhi' : r() < 0.5 ? 'delhi-nehru-park' : 'delhi-lodhi', km, pace: Math.round(425 - progress * 40 + r() * 20) });
  }
  // Base (189–75 days ago): four runs a week, the seventh-day one long (10–16 km).
  for (let d = 189; d >= 75; d--) {
    const k = d % 7;
    if (![0, 2, 4, 5].includes(k) || (k !== 0 && r() < 0.1)) continue;
    const progress = (189 - d) / 114;
    if (k === 0) {
      const km = r2(10 + progress * 6 + r() * 0.5);
      out.push({ daysAgo: d, sport: 'run', title: 'Long run', path: 'delhi-lodhi-india-gate', km, pace: Math.round(395 - progress * 10 + r() * 10) });
    } else {
      const km = r2(5 + progress * 3 + r() * 2);
      out.push({ daysAgo: d, sport: 'run', title: k === 2 ? 'Easy run' : 'Morning run', path: r() < 0.5 ? 'delhi-nehru-park' : 'delhi-lodhi', km, pace: Math.round(385 - progress * 10 + r() * 15) });
    }
  }
  // 74–72 days ago: three days off with a cold. Then the block (71–1 days ago): almost every day.
  for (let d = 71; d >= 1; d--) {
    const k = d % 7;
    const week = Math.floor((71 - d) / 7);
    if (k === 0) {
      // Long run every seventh day, building to under 19 km (easier every fourth week); today's 21.2 km is in demo.ts.
      const km = r2(Math.min(12 + week * 0.75 - (week % 4 === 3 ? 3 : 0) + r() * 0.4, 19.2));
      out.push({ daysAgo: d, sport: 'run', title: 'Long run', path: week % 2 ? 'delhi-india-gate' : 'delhi-lodhi-india-gate', km, pace: Math.round(388 + r() * 12) });
    } else if (k === 6 || k === 1) {
      const km = r2(6 + r() * 2);
      out.push({ daysAgo: d, sport: 'run', title: k === 6 ? 'Recovery run' : 'Easy run', path: r() < 0.5 ? 'delhi-lodhi' : 'delhi-nehru-park', km, pace: Math.round(380 + r() * 15) });
    } else if (k === 2) {
      // Track session: warm-up, 6 × 800 m, cool-down. Two days ago it is the one in Karan's post (40 hours ago).
      out.push({ daysAgo: d, sport: 'run', title: 'Track: 6 × 800 m', path: 'delhi-jln', km: r2(9.2 + r() * 0.6), pace: Math.round(330 + r() * 8), endsHoursAgo: d === 2 ? 40.5 : undefined });
    } else if (k === 3) {
      const km = r2(8 + Math.min(week, 8) * 0.4 + r());
      out.push({ daysAgo: d, sport: 'run', title: 'Tempo run', path: 'delhi-india-gate', km, pace: Math.round(312 + r() * 10) });
    } else if (k === 4) {
      out.push({ daysAgo: d, sport: 'strength', title: 'Strength for runners', minutes: 28 + Math.round(r() * 8) });
    } else if (week % 2 === 0) {
      // Every other week the rest day has a short mobility session; otherwise it is a full rest day.
      out.push({ daysAgo: d, sport: 'yoga', title: 'Mobility for runners', minutes: 20 });
    }
  }
  return out.sort((a, b) => b.daysAgo - a.daysAgo);
}

/** Ananya's year, oldest first. */
export function ananyaHistory(): HistoryActivity[] {
  const r = rng('history:ananya');
  const out: HistoryActivity[] = [];
  for (let d = 375; d >= 1; d--) {
    const k = d % 7;
    const progress = (375 - d) / 374;
    if (k === 3 && d % 42 === 3) {
      // 10 km time trial every six weeks: about 58 minutes at first, about 52 by now (not yet sub-50).
      out.push({ daysAgo: d, sport: 'run', title: '10K time trial', path: 'blr-cubbon-ulsoor', km: 10.05, pace: Math.round(348 - progress * 36 + r() * 4) });
      continue;
    }
    if (![0, 2, 4, 6].includes(k) || r() < 0.1) continue;
    if (k === 0) {
      const long = Math.floor(d / 7) % 2 === 0;
      const km = long ? r2(10 + progress * 3 + r()) : r2(7 + r() * 1.5);
      out.push({ daysAgo: d, sport: 'run', title: long ? 'Sunday long run' : 'Sunday tempo', path: long ? 'blr-cubbon-ulsoor' : 'blr-cubbon', km, pace: Math.round((long ? 400 : 350) - progress * 20 + r() * 10) });
    } else if (k === 2) {
      out.push({ daysAgo: d, sport: 'run', title: 'Easy run', path: 'blr-cubbon', km: r2(5 + r() * 1.5), pace: Math.round(395 - progress * 15 + r() * 15) });
    } else if (k === 4) {
      out.push({ daysAgo: d, sport: 'run', title: 'Tempo at Lalbagh', path: 'blr-lalbagh', km: r2(6 + r() * 1.5), pace: Math.round(352 - progress * 22 + r() * 8) });
    } else {
      out.push({ daysAgo: d, sport: 'run', title: 'Saturday run club', path: r() < 0.6 ? 'blr-cubbon' : 'blr-ulsoor', km: r2(6 + r() * 2), pace: Math.round(400 + r() * 20) });
    }
  }
  // The slow walk with her mother (her Circle check-in, 26 hours ago).
  out.push({ daysAgo: 1, sport: 'walk', title: 'Slow walk with my mother', path: 'blr-cubbon', km: 2.6, pace: 805, endsHoursAgo: 26.5 });
  return out.sort((a, b) => b.daysAgo - a.daysAgo);
}

export const DEMO_HISTORY: { handle: string; hourUtc: number; minuteUtc: number; plan: () => HistoryActivity[]; tgif: { path: DemoPathKey; pace: number } }[] = [
  // 06:00 in Delhi; his TGIF run at a steady 5:15 per km.
  { handle: 'karan.marathon', hourUtc: 0, minuteUtc: 30, plan: karanHistory, tgif: { path: 'delhi-lodhi-india-gate', pace: 315 } },
  // 06:10 in Bengaluru.
  { handle: 'ananya.runs', hourUtc: 0, minuteUtc: 40, plan: ananyaHistory, tgif: { path: 'blr-cubbon-ulsoor', pace: 340 } },
];

/** A member's sample TGIF result: their Friday (local date) and the accepted km the Marketplace seed recorded. */
export interface TgifResult {
  friday: string;
  km: number;
}

/**
 * A GPS track `metres` long: laps of a closed path from its start, with a
 * small, smooth wobble (a few metres) so repeated laps don't sit exactly on
 * top of each other, as real GPS doesn't.
 */
export function trackAlong(path: readonly LatLng[], metres: number, seed: string): LatLng[] {
  const r = rng(seed);
  const n = path.length;
  const out: LatLng[] = [path[0]!];
  let done = 0;
  for (let j = 0; done < metres && j < 100_000; j++) {
    const a = path[j % (n - 1)]!;
    const b = path[(j % (n - 1)) + 1]!;
    const seg = pathLength([a, b]);
    if (seg === 0) continue;
    if (done + seg >= metres) {
      const f = (metres - done) / seg;
      out.push({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f });
      done = metres;
    } else {
      out.push(b);
      done += seg;
    }
  }
  const amp = 2 + r() * 3;
  const phase = r() * Math.PI * 2;
  const lat0 = path[0]!.lat;
  return out.map((p, i) => {
    const dy = amp * Math.sin(i * 0.37 + phase);
    const dx = amp * Math.cos(i * 0.23 + phase * 1.3);
    return { lat: Math.round((p.lat + dy / 111_000) * 1e5) / 1e5, lng: Math.round((p.lng + dx / (111_000 * Math.cos((lat0 * Math.PI) / 180))) * 1e5) / 1e5 };
  });
}

/** Activity rows for one member's history. */
export function historyRows(handle: string, ownerId: string, now: number, tgif: readonly TgifResult[] = []): (typeof activities.$inferInsert)[] {
  const h = DEMO_HISTORY.find((x) => x.handle === handle);
  if (!h) return [];
  const rows = h.plan().map((a, i) => {
    const gps = !!(a.path && a.km);
    const points = gps ? trackAlong(decodePolyline(DEMO_PATHS[a.path!], 5), a.km! * 1000, `history-track:${handle}:${i}`) : null;
    const distanceM = points ? Math.round(pathLength(points)) : 0;
    const moving = points ? Math.round((distanceM / 1000) * a.pace!) : (a.minutes ?? 20) * 60;
    const elapsed = moving + (gps ? 120 + ((i * 37) % 240) : 60);
    let started = new Date(now - a.daysAgo * DAY_MS);
    started.setUTCHours(h.hourUtc, h.minuteUtc + ((i * 7) % 25), 0, 0);
    // Sessions in the app happen in the evening (19:00–19:30 in India).
    if (!gps) started.setUTCHours(13, 30 + ((i * 5) % 30), 0, 0);
    // An activity a post or check-in mentions: that morning, or earlier if the post came first.
    if (a.endsHoursAgo != null) started = new Date(Math.min(started.getTime(), now - a.endsHoursAgo * HOUR_MS - elapsed * 1000));
    const minutes = moving / 60;
    return {
      id: demoId(`history-activity:${handle}:${i}`),
      ownerId,
      idempotencyKey: `demo-history-${i}`,
      sport: a.sport,
      source: gps ? 'recorded' : 'session',
      title: a.title,
      startedAt: started,
      timeZone: TZ,
      localDate: localDateOf(started, TZ),
      elapsedSeconds: elapsed,
      movingSeconds: moving,
      distanceM,
      avgSpeedMps: distanceM ? distanceM / moving : null,
      kcalEstimate: Math.round(minutes * (a.sport === 'run' ? 9 : a.sport === 'walk' ? 4.5 : a.sport === 'yoga' ? 3 : 5)),
      kcalMethod: 'met',
      visibility: 'everyone',
      polyline: points ? encodePolyline(points, 5) : null,
      trustLevel: gps ? 'gps' : 'in_app',
      proofFlags: [],
      createdAt: new Date(started.getTime() + (elapsed + 120) * 1000),
    } as typeof activities.$inferInsert;
  });
  return withTgifFridays(rows, h, handle, ownerId, tgif);
}

/**
 * Makes each TGIF Friday's rows give the recorded result under the
 * marathon's own rule (`scoreTgif`: accepted GPS run and walk distance on the
 * member's local Friday): the planned runs that day give way to one TGIF run,
 * whose distance is the recorded km less any walk the member also logged.
 */
function withTgifFridays(
  rows: (typeof activities.$inferInsert)[],
  h: (typeof DEMO_HISTORY)[number],
  handle: string,
  ownerId: string,
  tgif: readonly TgifResult[],
): (typeof activities.$inferInsert)[] {
  let out = rows;
  for (const t of tgif) {
    out = out.filter((r) => !(r.localDate === t.friday && r.sport === 'run'));
    const walkedM = out.filter((r) => r.localDate === t.friday && r.sport === 'walk' && r.trustLevel === 'gps').reduce((sum, r) => sum + (r.distanceM ?? 0), 0);
    const distanceM = Math.round(t.km * 1000 - walkedM);
    if (distanceM < 1000) continue;
    const points = trackAlong(decodePolyline(DEMO_PATHS[h.tgif.path], 5), distanceM, `history-track:${handle}:tgif`);
    const moving = Math.round((distanceM / 1000) * h.tgif.pace);
    const elapsed = moving + 180;
    const started = new Date(`${t.friday}T00:00:00Z`);
    started.setUTCHours(h.hourUtc, h.minuteUtc, 0, 0);
    out.push({
      id: demoId(`history-activity:${handle}:tgif`),
      ownerId,
      idempotencyKey: 'demo-history-tgif',
      sport: 'run',
      source: 'recorded',
      title: 'TGIF run',
      startedAt: started,
      timeZone: TZ,
      localDate: localDateOf(started, TZ),
      elapsedSeconds: elapsed,
      movingSeconds: moving,
      // The recorded distance, so the accepted km is exactly the result.
      distanceM,
      avgSpeedMps: distanceM / moving,
      kcalEstimate: Math.round((moving / 60) * 9),
      kcalMethod: 'met',
      visibility: 'everyone',
      polyline: encodePolyline(points, 5),
      trustLevel: 'gps',
      proofFlags: [],
      createdAt: new Date(started.getTime() + (elapsed + 120) * 1000),
    } as typeof activities.$inferInsert);
  }
  return out;
}

/** Inserts the history for the members in DEMO_HISTORY (they were just re-created, so nothing to remove). */
export async function seedDemoHistory(tx: Tx, people: { ids: Record<string, string> }, now: number): Promise<{ activities: number }> {
  let count = 0;
  for (const h of DEMO_HISTORY) {
    const ownerId = people.ids[h.handle];
    if (!ownerId) continue;
    const rows = historyRows(h.handle, ownerId, now, await tgifResults(tx, ownerId));
    for (let i = 0; i < rows.length; i += 200) await tx.insert(activities).values(rows.slice(i, i + 200));
    count += rows.length;
  }
  console.log(`Sample history: ${count} activities over the last year for ${DEMO_HISTORY.map((h) => h.handle).join(' and ')}.`);
  return { activities: count };
}

/** The member's sample TGIF results (demo-market.ts), one per Friday (both tiers record the same km). */
async function tgifResults(tx: Tx, userId: string): Promise<TgifResult[]> {
  const rows = await tx
    .select({ slug: web3Marathons.slug, score: web3MarathonEntries.score })
    .from(web3MarathonEntries)
    .innerJoin(web3Marathons, eq(web3Marathons.id, web3MarathonEntries.marathonId))
    .where(and(eq(web3MarathonEntries.userId, userId), eq(web3Marathons.format, 'tgif'), like(web3Marathons.slug, `${SAMPLE_MARATHON_PREFIX}%`)));
  const byFriday = new Map<string, number>();
  for (const r of rows) if (r.score != null) byFriday.set(r.slug.slice(-10), Math.max(byFriday.get(r.slug.slice(-10)) ?? 0, r.score));
  return [...byFriday].map(([friday, km]) => ({ friday, km }));
}
