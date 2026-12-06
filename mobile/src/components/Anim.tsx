import LottieView, { type AnimationObject } from 'lottie-react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

/**
 * Lottie animations from LottieFiles (Lottie Simple License). Sources and
 * creators are in assets/credits.json. The celebration and the loading pulse
 * play in their own colours. The streak flame keeps its warm peach tips, but
 * its hot pink core becomes a red-orange fire (FitCraft never uses pink); see
 * `firePink`.
 */
const SOURCES = {
  celebrate: require('../../assets/lottie/celebrate.json'),
  flame: require('../../assets/lottie/streak-flame.json'),
  loading: require('../../assets/lottie/loading-pulse.json'),
} as const;

export type AnimName = keyof typeof SOURCES;

/** Pink and magenta (blue above green in a warm colour) turn into red-orange; every other colour stays. */
function firePink(v: number[], at: number) {
  const r = v[at]!;
  const g = v[at + 1]!;
  const b = v[at + 2]!;
  if (r < 0.8 || b <= g + 0.05) return;
  v[at + 1] = Math.min(0.5, 0.3 + g * 0.5);
  v[at + 2] = 0.18;
}

/** Every value of a colour property: static (`k` is the value) or keyframed (`s`/`e` on each key). */
function eachValue(prop: { k?: unknown }, fn: (v: number[]) => void) {
  const k = prop.k;
  if (!Array.isArray(k) || !k.length) return;
  if (typeof k[0] === 'number') return fn(k as number[]);
  for (const key of k as { s?: unknown; e?: unknown }[]) {
    if (Array.isArray(key?.s)) fn(key.s as number[]);
    if (Array.isArray(key?.e)) fn(key.e as number[]);
  }
}

/** A copy of a Lottie file with `tint` applied to every fill, stroke and gradient colour. */
function recolour(source: AnimationObject, tint: (v: number[], at: number) => void): AnimationObject {
  const copy = JSON.parse(JSON.stringify(source)) as AnimationObject;
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    const c = o.c as { k?: unknown } | undefined;
    if (c && typeof c === 'object') eachValue(c, (v) => v.length >= 3 && tint(v, 0));
    // Solid colours are [r, g, b, a]; gradients are `stops` x [offset, r, g, b] followed by opacity stops.
    const g = o.g as { p?: unknown; k?: { k?: unknown } } | undefined;
    if (g && typeof g === 'object' && typeof g.p === 'number' && g.k && typeof g.k === 'object') {
      const stops = g.p;
      eachValue(g.k, (v) => {
        for (let i = 0; i < stops && i * 4 + 3 < v.length; i++) tint(v, i * 4 + 1);
      });
    }
    Object.values(o).forEach(walk);
  };
  walk(copy);
  return copy;
}

let flame: AnimationObject | null = null;
function sourceOf(name: AnimName): AnimationObject {
  if (name !== 'flame') return SOURCES[name];
  flame ??= recolour(SOURCES.flame, firePink);
  return flame;
}

/**
 * A decorative animation. Loops unless `loop` is false (the celebration plays
 * once). With Reduce Motion on, it shows its last frame instead of playing.
 */
export function Anim({ name, width, height = width, loop = true, speed = 1, style }: { name: AnimName; width: number; height?: number; loop?: boolean; speed?: number; style?: StyleProp<ViewStyle> }) {
  const reduce = useReducedMotion();
  return (
    <View accessible={false} importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[{ width, height }, style]}>
      <LottieView source={sourceOf(name)} autoPlay={!reduce} progress={reduce ? 1 : undefined} loop={loop && !reduce} speed={speed} resizeMode="contain" style={{ width, height }} webStyle={{ width, height }} />
    </View>
  );
}
