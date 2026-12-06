import type { SavedRoute } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { TONE, type Tone } from '@/components/frost/Matte';
import { Icon, type IconName } from '@/components/Icon';
import { followSaved, RenameRouteSheet, routeError, RouteRow, useConfirmDeleteRoute } from '@/components/map/RouteParts';
import { Hairline } from '@/components/record/Parts';
import { ActionMenu, EmptyState, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useUnits } from '@/features/me/queries';
import { useFollowedRoute } from '@/features/routes/follow';
import { useRoutes } from '@/features/routes/queries';
import { ApiError } from '@/lib/api';
import { useTheme } from '@/theme';

function NavRow({ icon, tone, title, line, onPress }: { icon: IconName; tone: Tone; title: string; line: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={`${title}. ${line}`} onPress={onPress} haptic="light" scaleTo={0.985} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 12 }}>
      <View style={{ width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE[tone].soft }}>
        <Icon name={icon} size={20} color={TONE[tone].ink} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
          {title}
        </Text>
        <Text numberOfLines={2} style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.meta }}>
          {line}
        </Text>
      </View>
      <Icon name="chevronRight" size={16} color={INK.faint} />
    </PressableScale>
  );
}

/** Your saved routes: open one, follow one on your next recording, rename or delete. With `?pick=1`, choosing a route follows it and goes back to Record. */
export default function Routes() {
  const t = useTheme();
  const router = useRouter();
  const units = useUnits();
  const { pick } = useLocalSearchParams<{ pick?: string }>();
  const picking = pick === '1';
  const q = useRoutes();
  const followed = useFollowedRoute();
  const confirmDelete = useConfirmDeleteRoute();
  const [menu, setMenu] = useState<SavedRoute | null>(null);
  const [renaming, setRenaming] = useState<SavedRoute | null>(null);
  const routes = q.data ?? [];

  const back = () => (router.canGoBack() ? router.back() : router.replace('/record'));
  const choose = (r: SavedRoute) => {
    followSaved(r);
    back();
  };

  return (
    <FrostPage
      scene="activity"
      title={picking ? 'Choose a route' : 'Routes'}
      fallback="/record"
      right={<LiquidButton icon="plus" accessibilityLabel="Plan a route" onPress={() => router.push('/routes/plan')} />}
      onRefresh={() => q.refetch()}
      contentStyle={{ gap: 32 }}
    >
      {picking ? (
        <Text style={{ fontSize: 16, lineHeight: 24, fontFamily: t.font.family.regular, color: INK.body, paddingHorizontal: 2 }}>
          Pick a route to follow on your next recording. It shows on your map as a dashed line, with the distance to go, and your phone taps gently if you stray from it.
        </Text>
      ) : (
        <Enter>
          <Section title="Plan and explore" style={{ gap: 6 }}>
            <View>
              <NavRow icon="pin" tone="action" title="Plan a route" line="Tap points on the map and FitCraft finds the paths" onPress={() => router.push('/routes/plan')} />
              <Hairline inset={60} />
              <NavRow icon="flame" tone="move" title="Your heatmap" line="Every route you've recorded, in one glow" onPress={() => router.push('/routes/heatmap')} />
            </View>
          </Section>
        </Enter>
      )}

      <Enter index={1}>
        <Section title="Saved routes" style={{ gap: 6 }}>
          {q.isLoading ? (
            <SkeletonOut style={{ gap: 14 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading your routes">
              {[0, 1, 2].map((i) => (
                <View key={i} style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
                  <Skeleton width={64} height={64} radius={16} />
                  <View style={{ flex: 1, gap: 8 }}>
                    <Skeleton width="55%" height={16} />
                    <Skeleton width="80%" height={13} />
                  </View>
                </View>
              ))}
            </SkeletonOut>
          ) : q.isError ? (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} title={q.error instanceof ApiError && q.error.status === 404 ? routeError(q.error) : "Couldn't load your routes"} />
          ) : routes.length === 0 ? (
            <EmptyState
              icon="navigation"
              title="No saved routes yet"
              body="Plan one on the map, or open any of your outdoor activities and choose Save as a route."
              action={{ label: 'Plan a route', onPress: () => router.push('/routes/plan') }}
            />
          ) : (
            <Enter>
              {routes.map((r, i) => (
                <View key={r.id}>
                  {i ? <Hairline inset={78} /> : null}
                  <RouteRow
                    route={r}
                    units={units}
                    hint={picking ? 'Follows this route on your next recording' : 'Opens the route'}
                    onPress={() => (picking ? choose(r) : router.push(`/routes/${r.id}`))}
                    onMore={picking ? undefined : () => setMenu(r)}
                  />
                </View>
              ))}
            </Enter>
          )}
        </Section>
      </Enter>

      {followed && !picking ? (
        <Text style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.meta, textAlign: 'center' }}>
          Following {followed.name} on your next recording.
        </Text>
      ) : null}

      <ActionMenu
        visible={!!menu}
        onClose={() => setMenu(null)}
        title={menu?.name}
        actions={
          menu
            ? [
                { label: 'Follow on my next recording', icon: 'navigation', onPress: () => followSaved(menu) },
                { label: 'Replay in 3D', icon: 'mountains', onPress: () => router.push({ pathname: '/routes/replay', params: { route: menu.id } }) },
                { label: 'Rename', icon: 'edit', onPress: () => setRenaming(menu) },
                { label: 'Delete', icon: 'trash', destructive: true, onPress: () => confirmDelete(menu) },
              ]
            : []
        }
      />
      {renaming ? <RenameRouteSheet key={renaming.id} route={renaming} onClose={() => setRenaming(null)} /> : null}
    </FrostPage>
  );
}
