import { AWARENESS_NOTICE, AWARENESS_SECTION_LABEL, AWARENESS_SECTIONS, PERSPECTIVE_SECTIONS, type AwarenessSection } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { INK } from '@/components/activity/Parts';
import { ChoiceChips, ItemList, PerspectiveNote } from '@/components/awareness/Parts';
import { useOpenItem } from '@/components/awareness/Topic';
import { FrostPage } from '@/components/frost/FrostPage';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useAwarenessSection } from '@/features/awareness/queries';

/** One calm line on who speaks in each section. */
const INTRO: Record<AwarenessSection, string> = {
  medicine: 'Specialists explain conditions, tests and treatment in plain words.',
  ayurveda: 'Ayurveda practitioners share a traditional perspective on everyday health.',
  yoga: 'Yoga teachers explain practices and the breath, as a traditional perspective.',
  food_science: 'Food scientists explain how food works, with the studies behind it.',
  dietitians: 'Dietitians share everyday recipes and why they help.',
};

const isSection = (s: string | undefined): s is AwarenessSection => !!s && (AWARENESS_SECTIONS as readonly string[]).includes(s);

/** Everything in one expert section, narrowed by topic. */
export default function AwarenessSectionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ section: string }>();
  const section = isSection(params.section) ? params.section : null;
  const [topic, setTopic] = useState<string>('all');
  const q = useAwarenessSection(section, topic === 'all' ? null : topic);
  const open = useOpenItem();
  const topics = q.data?.topics ?? [];

  if (!section) {
    return (
      <FrostPage scene="awareness" title="Awareness" fallback="/">
        <EmptyState icon="document" title="This section isn't here" body="Go back to Awareness to browse every section." action={{ label: 'Go back', onPress: () => (router.canGoBack() ? router.back() : router.replace('/')) }} />
      </FrostPage>
    );
  }

  return (
    <FrostPage scene="awareness" title={AWARENESS_SECTION_LABEL[section]} fallback="/" onRefresh={() => q.refetch()}>
      <Enter>
        <Text style={{ marginHorizontal: 2, fontSize: 16, lineHeight: 23, color: INK.body }}>{INTRO[section]}</Text>
      </Enter>
      {topics.length ? (
        <Enter index={1}>
          <ChoiceChips options={[{ key: 'all', label: 'All topics' }, ...topics.map((tp) => ({ key: tp.slug, label: tp.title }))]} value={topic} onChange={setTopic} label="Topic" />
        </Enter>
      ) : null}
      {q.isError && !q.data ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.isLoading ? (
        <SkeletonOut style={{ gap: 20, marginTop: 8 }} accessible accessibilityRole="progressbar" accessibilityLabel="Loading this section">
          {Array.from({ length: 5 }, (_, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <Skeleton width={112} height={72} radius={16} />
              <View style={{ flex: 1, gap: 8 }}>
                <Skeleton height={16} />
                <Skeleton width="60%" height={14} />
              </View>
            </View>
          ))}
        </SkeletonOut>
      ) : null}
      {q.data && !q.data.items.length ? (
        <EmptyState icon="document" title="Nothing here yet" body="FitCraft adds to each section as experts review new work." action={topic !== 'all' ? { label: 'All topics', onPress: () => setTopic('all') } : undefined} />
      ) : null}
      {q.data?.items.length ? (
        <Enter index={2} style={{ opacity: q.isPlaceholderData ? 0.6 : 1 }}>
          <ItemList items={q.data.items} onOpen={(c) => open(c)} />
        </Enter>
      ) : null}
      {PERSPECTIVE_SECTIONS.includes(section) ? <PerspectiveNote /> : null}
      <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 19, color: INK.meta }}>{AWARENESS_NOTICE}</Text>
    </FrostPage>
  );
}
