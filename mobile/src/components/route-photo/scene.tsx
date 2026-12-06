import {
  BackdropBlur,
  BlurMask,
  Circle,
  Fill,
  Group,
  Image as SkiaImage,
  ImageShader,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  RoundedRect,
  Shadow,
  Skia,
  Text as SkiaText,
  rect,
  rrect,
  vec,
  type SkFont,
  type SkImage,
  type SkTypeface,
} from '@shopify/react-native-skia';
import type { ReactElement } from 'react';

import { fitRoute, type Box, type Pt } from './geometry';
import { PHOTO_H, PHOTO_W, type OverlayPlace, type PhotoStat, type TemplateKey } from './model';

/**
 * The route photo as Skia drawing, in a fixed 1080 x 1350 space. The preview
 * scales it down and the export draws it at full size, so what you see is
 * exactly what you save.
 */

export interface SceneFonts {
  /** Geist Medium: labels. */
  label: SkTypeface;
  /** Geist SemiBold: the title and the wordmark. */
  strong: SkTypeface;
  /** Sora Light: big numbers. */
  number: SkTypeface;
  /** Sora Regular: smaller numbers (the strip). */
  numberSmall: SkTypeface;
}

export interface SceneProps {
  fonts: SceneFonts;
  /** The background photo; null draws the dark Frost card. */
  photo: SkImage | null;
  grain: SkImage | null;
  template: TemplateKey;
  place: OverlayPlace;
  route: Pt[];
  stats: PhotoStat[];
  title: string;
  subtitle: string;
}

const W = PHOTO_W;
const H = PHOTO_H;
/** Side margin. */
const M = 72;
/** Space kept clear at the top and bottom edges. */
const EDGE = 92;
const APRICOT = '#FFB995';
const WHITE = '#FFFFFF';
const SOFT = 'rgba(255,255,255,0.78)';
const MARK = 'rgba(255,255,255,0.82)';
/** The soft dark edge under the route and markers, so they read on snow and at night. */
const OUTLINE = 'rgba(6,8,12,0.5)';
const SCRIM = (a: number) => `rgba(6,9,14,${a})`;

// ------------------------------------------------------------------ text

const fontCache = new WeakMap<SkTypeface, Map<number, SkFont>>();

function fontOf(tf: SkTypeface, size: number): SkFont {
  const px = Math.round(size * 2) / 2;
  let bySize = fontCache.get(tf);
  if (!bySize) {
    bySize = new Map();
    fontCache.set(tf, bySize);
  }
  let f = bySize.get(px);
  if (!f) {
    f = Skia.Font(tf, px);
    bySize.set(px, f);
  }
  return f;
}

function widthOf(font: SkFont, text: string): number {
  if (!text) return 0;
  return font.getGlyphWidths(font.getGlyphIDs(text)).reduce((s, w) => s + w, 0);
}

