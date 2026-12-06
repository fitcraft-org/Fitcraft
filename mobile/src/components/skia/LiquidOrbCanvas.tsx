import { Canvas, Fill, Shader, Skia, useClock } from '@shopify/react-native-skia';
import { useEffect, useMemo } from 'react';
import { useDerivedValue, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { BLOOM, rgba } from './colors';
import { ORB_SKSL } from './shaders';

const effect = Skia.RuntimeEffect.Make(ORB_SKSL);

export interface LiquidOrbProps {
  size: number;
  /** 0 idle, 1 thinking/answering: the colour swirls faster and pulses. */
  energy?: number;
}

/** The FitCraft AI orb: liquid light in the accent family inside a glass sphere, drawn live. */
export default function LiquidOrbCanvas({ size, energy = 0 }: LiquidOrbProps) {
  const reduce = useReducedMotion();
  const clock = useClock();
  const e = useSharedValue(energy);
  useEffect(() => {
    e.set(withTiming(energy, { duration: 600 }));
  }, [energy, e]);
  const colors = useMemo(() => ({ c1: rgba(BLOOM.c1), c2: rgba(BLOOM.c2), c3: rgba(BLOOM.c3) }), []);
  const uniforms = useDerivedValue(() => {
    const time = reduce ? 3 : clock.value / 1000;
    const en = e.value;
    return { size: [size, size], time, energy: en, pulse: en * (0.5 + 0.5 * Math.sin(time * 7)), ...colors };
  });
  if (!effect) return null;
  return (
    <Canvas style={{ width: size, height: size }}>
      <Fill>
        <Shader source={effect} uniforms={uniforms} />
      </Fill>
    </Canvas>
  );
}
