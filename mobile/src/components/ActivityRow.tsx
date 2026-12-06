import type { Activity, Units } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { distanceUnit, distanceValue, formatDuration, formatLocalDate, sportLabel } from '@/lib/format';
import { useTheme } from '@/theme';

import { Icon, type IconName } from './Icon';
import { activitySourceLabel } from './Provenance';
import { Card, IconTile, Text } from './ui';

// Each sport's icon, on the same neutral tile.
const SPORT_ICON: Record<string, IconName> = {
  run: 'zap',
  walk: 'navigation',
  hike: 'trend',
  ride: 'move',
  gym: 'dumbbell',
  yoga: 'lotus',
  swim: 'droplet',
};

export function ActivityRow({ activity, units }: { activity: Activity; units: Units }) {
  const t = useTheme();
  const router = useRouter();
  const meta = [formatLocalDate(activity.localDate), sportLabel(activity.sport), formatDuration(activity.movingSeconds || activity.elapsedSeconds)].join(' · ');
  const icon = SPORT_ICON[activity.sport] ?? 'move';
  const hasDistance = activity.distanceM > 0;
  return (
    <Card
      onPress={() => router.push(`/activity/${activity.id}`)}
      accessibilityLabel={`${activity.title}. ${meta}${hasDistance ? `, ${distanceValue(activity.distanceM, units)} ${distanceUnit(units)}` : ''}. ${activitySourceLabel(activity.source)}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: t.space[3], paddingVertical: t.space[4] }}
    >
      <IconTile icon={icon} tone="neutral" size={48} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="bodyStrong" numberOfLines={1}>
          {activity.title}
        </Text>
        <Text variant="caption" tone="subtle" numberOfLines={1}>
          {meta}
        </Text>
        <Text variant="caption" tone="subtle" numberOfLines={1}>
          {activitySourceLabel(activity.source)}
        </Text>
      </View>
      {hasDistance ? (
        <View style={{ alignItems: 'flex-end' }}>
          <Text variant="metric" style={{ fontSize: 24, lineHeight: 27 }}>
            {distanceValue(activity.distanceM, units)}
          </Text>
          <Text variant="caption" tone="subtle">
            {distanceUnit(units)}
          </Text>
        </View>
      ) : (
        <Icon name="chevronRight" size={18} color={t.colors.textSubtle} />
      )}
    </Card>
  );
}
