import { Canvas, Fill, Shader, Skia, useClock } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { useDerivedValue, useReducedMotion } from 'react-native-reanimated';

import { BLOOM, rgba } from './colors';
import { AURORA_SKSL } from './shaders';

const effect = Skia.RuntimeEffect.Make(AURORA_SKSL);

export interface AuroraProps {
  width: number;
  height: number;
  background: string;
}

/** Slow, very faint ribbons of light in the accent family that fade into the background. */
export default function AuroraCanvas({ width, height, background }: AuroraProps) {
  const reduce = useReducedMotion();
  const clock = useClock();
  const colors = useMemo(() => ({ bg: rgba(background), c1: rgba(BLOOM.c1), c2: rgba(BLOOM.c2), c3: rgba(BLOOM.c3) }), [background]);
  const uniforms = useDerivedValue(() => ({ size: [width, height], time: reduce ? 20 : clock.value / 1000, ...colors }));
  if (!effect || width <= 0) return null;
  return (
    <Canvas style={{ width, height }}>
      <Fill>
        <Shader source={effect} uniforms={uniforms} />
      </Fill>
    </Canvas>
  );
}
