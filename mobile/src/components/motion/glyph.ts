import { SOLAR, type SolarName } from '@/components/icons/solar.generated';

/**
 * A Solar glyph taken apart so its pieces can move on their own: the SVG
 * string from `solar.generated.ts` becomes a flat list of shapes (group
 * attributes folded into each shape), each with its length and bounds in the
 * 24 x 24 viewBox. Parsed once per glyph and cached.
 */

export type ShapeTag = 'path' | 'circle' | 'ellipse' | 'rect';
export type Attrs = Readonly<Record<string, string>>;
/** minX, minY, maxX, maxY in viewBox units. */
export type Box = readonly [number, number, number, number];

export interface Shape {
  tag: ShapeTag;
  attrs: Attrs;
}

export interface ShapeGeo {
  /** Stroke length, for draw-on dashes. */
  length: number;
  box: Box;
  center: readonly [number, number];
  stroked: boolean;
}

export interface Glyph {
  name: SolarName;
  shapes: readonly Shape[];
  geo: readonly ShapeGeo[];
  /** Bounds of the whole glyph, stroke included. */
  box: Box;
}

const SHAPE_TAGS = new Set<string>(['path', 'circle', 'ellipse', 'rect']);
const TAG = /<(\/?)(g|path|circle|ellipse|rect)\b([^>]*?)(\/?)>/g;
const ATTR = /([a-zA-Z:-]+)="([^"]*)"/g;

function attrsOf(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of src.matchAll(ATTR)) out[m[1]!] = m[2]!;
  return out;
}

function merge(parent: Attrs, own: Attrs): Record<string, string> {
  const out: Record<string, string> = { ...parent, ...own };
  if (parent.opacity !== undefined && own.opacity !== undefined) out.opacity = String(Number(parent.opacity) * Number(own.opacity));
  return out;
}

/** The drawable shapes of a Solar SVG string, in paint order. */
export function parseGlyph(xml: string): Shape[] {
  const shapes: Shape[] = [];
  const stack: Attrs[] = [{}];
  for (const m of xml.matchAll(TAG)) {
    const close = m[1] === '/';
    const tag = m[2]!;
    const rest = m[3] ?? '';
    const selfClosing = m[4] === '/';
    const top = stack[stack.length - 1]!;
    if (tag === 'g') {
      if (close) {
        if (stack.length > 1) stack.pop();
      } else if (!selfClosing) stack.push(merge(top, attrsOf(rest)));
      continue;
    }
    if (close || !SHAPE_TAGS.has(tag)) continue;
    shapes.push({ tag: tag as ShapeTag, attrs: merge(top, attrsOf(rest)) });
  }
  return shapes;
}

// ---------------------------------------------------------------------------
// Path geometry: flatten to polylines, then measure.

const ARG_COUNT: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
const NUMBER = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/;

interface Command {
  cmd: string;
  args: number[];
}

function parsePath(d: string): Command[] {
  const out: Command[] = [];
  const n = d.length;
  let i = 0;
  let cmd = '';
  const skip = () => {
    while (i < n && (d[i] === ' ' || d[i] === ',' || d[i] === '\n' || d[i] === '\t' || d[i] === '\r')) i++;
  };
  const num = (): number | null => {
    skip();
    const m = NUMBER.exec(d.slice(i));
    if (!m) return null;
    i += m[0].length;
    return Number(m[0]);
  };
  // Arc flags may be written without separators ("a1 1 0 011 1").
  const flag = (): number | null => {
    skip();
    const c = d[i];
    if (c !== '0' && c !== '1') return null;
    i++;
    return c === '1' ? 1 : 0;
  };
  for (;;) {
    skip();
    if (i >= n) break;
    const c = d[i]!;
    if (/[a-zA-Z]/.test(c)) {
      cmd = c;
      i++;
      if (c === 'z' || c === 'Z') {
        out.push({ cmd: c, args: [] });
        continue;
      }
    } else if (!cmd || cmd === 'z' || cmd === 'Z') break;
    const lower = cmd.toLowerCase();
    const count = ARG_COUNT[lower];
    if (count === undefined) break;
    const args: number[] = [];
    for (let k = 0; k < count; k++) {
      const v = lower === 'a' && (k === 3 || k === 4) ? flag() : num();
      if (v === null) return out;
      args.push(v);
    }
    out.push({ cmd, args });
    // Extra coordinate pairs after a moveto are linetos.
    if (cmd === 'M') cmd = 'L';
    else if (cmd === 'm') cmd = 'l';
  }
  return out;
}

