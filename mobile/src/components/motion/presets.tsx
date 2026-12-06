import { useId, useMemo, type ComponentType } from 'react';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { ClipPath, Defs, G } from 'react-native-svg';

import type { SolarName } from '@/components/icons/solar.generated';

import { getGlyph, isFilled, type Glyph, type Shape, type ShapeGeo } from './glyph';
import { useLoop, useLoopClock, useOneShot, type PlayKey } from './hooks';
import { about, ANIMATED_SHAPE, ClipShapes, fill, geomOf, GlyphSvg, GRID, Layer, paintOf, STATIC_SHAPE, VIEWBOX } from './shapes';

export type AnimatedIconPreset = 'success' | 'trophy' | 'token' | 'water' | 'thinking' | 'gps' | 'sync' | 'stopwatch' | 'cheer' | 'upload' | 'shutter';

/** What a preset body gets from `AnimatedIcon`. */
export interface BodyProps {
  glyph: Glyph;
  size: number;
  color: string;
  active: boolean;
  playKey: PlayKey | undefined;
  playOnMount: boolean;
  level: number;
}

const AnimatedPath = ANIMATED_SHAPE.path;
const AnimatedCircle = ANIMATED_SHAPE.circle;

/** Fill strength for a tone drawn inside a glyph (water, shine): Solar's own two-tone secondary is 0.5. */
const INNER_ALPHA = 0.42;

/** Every timing, in milliseconds. The README in AnimatedIcon.tsx and the gallery read these. */
export const TIMING = {
  success: { draw: 420, popAt: 360, popUp: 110, popDown: 170 },
  trophy: { up: 180, settle: 420, shineAt: 240, sweep: 640 },
  token: { up: 160, down: 260, sweep: 700 },
  water: { rise: 1300, wave: 1600 },
  thinking: { period: 1600 },
  gps: { period: 1800 },
  sync: { period: 1100 },
  stopwatch: { hold: 880, move: 120 },
  cheer: { squash: 90, pop: 150, settle: 380 },
  upload: { period: 1400 },
  shutter: { close: 100, open: 260 },
} as const;

const frac = (v: number) => {
  'worklet';
  return v - Math.floor(v);
};

