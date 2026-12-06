import { BlurMask, Canvas, Group, Path, Skia, SweepGradient, vec } from '@shopify/react-native-skia';
import { useEffect, useMemo } from 'react';
import { Easing, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

export interface BloomRing {
  /** 0–1; anything over 1 shows a full ring. */
  progress: number;
  /** Gradient along the ring, start to end. */
  colors: [string, string];
}

export interface BloomRingsProps {
  size: number;
  rings: BloomRing[];
  stroke?: number;
  gap?: number;
  track?: string;
}

function Ring({ c, r, stroke, ring, index, track }: { c: number; r: number; stroke: number; ring: BloomRing; index: number; track: string }) {
  const reduce = useReducedMotion();
  const target = Math.max(0, Math.min(1, ring.progress));
  const p = useSharedValue(reduce ? target : 0);
  useEffect(() => {
    p.set(reduce ? target : withDelay(150 + index * 140, withTiming(target, { duration: 1200, easing: Easing.out(Easing.cubic) })));
  }, [p, target, index, reduce]);
  // A full circle starting at 3 o'clock; the group turns it to start at 12.
  const path = useMemo(() => Skia.PathBuilder.Make().addArc(Skia.XYWHRect(c - r, c - r, r * 2, r * 2), 0, 359.9).build(), [c, r]);
  // The gradient spans the filled part, so a short ring still shows both colours.
  const span = Math.max(0.08, target);
  const gradient = <SweepGradient c={vec(c, c)} colors={[ring.colors[0], ring.colors[1], ring.colors[0]]} positions={[0, span, 1]} />;
  return (
    <Group>
      <Path path={path} style="stroke" strokeWidth={stroke} color={track} />
      <Path path={path} end={p} style="stroke" strokeWidth={stroke} strokeCap="round" opacity={0.15}>
        {gradient}
        <BlurMask blur={7} style="normal" />
      </Path>
      <Path path={path} end={p} style="stroke" strokeWidth={stroke} strokeCap="round">
        {gradient}
      </Path>
    </Group>
  );
}

/** Room drawn beyond the layout box so the glow fades out instead of being cut off. */
const BLEED = 24;

/** Concentric goal rings with gradient light and a very faint glow; they sweep in on mount. */
export default function BloomRingsCanvas({ size, rings, stroke = 14, gap = 6, track = 'rgba(238, 243, 249,0.07)' }: BloomRingsProps) {
  const c = size / 2 + BLEED;
  const outer = size / 2 - stroke / 2 - 1;
  return (
    <Canvas pointerEvents="none" style={{ width: size + BLEED * 2, height: size + BLEED * 2, margin: -BLEED }}>
      <Group origin={vec(c, c)} transform={[{ rotate: -Math.PI / 2 }]}>
        {rings.map((ring, i) => (
          <Ring key={i} c={c} r={outer - i * (stroke + gap)} stroke={stroke} ring={ring} index={i} track={track} />
        ))}
      </Group>
    </Canvas>
  );
}
