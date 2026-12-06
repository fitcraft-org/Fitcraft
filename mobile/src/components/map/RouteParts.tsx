import type { SavedRoute, Sport, Units } from '@fitcraft/shared';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { Icon } from '@/components/Icon';
import { SvgRouteMap } from '@/components/RouteMap';
import { Button, InlineMessage, PressableScale, Sheet, Text, TextField } from '@/components/ui';
import { followRoute } from '@/features/routes/follow';
import { useDeleteRoute, useRenameRoute, useSaveRoute } from '@/features/routes/queries';
import { ApiError, errorMessage } from '@/lib/api';
import { formatDistance, formatElevation, formatRelative } from '@/lib/format';
import { useTheme } from '@/theme';

/** Plain words for a route-endpoint error; an older server without routes says so. */
export function routeError(e: unknown, what = 'Saved routes'): string {
  if (e instanceof ApiError && e.status === 404) return `${what} aren't available yet.`;
  return errorMessage(e);
}

/** "5.2 km · 84 m climb · Planned 3 days ago" */
export function routeFacts(r: SavedRoute, units: Units): string {
  return [formatDistance(r.distanceM, units, { decimals: 1 }), r.climbM != null ? `${formatElevation(r.climbM, units)} climb` : null, `${r.source === 'planned' ? 'Planned' : 'From an activity'} ${formatRelative(r.createdAt)}`]
    .filter(Boolean)
    .join(' · ');
}

/** Start following a saved route on your next recording. */
export function followSaved(r: SavedRoute) {
  followRoute({ id: r.id, name: r.name, polyline: r.polyline, distanceM: r.distanceM });
}

/** One saved route in an open list: its shape, name and facts. */
export function RouteRow({ route, units, onPress, onMore, hint }: { route: SavedRoute; units: Units; onPress: () => void; onMore?: () => void; hint?: string }) {
  const t = useTheme();
  const facts = routeFacts(route, units);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <PressableScale accessibilityRole="button" accessibilityLabel={`${route.name}. ${facts}`} accessibilityHint={hint} onPress={onPress} haptic="light" scaleTo={0.985} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 84, paddingVertical: 10 }}>
        <SvgRouteMap polyline={route.polyline} height={64} markers={false} animate={false} emptyText="" style={{ width: 64, borderRadius: 16 }} />
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.medium, color: INK.title }}>
            {route.name}
          </Text>
          <Text numberOfLines={2} style={{ fontSize: 13.5, lineHeight: 19, fontFamily: t.font.family.regular, color: INK.meta }}>
            {facts}
          </Text>
        </View>
      </PressableScale>
      {onMore ? (
        <PressableScale accessibilityRole="button" accessibilityLabel={`More for ${route.name}`} onPress={onMore} haptic="selection" style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="more" size={18} color={INK.muted} />
        </PressableScale>
      ) : null}
    </View>
  );
}

export function RenameRouteSheet({ route, onClose }: { route: SavedRoute | null; onClose: () => void }) {
  const t = useTheme();
  const rename = useRenameRoute();
  const [name, setName] = useState(route?.name ?? '');
  return (
    <Sheet visible={!!route} onClose={onClose} title="Rename route">
      <View style={{ gap: t.space[3] }}>
        <TextField label="Name" value={name} onChangeText={setName} maxLength={60} autoFocus returnKeyType="done" />
        {rename.isError ? <InlineMessage text={routeError(rename.error, 'Routes')} /> : null}
        <Button
          label="Save"
          loading={rename.isPending}
          disabled={!name.trim()}
          onPress={() => route && rename.mutate({ id: route.id, name: name.trim() }, { onSuccess: onClose })}
        />
      </View>
    </Sheet>
  );
}

/** Asks first; deleting a route never touches the activity it came from. */
export function useConfirmDeleteRoute() {
  const del = useDeleteRoute();
  return (route: SavedRoute, onDone?: () => void) =>
    Alert.alert(`Delete ${route.name}?`, 'The route is removed from your saved routes. Your activities stay as they are.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          del.mutate(route.id, {
            onSuccess: () => onDone?.(),
            onError: (e) => Alert.alert("Couldn't delete the route", routeError(e, 'Routes')),
          }),
      },
    ]);
}

/** "Save as a route" from an activity: the server copies its privacy-trimmed route. */
export function SaveRouteSheet({ visible, onClose, activityId, defaultName, sport, onOpen }: { visible: boolean; onClose: () => void; activityId: string; defaultName: string; sport?: Sport; onOpen: (r: SavedRoute) => void }) {
  const t = useTheme();
  const save = useSaveRoute();
  const [name, setName] = useState(defaultName.slice(0, 60));
  const saved = save.data;
  return (
    <Sheet
      visible={visible}
      onClose={() => {
        onClose();
        save.reset();
      }}
      title={saved ? 'Route saved' : 'Save as a route'}
    >
      {saved ? (
        <View style={{ gap: t.space[3] }}>
          <Text style={{ fontSize: 16, lineHeight: 24, fontFamily: t.font.family.regular, color: INK.body }}>
            {saved.name} is in your routes. Follow it from Record and FitCraft shows it on your map, with the distance to go.
          </Text>
          <Button
            label="Follow on my next recording"
            icon="navigation"
            onPress={() => {
              followSaved(saved);
              onClose();
              save.reset();
            }}
          />
          <Button label="Open the route" variant="ghost" onPress={() => onOpen(saved)} />
        </View>
      ) : (
        <View style={{ gap: t.space[3] }}>
          <Text style={{ fontSize: 15, lineHeight: 22, fontFamily: t.font.family.regular, color: INK.body }}>Only you see your saved routes. Starts and finishes inside your privacy zones stay hidden.</Text>
          <TextField label="Name" value={name} onChangeText={setName} maxLength={60} returnKeyType="done" />
          {save.isError ? <InlineMessage text={routeError(save.error, 'Saved routes')} /> : null}
          <Button label="Save route" icon="check" loading={save.isPending} disabled={!name.trim()} onPress={() => save.mutate({ name: name.trim(), source: 'activity', activityId, sport })} />
        </View>
      )}
    </Sheet>
  );
}
