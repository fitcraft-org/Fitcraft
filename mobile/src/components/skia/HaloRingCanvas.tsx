import { BlurMask, Canvas, Circle, Group, SweepGradient, useClock, vec } from '@shopify/react-native-skia';
import { useDerivedValue, useReducedMotion } from 'react-native-reanimated';

import { BLOOM } from './colors';

export interface HaloRingProps {
  /** Outer diameter of the ring. */
  size: number;
  stroke?: number;
}

const BLEED = 22;
const COLORS = [BLOOM.c1, BLOOM.c3, BLOOM.c2, BLOOM.c1];

/** A slowly turning ring of light in the accent family with a very faint glow, e.g. around a profile photo. */
export default function HaloRingCanvas({ size, stroke = 3 }: HaloRingProps) {
  const reduce = useReducedMotion();
  const clock = useClock();
  const c = size / 2 + BLEED;
  const r = size / 2 - stroke / 2;
  const turn = useDerivedValue(() => [{ rotate: reduce ? 0 : (clock.value / 1000) * 0.5 }]);
  return (
    <Canvas pointerEvents="none" style={{ width: size + BLEED * 2, height: size + BLEED * 2, margin: -BLEED }}>
      <Group origin={vec(c, c)} transform={turn}>
        <Circle cx={c} cy={c} r={r} style="stroke" strokeWidth={stroke * 3} opacity={0.12}>
          <SweepGradient c={vec(c, c)} colors={COLORS} />
          <BlurMask blur={10} style="normal" />
        </Circle>
        <Circle cx={c} cy={c} r={r} style="stroke" strokeWidth={stroke}>
          <SweepGradient c={vec(c, c)} colors={COLORS} />
        </Circle>
      </Group>
    </Canvas>
  );
}