/** Shortens text with an ellipsis until it fits. */
function ellipsize(font: SkFont, text: string, max: number): string {
  if (widthOf(font, text) <= max) return text;
  let t = text;
  while (t.length > 1 && widthOf(font, `${t}…`) > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

type Align = 'left' | 'center' | 'right';

function TextShadow({ on }: { on: boolean }) {
  return on ? <Shadow dx={0} dy={2} blur={10} color="rgba(0,0,0,0.42)" /> : null;
}

function Words({ text, x, y, tf, size, color, align = 'left', max, shadow }: { text: string; x: number; y: number; tf: SkTypeface; size: number; color: string; align?: Align; max?: number; shadow: boolean }) {
  let font = fontOf(tf, size);
  let s = text;
  if (max) {
    const w = widthOf(font, s);
    // Shrink a little first, then shorten.
    if (w > max) font = fontOf(tf, Math.max(size * 0.8, (size * max) / w));
    s = ellipsize(font, s, max);
  }
  const w = widthOf(font, s);
  const left = align === 'left' ? x : align === 'center' ? x - w / 2 : x - w;
  return (
    <SkiaText x={left} y={y} text={s} font={font} color={color}>
      <TextShadow on={shadow} />
    </SkiaText>
  );
}

/** A number with its unit beside it, smaller: "5.03 km". Shrinks to fit `max`. */
function Figure({ stat, x, y, tf, unitTf, size, unitSize, align, max, shadow }: { stat: PhotoStat; x: number; y: number; tf: SkTypeface; unitTf: SkTypeface; size: number; unitSize: number; align: Align; max: number; shadow: boolean }) {
  let k = 1;
  const measure = () => {
    const vf = fontOf(tf, size * k);
    const uf = fontOf(unitTf, unitSize * k);
    const gap = stat.unit ? size * k * 0.12 : 0;
    const vw = widthOf(vf, stat.value);
    const uw = widthOf(uf, stat.unit);
    return { vf, uf, vw, uw, all: vw + gap + uw };
  };
  let m = measure();
  if (m.all > max) {
    k = max / m.all;
    m = measure();
  }
  const left = align === 'left' ? x : align === 'center' ? x - m.all / 2 : x - m.all;
  return (
    <Group>
      <SkiaText x={left} y={y} text={stat.value} font={m.vf} color={WHITE}>
        <TextShadow on={shadow} />
      </SkiaText>
      {stat.unit ? (
        <SkiaText x={left + m.all - m.uw} y={y} text={stat.unit} font={m.uf} color={SOFT}>
          <TextShadow on={shadow} />
        </SkiaText>
      ) : null}
    </Group>
  );
}

function Wordmark({ x, y, align, fonts, size = 32, shadow }: { x: number; y: number; align: Align; fonts: SceneFonts; size?: number; shadow: boolean }) {
  return <Words text="FitCraft" x={x} y={y} tf={fonts.strong} size={size} color={MARK} align={align} shadow={shadow} />;
}

// ------------------------------------------------------------------ route

function Marker({ at, kind, r }: { at: Pt; kind: 'start' | 'finish'; r: number }) {
  return (
    <Group>
      <Circle cx={at.x} cy={at.y} r={r * 1.45} color={OUTLINE}>
        <BlurMask blur={r * 0.35} style="normal" />
      </Circle>
      <Circle cx={at.x} cy={at.y} r={r} color={WHITE} />
      {/* Start is a ring and finish is solid: told apart by shape, not colour. */}
      {kind === 'start' ? <Circle cx={at.x} cy={at.y} r={r * 0.48} color="#121721" /> : null}
    </Group>
  );
}

/** The route in apricot over a soft dark edge, with start and finish markers. */
function RouteLine({ route, box, pad, weight }: { route: Pt[]; box: Box; pad: number; weight: number }) {
  const fitted = fitRoute(route, box, pad);
  if (!fitted) return null;
  const r = weight * 1.15;
  const loop = Math.hypot(fitted.start.x - fitted.end.x, fitted.start.y - fitted.end.y) < r * 2.6;
  return (
    <Group>
      <Path path={fitted.d} style="stroke" strokeWidth={weight * 2.3} strokeCap="round" strokeJoin="round" color={OUTLINE}>
        <BlurMask blur={weight * 0.55} style="normal" />
      </Path>
      <Path path={fitted.d} style="stroke" strokeWidth={weight} strokeCap="round" strokeJoin="round" color={APRICOT} />
      {loop ? (
        // A loop starts and ends in one place: one marker, a ring around a dot.
        <Group>
          <Marker at={fitted.end} kind="start" r={r * 1.25} />
          <Circle cx={fitted.end.x} cy={fitted.end.y} r={r * 0.42} color={WHITE} />
        </Group>
      ) : (
        <Group>
          <Marker at={fitted.start} kind="start" r={r} />
          <Marker at={fitted.end} kind="finish" r={r} />
        </Group>
      )}
    </Group>
  );
}

// ------------------------------------------------------------------ background

function Background({ photo, grain, glowAt }: { photo: SkImage | null; grain: SkImage | null; glowAt: Pt }) {
  if (photo) {
    // Cover: fill the frame, centred, cropping what spills over.
    const iw = photo.width();
    const ih = photo.height();
    const s = Math.max(W / iw, H / ih);
    const dw = iw * s;
    const dh = ih * s;
    return <SkiaImage image={photo} x={(W - dw) / 2} y={(H - dh) / 2} width={dw} height={dh} fit="fill" />;
  }
  // The dark Frost card: graphite, a soft top sheen, a faint warm wash where the route sits, and grain.
  return (
    <Group>
      <Rect x={0} y={0} width={W} height={H}>
        <LinearGradient start={vec(0, 0)} end={vec(W, H)} colors={['#1C2431', '#121822', '#0A0E14']} />
      </Rect>
      <Rect x={0} y={0} width={W} height={H * 0.55}>
        <LinearGradient start={vec(0, 0)} end={vec(0, H * 0.55)} colors={['rgba(255,255,255,0.05)', 'rgba(255,255,255,0)']} />
      </Rect>
      <Circle cx={glowAt.x} cy={glowAt.y} r={640}>
        <RadialGradient c={vec(glowAt.x, glowAt.y)} r={640} colors={['rgba(255,185,149,0.08)', 'rgba(255,185,149,0)']} />
      </Circle>
      {grain ? (
        <Fill opacity={0.06}>
          <ImageShader image={grain} tx="repeat" ty="repeat" />
        </Fill>
      ) : null}
    </Group>
  );
}

/** Darkens the photo behind the overlay so white text reads on bright skies and snow. */
function Scrim({ top, height, place, strength = 1 }: { top: number; height: number; place: OverlayPlace; strength?: number }) {
  const a = (v: number) => SCRIM(Math.round(v * strength * 100) / 100);
  const at = (v: number) => Math.min(1, Math.max(0, v / H));
  const feather = 280;
  let colors: string[];
  let positions: number[];
  if (place === 'bottom') {
    colors = [a(0), a(0), a(0.5), a(0.74)];
    positions = [0, at(top - feather), at(top + height * 0.35), 1];
  } else if (place === 'top') {
    colors = [a(0.74), a(0.5), a(0), a(0)];
    positions = [0, at(top + height * 0.65), at(top + height + feather), 1];
  } else {
    colors = [a(0), a(0), a(0.56), a(0.56), a(0), a(0)];
    positions = [0, at(top - feather), at(top + 40), at(top + height - 40), at(top + height + feather), 1];
  }
  return (
    <Rect x={0} y={0} width={W} height={H}>
      <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={colors} positions={positions} />
    </Rect>
  );
}

function topFor(place: OverlayPlace, height: number, edge = EDGE): number {
  if (place === 'top') return edge;
  if (place === 'bottom') return H - edge - height;
  return (H - height) / 2;
}

// ------------------------------------------------------------------ templates

interface Layout {
  top: number;
  height: number;
  /** Where the warm wash sits on the no-photo card. */
  glow: Pt;
  draw: ReactElement;
  /** Scrim strength over a photo (the strip has its own glass). */
  scrim: number;
}

function classic(p: SceneProps, shadow: boolean): Layout {
  const routeH = p.photo ? 470 : 560;
  const statsH = 150;
  const height = routeH + 44 + statsH + 48 + 34;
  const top = topFor(p.place, height);
  const box = { x: M, y: top, width: W - M * 2, height: routeH };
  const y1 = top + routeH + 44;
  const n = Math.max(1, p.stats.length);
  const col = (W - M * 2) / n;
  const draw = (
    <Group>
      <RouteLine route={p.route} box={box} pad={22} weight={13} />
      {p.stats.map((s, i) => {
        const cx = M + col * (i + 0.5);
        return (
          <Group key={s.label}>
            <Words text={s.label} x={cx} y={y1 + 32} tf={p.fonts.label} size={29} color={SOFT} align="center" max={col - 28} shadow={shadow} />
            <Figure stat={s} x={cx} y={y1 + 124} tf={p.fonts.number} unitTf={p.fonts.label} size={84} unitSize={30} align="center" max={col - 40} shadow={shadow} />
          </Group>
        );
      })}
      <Wordmark x={W / 2} y={y1 + statsH + 48 + 26} align="center" fonts={p.fonts} shadow={shadow} />
    </Group>
  );
  return { top, height, glow: { x: W / 2, y: top + routeH / 2 }, draw, scrim: 1 };
}

function bigStats(p: SceneProps, shadow: boolean): Layout {
  const n = p.stats.length;
  const statH = 186;
  const gap = 30;
  const head = 156;
  const height = head + n * statH + Math.max(0, n - 1) * gap + 56 + 34;
  const top = topFor(p.place, height);
  const max = W - M * 2;
  const draw = (
    <Group>
      <Words text={p.title} x={M} y={top + 46} tf={p.fonts.strong} size={50} color={WHITE} max={max} shadow={shadow} />
      <Words text={p.subtitle} x={M} y={top + 98} tf={p.fonts.label} size={32} color={SOFT} max={max} shadow={shadow} />
      {p.stats.map((s, i) => {
        const sy = top + head + i * (statH + gap);
        return (
          <Group key={s.label}>
            <Words text={s.label} x={M} y={sy + 32} tf={p.fonts.label} size={32} color={SOFT} shadow={shadow} />
            <Figure stat={s} x={M} y={sy + 164} tf={p.fonts.number} unitTf={p.fonts.label} size={140} unitSize={44} align="left" max={max} shadow={shadow} />
          </Group>
        );
      })}
      <Wordmark x={M} y={top + height - 8} align="left" fonts={p.fonts} shadow={shadow} />
    </Group>
  );
  return { top, height, glow: { x: W * 0.3, y: top + height / 2 }, draw, scrim: 1 };
}

function routeOnly(p: SceneProps, shadow: boolean): Layout {
  const routeH = p.photo ? 860 : 980;
  const height = routeH + 44 + 34;
  const top = topFor(p.place, height);
  const draw = (
    <Group>
      <RouteLine route={p.route} box={{ x: M, y: top, width: W - M * 2, height: routeH }} pad={24} weight={15} />
      <Wordmark x={W / 2} y={top + height - 8} align="center" fonts={p.fonts} shadow={shadow} />
    </Group>
  );
  return { top, height, glow: { x: W / 2, y: top + routeH / 2 }, draw, scrim: 0.7 };
}

function strip(p: SceneProps, shadow: boolean): Layout {
  const photo = !!p.photo;
  const x = 40;
  const w = W - 80;
  const h = 200;
  const withRoute = p.route.length > 1;
  // On a photo the photo fills the frame and the route sits small in the strip. On the dark card the
  // route stands large above the strip, and the two move together.
  const routeH = withRoute && !photo ? 600 : 0;
  const stripBlock = h + 24 + 34;
  const height = routeH ? routeH + 48 + stripBlock : stripBlock;
  const blockTop = topFor(p.place, height, routeH ? EDGE : 56);
  const top = blockTop + (routeH ? routeH + 48 : 0);
  const pad = 28;
  const thumb = withRoute && photo ? 144 : 0;
  const open = routeH ? { x: M, y: blockTop, width: W - M * 2, height: routeH } : null;
  const statsX = x + pad + (thumb ? thumb + 34 : 14);
  const statsW = x + w - pad - statsX;
  const n = Math.max(1, p.stats.length);
  const col = statsW / n;
  const shape = rrect(rect(x, top, w, h), 46, 46);
  const draw = (
    <Group>
      {photo ? (
        <BackdropBlur blur={22} clip={shape}>
          <RoundedRect rect={shape} color="rgba(12,16,22,0.42)" />
        </BackdropBlur>
      ) : (
        <RoundedRect rect={shape} color="rgba(255,255,255,0.055)" />
      )}
      <RoundedRect rect={shape} style="stroke" strokeWidth={2} color={photo ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.12)'} />
      {thumb ? <RouteLine route={p.route} box={{ x: x + pad, y: top + (h - thumb) / 2, width: thumb, height: thumb }} pad={12} weight={7} /> : null}
      {open ? <RouteLine route={p.route} box={open} pad={22} weight={13} /> : null}
      {p.stats.map((s, i) => {
        const sx = statsX + col * i;
        return (
          <Group key={s.label}>
            <Words text={s.label} x={sx} y={top + 80} tf={p.fonts.label} size={27} color={SOFT} max={col - 16} shadow={false} />
            <Figure stat={s} x={sx} y={top + 146} tf={p.fonts.numberSmall} unitTf={p.fonts.label} size={58} unitSize={26} align="left" max={col - 18} shadow={false} />
          </Group>
        );
      })}
      <Wordmark x={x + w - 6} y={top + h + 24 + 26} align="right" size={28} fonts={p.fonts} shadow={shadow} />
    </Group>
  );
  return { top: blockTop, height, glow: open ? { x: W / 2, y: open.y + open.height / 2 } : { x: W / 2, y: top + h / 2 }, draw, scrim: 0.45 };
}

/** The whole photo. Pure drawing with no hooks, so the export can render it off screen. */
export function RoutePhotoScene(p: SceneProps) {
  const shadow = !!p.photo;
  const withRoute = p.route.length > 1;
  const layout =
    p.template === 'classic' && withRoute ? classic(p, shadow) : p.template === 'route' && withRoute ? routeOnly(p, shadow) : p.template === 'strip' ? strip(p, shadow) : bigStats(p, shadow);
  return (
    <Group clip={rect(0, 0, W, H)}>
      <Background photo={p.photo} grain={p.grain} glowAt={layout.glow} />
      {p.photo ? <Scrim top={layout.top} height={layout.height} place={p.place} strength={layout.scrim} /> : null}
      {layout.draw}
    </Group>
  );
}
