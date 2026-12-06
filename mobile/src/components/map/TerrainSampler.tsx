import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import type { LngLat } from './geo';
import { MapFrame, type MapFrameHandle } from './MapFrame';
import { terrainHtml } from './mapHtml';

let requests = 0;

/**
 * Measures elevation along a route from AWS Terrain Tiles (open data), in a
 * tiny hidden page that decodes the terrain images. Reports metres for each
 * point (null where a tile couldn't load), or null when it can't be measured.
 */
export function TerrainSampler({ points, onResult }: { points: readonly LngLat[]; onResult: (values: (number | null)[] | null) => void }) {
  const frame = useRef<MapFrameHandle>(null);
  const [html] = useState(terrainHtml);
  const [ready, setReady] = useState(false);
  const pending = useRef(0);
  const report = useRef(onResult);
  useEffect(() => {
    report.current = onResult;
  });

  useEffect(() => {
    if (!ready || points.length === 0) return;
    const id = ++requests;
    pending.current = id;
    frame.current?.batch([['elevation', [id, points]]]);
    const timer = setTimeout(() => {
      if (pending.current !== id) return;
      pending.current = 0;
      report.current(null);
    }, 25_000);
    return () => clearTimeout(timer);
  }, [ready, points]);

  const onMessage = useCallback((m: string) => {
    if (m === 'ready') {
      setReady(true);
      return;
    }
    if (!m.startsWith('{')) return;
    try {
      const e = JSON.parse(m) as { t?: string; id?: number; v?: (number | null)[] };
      if (e.t !== 'elev' || e.id !== pending.current) return;
      pending.current = 0;
      const ok = (e.v ?? []).filter((x) => x != null).length;
      report.current(ok >= 2 ? (e.v ?? null) : null);
    } catch {
      // Not ours.
    }
  }, []);
  const onFail = useCallback(() => report.current(null), []);

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', left: -20, top: -20, width: 2, height: 2, opacity: 0 }}>
      <MapFrame ref={frame} html={html} onMessage={onMessage} onFail={onFail} background="transparent" />
    </View>
  );
}