type Poly = number[];

function arcPoints(x1: number, y1: number, rxIn: number, ryIn: number, angle: number, large: number, sweep: number, x2: number, y2: number, push: (x: number, y: number) => void) {
  let rx = Math.abs(rxIn);
  let ry = Math.abs(ryIn);
  if (rx === 0 || ry === 0 || (x1 === x2 && y1 === y2)) {
    push(x2, y2);
    return;
  }
  const phi = (angle * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy;
  const yp = -sin * dx + cos * dy;
  const lambda = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  let coef = den === 0 ? 0 : Math.sqrt(Math.max(0, num / den));
  if (large === sweep) coef = -coef;
  const cxp = (coef * rx * yp) / ry;
  const cyp = (-coef * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const angleOf = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = angleOf(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = angleOf((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= Math.PI * 2;
  else if (sweep && dt < 0) dt += Math.PI * 2;
  const steps = Math.max(4, Math.ceil(Math.abs(dt) / (Math.PI / 12)));
  for (let k = 1; k <= steps; k++) {
    const t = t1 + (dt * k) / steps;
    push(cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos);
  }
}

/** A path's subpaths as polylines (curves sampled finely enough to measure). */
export function flattenPath(d: string): Poly[] {
  const polys: Poly[] = [];
  let cur: Poly = [];
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let cx = 0;
  let cy = 0;
  let prev = '';
  const push = (px: number, py: number) => {
    cur.push(px, py);
  };
  const cubic = (x1: number, y1: number, x2: number, y2: number, ex: number, ey: number) => {
    const steps = 12;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      push(u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * ex, u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * ey);
    }
  };
  const quad = (qx: number, qy: number, ex: number, ey: number) => {
    const steps = 10;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      push(u * u * x + 2 * u * t * qx + t * t * ex, u * u * y + 2 * u * t * qy + t * t * ey);
    }
  };
  for (const { cmd, args } of parsePath(d)) {
    const a = (k: number) => args[k] ?? 0;
    const rel = cmd !== cmd.toUpperCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    const C = cmd.toUpperCase();
    switch (C) {
      case 'M':
        if (cur.length > 2) polys.push(cur);
        x = ox + a(0);
        y = oy + a(1);
        sx = x;
        sy = y;
        cur = [x, y];
        break;
      case 'L':
        x = ox + a(0);
        y = oy + a(1);
        push(x, y);
        break;
      case 'H':
        x = ox + a(0);
        push(x, y);
        break;
      case 'V':
        y = oy + a(0);
        push(x, y);
        break;
      case 'C': {
        const x2 = ox + a(2);
        const y2 = oy + a(3);
        const ex = ox + a(4);
        const ey = oy + a(5);
        cubic(ox + a(0), oy + a(1), x2, y2, ex, ey);
        cx = x2;
        cy = y2;
        x = ex;
        y = ey;
        break;
      }
      case 'S': {
        const x1 = prev === 'C' || prev === 'S' ? 2 * x - cx : x;
        const y1 = prev === 'C' || prev === 'S' ? 2 * y - cy : y;
        const x2 = ox + a(0);
        const y2 = oy + a(1);
        const ex = ox + a(2);
        const ey = oy + a(3);
        cubic(x1, y1, x2, y2, ex, ey);
        cx = x2;
        cy = y2;
        x = ex;
        y = ey;
        break;
      }
      case 'Q': {
        const qx = ox + a(0);
        const qy = oy + a(1);
        const ex = ox + a(2);
        const ey = oy + a(3);
        quad(qx, qy, ex, ey);
        cx = qx;
        cy = qy;
        x = ex;
        y = ey;
        break;
      }
      case 'T': {
        const qx = prev === 'Q' || prev === 'T' ? 2 * x - cx : x;
        const qy = prev === 'Q' || prev === 'T' ? 2 * y - cy : y;
        const ex = ox + a(0);
        const ey = oy + a(1);
        quad(qx, qy, ex, ey);
        cx = qx;
        cy = qy;
        x = ex;
        y = ey;
        break;
      }
      case 'A': {
        const ex = ox + a(5);
        const ey = oy + a(6);
        arcPoints(x, y, a(0), a(1), a(2), a(3), a(4), ex, ey, push);
        x = ex;
        y = ey;
        break;
      }
      case 'Z':
        x = sx;
        y = sy;
        push(x, y);
        break;
    }
    prev = C;
  }
  if (cur.length > 2) polys.push(cur);
  return polys;
}

const num = (v: string | undefined, fallback = 0) => {
  const n = v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export function isStroked(a: Attrs): boolean {
  return a.stroke !== undefined && a.stroke !== 'none';
}

export function isFilled(a: Attrs): boolean {
  return a.fill !== 'none';
}

function measure(shape: Shape): ShapeGeo {
  const a = shape.attrs;
  const stroked = isStroked(a);
  const pad = stroked ? num(a['stroke-width'], 1) / 2 : 0;
  let length = 0;
  let box: [number, number, number, number];
  if (shape.tag === 'circle' || shape.tag === 'ellipse') {
    const cx = num(a.cx);
    const cy = num(a.cy);
    const rx = shape.tag === 'circle' ? num(a.r) : num(a.rx);
    const ry = shape.tag === 'circle' ? num(a.r) : num(a.ry);
    // Ramanujan's perimeter (exact for a circle).
    length = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
    box = [cx - rx, cy - ry, cx + rx, cy + ry];
  } else if (shape.tag === 'rect') {
    const x = num(a.x);
    const y = num(a.y);
    const w = num(a.width);
    const h = num(a.height);
    length = 2 * (w + h);
    box = [x, y, x + w, y + h];
  } else {
    box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const poly of flattenPath(a.d ?? '')) {
      for (let k = 0; k < poly.length; k += 2) {
        const px = poly[k]!;
        const py = poly[k + 1]!;
        if (px < box[0]) box[0] = px;
        if (py < box[1]) box[1] = py;
        if (px > box[2]) box[2] = px;
        if (py > box[3]) box[3] = py;
        if (k >= 2) length += Math.hypot(px - poly[k - 2]!, py - poly[k - 1]!);
      }
    }
    if (!Number.isFinite(box[0])) box = [12, 12, 12, 12];
  }
  const padded: Box = [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad];
  return { length, box: padded, center: [(padded[0] + padded[2]) / 2, (padded[1] + padded[3]) / 2], stroked };
}

const GLYPHS: Record<string, { line: string; fill: string }> = SOLAR;
const cache = new Map<string, Glyph | null>();

/** A Solar glyph ready to animate, or null for a name this build doesn't draw. */
export function getGlyph(name: string, variant: 'line' | 'fill' = 'line'): Glyph | null {
  const key = `${name}:${variant}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const source = GLYPHS[name];
  let glyph: Glyph | null = null;
  if (source) {
    const shapes = parseGlyph(source[variant]);
    const geo = shapes.map(measure);
    const box: Box = geo.length
      ? [Math.min(...geo.map((g) => g.box[0])), Math.min(...geo.map((g) => g.box[1])), Math.max(...geo.map((g) => g.box[2])), Math.max(...geo.map((g) => g.box[3]))]
      : [0, 0, 24, 24];
    glyph = shapes.length ? { name: name as SolarName, shapes, geo, box } : null;
  }
  cache.set(key, glyph);
  return glyph;
}
