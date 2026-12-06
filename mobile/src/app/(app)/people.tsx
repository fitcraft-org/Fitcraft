import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { Icon } from '@/components/Icon';
import { PersonRow } from '@/components/PersonRow';
import { EmptyState, Enter, ErrorState, PressableScale, Skeleton, SkeletonOut, Text, TextField } from '@/components/ui';
import { Hairline, useVaultType } from '@/components/vault/VaultUi';
import { useSuggestedPeople } from '@/features/social/network';
import { useUserSearch } from '@/features/social/queries';

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** The shape of a list of people while it loads. */
function PeopleSkeleton({ count }: { count: number }) {
  return (
    <SkeletonOut style={{ gap: 20, paddingTop: 6 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading people">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Skeleton width={50} height={50} radius={25} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width="45%" height={16} />
            <Skeleton width="30%" height={13} />
          </View>
        </View>
      ))}
    </SkeletonOut>
  );
}

/** "People you may know", shown while the search box is empty. */
function Suggestions() {
  const type = useVaultType();
  const q = useSuggestedPeople();
  if (q.isLoading) return <PeopleSkeleton count={4} />;
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} title="Couldn't load suggestions" />;
  if (!q.data?.length) {
    return <EmptyState icon="search" title="Find your people" body="Search by name or @handle to follow friends, training partners and experts." />;
  }
  return (
    <Section title="People you may know">
      <Text style={[type.meta, { marginTop: -8, marginHorizontal: 2 }]}>From your clubs, people you follow and verified experts.</Text>
      <View>
        {q.data.map((p, i) => (
          <Enter key={p.id} index={i + 1}>
            {i ? <Hairline inset={62} /> : null}
            <PersonRow person={p} line={p.reasonText} status={p.followStatus} />
          </Enter>
        ))}
      </View>
    </Section>
  );
}

/** Find members by name or @handle. */
export default function People() {
  const type = useVaultType();
  const [q, setQ] = useState('');
  const term = useDebounced(q, 300);
  const results = useUserSearch(term);
  const typing = q.trim().length > 0;
  const searching = term.trim().length >= 2;
  const data = searching && typing ? (results.data ?? []) : [];

  return (
    <FrostPage scene="explore" title="Find people" fallback="/explore" keyboard contentStyle={{ gap: 28 }}>
      <TextField
        label="Search people"
        value={q}
        onChangeText={setQ}
        placeholder="Name or @handle"
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        right={
          results.isFetching && searching ? (
            <ActivityIndicator color={INK.meta} />
          ) : typing ? (
            <PressableScale accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQ('')} hitSlop={14} haptic="selection">
              <Icon name="close" size={18} color={INK.meta} />
            </PressableScale>
          ) : (
            <Icon name="search" size={18} color={INK.meta} />
          )
        }
      />
      {!typing ? (
        <Suggestions />
      ) : q.trim().length < 2 ? (
        <Text style={[type.body, { marginHorizontal: 2 }]}>Type at least 2 letters to search.</Text>
      ) : !searching || results.isLoading ? (
        <PeopleSkeleton count={3} />
      ) : results.isError ? (
        <ErrorState error={results.error} onRetry={() => void results.refetch()} />
      ) : data.length ? (
        <View style={{ gap: 6 }}>
          <Text accessibilityLiveRegion="polite" style={[type.meta, { marginHorizontal: 2 }]}>
            {data.length === 1 ? '1 person' : `${data.length} people`}
          </Text>
          <View>
            {data.map((item, index) => (
              <Enter key={item.id} index={index}>
                {index ? <Hairline inset={62} /> : null}
                <PersonRow person={item} line={item.isVerifiedExpert ? 'Verified expert' : null} right={<Icon name="chevronRight" size={16} color={INK.faint} />} />
              </Enter>
            ))}
          </View>
        </View>
      ) : (
        <EmptyState icon="users" title="No one found" body={`No members match “${term.trim()}”. Try a first name or check the spelling of the handle.`} />
      )}
    </FrostPage>
  );
}
