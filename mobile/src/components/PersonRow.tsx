import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { useMeData } from '@/features/me/queries';
import { useFollowToggle } from '@/features/social/network';
import { useTheme } from '@/theme';

import { Icon } from './Icon';
import { Avatar, PressableScale, Text } from './ui';

type Status = 'none' | 'pending' | 'following' | null;

/** A small follow pill that updates instantly and settles on the server's answer. */
export function FollowPill({ userId, status, isPrivate }: { userId: string; status: Status; isPrivate?: boolean }) {
  const t = useTheme();
  const toggle = useFollowToggle();
  const [local, setLocal] = useState<Status>(status);
  if (local === null) return null;
  const on = local !== 'none';
  return (
    <PressableScale
      accessibilityRole="button"
      accessibilityState={{ selected: on, busy: toggle.isPending }}
      accessibilityLabel={local === 'following' ? 'Following. Tap to unfollow' : local === 'pending' ? 'Requested. Tap to cancel' : 'Follow'}
      haptic="light"
      scaleTo={0.92}
      onPress={() => {
        const next = !on;
        setLocal(next ? (isPrivate ? 'pending' : 'following') : 'none');
        toggle.mutate({ userId, follow: next }, { onSuccess: (s) => setLocal(s), onError: () => setLocal(local) });
      }}
      style={[styles.pill, on ? { backgroundColor: t.colors.surfaceRaised, borderColor: t.colors.borderStrong } : { backgroundColor: t.colors.inverse, borderColor: t.colors.inverse }]}
    >
      <Text variant="caption" style={{ fontFamily: t.font.family.semibold, color: on ? t.colors.text : t.colors.onInverse }}>
        {local === 'following' ? 'Following' : local === 'pending' ? 'Requested' : 'Follow'}
      </Text>
    </PressableScale>
  );
}

/** A member in a list: avatar, name, handle, an optional line and a follow pill. */
export function PersonRow({
  person,
  line,
  status,
  followsYou,
  right,
}: {
  person: { id: string; handle: string; displayName: string; avatarUrl: string | null; isVerifiedExpert?: boolean };
  line?: string | null;
  status?: Status;
  followsYou?: boolean;
  right?: ReactNode;
}) {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  return (
    <View style={styles.row}>
      <PressableScale accessibilityRole="button" accessibilityLabel={`${person.displayName}, @${person.handle}`} onPress={() => router.push(`/users/${person.handle}`)} scaleTo={0.98} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Avatar name={person.displayName} url={person.avatarUrl} size={50} />
        <View style={{ flex: 1, gap: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Text variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
              {person.displayName}
            </Text>
            {person.isVerifiedExpert ? <Icon name="shield" size={13} color={t.colors.accentText} filled /> : null}
          </View>
          <Text variant="caption" tone="subtle" numberOfLines={1}>
            @{person.handle}
            {followsYou ? ' · Follows you' : ''}
          </Text>
          {line ? (
            <Text variant="caption" tone="muted" numberOfLines={1}>
              {line}
            </Text>
          ) : null}
        </View>
      </PressableScale>
      {right ?? (person.id !== me.id && status !== undefined ? <FollowPill userId={person.id} status={status} /> : null)}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 66, paddingVertical: 6 },
  pill: { height: 44, paddingHorizontal: 18, borderRadius: 22, borderWidth: StyleSheet.hairlineWidth, alignItems: 'center', justifyContent: 'center' },
});
