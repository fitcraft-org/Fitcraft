import { decodePolyline, encodePolyline } from '@fitcraft/geo';
import { describe, expect, it, vi } from 'vitest';
import { parsePolyline, planKey, snapWithValhalla, toPolyline, VALHALLA_URL, waypoints } from './routing';
import { climbFrom, decodePng, resample, TerrainSampler, terrariumHeights, tilePixel } from './terrain';
import { deflateSync } from 'node:zlib';

/** A minimal PNG writer for tests: 8-bit RGB, one filter type per row (CRCs are not checked by the reader). */
function png(width: number, height: number, pixel: (x: number, y: number) => [number, number, number], filters: number[] = [0]): Buffer {
  const stride = width * 3;
  const plain = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) plain.set(pixel(x, y), y * stride + x * 3);
  const raw = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const f = filters[y % filters.length]!;
    raw[y * (stride + 1)] = f;
    for (let i = 0; i < stride; i++) {
      const x = plain[y * stride + i]!;
      const a = i >= 3 ? plain[y * stride + i - 3]! : 0;
      const b = y > 0 ? plain[(y - 1) * stride + i]! : 0;
      const c = i >= 3 && y > 0 ? plain[(y - 1) * stride + i - 3]! : 0;
      const p = a + b - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      const pred = [0, a, b, (a + b) >> 1, paeth][f]!;
      raw[y * (stride + 1) + 1 + i] = (x - pred) & 0xff;
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Terrarium colour for a height in metres. */
const terrarium = (h: number): [number, number, number] => {
  const v = h + 32768;
  return [Math.floor(v / 256), Math.floor(v % 256), Math.round((v % 1) * 256)];
};

describe('route plans', () => {
  it('rounds points to about 11 m for the cache key and separates profile and loop', () => {
    const a = planKey({ points: [[77.59461, 12.97161], [77.6012, 12.98]], profile: 'foot', loop: false });
    const b = planKey({ points: [[77.59464, 12.97159], [77.60121, 12.98003]], profile: 'foot', loop: false });
    expect(a).toBe(b);
    expect(planKey({ points: [[77.59461, 12.97161], [77.6012, 12.98]], profile: 'bike', loop: false })).not.toBe(a);
    expect(planKey({ points: [[77.59461, 12.97161], [77.6012, 12.98]], profile: 'foot', loop: true })).not.toBe(a);
  });

  it('comes back to the start for a loop', () => {
    const pts = waypoints({ points: [[1, 2], [3, 4]], loop: true });
    expect(pts).toEqual([{ lat: 2, lng: 1 }, { lat: 4, lng: 3 }, { lat: 2, lng: 1 }]);
    expect(waypoints({ points: [[1, 2], [3, 4]], loop: false })).toHaveLength(2);
  });

  it('accepts only real lines from clients', () => {
    const good = encodePolyline([{ lat: 12.97, lng: 77.59 }, { lat: 12.98, lng: 77.6 }]);
    expect(parsePolyline(good)).toHaveLength(2);
    expect(parsePolyline('')).toBeNull();
    expect(parsePolyline('not a polyline!')).toBeNull();
    expect(parsePolyline(encodePolyline([{ lat: 12.97, lng: 77.59 }]))).toBeNull();
  });

  it('joins Valhalla legs (polyline6) without repeating the shared point', async () => {
    const leg1 = encodePolyline([{ lat: 12.97, lng: 77.59 }, { lat: 12.975, lng: 77.595 }], 6);
    const leg2 = encodePolyline([{ lat: 12.975, lng: 77.595 }, { lat: 12.98, lng: 77.6 }], 6);
    const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      expect(body.costing).toBe('bicycle');
      expect(body.locations).toHaveLength(3);
      return new Response(JSON.stringify({ trip: { legs: [{ shape: leg1 }, { shape: leg2 }] } }), { status: 200 });
    });
    const out = await snapWithValhalla(fetchFn as unknown as typeof fetch, [{ lat: 12.97, lng: 77.59 }, { lat: 12.975, lng: 77.595 }, { lat: 12.98, lng: 77.6 }], 'bike');
    expect(fetchFn).toHaveBeenCalledWith(VALHALLA_URL, expect.anything());
    expect(out).toHaveLength(3);
  });

  it('gives up quietly when routing fails', async () => {
    const pts = [{ lat: 12.97, lng: 77.59 }, { lat: 12.98, lng: 77.6 }];
    expect(await snapWithValhalla(null, pts, 'foot')).toBeNull();
    expect(await snapWithValhalla((async () => new Response('busy', { status: 503 })) as unknown as typeof fetch, pts, 'foot')).toBeNull();
    expect(await snapWithValhalla((async () => new Response('{"trip":{}}')) as unknown as typeof fetch, pts, 'foot')).toBeNull();
    expect(await snapWithValhalla((async () => { throw new Error('timeout'); }) as unknown as typeof fetch, pts, 'foot')).toBeNull();
  });

  it('encodes precision 5 with the distance of the full line', () => {
    const line = toPolyline([{ lat: 0, lng: 0 }, { lat: 0, lng: 0.00001 }, { lat: 0, lng: 0.01 }]);
    expect(decodePolyline(line.polyline, 5)).toHaveLength(2);
    expect(line.distanceM).toBeGreaterThan(1100);
    expect(line.distanceM).toBeLessThan(1120);
  });
});