/** A clip-path id that is unique per icon and valid in SVG on every platform. */
function useClipId() {
  const id = useId();
  return `fcm${id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

/** The glyph's filled silhouette (its two-tone variant), for clipping water and shine inside it. */
function useSilhouette(glyph: Glyph): readonly Shape[] {
  return useMemo(() => {
    const shapes = (getGlyph(glyph.name, 'fill') ?? glyph).shapes.filter((s) => isFilled(s.attrs));
    return shapes.length ? shapes : glyph.shapes;
  }, [glyph]);
}

// ---------------------------------------------------------------------------
// Parts: which shapes of a known glyph move, and the point they move about.

interface Split {
  move: readonly number[];
  pivot: readonly [number, number];
}

type PartPreset = 'stopwatch' | 'upload' | 'cheer' | 'shutter';

const PARTS: Record<PartPreset, Partial<Record<SolarName, Split>>> = {
  // The hand(s) turn about the dial's centre.
  stopwatch: { timer: { move: [1], pivot: [12, 13] }, clock: { move: [1], pivot: [12, 12] }, watch: { move: [3], pivot: [12, 12] } },
  // The arrow lifts out of the tray.
  upload: { upload: { move: [1], pivot: [12, 8.5] } },
  // Streamers and dots burst from the popper's mouth.
  cheer: { confetti: { move: [2, 3, 4, 5, 6, 7, 8, 9], pivot: [11.5, 11.5] } },
  // The lens closes like a shutter.
  shutter: { camera: { move: [0], pivot: [12, 13] } },
};

interface Parts {
  still: readonly Shape[];
  move: readonly Shape[];
  pivot: readonly [number, number];
  /** False when this glyph has no known parts: the whole glyph moves. */
  known: boolean;
}

function useParts(kind: PartPreset, glyph: Glyph): Parts {
  return useMemo(() => {
    const spec = PARTS[kind][glyph.name];
    if (!spec || spec.move.some((i) => i >= glyph.shapes.length)) return { still: [], move: glyph.shapes, pivot: [12, 12], known: false };
    return {
      still: glyph.shapes.filter((_, i) => !spec.move.includes(i)),
      move: glyph.shapes.filter((_, i) => spec.move.includes(i)),
      pivot: spec.pivot,
      known: true,
    };
  }, [kind, glyph]);
}

// ---------------------------------------------------------------------------
// success: the tick draws itself on, then settles with a small lift.

function spansOf(glyph: Glyph): (readonly [number, number] | null)[] {
  const total = glyph.geo.reduce((sum, g) => sum + (g.stroked ? g.length : 0), 0);
  let at = 0;
  return glyph.geo.map((g) => {
    if (!g.stroked || total <= 0) return null;
    const span = [at / total, (at + g.length) / total] as const;
    at += g.length;
    return span;
  });
}

function DrawShape({ shape, geo, span, p, color }: { shape: Shape; geo: ShapeGeo; span: readonly [number, number] | null; p: SharedValue<number>; color: string }) {
  const Comp = ANIMATED_SHAPE[shape.tag];
  const paint = paintOf(shape.attrs, color);
  const base = typeof paint.opacity === 'number' ? paint.opacity : 1;
  const stroked = span !== null;
  // One unit longer than the stroke, so a round cap never shows as a dot before the stroke starts.
  const dash = geo.length + 1;
  const from = span ? span[0] : 0.5;
  const width = span ? Math.max(0.0001, span[1] - span[0]) : 0.5;
  const animatedProps = useAnimatedProps(() => {
    const k = Math.min(1, Math.max(0, (p.get() - from) / width));
    // Filled parts (rare in line glyphs) fade in over the second half.
    return stroked ? { strokeDashoffset: dash * (1 - k), opacity: k > 0 ? base : 0 } : { opacity: base * k };
  });
  return <Comp {...geomOf(shape)} {...paint} strokeDasharray={stroked ? [dash, dash] : undefined} animatedProps={animatedProps} />;
}

function SuccessBody({ glyph, size, color, playKey, playOnMount }: BodyProps) {
  const T = TIMING.success;
  const p = useSharedValue(playOnMount ? 0 : 1);
  const s = useSharedValue(1);
  useOneShot(
    playKey,
    playOnMount,
    () => {
      cancelAnimation(p);
      cancelAnimation(s);
      p.set(0);
      s.set(1);
      p.set(withTiming(1, { duration: T.draw, easing: Easing.bezier(0.65, 0, 0.35, 1) }));
      s.set(
        withDelay(
          T.popAt,
          withSequence(withTiming(1.06, { duration: T.popUp, easing: Easing.out(Easing.quad) }), withTiming(1, { duration: T.popDown, easing: Easing.inOut(Easing.quad) })),
        ),
      );
    },
    () => {
      cancelAnimation(p);
      cancelAnimation(s);
      p.set(1);
      s.set(1);
    },
  );
  const spans = useMemo(() => spansOf(glyph), [glyph]);
  const pop = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return (
    <Animated.View style={[fill(size), pop]}>
      <Svg width={size} height={size} viewBox={VIEWBOX}>
        {glyph.shapes.map((shape, i) => (
          <DrawShape key={i} shape={shape} geo={glyph.geo[i]!} span={spans[i] ?? null} p={p} color={color} />
        ))}
      </Svg>
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------
// trophy and token: a band of the icon's own colour sweeps across its silhouette.

/** A slanted band, off the left edge at 0 and off the right edge at 1. */
function bandPath(k: number) {
  'worklet';
  const x = -13 + 42 * k;
  return `M${x + 7} -1L${x + 12} -1L${x + 5} 25L${x} 25Z`;
}

function Shine({ glyph, size, color, k }: { glyph: Glyph; size: number; color: string; k: SharedValue<number> }) {
  const clipId = useClipId();
  const silhouette = useSilhouette(glyph);
  const band = useAnimatedProps(() => ({ d: bandPath(k.get()) }));
  return (
    <GlyphSvg
      glyph={glyph}
      size={size}
      color={color}
      before={
        <>
          <Defs>
            <ClipPath id={clipId}>
              <ClipShapes shapes={silhouette} />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${clipId})`}>
            <AnimatedPath d={bandPath(1)} fill={color} opacity={INNER_ALPHA} animatedProps={band} />
          </G>
        </>
      }
    />
  );
}

