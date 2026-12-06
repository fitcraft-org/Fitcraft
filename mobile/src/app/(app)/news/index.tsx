import { useRouter } from 'expo-router';
import { useState } from 'react';

import { INK } from '@/components/activity/Parts';
import { ChoiceChips } from '@/components/awareness/Parts';
import { NewsLead, NewsList } from '@/components/awareness/News';
import { FrostPage } from '@/components/frost/FrostPage';
import { EmptyState, Enter, Text } from '@/components/ui';
import { ARTICLES, NEWS_TOPICS, type Article, type NewsTopic } from '@/features/news/articles';

const TOPICS: { key: NewsTopic | 'All'; label: string }[] = [{ key: 'All', label: 'All' }, ...NEWS_TOPICS.map((k) => ({ key: k, label: k }))];

/** Guides from FitCraft: short guides, newest first, by topic. */
export default function NewsScreen() {
  const router = useRouter();
  const [topic, setTopic] = useState<NewsTopic | 'All'>('All');
  const list = topic === 'All' ? ARTICLES : ARTICLES.filter((a) => a.topic === topic);
  const [lead, ...rest] = list;
  const open = (a: Article) => router.push({ pathname: '/news/[slug]', params: { slug: a.slug } });

  return (
    <FrostPage scene="awareness" title="Guides from FitCraft" fallback="/">
      <Enter>
        <Text style={{ marginHorizontal: 2, fontSize: 16, lineHeight: 23, color: INK.body }}>Short guides from FitCraft on training, food, yoga, sleep and the mind, each following named public sources.</Text>
      </Enter>
      <Enter index={1}>
        <ChoiceChips options={TOPICS} value={topic} onChange={setTopic} label="Topic" />
      </Enter>
      {/* Keyed by topic: choosing one fades its guides in. */}
      <Enter key={`lead-${topic}`} index={2}>
        {lead ? <NewsLead a={lead} onPress={() => open(lead)} /> : <EmptyState icon="document" title="No guides on this yet" body="Choose All to see every guide." action={{ label: 'All guides', onPress: () => setTopic('All') }} />}
      </Enter>
      {rest.length ? (
        <Enter key={`rest-${topic}`} index={3}>
          <NewsList items={rest} onOpen={open} />
        </Enter>
      ) : null}
      <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 19, color: INK.meta }}>General guidance, not medical advice. If you have a health condition, check with your doctor first.</Text>
    </FrostPage>
  );
}
