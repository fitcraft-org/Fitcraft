import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton, NeuSegment } from '@/components/frost/Matte';
import { PersonRow } from '@/components/PersonRow';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useMeData } from '@/features/me/queries';
import { useConnections, useRemoveFollower } from '@/features/social/network';
import { flattenPages } from '@/features/social/queries';
import { ApiError, errorMessage } from '@/lib/api';
import { pluralize } from '@/lib/format';
import { useTheme } from '@/theme';

type Tab = 'followers' | 'following';
const TABS: { key: Tab; label: string }[] = [
  { key: 'followers', label: 'Followers' },
  { key: 'following', label: 'Following' },
];

/** People rows while the list loads: an avatar, a name and a handle each. */
function PeopleSkeleton() {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading people">
      {Array.from({ length: 6 }, (_, i) => (
        <View key={i} style={{ minHeight: 74, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Skeleton width={50} height={50} radius={25} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width="48%" height={15} />
            <Skeleton width="30%" height={13} />
          </View>
        </View>
      ))}
    </SkeletonOut>
  );
}

/** Followers and following for any member whose lists you may see. */
export default function ConnectionsScreen() {
  const t = useTheme();
  const router = useRouter();
  const me = useMeData();
  const params = useLocalSearchParams<{ userId: string; tab?: Tab; name?: string }>();
  const [tab, setTab] = useState<Tab>(params.tab === 'following' ? 'following' : 'followers');
  const list = useConnections(params.userId, tab);
  const remove = useRemoveFollower();
  const own = params.userId === me.id;
  const rows = flattenPages(list.data);
  const isPrivate = list.error instanceof ApiError && list.error.code === 'private_profile';

  const body = () => {
    if (list.isLoading) return <PeopleSkeleton />;
    if (isPrivate) return <EmptyState icon="lock" title="This account is private" body="Only approved followers can see who they follow and who follows them." />;
    if (list.isError && !rows.length) return <ErrorState error={list.error} onRetry={() => void list.refetch()} />;
    if (!rows.length)
      return (
        <EmptyState
          icon="users"
          title={tab === 'followers' ? 'No followers yet' : 'Not following anyone yet'}
          body={own ? 'Find people from your clubs or search by name.' : undefined}
          action={own ? { label: 'Browse clubs', onPress: () => router.push('/clubs') } : undefined}
        />
      );
    return (
      <View>
        <Enter>
          <Text style={{ marginHorizontal: 2, marginBottom: 6, fontSize: 14, lineHeight: 19, fontFamily: t.font.family.meta, color: INK.meta }}>
            {tab === 'followers' ? (own ? 'People who follow you' : 'People who follow them') : own ? 'People you follow' : 'People they follow'}
            {list.hasNextPage ? '' : ` · ${pluralize(rows.length, 'person', 'people')}`}
          </Text>
        </Enter>
        {rows.map((item, i) => {
          const removing = remove.isPending && remove.variables === item.id;
          return (
            <Enter key={item.id} index={Math.min(i + 1, 9)} style={[{ paddingVertical: 4 }, i ? { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' } : null]}>
              <PersonRow
                person={item}
                line={item.bio}
                status={item.followStatus}
                followsYou={item.followsYou}
                right={
                  own && tab === 'followers' ? (
                    <NeuButton
                      label={removing ? 'Removing…' : 'Remove'}
                      height={44}
                      disabled={remove.isPending}
                      accessibilityLabel={`Remove ${item.displayName} from your followers`}
                      onPress={() =>
                        Alert.alert(`Remove ${item.displayName}?`, "They won't be told. They can follow you again unless your account is private.", [
                          { text: 'Cancel', style: 'cancel' },
                          { text: 'Remove', style: 'destructive', onPress: () => remove.mutate(item.id, { onError: (e) => Alert.alert("Couldn't remove", errorMessage(e)) }) },
                        ])
                      }
                    />
                  ) : undefined
                }
              />
            </Enter>
          );
        })}
        {list.hasNextPage ? <NeuButton label={list.isFetchingNextPage ? 'Loading more…' : 'Show more people'} height={52} disabled={list.isFetchingNextPage} onPress={() => void list.fetchNextPage()} style={{ marginTop: 18 }} /> : null}
      </View>
    );
  };

  return (
    <FrostPage scene="profile" title={own ? 'Your connections' : (params.name ?? 'Connections')} titleIcon="users" fallback="/you" onRefresh={() => list.refetch()} contentStyle={{ gap: 22 }}>
      <Enter>
        <NeuSegment accessibilityLabel="Connections" value={tab} onChange={setTab} options={TABS} height={46} />
      </Enter>
      {body()}
    </FrostPage>
  );
}