describe('terrain', () => {
  it('reads PNG rows with every filter type', () => {
    const img = png(5, 5, (x, y) => [x * 40, y * 50, (x + y) * 20], [0, 1, 2, 3, 4]);
    const out = decodePng(img)!;
    expect(out).toMatchObject({ width: 5, height: 5, channels: 3 });
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) expect([...out.data.subarray((y * 5 + x) * 3, (y * 5 + x) * 3 + 3)]).toEqual([x * 40, y * 50, (x + y) * 20]);
    expect(decodePng(Buffer.from('not a png at all, just some text'))).toBeNull();
  });

  it('turns terrarium colours into metres', () => {
    const img = png(2, 1, (x) => terrarium(x === 0 ? 920 : -12));
    expect([...terrariumHeights(decodePng(img)!)]).toEqual([920, -12]);
  });

  it('samples a line about every 50 m and finds its climb', () => {
    const line = [{ lat: 0, lng: 0 }, { lat: 0, lng: 0.009 }]; // ~1 km
    const pts = resample(line);
    expect(pts.length).toBeGreaterThanOrEqual(20);
    expect(pts.length).toBeLessThanOrEqual(22);
    expect(resample([{ lat: 0, lng: 0 }, { lat: 0, lng: 9 }]).length).toBeLessThanOrEqual(2000);
    expect(climbFrom([100, 101, 105, 103, 120])).toBe(20);
    expect(climbFrom(null)).toBeNull();
  });

  it('reads heights along a route from tiles, and gives up when a tile is missing', async () => {
    // Every tile is a slope: 10 m per pixel row going south.
    const tile = png(256, 256, (_x, y) => terrarium(1000 - y * 10));
    const fetchFn = vi.fn(async () => new Response(tile));
    const sampler = new TerrainSampler(fetchFn as unknown as typeof fetch);
    const line = [{ lat: 12.97, lng: 77.59 }, { lat: 12.972, lng: 77.59 }];
    const heights = await sampler.elevations(line);
    expect(heights).not.toBeNull();
    const t = tilePixel(line[0]!, 12);
    expect(heights![0]).toBe(1000 - t.py * 10);
    const calls = fetchFn.mock.calls.length;
    await sampler.elevations(line);
    expect(fetchFn.mock.calls.length).toBe(calls); // cached

    const broken = new TerrainSampler((async () => new Response('nope', { status: 404 })) as unknown as typeof fetch);
    expect(await broken.elevations(line)).toBeNull();
    expect(await new TerrainSampler(null).elevations(line)).toBeNull();
  });
});
