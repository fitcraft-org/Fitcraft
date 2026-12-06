import type { UserSummary } from '@fitcraft/shared';
import { View } from 'react-native';

import { useTheme } from '@/theme';

import { PressableScale } from './Motion';
import { Avatar } from './Overlay';
import { Text } from './Text';

/** Overlapping avatars with an optional "+n" chip, e.g. club members or mutual followers. */
export function AvatarStack({ people, size = 28, max = 4, extra = 0 }: { people: Pick<UserSummary, 'id' | 'displayName' | 'avatarUrl'>[]; size?: number; max?: number; extra?: number }) {
  const t = useTheme();
  const shown = people.slice(0, max);
  const more = extra + Math.max(0, people.length - max);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }} accessible={false}>
      {shown.map((p, i) => (
        <View key={p.id} style={{ marginLeft: i === 0 ? 0 : -size * 0.32, borderRadius: size, borderWidth: 2, borderColor: t.colors.surface }}>
          <Avatar name={p.displayName} url={p.avatarUrl} size={size} />
        </View>
      ))}
      {more > 0 ? (
        <View style={{ marginLeft: -size * 0.32, height: size + 4, minWidth: size + 4, paddingHorizontal: 6, borderRadius: size, borderWidth: 2, borderColor: t.colors.surface, backgroundColor: t.colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' }}>
          <Text variant="caption" style={{ fontSize: 11, lineHeight: 14, fontFamily: t.font.family.semibold, color: t.colors.textMuted, fontVariant: ['tabular-nums'] }}>
            +{more > 99 ? '99' : more}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Round avatar with a label underneath, for horizontal people rows. `active` adds the accent ring. */
export function PersonBubble({ name, url, label, active, onPress, size = 62 }: { name: string; url?: string | null; label: string; active?: boolean; onPress?: () => void; size?: number }) {
  const t = useTheme();
  return (
    <PressableScale accessibilityRole="button" accessibilityLabel={label} onPress={onPress} haptic="selection" scaleTo={0.92} style={{ alignItems: 'center', gap: 6, width: size + 10 }}>
      <Avatar name={name} url={url} size={size} ring={active} />
      <Text variant="caption" numberOfLines={1} style={{ color: t.colors.textMuted, fontFamily: t.font.family.medium }}>
        {label}
      </Text>
    </PressableScale>
  );
}
