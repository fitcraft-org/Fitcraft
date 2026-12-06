import { describe, expect, it } from 'vitest';
import {
  decodePolyline,
  elevationGainLoss,
  encodePolyline,
  filterPoints,
  haversine,
  pathLength,
  processTrack,
  simplify,
  SPORT_LIMITS,
  trimPrivacyZones,
  vincenty,
  type TrackPoint,
} from './index';

/** Deterministic pseudo-random noise so tests are reproducible. */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

/** Straight track heading north from Mumbai's Marine Drive at a constant speed, 1 Hz. */
function straightTrack(opts: { metres: number; speedMps: number; noiseM?: number; seed?: number }): TrackPoint[] {
  const rand = rng(opts.seed ?? 42);
  const start = { lat: 18.9432, lng: 72.8236 };
  const seconds = Math.round(opts.metres / opts.speedMps);
  const pts: TrackPoint[] = [];
  for (let s = 0; s <= seconds; s++) {
    const north = s * opts.speedMps;
    const nLat = ((rand() - 0.5) * 2 * (opts.noiseM ?? 0)) / 111_320;
    const nLng = ((rand() - 0.5) * 2 * (opts.noiseM ?? 0)) / (111_320 * Math.cos((start.lat * Math.PI) / 180));
    pts.push({
      t: 1_760_000_000_000 + s * 1000,
      lat: start.lat + north / 110_574 + nLat, // metres per degree of latitude near 19°N
      lng: start.lng + nLng,
      acc: 5,
      alt: 10,
      hr: 140,
    });
  }
  return pts;
}

describe('distance', () => {
  it('Vincenty matches the reference geodesic distance', () => {
    // Flinders Peak → Buninyong, the classic Vincenty test case: 54,972.271 m
    const d = vincenty(
      { lat: -(37 + 57 / 60 + 3.7203 / 3600), lng: 144 + 25 / 60 + 29.5244 / 3600 },
      { lat: -(37 + 39 / 60 + 10.1561 / 3600), lng: 143 + 55 / 60 + 35.3839 / 3600 },
    );
    expect(d).toBeCloseTo(54_972.271, 2);
  });

  it('haversine is within 0.5% of Vincenty', () => {
    const a = { lat: 19.076, lng: 72.8777 }; // Mumbai
    const b = { lat: 18.5204, lng: 73.8567 }; // Pune
    expect(Math.abs(haversine(a, b) - vincenty(a, b)) / vincenty(a, b)).toBeLessThan(0.005);
  });

  it('pathLength of a zero-length path is 0', () => {
    expect(pathLength([{ lat: 1, lng: 1 }])).toBe(0);
  });
});

describe('filterPoints', () => {
  it('drops inaccurate fixes and teleport jumps but keeps neighbours', () => {
    const pts = straightTrack({ metres: 100, speedMps: 3 });
    pts[10] = { ...pts[10]!, acc: 80 }; // inaccurate
    pts[20] = { ...pts[20]!, lat: pts[20]!.lat + 0.01 }; // ~1.1 km jump in 1 s
    const { points, rejected } = filterPoints(pts, SPORT_LIMITS.run!);
    expect(rejected).toBe(2);
    expect(points.length).toBe(pts.length - 2);
  });

  it('sorts out-of-order points and removes duplicate timestamps', () => {
    const pts = straightTrack({ metres: 30, speedMps: 3 });
    const shuffled = [pts[3]!, pts[0]!, pts[1]!, pts[1]!, pts[2]!];
    const { points, rejected } = filterPoints(shuffled, SPORT_LIMITS.run!);
    expect(points.map((p) => p.t)).toEqual([pts[0]!.t, pts[1]!.t, pts[2]!.t, pts[3]!.t]);
    expect(rejected).toBe(1);
  });
});

describe('processTrack', () => {
  it('measures a clean 5 km run within 0.5%', () => {
    const summary = processTrack(straightTrack({ metres: 5000, speedMps: 3.33 }), { sport: 'run' });
    expect(Math.abs(summary.distanceM - 5000) / 5000).toBeLessThan(0.005);
    expect(summary.splits).toHaveLength(5);
    expect(summary.splits[0]!.paceSecPerKm).toBeCloseTo(300, -1);
    expect(summary.bestEfforts.map((e) => e.distanceM)).toEqual([400, 1000, 1609.344, 5000]);
    expect(summary.avgHr).toBe(140);
  });

  it('keeps distance error under 2% with 5 m GPS jitter at walking pace', () => {
    const noisy = straightTrack({ metres: 2000, speedMps: 1.4, noiseM: 5, seed: 7 });
    const raw = pathLength(noisy);
    const summary = processTrack(noisy, { sport: 'walk' });
    // Raw jitter inflates distance a lot; smoothing must remove most of it.
    expect(raw).toBeGreaterThan(2000 * 1.1);
    expect(Math.abs(summary.distanceM - 2000) / 2000).toBeLessThan(0.02);
  });

  it('excludes stopped time from moving time (auto-pause)', () => {
    const run = straightTrack({ metres: 1000, speedMps: 3 });
    const last = run[run.length - 1]!;
    // Stand still for 2 minutes at the end.
    for (let s = 1; s <= 120; s++) run.push({ ...last, t: last.t + s * 1000 });
    const summary = processTrack(run, { sport: 'run' });
    expect(summary.elapsedSeconds).toBeCloseTo(333 + 120, 0);
    expect(summary.movingSeconds).toBeLessThan(345);
  });

  it('returns an empty summary for fewer than two points', () => {
    expect(processTrack([], { sport: 'run' }).distanceM).toBe(0);
  });
});

describe('elevation', () => {
  it('ignores noise below the hysteresis threshold', () => {
    const noisy = [10, 12, 9, 11, 10, 12, 9, 11];
    expect(elevationGainLoss(noisy, 4)).toEqual({ gain: 0, loss: 0 });
  });

  it('counts real climbs and descents', () => {
    expect(elevationGainLoss([0, 10, 20, 30, 20, 10], 4)).toEqual({ gain: 30, loss: 20 });
  });
});

describe('polyline', () => {
  it('round-trips the Google reference example', () => {
    const pts = [
      { lat: 38.5, lng: -120.2 },
      { lat: 40.7, lng: -120.95 },
      { lat: 43.252, lng: -126.453 },
    ];
    const encoded = encodePolyline(pts);
    expect(encoded).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(decodePolyline(encoded)).toEqual(pts);
  });

  it('simplify keeps endpoints and drops collinear points', () => {
    const line = Array.from({ length: 50 }, (_, i) => ({ lat: 19 + i * 0.0001, lng: 72.8 }));
    const s = simplify(line, 1);
    expect(s).toHaveLength(2);
    expect(s[0]).toEqual(line[0]);
    expect(s[1]).toEqual(line[49]);
  });
});

describe('privacy zones', () => {
  it('trims the start and end inside a zone but keeps the middle', () => {
    const pts = straightTrack({ metres: 1000, speedMps: 5 });
    const home = { lat: pts[0]!.lat, lng: pts[0]!.lng, radiusM: 200 };
    const trimmed = trimPrivacyZones(pts, [home]);
    expect(haversine(trimmed[0]!, home)).toBeGreaterThan(200);
    expect(trimmed[trimmed.length - 1]).toEqual(pts[pts.length - 1]);
  });

  it('hides a route that never leaves the zone', () => {
    const pts = straightTrack({ metres: 50, speedMps: 1 });
    expect(trimPrivacyZones(pts, [{ lat: pts[0]!.lat, lng: pts[0]!.lng, radiusM: 500 }])).toEqual([]);
  });
});