function ShineBody({ glyph, size, color, playKey, playOnMount, bounce }: BodyProps & { bounce: boolean }) {
  const k = useSharedValue(playOnMount ? 0 : 1);
  const y = useSharedValue(0);
  const s = useSharedValue(1);
  useOneShot(
    playKey,
    playOnMount,
    () => {
      cancelAnimation(k);
      cancelAnimation(y);
      cancelAnimation(s);
      k.set(0);
      y.set(0);
      s.set(1);
      if (bounce) {
        const T = TIMING.trophy;
        y.set(withSequence(withTiming(-0.14, { duration: T.up, easing: Easing.out(Easing.quad) }), withSpring(0, { duration: T.settle, dampingRatio: 0.42 })));
        s.set(withSequence(withTiming(1.08, { duration: T.up, easing: Easing.out(Easing.quad) }), withSpring(1, { duration: T.settle, dampingRatio: 0.5 })));
        k.set(withDelay(T.shineAt, withTiming(1, { duration: T.sweep, easing: Easing.inOut(Easing.cubic) })));
      } else {
        const T = TIMING.token;
        s.set(withSequence(withTiming(1.06, { duration: T.up, easing: Easing.out(Easing.quad) }), withTiming(1, { duration: T.down, easing: Easing.inOut(Easing.quad) })));
        k.set(withTiming(1, { duration: T.sweep, easing: Easing.inOut(Easing.cubic) }));
      }
    },
    () => {
      cancelAnimation(k);
      cancelAnimation(y);
      cancelAnimation(s);
      k.set(1);
      y.set(0);
      s.set(1);
    },
  );
  const motion = useAnimatedStyle(() => ({ transform: [{ translateY: y.get() * size }, { scale: s.get() }] }));
  return (
    <Animated.View style={[fill(size), motion]}>
      <Shine glyph={glyph} size={size} color={color} k={k} />
    </Animated.View>
  );
}

const TrophyBody = (p: BodyProps) => <ShineBody {...p} bounce />;
const TokenBody = (p: BodyProps) => <ShineBody {...p} bounce={false} />;

// ---------------------------------------------------------------------------
// water: the drop fills to `level` with a wave that calms as it settles.

function wavePath(level: number, amp: number, phase: number, top: number, bottom: number) {
  'worklet';
  const y0 = bottom - (bottom - top) * Math.min(1, Math.max(0, level));
  let d = '';
  for (let x = -1; x <= 25; x += 2) {
    const y = y0 + amp * Math.sin((x / 24) * Math.PI * 2.4 + phase);
    d += `${x === -1 ? 'M' : 'L'}${x} ${Math.round(y * 100) / 100}`;
  }
  return `${d}L25 26L-1 26Z`;
}

function Water({ glyph, size, color, d, animatedProps }: { glyph: Glyph; size: number; color: string; d: string; animatedProps?: unknown }) {
  const clipId = useClipId();
  const silhouette = useSilhouette(glyph);
  const Fill = animatedProps ? AnimatedPath : STATIC_SHAPE.path;
  return (
    <GlyphSvg
      glyph={glyph}
      size={size}
      color={color}
      before={
        <>
          <Defs>
            <ClipPath id={clipId}>
              <ClipShapes shapes={silhouette} />
            </ClipPath>
          </Defs>
          <G clipPath={`url(#${clipId})`}>
            <Fill d={d} fill={color} opacity={INNER_ALPHA} animatedProps={animatedProps} />
          </G>
        </>
      }
    />
  );
}

