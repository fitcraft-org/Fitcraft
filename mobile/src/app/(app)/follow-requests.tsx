import { Alert, View } from 'react-native';
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { PersonRow } from '@/components/PersonRow';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useAnswerFollowRequest, useFollowRequests } from '@/features/social/network';
import { flattenPages } from '@/features/social/queries';
import { errorMessage } from '@/lib/api';
import { formatRelative } from '@/lib/format';
import { useTheme } from '@/theme';

/** Request rows while the list loads: a person, then the two answers. */
function RequestsSkeleton() {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading follow requests" style={{ gap: 26 }}>
      {Array.from({ length: 3 }, (_, i) => (
        <View key={i} style={{ gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Skeleton width={50} height={50} radius={25} />
            <View style={{ flex: 1, gap: 8 }}>
              <Skeleton width="48%" height={15} />
              <Skeleton width="30%" height={13} />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Skeleton height={46} radius={23} style={{ flex: 1 }} />
            <Skeleton height={46} radius={23} style={{ flex: 1 }} />
          </View>
        </View>
      ))}
    </SkeletonOut>
  );
}

/** People asking to follow your private account. */
export default function FollowRequestsScreen() {
  const t = useTheme();
  const requests = useFollowRequests();
  const answer = useAnswerFollowRequest();
  const rows = flattenPages(requests.data);
  const reply = (userId: string, accept: boolean) => answer.mutate({ userId, accept }, { onError: (e) => Alert.alert(accept ? "Couldn't accept" : "Couldn't decline", errorMessage(e)) });

  return (
    <FrostPage scene="profile" title="Follow requests" titleIcon="userCheck" fallback="/you" onRefresh={() => requests.refetch()} contentStyle={{ gap: 22 }}>
      {requests.isLoading ? (
        <RequestsSkeleton />
      ) : requests.isError && !rows.length ? (
        <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
      ) : !rows.length ? (
        <EmptyState icon="userCheck" title="No requests" body="When someone asks to follow your private account, you'll see them here." />
      ) : (
        <>
          <Enter style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 2 }}>
            <View style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.social.soft }}>
              <Icon name="users" size={19} color={TONE.social.ink} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text accessibilityRole="header" style={{ fontSize: 19, lineHeight: 25, fontFamily: t.font.family.semibold, color: INK.title }}>
                {rows.length === 1 ? '1 person wants to follow you' : `${rows.length} people want to follow you`}
              </Text>
              <Text style={{ fontSize: 14, lineHeight: 19, fontFamily: t.font.family.meta, color: INK.meta }}>Accepting lets them see your sessions and posts.</Text>
            </View>
          </Enter>
          <Enter index={1}>
            {rows.map((item, i) => {
              const mine = answer.isPending && answer.variables?.userId === item.id;
              return (
                <Animated.View key={item.id} exiting={FadeOut.duration(200)} layout={LinearTransition} style={[{ paddingVertical: 14, gap: 10 }, i ? { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' } : null]}>
                  <PersonRow person={item} line={`Asked ${formatRelative(item.requestedAt)}`} right={<View />} />
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <NeuButton
                      label={mine && answer.variables?.accept ? 'Accepting…' : 'Accept'}
                      icon="check"
                      height={46}
                      disabled={answer.isPending}
                      accessibilityLabel={`Accept ${item.displayName}`}
                      onPress={() => reply(item.id, true)}
                      style={{ flex: 1 }}
                    />
                    <NeuButton
                      label={mine && !answer.variables?.accept ? 'Declining…' : 'Decline'}
                      height={46}
                      disabled={answer.isPending}
                      accessibilityLabel={`Decline ${item.displayName}`}
                      onPress={() => reply(item.id, false)}
                      style={{ flex: 1 }}
                    />
                  </View>
                </Animated.View>
              );
            })}
          </Enter>
        </>
      )}
    </FrostPage>
  );
}
