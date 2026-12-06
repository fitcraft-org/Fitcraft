import type { ExpertRequestState } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import { View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { CardChip } from '@/components/frost/CardParts';
import { FrostPage } from '@/components/frost/FrostPage';
import { TONE } from '@/components/frost/Matte';
import type { IconName } from '@/components/Icon';
import { Avatar, EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { Hairline, useVaultType } from '@/components/vault/VaultUi';
import { useMyExpertRequests } from '@/features/me/queries';
import { formatRelative } from '@/lib/format';

/** The request's state as a word; the meaning is carried by the text. */
const STATE: Record<ExpertRequestState, string> = {
  submitted: 'Submitted',
  reviewed: 'Reviewed',
  confirmed: 'Confirmed',
  declined: 'Declined',
};

/** The glyph beside the word: sent, seen, agreed, closed. Only Confirmed takes a colour (sage, with its tick). */
const STATE_ICON: Record<ExpertRequestState, IconName> = { submitted: 'send', reviewed: 'eye', confirmed: 'check', declined: 'close' };

const STEPS: ExpertRequestState[] = ['submitted', 'reviewed', 'confirmed'];

/** A relative time that reads mid-sentence: "yesterday", "just now", "5 h ago", "18 Nov". */
function relative(iso: string) {
  const s = formatRelative(iso);
  return /^[A-Z][a-z]+( [a-z]+)?$/.test(s) ? s.toLowerCase() : s;
}

export default function MyRequests() {
  const type = useVaultType();
  const router = useRouter();
  const q = useMyExpertRequests();
  const requests = q.data ?? [];

  return (
    <FrostPage scene="clubs" title="My requests" fallback="/experts" contentStyle={{ gap: 0 }} onRefresh={() => q.refetch()}>
      {q.isLoading ? (
        <SkeletonOut style={{ gap: 28 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading your requests">
          {[0, 1].map((i) => (
            <View key={i} style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <Skeleton width={44} height={44} radius={22} />
                <View style={{ flex: 1, gap: 8 }}>
                  <Skeleton width="50%" height={16} />
                  <Skeleton width="70%" height={13} />
                </View>
              </View>
              <Skeleton height={48} radius={12} />
            </View>
          ))}
        </SkeletonOut>
      ) : q.isError ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : requests.length ? (
        requests.map((r, index) => {
          const step = STEPS.indexOf(r.state);
          return (
            <Enter key={r.id} index={index}>
              {index ? <Hairline /> : null}
              <View style={{ gap: 14, paddingVertical: 20 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Avatar name={r.expert.displayName} url={r.expert.avatarUrl} size={44} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text numberOfLines={1} style={type.rowTitle}>
                      {r.expert.displayName}
                    </Text>
                    <Text numberOfLines={1} style={type.meta}>
                      Sent {relative(r.createdAt)} · updated {relative(r.updatedAt)}
                    </Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <CardChip label={STATE[r.state]} icon={STATE_ICON[r.state]} tone={r.state === 'confirmed' ? 'reward' : undefined} accessibilityLabel={`Status: ${STATE[r.state]}`} />
                  {r.state !== 'declined' ? (
                    <View style={{ flex: 1, flexDirection: 'row', gap: 4 }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                      {STEPS.map((s, i) => (
                        <View key={s} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? TONE.social.ink : 'rgba(255,255,255,0.08)' }} />
                      ))}
                    </View>
                  ) : null}
                </View>
                <Text numberOfLines={4} style={type.body}>
                  {r.question}
                </Text>
                {r.responseNote ? (
                  <View style={{ gap: 4, paddingLeft: 14, borderLeftWidth: 2, borderLeftColor: 'rgba(255,255,255,0.16)' }}>
                    <Text style={[type.label, { color: INK.muted }]}>Reply</Text>
                    <Text style={type.body}>{r.responseNote}</Text>
                  </View>
                ) : null}
              </View>
            </Enter>
          );
        })
      ) : (
        <EmptyState icon="send" title="No requests yet" body="Ask a verified expert a question. It's a request, not a booking: nothing is paid in the app." action={{ label: 'Find an expert', onPress: () => router.replace('/experts') }} />
      )}
    </FrostPage>
  );
}