function WaterBody({ glyph, size, color, playKey, playOnMount, level }: BodyProps) {
  const T = TIMING.water;
  const top = glyph.box[1];
  const bottom = glyph.box[3];
  const lv = useSharedValue(playOnMount ? 0 : level);
  const w = useSharedValue(1);
  const rise = (from: number, to: number) => {
    cancelAnimation(lv);
    cancelAnimation(w);
    lv.set(from);
    w.set(0);
    lv.set(withTiming(to, { duration: T.rise, easing: Easing.out(Easing.cubic) }));
    w.set(withTiming(1, { duration: T.wave, easing: Easing.linear }));
  };
  // Replay: fill from empty. A new level: rise or fall from where the water is now.
  useOneShot(
    playKey,
    playOnMount,
    () => rise(0, level),
    () => {
      cancelAnimation(lv);
      cancelAnimation(w);
      lv.set(level);
      w.set(1);
    },
  );
  useOneShot(
    level,
    false,
    () => rise(lv.get(), level),
    () => undefined,
  );
  const water = useAnimatedProps(() => {
    const k = w.get();
    return { d: wavePath(lv.get(), 1.1 * Math.pow(1 - k, 1.5), k * Math.PI * 6, top, bottom) };
  });
  return <Water glyph={glyph} size={size} color={color} d={wavePath(level, 0, 0, top, bottom)} animatedProps={water} />;
}

function WaterStill({ glyph, size, color, level }: BodyProps) {
  return <Water glyph={glyph} size={size} color={color} d={wavePath(level, 0, 0, glyph.box[1], glyph.box[3])} />;
}

// ---------------------------------------------------------------------------
// thinking: each sparkle twinkles in turn (scale + soft fade), the largest barely.

function TwinklePart({ shape, geo, offset, large, size, color, t, on }: { shape: Shape; geo: ShapeGeo; offset: number; large: boolean; size: number; color: string; t: SharedValue<number>; on: SharedValue<number> }) {
  const amp = large ? 0.1 : 0.42;
  const fade = large ? 0 : 0.45;
  const turn = large ? 0 : 14;
  const [cx, cy] = geo.center;
  const style = useAnimatedStyle(() => {
    const k = (0.5 - 0.5 * Math.cos(frac(t.get() + offset) * Math.PI * 2)) * on.get();
    return { opacity: 1 - fade * k, transform: about(cx, cy, size, 1 - amp * k, turn * k) };
  });
  const shapes = useMemo(() => [shape], [shape]);
  return <Layer shapes={shapes} size={size} color={color} style={style} />;
}

