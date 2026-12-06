import { decodePolyline } from '@fitcraft/geo';

export interface Pt {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A route fitted into a box: a smooth SVG path plus where it starts and ends. */
export interface FittedRoute {
  d: string;
  start: Pt;
  end: Pt;
  /** Size of the drawn route inside the box (for placing things beside it). */
  bounds: Box;
}

/** The route as flat points, ready to fit: longitude scaled by the cosine of the latitude so shapes keep their proportions. */
export function routePoints(polyline: string | null | undefined): Pt[] {
  if (!polyline) return [];
  let pts: { lat: number; lng: number }[];
  try {
    pts = decodePolyline(polyline);
  } catch {
    return [];
  }
  pts = pts.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (pts.length < 2) return [];
  const meanLat = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
  const kx = Math.cos((meanLat * Math.PI) / 180);
  return pts.map((p) => ({ x: p.lng * kx, y: -p.lat }));
}

/** True when the route spans more than a few metres (a GPS blip is not a route). */
export function hasShape(pts: readonly Pt[]): boolean {
  if (pts.length < 2) return false;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
  // About 30 m in degrees.
  return span > 0.00027;
}

function perpDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
}

/** Ramer–Douglas–Peucker, iterative (long routes would overflow a recursive one). */
export function simplify(pts: readonly Pt[], tolerance: number): Pt[] {
  if (pts.length <= 2) return [...pts];
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    let max = 0;
    let index = -1;
    for (let i = first + 1; i < last; i++) {
      const d = perpDistance(pts[i]!, pts[first]!, pts[last]!);
      if (d > max) {
        max = d;
        index = i;
      }
    }
    if (index > 0 && max > tolerance) {
      keep[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }
  return pts.filter((_, i) => keep[i] === 1);
}

const f = (n: number) => (Math.round(n * 10) / 10).toString();

/**
 * Fit the route into `box` (aspect kept, centred, `pad` on every side) and
 * smooth it: simplified to about a pixel, then a Catmull-Rom spline drawn as
 * cubic Béziers, so the line is soft without leaving the real path.
 */
export function fitRoute(pts: readonly Pt[], box: Box, pad: number): FittedRoute | null {
  if (pts.length < 2 || box.width <= pad * 2 || box.height <= pad * 2) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(Math.max(...xs) - minX, 1e-9);
  const spanY = Math.max(Math.max(...ys) - minY, 1e-9);
  const scale = Math.min((box.width - pad * 2) / spanX, (box.height - pad * 2) / spanY);
  const w = spanX * scale;
  const h = spanY * scale;
  const ox = box.x + (box.width - w) / 2;
  const oy = box.y + (box.height - h) / 2;
  const projected = pts.map((p) => ({ x: ox + (p.x - minX) * scale, y: oy + (p.y - minY) * scale }));
  const line = simplify(projected, 0.9);
  const n = line.length;
  let d = `M${f(line[0]!.x)} ${f(line[0]!.y)}`;
  if (n === 2) {
    d += ` L${f(line[1]!.x)} ${f(line[1]!.y)}`;
  } else {
    for (let i = 0; i < n - 1; i++) {
      const p0 = line[Math.max(0, i - 1)]!;
      const p1 = line[i]!;
      const p2 = line[i + 1]!;
      const p3 = line[Math.min(n - 1, i + 2)]!;
      const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
      const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
      d += ` C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(p2.x)} ${f(p2.y)}`;
    }
  }
  return { d, start: line[0]!, end: line[n - 1]!, bounds: { x: ox, y: oy, width: w, height: h } };
}
