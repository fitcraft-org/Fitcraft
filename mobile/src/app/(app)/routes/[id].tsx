import { decodePolyline } from '@fitcraft/geo';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';

import { INK, StatGrid } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { GlassCard, NeuButton } from '@/components/frost/Matte';
import { ElevationProfile, type ElevationData } from '@/components/map/ElevationProfile';
import { toLngLat } from '@/components/map/mapHtml';
import { followSaved, RenameRouteSheet, routeError, useConfirmDeleteRoute } from '@/components/map/RouteParts';
import { StreetMap } from '@/components/map/StreetMap';
import { QuietAction } from '@/components/record/Parts';
import { ActionMenu, EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useUnits } from '@/features/me/queries';
import { useFollowedRoute } from '@/features/routes/follow';
import { useRoutes } from '@/features/routes/queries';
import { ApiError } from '@/lib/api';
import { distanceUnit, distanceValue, formatElevation, formatRelative } from '@/lib/format';
import { useTheme } from '@/theme';

/** One saved route: its map, distance and climb, the elevation along it, and what you can do with it. */
export default function RouteDetail() {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const { id } = useLocalSearchParams<{ id: string }>();
  const q = useRoutes();
  const route = q.data?.find((r) => r.id === id) ?? null;
  const followed = useFollowedRoute();
  const confirmDelete = useConfirmDeleteRoute();
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [at, setAt] = useState<number | null>(null);
  const [elev, setElev] = useState<ElevationData | null>(null);
  const coords = useMemo(() => {
    if (!route) return [];
    try {
      return toLngLat(decodePolyline(route.polyline));
    } catch {
      return [];
    }
  }, [route]);

  if (!route) {
    return (
      <FrostPage scene="activity" title="Route" fallback="/routes">
        {q.isLoading ? (
          <SkeletonOut style={{ gap: 20 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this route">
            <Skeleton height={300} radius={28} />
            <Skeleton width="60%" height={30} />
            <Skeleton height={160} radius={28} />
          </SkeletonOut>
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} title={q.error instanceof ApiError && q.error.status === 404 ? routeError(q.error) : "Couldn't load this route"} />
        ) : (
          <EmptyState icon="navigation" title="This route was deleted" body="It's no longer in your saved routes." action={{ label: 'All routes', onPress: () => router.replace('/routes') }} />
        )}
      </FrostPage>
    );
  }

  const climb = route.climbM ?? elev?.climbM ?? null;
  const following = followed?.id === route.id;

  return (
    <FrostPage scene="activity" title="Route" fallback="/routes" right={<LiquidButton icon="more" accessibilityLabel="Route options" onPress={() => setMenu(true)} />} onRefresh={() => q.refetch()} contentStyle={{ gap: 28 }}>
      <Enter>
        <StreetMap polyline={route.polyline} height={300} at={at} radius={28} credits={route.source === 'planned' ? ['routing', 'terrain'] : ['terrain']} accessibilityLabel={`Map of ${route.name}`} />
      </Enter>

      <Enter index={1} style={{ gap: 8, paddingHorizontal: 2 }}>
        <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.6, fontFamily: t.font.family.semibold, color: INK.title }}>
          {route.name}
        </Text>
        <Text style={{ fontSize: 15, lineHeight: 21, fontFamily: t.font.family.regular, color: INK.muted }}>
          {route.source === 'planned' ? 'Planned' : 'Saved from an activity'} {formatRelative(route.createdAt)}
        </Text>
      </Enter>

      <Enter index={2}>
        <StatGrid
          style={{ paddingHorizontal: 2 }}
          columns={2}
          size={36}
          items={[
            { value: distanceValue(route.distanceM, units), unit: distanceUnit(units), label: 'Distance', icon: 'navigation', tone: 'action' },
            { value: climb != null ? formatElevation(climb, units).split(' ')[0]! : '—', unit: climb != null ? formatElevation(climb, units).split(' ')[1] : undefined, label: 'Climb', icon: 'mountains', tone: 'move' },
          ]}
        />
      </Enter>

      {coords.length > 1 ? (
        <Enter index={3}>
          <GlassCard radius={28} blur={false} style={{ padding: 18 }}>
            <ElevationProfile coords={coords} elevation={route.elevation} units={units} onScrub={setAt} onData={setElev} />
          </GlassCard>
        </Enter>
      ) : null}

      <Enter index={4} style={{ gap: 10 }}>
        <NeuButton
          label={following ? 'Following on your next recording' : 'Follow on my next recording'}
          icon="navigation"
          wellIcon
          height={54}
          disabled={following}
          onPress={() => {
            followSaved(route);
            router.navigate('/record');
          }}
        />
        <NeuButton label="Replay in 3D" icon="mountains" onPress={() => router.push({ pathname: '/routes/replay', params: { route: route.id } })} />
        {route.source === 'activity' && route.activityId ? <QuietAction label="Open the activity" onPress={() => router.push(`/activity/${route.activityId}`)} /> : null}
      </Enter>

      <ActionMenu
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: 'Rename', icon: 'edit', onPress: () => setRenaming(true) },
          { label: 'Delete route', icon: 'trash', destructive: true, onPress: () => confirmDelete(route, () => (router.canGoBack() ? router.back() : router.replace('/routes'))) },
        ]}
      />
      {renaming ? <RenameRouteSheet key={route.id} route={route} onClose={() => setRenaming(false)} /> : null}
    </FrostPage>
  );
}
