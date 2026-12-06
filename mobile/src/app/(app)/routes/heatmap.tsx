import { decodePolyline } from '@fitcraft/geo';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import { INK, StatGrid } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuSegment } from '@/components/frost/Matte';
import { focusPoints, type LngLat } from '@/components/map/geo';
import { toLngLat } from '@/components/map/mapHtml';
import { routeError } from '@/components/map/RouteParts';
import { StreetMap, type StreetMapHandle } from '@/components/map/StreetMap';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useUnits } from '@/features/me/queries';
import { usePersonalHeatmap } from '@/features/routes/queries';
import { ApiError } from '@/lib/api';
import { distanceUnit, distanceValue } from '@/lib/format';
import { useTheme } from '@/theme';

type Range = '3' | '6' | '12' | '60';
const RANGES: { key: Range; label: string }[] = [
  { key: '3', label: '3 months' },
  { key: '6', label: '6 months' },
  { key: '12', label: '1 year' },
  { key: '60', label: 'All' },
];

/** Every route you've recorded, in one warm glow: the streets you use most burn brightest. Only you see it. */
export default function Heatmap() {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const [range, setRange] = useState<Range>('12');
  const q = usePersonalHeatmap(Number(range));
  const map = useRef<StreetMapHandle>(null);
  const lines = useMemo<LngLat[][]>(
    () =>
      (q.data?.polylines ?? [])
        .map((p) => {
          try {
            return toLngLat(decodePolyline(p));
          } catch {
            return [];
          }
        })
        .filter((l) => l.length > 1),
    [q.data],
  );
  const focus = useMemo(() => focusPoints(lines), [lines]);
  useEffect(() => {
    if (focus.length) map.current?.fitTo(focus);
  }, [focus]);

  const since = q.data?.since ? new Date(q.data.since).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) : null;
  const empty = q.isSuccess && lines.length === 0;

  return (
    <FrostPage scene="activity" title="Your heatmap" fallback="/routes" onRefresh={() => q.refetch()} contentStyle={{ gap: 28 }}>
      <NeuSegment accessibilityLabel="How far back" options={RANGES} value={range} onChange={setRange} />

      {q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} title={q.error instanceof ApiError && q.error.status === 404 ? routeError(q.error, 'Heatmaps') : "Couldn't load your heatmap"} />
      ) : (
        <>
          <Enter>
            {q.isLoading ? (
              <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading your heatmap">
                <Skeleton height={420} radius={28} />
              </SkeletonOut>
            ) : (
              <StreetMap
                ref={map}
                camera="free"
                interactive
                heat={lines}
                center={focus[0] ?? null}
                zoom={12}
                height={420}
                radius={28}
                accessibilityLabel={`Heatmap of ${q.data?.activities ?? 0} of your routes`}
                fallback={
                  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
                    <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.muted, textAlign: 'center' }}>The heatmap needs a connection to load the map.</Text>
                  </View>
                }
              />
            )}
          </Enter>

          {empty ? (
            <EmptyState icon="flame" title="Nothing to glow yet" body="Record an outdoor activity and the streets you move along start to light up here." action={{ label: 'Record', onPress: () => router.navigate('/record') }} />
          ) : q.data ? (
            <Enter index={1} style={{ gap: 14, paddingHorizontal: 2 }}>
              <StatGrid
                columns={2}
                size={32}
                items={[
                  { value: q.data.activities.toLocaleString(), label: q.data.activities === 1 ? 'Activity' : 'Activities', icon: 'run', tone: 'move' },
                  { value: Number(distanceValue(q.data.distanceM, units, 0)).toLocaleString(), unit: distanceUnit(units), label: 'Distance', icon: 'navigation', tone: 'action' },
                ]}
              />
              <Text style={{ fontSize: 14, lineHeight: 20, fontFamily: t.font.family.regular, color: INK.meta }}>
                {since ? `Since ${since}. ` : ''}Only you can see your heatmap. Starts and finishes inside your privacy zones are left out.
              </Text>
            </Enter>
          ) : null}
        </>
      )}
    </FrostPage>
  );
}
