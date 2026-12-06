import type { UserSummary } from '@fitcraft/shared';

import { useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';

import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton } from '@/components/frost/Matte';
import { Avatar, EmptyState, ErrorState, InlineMessage, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { Hairline, useVaultType } from '@/components/vault/VaultUi';
import { useBlocks, useUnblock } from '@/features/social/network';
import { errorMessage } from '@/lib/api';

function BlockedRow({ user, first, onError }: { user: UserSummary; first: boolean; onError: (msg: string) => void }) {
  const type = useVaultType();
  const unblock = useUnblock();
  return (
    <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(200)} layout={LinearTransition}>
      {first ? null : <Hairline inset={58} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 72, paddingVertical: 12 }}>
        <Avatar name={user.displayName} url={user.avatarUrl} size={44} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={type.rowTitle}>
            {user.displayName}
          </Text>
          <Text numberOfLines={1} style={type.meta}>
            @{user.handle}
          </Text>
        </View>
        <NeuButton
          label={unblock.isPending ? 'Unblocking…' : 'Unblock'}
          height={44}
          accessibilityLabel={`Unblock ${user.displayName}`}
          disabled={unblock.isPending}
          onPress={() => unblock.mutate(user.id, { onError: (e) => onError(`Couldn't unblock ${user.displayName}: ${errorMessage(e)}`) })}
        />
      </View>
    </Animated.View>
  );
}

/** People you have blocked, with a one-tap unblock. */
export default function BlockedAccounts() {
  const type = useVaultType();
  const q = useBlocks();
  const [error, setError] = useState<string | null>(null);
  const rows = q.data ?? [];

  return (
    <FrostPage title="Blocked accounts" fallback="/settings" contentStyle={{ gap: 24 }} onRefresh={() => q.refetch()}>
      <Text style={[type.body, { paddingHorizontal: 2 }]}>
        Blocked people can&apos;t see your profile, posts or activities, and you won&apos;t see theirs. They aren&apos;t told when you block or unblock them.
      </Text>
      {error ? <InlineMessage text={error} /> : null}
      {q.isLoading ? (
        <SkeletonOut style={{ gap: 22 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading blocked accounts">
          {[0, 1, 2].map((i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Skeleton width={44} height={44} radius={22} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton width="45%" height={16} />
                <Skeleton width="30%" height={13} />
              </View>
              <Skeleton width={88} height={44} radius={22} />
            </View>
          ))}
        </SkeletonOut>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : rows.length ? (
        <View>
          {rows.map((u, i) => (
            <BlockedRow key={u.id} user={u} first={i === 0} onError={setError} />
          ))}
        </View>
      ) : (
        <EmptyState icon="shield" title="No blocked accounts" body="If you block someone from their profile, they'll appear here and you can unblock them at any time." />
      )}
    </FrostPage>
  );
}
