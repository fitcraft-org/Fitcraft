import type { AwarenessFilter } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { FilterChips, topicHasContent, TopicResults } from '@/components/awareness/Topic';
import { FrostPage } from '@/components/frost/FrostPage';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut } from '@/components/ui';
import { useAwarenessTopic } from '@/features/awareness/queries';

/** A curated topic on its own screen (from "More on this" on an item). */
export default function AwarenessTopicScreen() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const q = useAwarenessTopic(String(slug ?? ''));
  const [filter, setFilter] = useState<AwarenessFilter>('all');

  return (
    <FrostPage scene="awareness" title="Awareness" fallback="/" onRefresh={() => q.refetch()}>
      {q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.isLoading ? (
        <SkeletonOut style={{ gap: 16 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this topic">
          <Skeleton width="60%" height={30} />
          <Skeleton height={16} />
          <Skeleton width="85%" height={16} />
          <Skeleton height={290} radius={28} style={{ marginTop: 12 }} />
          <Skeleton height={72} radius={16} />
          <Skeleton height={72} radius={16} />
        </SkeletonOut>
      ) : null}
      {q.isSuccess && !q.data ? (
        <EmptyState icon="document" title="This topic isn't here" body="It may have been updated or removed." action={{ label: 'Go back', onPress: () => (router.canGoBack() ? router.back() : router.replace('/')) }} />
      ) : null}
      {q.data ? (
        <Enter style={{ gap: 18 }}>
          {topicHasContent(q.data) ? <FilterChips value={filter} onChange={setFilter} /> : null}
          <TopicResults topic={q.data} filter={filter} />
        </Enter>
      ) : null}
    </FrostPage>
  );
}
