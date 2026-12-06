import { BlurMask, Canvas, Circle, Group, SweepGradient, useClock, vec } from '@shopify/react-native-skia';
import { useDerivedValue, useReducedMotion } from 'react-native-reanimated';

import { BLOOM } from './colors';

export interface StartRadarProps {
  size: number;
  /** Radius of the start button in the middle; the bloom ring hugs it. */
  core: number;
  /** False holds everything still (e.g. a recording is already open). */
  active?: boolean;
}

const TAU = Math.PI * 2;
/** Fixed "blips" (angle, distance from centre as a fraction) the beam lights up. */
const BLIPS: [number, number][] = [
  [0.9, 0.8],
  [2.5, 0.6],
  [3.9, 0.92],
  [5.3, 0.7],
];
const GUIDES = [0.55, 0.74, 0.92];

function Blip({ cx, angle, dist, beam }: { cx: number; angle: number; dist: number; beam: { value: number } }) {
  // Bright just after the beam passes, then fading out over about a quarter turn.
  const opacity = useDerivedValue(() => {
    const d = (((beam.value - angle) % TAU) + TAU) % TAU;
    return d < 1.6 ? 1 - d / 1.6 : 0;
  });
  const x = cx + Math.cos(angle) * dist;
  const y = cx + Math.sin(angle) * dist;
  return (
    <Group opacity={opacity}>
      <Circle cx={x} cy={y} r={7} color={BLOOM.c1} opacity={0.16}>
        <BlurMask blur={5} style="normal" />
      </Circle>
      <Circle cx={x} cy={y} r={3} color="#EEF3F9" />
    </Group>
  );
}

/**
 * The live backdrop of the Record button: guide rings, a faint radar beam
 * sweeping for GPS, pulses travelling outward and a ring in the accent family
 * turning around the button. Glows stay very faint. Reduced motion (or
 * `active={false}`) shows a still frame.
 */
export default function StartRadarCanvas({ size, core, active = true }: StartRadarProps) {
  const reduce = useReducedMotion();
  const clock = useClock();
  const c = size / 2;
  const R = c - 2;
  const still = reduce || !active;
  const sec = useDerivedValue(() => (still ? 1.2 : clock.value / 1000));
  const beam = useDerivedValue(() => (sec.value * 1.15) % TAU);
  const beamT = useDerivedValue(() => [{ rotate: beam.value }]);
  const ringT = useDerivedValue(() => [{ rotate: -sec.value * 0.7 }]);
  const p1 = useDerivedValue(() => (sec.value / 2.6) % 1);
  const p2 = useDerivedValue(() => (sec.value / 2.6 + 0.5) % 1);
  const r1 = useDerivedValue(() => core + 10 + p1.value * (R - core - 10));
  const r2 = useDerivedValue(() => core + 10 + p2.value * (R - core - 10));
  const o1 = useDerivedValue(() => (still ? 0 : (1 - p1.value) * 0.45));
  const o2 = useDerivedValue(() => (still ? 0 : (1 - p2.value) * 0.3));

  return (
    <Canvas style={{ width: size, height: size }}>
      {GUIDES.map((k) => (
        <Circle key={k} cx={c} cy={c} r={R * k} style="stroke" strokeWidth={1} color="rgba(238, 243, 249,0.09)" />
      ))}
      <Group origin={vec(c, c)} transform={beamT}>
        <Circle cx={c} cy={c} r={R}>
          <SweepGradient c={vec(c, c)} colors={['rgba(141,187,255,0)', 'rgba(141,187,255,0)', 'rgba(141,187,255,0.06)', 'rgba(141,187,255,0.14)']} positions={[0, 0.55, 0.88, 1]} />
        </Circle>
      </Group>
      {BLIPS.map(([a, d]) => (
        <Blip key={a} cx={c} angle={a} dist={R * d} beam={beam} />
      ))}
      <Circle cx={c} cy={c} r={r1} style="stroke" strokeWidth={2} color={BLOOM.c1} opacity={o1} />
      <Circle cx={c} cy={c} r={r2} style="stroke" strokeWidth={1.5} color={BLOOM.c2} opacity={o2} />
      <Group origin={vec(c, c)} transform={ringT}>
        <Circle cx={c} cy={c} r={core + 7} style="stroke" strokeWidth={5}>
          <SweepGradient c={vec(c, c)} colors={[BLOOM.c1, BLOOM.c3, BLOOM.c2, BLOOM.c1]} />
          <BlurMask blur={3} style="solid" />
        </Circle>
      </Group>
    </Canvas>
  );
}