function ThinkingBody({ glyph, size, color, active }: BodyProps) {
  const { t, on } = useLoopClock(active, TIMING.thinking.period);
  const largest = useMemo(() => {
    let best = 0;
    let area = -1;
    glyph.geo.forEach((g, i) => {
      const a = (g.box[2] - g.box[0]) * (g.box[3] - g.box[1]);
      if (a > area) {
        area = a;
        best = i;
      }
    });
    return best;
  }, [glyph]);
  const count = glyph.shapes.length;
  return (
    <>
      {glyph.shapes.map((s, i) => (
        <TwinklePart key={i} shape={s} geo={glyph.geo[i]!} offset={-i / count} large={i === largest && count > 1} size={size} color={color} t={t} on={on} />
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// gps: a thin ring ripples out from the location while searching.

const RING: Partial<Record<SolarName, readonly [number, number, number, number]>> = {
  // From the pin's dot to its outline.
  pin: [12, 10, 3, 8.5],
};

function ringOf(glyph: Glyph): readonly [number, number, number, number] {
  const known = RING[glyph.name];
  if (known) return known;
  const [x0, y0, x1, y1] = glyph.box;
  const r = Math.min(12, Math.max(x1 - x0, y1 - y0) / 2);
  return [(x0 + x1) / 2, (y0 + y1) / 2, r * 0.3, r];
}

function GpsBody({ glyph, size, color, active }: BodyProps) {
  const { t, on } = useLoopClock(active, TIMING.gps.period);
  const [cx, cy, r0, r1] = useMemo(() => ringOf(glyph), [glyph]);
  const ring = useAnimatedProps(() => {
    const ph = frac(t.get());
    return { r: r0 + (r1 - r0) * (1 - Math.pow(1 - ph, 3)), strokeOpacity: 0.6 * (1 - ph) * on.get() };
  });
  return (
    <GlyphSvg
      glyph={glyph}
      size={size}
      color={color}
      before={<AnimatedCircle cx={cx} cy={cy} r={r0} fill="none" stroke={color} strokeWidth={1.5} strokeOpacity={0} animatedProps={ring} />}
    />
  );
}

// ---------------------------------------------------------------------------
// sync: the glyph turns; when syncing ends it finishes its turn and eases to rest.

/** Glyphs that look the same after half a turn may stop on any half turn. */
const SYMMETRY: Partial<Record<SolarName, number>> = { refresh: 180 };

function SyncBody({ glyph, size, color, active }: BodyProps) {
  const period = TIMING.sync.period;
  const step = SYMMETRY[glyph.name] ?? 360;
  const r = useSharedValue(0);
  useLoop(
    active,
    () => {
      cancelAnimation(r);
      const from = r.get() % 360;
      r.set(from);
      // Repeats restart from `from`, a whole turn back, so the loop has no seam.
      r.set(withRepeat(withTiming(from + 360, { duration: period, easing: Easing.linear }), -1, false));
    },
    () => {
      cancelAnimation(r);
      const now = r.get();
      const target = Math.ceil(now / step - 0.001) * step;
      const left = target - now;
      if (left <= 0.5) r.set(target % 360);
      else r.set(withTiming(target, { duration: Math.max(200, (left / 360) * period * 1.8), easing: Easing.out(Easing.cubic) }));
    },
    () => cancelAnimation(r),
  );
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.get()}deg` }] }));
  return <Layer shapes={glyph.shapes} size={size} color={color} style={spin} />;
}

// ---------------------------------------------------------------------------
// stopwatch: the hand ticks forward once a second (a twelfth of a turn).

function StopwatchBody({ glyph, size, color, active }: BodyProps) {
  const T = TIMING.stopwatch;
  const parts = useParts('stopwatch', glyph);
  const [px, py] = parts.pivot;
  const known = parts.known;
  const a = useSharedValue(0);
  useLoop(
    active,
    () => {
      cancelAnimation(a);
      a.set(0);
      const ticks = Array.from({ length: 12 }, (_, i) => withDelay(T.hold, withTiming((i + 1) * 30, { duration: T.move, easing: Easing.out(Easing.back(2)) })));
      a.set(withRepeat(withSequence(ticks[0]!, ...ticks.slice(1)), -1, false));
    },
    () => {
      cancelAnimation(a);
      const now = a.get() % 360;
      // The hand returns to 12; a glyph without a hand just stops beating.
      if (!known || now === 0) a.set(0);
      else a.set(withTiming(now > 180 ? 360 : 0, { duration: 320, easing: Easing.out(Easing.cubic) }));
    },
    () => cancelAnimation(a),
  );
  const hand = useAnimatedStyle(() => {
    if (known) return { transform: about(px, py, size, 1, a.get()) };
    // A glyph without a hand gives a small beat on each tick instead.
    const k = frac(a.get() / 30);
    return { transform: [{ scale: 1 + 0.06 * Math.sin(Math.PI * Math.min(1, k)) }] };
  });
  return (
    <>
      <Layer shapes={parts.still} size={size} color={color} />
      <Layer shapes={parts.move} size={size} color={color} style={hand} />
    </>
  );
}

// ---------------------------------------------------------------------------
// upload: the arrow floats up and back while uploading.

function UploadBody({ glyph, size, color, active }: BodyProps) {
  const parts = useParts('upload', glyph);
  const { t, on } = useLoopClock(active, TIMING.upload.period);
  const lift = parts.known ? 1.6 : 1.2;
  const float = useAnimatedStyle(() => {
    const k = (0.5 - 0.5 * Math.cos(frac(t.get()) * Math.PI * 2)) * on.get();
    return { transform: [{ translateY: (-lift * k * size) / GRID }] };
  });
  return (
    <>
      <Layer shapes={parts.still} size={size} color={color} />
      <Layer shapes={parts.move} size={size} color={color} style={float} />
    </>
  );
}

// ---------------------------------------------------------------------------
// cheer: a squash, a pop and a tilt; the confetti bursts out and settles.

function CheerBody({ glyph, size, color, playKey, playOnMount }: BodyProps) {
  const T = TIMING.cheer;
  const parts = useParts('cheer', glyph);
  const s = useSharedValue(1);
  const r = useSharedValue(0);
  const b = useSharedValue(1);
  useOneShot(
    playKey,
    playOnMount,
    () => {
      const settle = { duration: T.settle, dampingRatio: 0.5 };
      s.set(withSequence(withTiming(0.86, { duration: T.squash, easing: Easing.out(Easing.quad) }), withTiming(1.16, { duration: T.pop, easing: Easing.out(Easing.cubic) }), withSpring(1, settle)));
      r.set(withSequence(withTiming(-8, { duration: T.squash, easing: Easing.out(Easing.quad) }), withTiming(5, { duration: T.pop, easing: Easing.out(Easing.cubic) }), withSpring(0, settle)));
      b.set(withSequence(withTiming(0.55, { duration: T.squash, easing: Easing.in(Easing.quad) }), withTiming(1.14, { duration: T.pop, easing: Easing.out(Easing.cubic) }), withSpring(1, settle)));
    },
    () => {
      cancelAnimation(s);
      cancelAnimation(r);
      cancelAnimation(b);
      s.set(1);
      r.set(0);
      b.set(1);
    },
  );
  const [px, py] = parts.pivot;
  const known = parts.known;
  const body = useAnimatedStyle(() => ({ transform: about(12, 12, size, s.get(), r.get()) }));
  const bits = useAnimatedStyle(() => {
    if (!known) return { transform: about(12, 12, size, s.get(), r.get()) };
    const v = b.get();
    return { opacity: Math.min(1, Math.max(0, (v - 0.55) / 0.45)), transform: about(px, py, size, v, r.get()) };
  });
  return (
    <>
      <Layer shapes={parts.still} size={size} color={color} style={body} />
      <Layer shapes={parts.move} size={size} color={color} style={bits} />
    </>
  );
}

// ---------------------------------------------------------------------------
// shutter: the lens closes and opens while the body presses in.

function ShutterBody({ glyph, size, color, playKey, playOnMount }: BodyProps) {
  const T = TIMING.shutter;
  const parts = useParts('shutter', glyph);
  const lens = useSharedValue(1);
  const press = useSharedValue(1);
  useOneShot(
    playKey,
    playOnMount,
    () => {
      lens.set(withSequence(withTiming(0.2, { duration: T.close, easing: Easing.in(Easing.quad) }), withTiming(1, { duration: T.open, easing: Easing.out(Easing.back(1.5)) })));
      press.set(withSequence(withTiming(0.94, { duration: T.close, easing: Easing.out(Easing.quad) }), withTiming(1, { duration: T.open, easing: Easing.out(Easing.cubic) })));
    },
    () => {
      cancelAnimation(lens);
      cancelAnimation(press);
      lens.set(1);
      press.set(1);
    },
  );
  const [px, py] = parts.pivot;
  const known = parts.known;
  const bodyStyle = useAnimatedStyle(() => ({ transform: about(12, 12, size, press.get(), 0) }));
  const lensStyle = useAnimatedStyle(() => ({
    transform: known ? about(px, py, size, lens.get() * press.get(), 0) : about(12, 12, size, press.get(), 0),
  }));
  return (
    <>
      <Layer shapes={parts.still} size={size} color={color} style={bodyStyle} />
      <Layer shapes={parts.move} size={size} color={color} style={lensStyle} />
    </>
  );
}

// ---------------------------------------------------------------------------

function StillGlyph({ glyph, size, color }: BodyProps) {
  return <GlyphSvg glyph={glyph} size={size} color={color} />;
}

export interface PresetSpec {
  /** The Solar glyph used when `name` is not given. */
  icon: SolarName;
  /** `once`: plays on mount (if `playOnMount`) and on each new `playKey`. `loop`: moves only while `active`. */
  kind: 'once' | 'loop';
  playOnMount: boolean;
  /** Whether `filled` (the two-tone glyph) applies. Presets that move parts of a glyph use its outline. */
  filled: boolean;
  /** Plain-words timing, for the gallery. */
  timing: string;
  Body: ComponentType<BodyProps>;
  /** The final frame, shown with Reduce Motion. Defaults to the still glyph. */
  Still: ComponentType<BodyProps>;
}

export const PRESETS: Record<AnimatedIconPreset, PresetSpec> = {
  success: { icon: 'check', kind: 'once', playOnMount: true, filled: true, timing: '420 ms draw-on, small lift at 360 ms; done by 640 ms', Body: SuccessBody, Still: StillGlyph },
  trophy: { icon: 'trophy', kind: 'once', playOnMount: true, filled: true, timing: '180 ms lift, spring settle; shine 240–880 ms; ~0.9 s in all', Body: TrophyBody, Still: StillGlyph },
  token: { icon: 'zap', kind: 'once', playOnMount: true, filled: true, timing: '700 ms shine with a 420 ms swell', Body: TokenBody, Still: StillGlyph },
  water: { icon: 'droplet', kind: 'once', playOnMount: true, filled: false, timing: '1.3 s rise to the level, wave calms by 1.6 s', Body: WaterBody, Still: WaterStill },
  thinking: { icon: 'sparkle', kind: 'loop', playOnMount: false, filled: true, timing: '1.6 s twinkle cycle, sparkles staggered', Body: ThinkingBody, Still: StillGlyph },
  gps: { icon: 'navigation', kind: 'loop', playOnMount: false, filled: true, timing: '1.8 s ripple', Body: GpsBody, Still: StillGlyph },
  sync: { icon: 'refresh', kind: 'loop', playOnMount: false, filled: true, timing: '1.1 s per turn; finishes the turn on stop', Body: SyncBody, Still: StillGlyph },
  stopwatch: { icon: 'timer', kind: 'loop', playOnMount: false, filled: false, timing: '1 tick a second (120 ms step)', Body: StopwatchBody, Still: StillGlyph },
  cheer: { icon: 'confetti', kind: 'once', playOnMount: false, filled: false, timing: '90 ms squash, 150 ms pop, spring settle; ~0.8 s in all', Body: CheerBody, Still: StillGlyph },
  upload: { icon: 'upload', kind: 'loop', playOnMount: false, filled: false, timing: '1.4 s float cycle', Body: UploadBody, Still: StillGlyph },
  shutter: { icon: 'camera', kind: 'once', playOnMount: false, filled: false, timing: '100 ms close, 260 ms open', Body: ShutterBody, Still: StillGlyph },
};
