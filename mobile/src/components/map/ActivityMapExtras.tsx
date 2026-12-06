import { decodePolyline } from '@fitcraft/geo';
import type { Activity, Sport, Units } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { GlassCard, NeuButton } from '@/components/frost/Matte';

import { ElevationProfile } from './ElevationProfile';
import { toLngLat } from './mapHtml';
import { SaveRouteSheet } from './RouteParts';

/**
 * What the maps add to an activity with a route: the elevation profile from
 * terrain data when the recording had no altitude, "Replay in 3D", and (for
 * your own) "Save as a route".
 */
export function ActivityMapExtras({ activity: a, units, terrainProfile, onScrub }: { activity: Activity; units: Units; /** Measure elevation from terrain (no altitude in the recording). */ terrainProfile: boolean; onScrub: (at: number | null) => void }) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const coords = useMemo(() => {
    if (!a.polyline) return [];
    try {
      return toLngLat(decodePolyline(a.polyline));
    } catch {
      return [];
    }
  }, [a.polyline]);
  if (coords.length < 2) return null;

  return (
    <View style={{ gap: 20 }}>
      {terrainProfile ? (
        <GlassCard radius={28} blur={false} style={{ padding: 18 }}>
          <ElevationProfile coords={coords} units={units} onScrub={onScrub} />
        </GlassCard>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <NeuButton label="Replay in 3D" icon="mountains" style={{ flex: 1 }} accessibilityHint="Flies along this route over the terrain" onPress={() => router.push({ pathname: '/routes/replay', params: { activity: a.id } })} />
        {a.isMine ? <NeuButton label="Save route" icon="navigation" style={{ flex: 1 }} accessibilityLabel="Save as a route" accessibilityHint="Keeps this route so you can follow it again" onPress={() => setSaving(true)} /> : null}
      </View>
      {a.isMine && saving ? (
        <SaveRouteSheet
          visible
          onClose={() => setSaving(false)}
          activityId={a.id}
          defaultName={a.title}
          sport={a.sport as Sport}
          onOpen={(r) => {
            setSaving(false);
            router.push(`/routes/${r.id}`);
          }}
        />
      ) : null}
    </View>
  );
}
