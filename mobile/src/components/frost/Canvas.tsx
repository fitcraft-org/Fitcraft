import { Image as RNImage, StyleSheet, View } from 'react-native';
import Animated, { Extrapolation, interpolate, interpolateColor, useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { ambiance, type Tone } from '@fitcraft/ui-tokens';

const GRAIN = require('../../../assets/textures/grain.png');

export type Scene = keyof typeof ambiance.matte.scenes;
type Light = { color: string; cx: string; cy: string; r: string; strength: number; tone?: Tone };

const SCENES = ambiance.matte.scenes as Record<Scene, { base: string; light: Light | null }>;

/** The scene's base colour, for screens that paint their own root or header fades. */
export const canvasBase = (scene: Scene) => SCENES[scene].base;

/**
 * The section tone a scene's light takes (people sky, movement apricot,
 * Market sage, Awareness lavender), or null for a neutral page (`base`).
 * Pass `scene` to a FrostPage and its light follows.
 */
export const sceneTone = (scene: Scene): Tone | null => (ambiance.matte.sceneTone as Record<Scene, Tone | null>)[scene] ?? null;

/** "rgba(r,g,b,a)" from a "#rrggbb" base, for fades that melt into the canvas. */
export function canvasFade(scene: Scene, alpha: number) {
  const hex = SCENES[scene].base.replace('#', '');
  const n = parseInt(hex, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

function Grain() {
  return <RNImage source={GRAIN} resizeMode="repeat" style={[StyleSheet.absoluteFill, { width: '100%', height: '100%', opacity: ambiance.matte.grain }]} />;
}

/** One very faint pool of light in the section's tone (never over 8%; the sections use about 7%, chats half that). */
function Glow({ id, light }: { id: string; light: Light }) {
  return (
    <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
      <Defs>
        <RadialGradient id={id} cx={light.cx} cy={light.cy} r={light.r}>
          <Stop offset="0" stopColor={light.color} stopOpacity={light.strength} />
          <Stop offset="1" stopColor={light.color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
    </Svg>
  );
}

/**
 * The FitCraft canvas: one matte surface for the whole app. Each scene is a
 * small change of it: a step in shade and one very faint light at the top in
 * its section's tone (a hint of colour, never a coloured background), over a
 * fixed grain. `base` stays neutral. `live` adds a faint blue light along the
 * top (a friend moving right now).
 */
export function Canvas({ scene = 'base', live = false }: { scene?: Scene; live?: boolean }) {
  const s = SCENES[scene];
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: s.base }]}>
      {s.light ? <Glow id={`canvas-${scene}`} light={s.light} /> : null}
      {live ? <Glow id={`canvas-${scene}-live`} light={{ color: ambiance.matte.live.color, cx: '50%', cy: '0%', r: '60%', strength: ambiance.matte.live.strength }} /> : null}
      <Grain />
    </View>
  );
}

/**
 * One page's light, crossfading with its neighbour as the pager moves: the
 * two weights always add up to one, so mid-swipe the hint of colour blends
 * from one section's tone into the next without dimming.
 */
function PageLight({ i, scene, progress }: { i: number; scene: Scene; progress: SharedValue<number> }) {
  const light = SCENES[scene].light;
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(progress.get() - i), [0, 1], [1, 0], Extrapolation.CLAMP),
  }));
  if (!light) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, style]}>
      <Glow id={`home-${scene}`} light={light} />
    </Animated.View>
  );
}

/**
 * Home's canvas follows the pager: Carbon behind the Feed, Graphite behind
 * Activity, Market and Awareness, and the light at the top crossfades between
 * the pages' tones as you swipe (sky, apricot, sage, lavender).
 */
export function HomeCanvas({ progress, scenes }: { progress: SharedValue<number>; scenes: readonly Scene[] }) {
  const input = scenes.map((_, i) => i);
  const colors = scenes.map((s) => SCENES[s].base);
  const base = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(progress.get(), input, colors) }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, base]}>
      {scenes.map((s, i) => (
        <PageLight key={s} i={i} scene={s} progress={progress} />
      ))}
      <Grain />
    </Animated.View>
  );
}
