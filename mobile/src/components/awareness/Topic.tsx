import { AWARENESS_FILTER_LABEL, AWARENESS_FILTERS, AWARENESS_NOTICE, AWARENESS_SECTION_LABEL, type AwarenessCard, type AwarenessFilter, type AwarenessTopic } from '@fitcraft/shared';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { INK, Section } from '@/components/activity/Parts';
import { ACCENT, GlassCard, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { mmss } from '@/components/media/ClockPlayer';
import { Enter, PressableScale, Text } from '@/components/ui';
import { useTheme } from '@/theme';

import { ChoiceChips, FeaturedCard, ItemList, openSource, PerspectiveNote, PlanCard, RedFlags, ResearchCard } from './Parts';

/** Opens an item: video, conference, podcast or recipe (research opens its original). */
export function useOpenItem() {
  const router = useRouter();
  return (c: AwarenessCard, at?: number) => {
    if (c.kind === 'research') return openSource(c.source?.url);
    router.push({ pathname: '/awareness/item/[id]', params: at ? { id: c.id, at: String(at) } : { id: c.id } });
  };
}

const FILTER_OPTIONS = AWARENESS_FILTERS.map((f) => ({ key: f, label: AWARENESS_FILTER_LABEL[f] }));

/** All · Videos · Research · Podcasts · Recipes. */
export function FilterChips({ value, onChange }: { value: AwarenessFilter; onChange: (f: AwarenessFilter) => void }) {
  return <ChoiceChips options={FILTER_OPTIONS} value={value} onChange={onChange} label="Show" />;
}

const show = (filter: AwarenessFilter, kind: 'videos' | 'research' | 'podcasts' | 'recipes') => filter === 'all' || filter === kind;

/** False for a topic experts haven't filled yet: it's shown as in preparation, without filters. */
export function topicHasContent(t: AwarenessTopic) {
  return !!(t.medicine.length || t.research.length || t.ayurveda.length || t.yoga.length || t.foodScience.length || t.recipes.length || t.podcast || t.plan || t.redFlags.length);
}

/** "View source" / "Read study": the original, in the in-app browser. */
export function SourceLink({ label, url }: { label: string; url: string }) {
  const t = useTheme();
  return (
    <PressableScale accessibilityRole="link" accessibilityLabel={label} onPress={() => openSource(url)} haptic="selection" hitSlop={10} style={{ minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 2 }}>
      <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: t.font.family.semibold, color: ACCENT.ink }}>{label}</Text>
      <Icon name="arrowUpRight" size={13} color={ACCENT.ink} />
    </PressableScale>
  );
}

/**
 * A curated topic, in the order of the handoff: modern medicine first, when
 * to see a doctor, the evidence, traditional perspectives (labelled), food
 * science, the podcast chapter that answers it, recipes, and last a FitCraft
 * transformation plan. Sections slide in one after another.
 */
