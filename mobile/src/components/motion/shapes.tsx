import type { ComponentProps, ComponentType, ReactNode } from 'react';
import type { ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';

import type { Attrs, Glyph, Shape, ShapeTag } from './glyph';

/** Solar draws on a 24 x 24 grid. */
export const VIEWBOX = '0 0 24 24';
export const GRID = 24;

type AnyProps = Record<string, unknown>;
type AnimatedViewStyle = ComponentProps<typeof Animated.View>['style'];
const as = (c: unknown) => c as ComponentType<AnyProps>;

/** Plain react-native-svg shapes, by tag. */
export const STATIC_SHAPE: Record<ShapeTag, ComponentType<AnyProps>> = {
  path: as(Path),
  circle: as(Circle),
  ellipse: as(Ellipse),
  rect: as(Rect),
};

/** The same shapes, animatable with Reanimated `animatedProps` (UI thread). */
export const ANIMATED_SHAPE: Record<ShapeTag, ComponentType<AnyProps>> = {
  path: as(Animated.createAnimatedComponent(Path)),
  circle: as(Animated.createAnimatedComponent(Circle)),
  ellipse: as(Animated.createAnimatedComponent(Ellipse)),
  rect: as(Animated.createAnimatedComponent(Rect)),
};

const n = (v: string | undefined) => (v === undefined ? undefined : Number(v));

/** Fill, stroke and opacity of a shape, with `currentColor` resolved to the caller's colour. */
export function paintOf(a: Attrs, color: string): AnyProps {
  const paint = (v: string | undefined) => (v === 'currentColor' ? color : v);
  const stroke = paint(a.stroke);
  return {
    // SVG paints an unset fill black; a glyph without one means "the icon colour".
    fill: a.fill === undefined ? color : paint(a.fill),
    stroke: stroke === 'none' ? undefined : stroke,
    strokeWidth: stroke && stroke !== 'none' ? (n(a['stroke-width']) ?? 1) : undefined,
    strokeLinecap: a['stroke-linecap'],
    strokeLinejoin: a['stroke-linejoin'],
    fillRule: a['fill-rule'],
    clipRule: a['clip-rule'] ?? a['fill-rule'],
    opacity: n(a.opacity),
  };
}

/** The geometry props of a shape (d, cx/cy/r, …). */
export function geomOf(s: Shape): AnyProps {
  const a = s.attrs;
  switch (s.tag) {
    case 'path':
      return { d: a.d };
    case 'circle':
      return { cx: n(a.cx), cy: n(a.cy), r: n(a.r) };
    case 'ellipse':
      return { cx: n(a.cx), cy: n(a.cy), rx: n(a.rx), ry: n(a.ry) };
    case 'rect':
      return { x: n(a.x), y: n(a.y), width: n(a.width), height: n(a.height), rx: n(a.rx), ry: n(a.ry) };
  }
}

/** One glyph shape as a static SVG element. */
export function ShapeEl({ shape, color, extra }: { shape: Shape; color: string; extra?: AnyProps }) {
  const Comp = STATIC_SHAPE[shape.tag];
  return <Comp {...geomOf(shape)} {...paintOf(shape.attrs, color)} {...extra} />;
}

/** The shapes as children of a ClipPath: geometry only, so the clip is the glyph's filled silhouette. */
export function ClipShapes({ shapes }: { shapes: readonly Shape[] }) {
  return (
    <>
      {shapes.map((s, i) => {
        const Comp = STATIC_SHAPE[s.tag];
        const rule = s.attrs['clip-rule'] ?? s.attrs['fill-rule'];
        return <Comp key={i} {...geomOf(s)} clipRule={rule} fillRule={rule} />;
      })}
    </>
  );
}

/** A whole glyph, still. Used for Reduce Motion and as the base of shine and fill presets. */
export function GlyphSvg({ glyph, size, color, children, before }: { glyph: Glyph; size: number; color: string; children?: ReactNode; before?: ReactNode }) {
  return (
    <Svg width={size} height={size} viewBox={VIEWBOX}>
      {before}
      {glyph.shapes.map((s, i) => (
        <ShapeEl key={i} shape={s} color={color} />
      ))}
      {children}
    </Svg>
  );
}

/** Size box for a layer; every layer covers the icon exactly so their grids line up. */
export const fill = (size: number): ViewStyle => ({ position: 'absolute', left: 0, top: 0, width: size, height: size });

/**
 * Some of a glyph's shapes in their own absolutely placed, animatable layer.
 * Moving a layer (translate, rotate, scale) runs on the UI thread as a view
 * transform, which every platform (web included) handles the same way.
 */
export function Layer({ shapes, size, color, style }: { shapes: readonly Shape[]; size: number; color: string; style?: AnimatedViewStyle }) {
  if (!shapes.length) return null;
  return (
    <Animated.View style={[fill(size), style]}>
      <Svg width={size} height={size} viewBox={VIEWBOX}>
        {shapes.map((s, i) => (
          <ShapeEl key={i} shape={s} color={color} />
        ))}
      </Svg>
    </Animated.View>
  );
}

/**
 * View transforms that scale and rotate about a point of the 24-unit grid
 * (`ox`, `oy`) instead of the view's centre. No `transformOrigin`, so it
 * behaves the same on iOS, Android and the web.
 */
export function about(ox: number, oy: number, size: number, scale: number, rotateDeg: number, translateY = 0) {
  'worklet';
  const dx = (ox / GRID - 0.5) * size;
  const dy = (oy / GRID - 0.5) * size;
  return [
    { translateX: dx },
    { translateY: dy + translateY },
    { rotate: `${rotateDeg}deg` },
    { scale },
    { translateX: -dx },
    { translateY: -dy },
  ];
}
