import { elevationGainLoss, haversine, type LatLng } from '@fitcraft/geo';
import { inflateSync } from 'node:zlib';
import { MAPS_USER_AGENT, type FetchFn } from './routing';

/**
 * Elevation from AWS Terrain Tiles (terrarium encoding, open data on AWS,
 * no key). The tiles are 256×256 RGB PNGs; Node's zlib is enough to read
 * them, so no image package is needed. Height in metres is
 * (R × 256 + G + B / 256) − 32768.
 */

export const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
const TILE_TIMEOUT_MS = 6000;
const MAX_TILES = 16;
const CACHE_TILES = 64;

export interface DecodedPng {
  width: number;
  height: number;
  /** 3 (RGB) or 4 (RGBA). */
  channels: 3 | 4;
  data: Uint8Array;
}

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** Decodes an 8-bit RGB or RGBA, non-interlaced PNG; null for anything else. */
export function decodePng(buf: Buffer): DecodedPng | null {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
  let pos = 8;
  let width = 0;
  let height = 0;
  let channels: 3 | 4 | 0 = 0;
  const idat: Buffer[] = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const start = pos + 8;
    if (start + len > buf.length) return null;
    if (type === 'IHDR') {
      width = buf.readUInt32BE(start);
      height = buf.readUInt32BE(start + 4);
      const depth = buf[start + 8];
      const colour = buf[start + 9];
      const interlace = buf[start + 12];
      if (depth !== 8 || interlace !== 0 || (colour !== 2 && colour !== 6)) return null;
      channels = colour === 2 ? 3 : 4;
    } else if (type === 'IDAT') {
      idat.push(buf.subarray(start, start + len));
    } else if (type === 'IEND') {
      break;
    }
    pos = start + len + 4; // data + CRC
  }
  if (!width || !height || !channels || !idat.length || width > 4096 || height > 4096) return null;

  let raw: Buffer;
  try {
    raw = inflateSync(Buffer.concat(idat));
  } catch {
    return null;
  }
  const stride = width * channels;
  if (raw.length < height * (stride + 1)) return null;
  const out = new Uint8Array(height * stride);
  const bpp = channels;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const src = y * (stride + 1) + 1;
    const row = y * stride;
    const prev = row - stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i]!;
      const a = i >= bpp ? out[row + i - bpp]! : 0;
      const b = y > 0 ? out[prev + i]! : 0;
      const c = i >= bpp && y > 0 ? out[prev + i - bpp]! : 0;
      let v: number;
      switch (filter) {
        case 0:
          v = x;
          break;
        case 1:
          v = x + a;
          break;
        case 2:
          v = x + b;
          break;
        case 3:
          v = x + ((a + b) >> 1);
          break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default:
          return null;
      }
      out[row + i] = v & 0xff;
    }
  }
  return { width, height, channels, data: out };
}

/** Heights in whole metres for each pixel of a terrarium tile. */
export function terrariumHeights(png: DecodedPng): Int16Array {
  const n = png.width * png.height;
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * png.channels;
    const h = png.data[o]! * 256 + png.data[o + 1]! + png.data[o + 2]! / 256 - 32768;
    out[i] = Math.max(-11000, Math.min(9000, Math.round(h)));
  }
  return out;
}

/** Web-Mercator tile and pixel for a point. */
export function tilePixel(p: LatLng, z: number): { x: number; y: number; px: number; py: number } {
  const n = 2 ** z;
  const lat = Math.max(-85.0511, Math.min(85.0511, p.lat));
  const fx = ((p.lng + 180) / 360) * n;
  const rad = (lat * Math.PI) / 180;
  const fy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
  const x = Math.min(n - 1, Math.max(0, Math.floor(fx)));
  const y = Math.min(n - 1, Math.max(0, Math.floor(fy)));
  return { x, y, px: Math.min(255, Math.floor((fx - x) * 256)), py: Math.min(255, Math.floor((fy - y) * 256)) };
}

/**
 * Points along a line about every `everyM` metres (start and end included),
 * spaced further apart when the line is long so there are at most `max`.
 */
export function resample(points: readonly LatLng[], everyM = 50, max = 2000): LatLng[] {
  if (points.length < 2) return [...points];
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = haversine(points[i - 1]!, points[i]!);
    seg.push(d);
    total += d;
  }
  if (total === 0) return [points[0]!];
  const step = Math.max(everyM, total / (max - 1));
  const out: LatLng[] = [points[0]!];
  let next = step;
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const d = seg[i - 1]!;
    while (d > 0 && next <= walked + d && out.length < max - 1) {
      const f = (next - walked) / d;
      const a = points[i - 1]!;
      const b = points[i]!;
      out.push({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f });
      next += step;
    }
    walked += d;
  }
  const last = points[points.length - 1]!;
  const tail = out[out.length - 1]!;
  if (haversine(tail, last) > 1) out.push(last);
  return out;
}

/** Total climb from elevation samples (3 m hysteresis, as for DEM heights). */
export function climbFrom(elevation: readonly number[] | null | undefined): number | null {
  if (!elevation || elevation.length < 2) return null;
  return Math.round(elevationGainLoss(elevation, 3).gain);
}

/**
 * Reads terrain heights along a line, about every 50 m. Tiles are cached in
 * memory (the 64 most recent, about 8 MB). Returns null when the line needs
 * too many tiles or any tile can't be fetched or read: a partial profile
 * would mislead.
 */
export class TerrainSampler {
  private readonly cache = new Map<string, Int16Array>();

  constructor(private readonly fetchFn: FetchFn | null) {}

  async elevations(points: readonly LatLng[]): Promise<number[] | null> {
    if (!this.fetchFn || points.length < 2) return null;
    const samples = resample(points);
    let z = 12;
    let tiles = tilesFor(samples, z);
    while (tiles.size > MAX_TILES && z > 8) tiles = tilesFor(samples, --z);
    if (tiles.size > MAX_TILES) return null;

    const loaded = await Promise.all([...tiles].map(async (key) => [key, await this.tile(key)] as const));
    if (loaded.some(([, t]) => !t)) return null;
    const byKey = new Map(loaded);
    return samples.map((p) => {
      const t = tilePixel(p, z);
      return byKey.get(`${z}/${t.x}/${t.y}`)![t.py * 256 + t.px]!;
    });
  }

  private async tile(key: string): Promise<Int16Array | null> {
    const hit = this.cache.get(key);
    if (hit) {
      this.cache.delete(key);
      this.cache.set(key, hit);
      return hit;
    }
    try {
      const res = await this.fetchFn!(`${TERRARIUM_URL}/${key}.png`, {
        headers: { 'User-Agent': MAPS_USER_AGENT },
        signal: AbortSignal.timeout(TILE_TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const png = decodePng(Buffer.from(await res.arrayBuffer()));
      if (!png || png.width !== 256 || png.height !== 256) return null;
      const heights = terrariumHeights(png);
      this.cache.set(key, heights);
      if (this.cache.size > CACHE_TILES) this.cache.delete(this.cache.keys().next().value!);
      return heights;
    } catch {
      return null;
    }
  }
}

function tilesFor(samples: LatLng[], z: number): Set<string> {
  const set = new Set<string>();
  for (const p of samples) {
    const t = tilePixel(p, z);
    set.add(`${z}/${t.x}/${t.y}`);
  }
  return set;
}