export function TopicResults({ topic, filter }: { topic: AwarenessTopic; filter: AwarenessFilter }) {
  const t = useTheme();
  const open = useOpenItem();
  const [lead, ...moreMedicine] = topic.medicine;
  const podcast = topic.podcast;
  const chapter = podcast?.chapter ?? null;
  const viewSource = (c: AwarenessCard) => (c.source?.url ? <SourceLink label="View source" url={c.source.url} /> : null);
  const blocks: { key: string; node: ReactNode }[] = [];

  blocks.push({
    key: 'head',
    node: (
      <View style={{ gap: 8, paddingHorizontal: 2 }}>
        <Text accessibilityRole="header" style={{ fontSize: 30, lineHeight: 36, letterSpacing: -0.5, fontFamily: t.font.family.semibold, color: INK.title }}>
          {topic.title}
        </Text>
        <Text style={{ fontSize: 16, lineHeight: 23, color: INK.body }}>{topic.summary}</Text>
      </View>
    ),
  });

  const filled = topicHasContent(topic);
  if (!filled) {
    blocks.push({
      key: 'prep',
      node: (
        <GlassCard radius={28} tone="calm" style={{ padding: 22, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Icon name="clock" size={18} color={TONE.calm.ink} />
            <Text accessibilityRole="header" style={{ fontSize: 18, lineHeight: 23, fontFamily: t.font.family.semibold, color: INK.title }}>
              In preparation
            </Text>
          </View>
          <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body }}>FitCraft's experts are still reviewing videos and research on this topic. It will appear here once it's ready.</Text>
        </GlassCard>
      ),
    });
  }

  if (show(filter, 'videos') && lead) {
    blocks.push({
      key: 'medicine',
      node: (
        <Section title={AWARENESS_SECTION_LABEL.medicine}>
          <FeaturedCard c={lead} onPress={() => open(lead)} label={`${lead.speaker?.role ?? 'Specialist'} · Specialist video`} tone="calm" />
          {moreMedicine.length ? <ItemList items={moreMedicine} onOpen={(c) => open(c)} /> : null}
        </Section>
      ),
    });
  }

  if (filter === 'all' && topic.redFlags.length) blocks.push({ key: 'flags', node: <RedFlags items={topic.redFlags} /> });

  if (show(filter, 'research') && topic.research.length) {
    blocks.push({
      key: 'research',
      node: (
        <Section title="Research & guidance">
          <View>
            {topic.research.map((c, i) => (
              <View key={c.id} style={{ borderTopWidth: i ? 1 : 0, borderColor: 'rgba(255,255,255,0.06)' }}>
                <ResearchCard c={c} />
              </View>
            ))}
          </View>
        </Section>
      ),
    });
  }

  if (show(filter, 'videos') && topic.ayurveda.length) {
    blocks.push({
      key: 'ayurveda',
      node: (
        <Section title={AWARENESS_SECTION_LABEL.ayurveda}>
          <ItemList items={topic.ayurveda} onOpen={(c) => open(c)} trailing={viewSource} />
          <PerspectiveNote />
        </Section>
      ),
    });
  }

  if (show(filter, 'videos') && topic.yoga.length) {
    blocks.push({
      key: 'yoga',
      node: (
        <Section title={AWARENESS_SECTION_LABEL.yoga}>
          <ItemList items={topic.yoga} onOpen={(c) => open(c)} trailing={viewSource} />
          <PerspectiveNote />
        </Section>
      ),
    });
  }

  if ((show(filter, 'videos') || filter === 'research') && topic.foodScience.length) {
    blocks.push({
      key: 'food',
      node: (
        <Section title={AWARENESS_SECTION_LABEL.food_science}>
          <ItemList items={topic.foodScience} onOpen={(c) => open(c)} trailing={(c) => (c.study?.url ? <SourceLink label="Read study" url={c.study.url} /> : null)} />
        </Section>
      ),
    });
  }

  if (show(filter, 'podcasts') && podcast) {
    blocks.push({
      key: 'podcast',
      node: (
        <Section title="FitCraft Podcast">
          <ItemList
            items={[podcast.episode]}
            onOpen={(c) => open(c, chapter?.atSeconds)}
            trailing={() =>
              chapter ? (
                <PressableScale accessibilityRole="button" accessibilityLabel={`Play the chapter: ${chapter.title}`} onPress={() => open(podcast.episode, chapter.atSeconds)} haptic="light" hitSlop={10} style={{ minHeight: 28, flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2, alignSelf: 'flex-start' }}>
                  <Icon name="play" size={12} color={ACCENT.ink} filled />
                  <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: t.font.family.semibold, color: ACCENT.ink }}>Play chapter · {mmss(chapter.atSeconds)}</Text>
                </PressableScale>
              ) : null
            }
          />
          {chapter ? <Text style={{ marginHorizontal: 2, fontSize: 14, lineHeight: 20, color: INK.meta }}>The chapter that answers this: “{chapter.title}”.</Text> : null}
        </Section>
      ),
    });
  }

  if (show(filter, 'recipes') && topic.recipes.length) {
    blocks.push({
      key: 'recipes',
      node: (
        <Section title={AWARENESS_SECTION_LABEL.dietitians}>
          <View style={{ gap: 14 }}>
            {topic.recipes.map((c) => (
              <FeaturedCard key={c.id} c={c} onPress={() => open(c)} label={`${c.speaker?.role ?? 'Dietitian'} · Recipe`} />
            ))}
          </View>
        </Section>
      ),
    });
  }

  if (filter === 'all' && topic.plan) {
    blocks.push({
      key: 'plan',
      node: (
        <Section title="Transformation plans">
          <PlanCard plan={topic.plan} />
        </Section>
      ),
    });
  }

  return (
    <View style={{ gap: 34 }}>
      {blocks.map((b, i) => (
        <Enter key={b.key} index={i}>
          {b.node}
        </Enter>
      ))}
      {filled && filter !== 'all' && blocks.length === 1 ? <Text style={{ marginHorizontal: 2, fontSize: 15, lineHeight: 21, color: INK.muted }}>Nothing of this kind for this topic yet. Choose All to see everything.</Text> : null}
      <Text style={{ marginHorizontal: 2, fontSize: 13, lineHeight: 19, color: INK.meta }}>{AWARENESS_NOTICE}</Text>
    </View>
  );
}

/** Nothing curated yet: keep the text editable, offer the closest topics. */
export function NoMatch({ query, suggestions, onPick }: { query: string; suggestions: { slug: string; title: string }[]; onPick: (title: string) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: 16, paddingHorizontal: 2 }}>
      <Text accessibilityRole="header" style={{ fontSize: 26, lineHeight: 32, letterSpacing: -0.4, fontFamily: t.font.family.semibold, color: INK.title }}>
        No curated topic for “{query}” yet
      </Text>
      <Text style={{ fontSize: 15, lineHeight: 22, color: INK.body }}>Try other words for it, or one of these. FitCraft adds topics as experts review them.</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {suggestions.map((s) => (
          <NeuButton key={s.slug} label={s.title} height={44} onPress={() => onPick(s.title)} />
        ))}
      </View>
      <Text style={{ fontSize: 13, lineHeight: 19, color: INK.meta }}>{AWARENESS_NOTICE}</Text>
    </View>
  );
}
