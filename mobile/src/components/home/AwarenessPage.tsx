import { AWARENESS_NOTICE, AWARENESS_SECTION_LABEL, normaliseConcern, PERSPECTIVE_SECTIONS, type AwarenessFilter, type AwarenessHome } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Keyboard, Pressable, RefreshControl, ScrollView, View, type ScrollViewInstance, type TextInputInstance } from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition, ReduceMotion } from 'react-native-reanimated';

import { INK, Section } from '@/components/activity/Parts';
import { FeaturedCard, ItemList, PerspectiveNote, SearchBar } from '@/components/awareness/Parts';
import { NewsLead, NewsList } from '@/components/awareness/News';
import { FilterChips, NoMatch, topicHasContent, TopicResults, useOpenItem } from '@/components/awareness/Topic';
import { ACCENT } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Enter, ErrorState, PressableScale, Skeleton, Text } from '@/components/ui';
import { awarenessKeys, useAwarenessHome, useAwarenessSearch, useRecentSearches } from '@/features/awareness/queries';
import { ARTICLES, type Article } from '@/features/news/articles';
import { useTheme } from '@/theme';

/** A wrap of quiet chips; each starts a search. */
function Chips({ items, onPick }: { items: string[]; onPick: (q: string) => void }) {
  const t = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {items.map((q) => (
        <Pressable
          key={q}
          accessibilityRole="button"
          accessibilityLabel={`Search ${q}`}
          hitSlop={{ top: 4, bottom: 4 }}
          onPress={() => onPick(q)}
          style={({ pressed }) => ({ height: 40, paddingHorizontal: 16, borderRadius: 20, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', backgroundColor: pressed ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.03)' })}
        >
          <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: t.font.family.regular, color: INK.body }}>{q}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function Label({ children }: { children: string }) {
  const t = useTheme();
  return (
    <Text accessibilityRole="header" style={{ fontSize: 16, lineHeight: 21, fontFamily: t.font.family.semibold, color: INK.title }}>
      {children}
    </Text>
  );
}

/** Loading: three list rows in the shape of the real ones. */
function ListSkeleton() {
  return (
    <View style={{ gap: 16, marginTop: 4 }}>
      {Array.from({ length: 3 }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Skeleton width={112} height={72} radius={16} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton height={16} />
            <Skeleton width="60%" height={14} />
          </View>
        </View>
      ))}
    </View>
  );
}

/** While searching: what you typed as a search, recent searches (this phone only) and popular topics. */
function Suggestions({ text, recent, popular, onPick, onClearRecent }: { text: string; recent: string[]; popular: string[]; onPick: (q: string) => void; onClearRecent: () => void }) {
  const t = useTheme();
  const typed = text.trim();
  const n = normaliseConcern(typed);
  const match = (q: string) => !n || normaliseConcern(q).includes(n);
  const r = recent.filter(match);
  const p = popular.filter((q) => match(q) && !r.includes(q));
  return (
    <Animated.View entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)} style={{ gap: 28 }}>
      {typed ? (
        <PressableScale accessibilityRole="button" accessibilityLabel={`Search ${typed}`} onPress={() => onPick(typed)} haptic="light" scaleTo={0.985} style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 2 }}>
          <Icon name="search" size={18} color={ACCENT.ink} />
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, lineHeight: 22, fontFamily: t.font.family.medium, color: INK.title }}>
            Search “{typed}”
          </Text>
          <Icon name="arrowRight" size={16} color={INK.muted} />
        </PressableScale>
      ) : null}
      {r.length ? (
        <View style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 2 }}>
            <Label>Recent</Label>
            <Pressable accessibilityRole="button" accessibilityLabel="Clear recent searches" hitSlop={14} onPress={onClearRecent}>
              <Text style={{ fontSize: 14, lineHeight: 18, fontFamily: t.font.family.medium, color: ACCENT.ink }}>Clear</Text>
            </Pressable>
          </View>
          <Chips items={r} onPick={onPick} />
        </View>
      ) : null}
      {p.length ? (
        <View style={{ gap: 14 }}>
          <View style={{ paddingHorizontal: 2 }}>
            <Label>Popular topics</Label>
          </View>
          <Chips items={p} onPick={onPick} />
        </View>
      ) : null}
      {!typed && !r.length && !p.length ? <Text style={{ marginHorizontal: 2, fontSize: 15, lineHeight: 22, color: INK.muted }}>Type a symptom, a condition or a question, like hair fall or poor sleep.</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8, marginHorizontal: 2 }}>
        <Icon name="lock" size={14} color={INK.meta} />
        <Text style={{ flex: 1, fontSize: 13, lineHeight: 19, color: INK.meta }}>Searches are never saved to your account. Recent searches stay on this phone.</Text>
      </View>
    </Animated.View>
  );
}

/**
 * Browse (empty search): conferences and podcasts, FitCraft's guides, then
 * the expert sections. The guides are a fixed set bundled with the app, the
 * same for everyone, so they are presented as guides with the date each was
 * written, never as live news.
 */
function Browse({ h, onNews }: { h: AwarenessHome; onNews: (a: Article) => void }) {
  const router = useRouter();
  const open = useOpenItem();
  const [first, ...rest] = h.recent;
  const [lead, ...more] = ARTICLES;
  return (
    <View style={{ gap: 34 }}>
      {first ? (
        <Enter index={0}>
          <Section title="Conferences & podcasts">
            <FeaturedCard c={first} onPress={() => open(first)} tone="calm" />
            {rest.length ? <ItemList items={rest.slice(0, 3)} onOpen={(c) => open(c)} /> : null}
          </Section>
        </Enter>
      ) : null}

      {lead ? (
        <Enter index={1}>
          <Section title="Guides from FitCraft" action={`All ${ARTICLES.length}`} onAction={() => router.push('/news')}>
            <Text style={{ marginTop: -6, marginHorizontal: 2, fontSize: 14, lineHeight: 20, color: INK.muted }}>Short reads on training, food, yoga, sleep and the mind, each following named public sources.</Text>
            <NewsLead a={lead} onPress={() => onNews(lead)} />
            <NewsList items={more.slice(0, 2)} onOpen={onNews} />
          </Section>
        </Enter>
      ) : null}

      {h.sections.map((s, i) =>
        s.items.length ? (
          <Enter key={s.section} index={2 + i}>
            <Section title={AWARENESS_SECTION_LABEL[s.section]} action={s.total > s.items.length ? 'See all' : undefined} onAction={() => router.push({ pathname: '/awareness/section/[section]', params: { section: s.section } })}>
              <ItemList items={s.items} onOpen={(c) => open(c)} />
              {PERSPECTIVE_SECTIONS.includes(s.section) ? <PerspectiveNote /> : null}
            </Section>
          </Enter>
        ) : null,
      )}
    </View>
  );
}

/**
 * Awareness (Home → fourth dot): "Search a health concern" sits directly
 * under the dots. With an empty search the page browses; focusing the search
 * shows suggestions until you search or cancel; a search turns the page into
 * the curated topic in place (× returns to browse). Curated, never a
 * diagnosis; searches stay private.
 */
export function AwarenessPage({ width, topInset, topTick }: { width: number; topInset: number; topTick: number }) {
  const t = useTheme();
  const router = useRouter();
  const qc = useQueryClient();
  const home = useAwarenessHome();
  const [text, setText] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [focused, setFocused] = useState(false);
  // Suggestions stay up until you search or cancel, so a tap on one is never lost to the input blurring first.
  const [suggesting, setSuggesting] = useState(false);
  const [filter, setFilter] = useState<AwarenessFilter>('all');
  const [refreshing, setRefreshing] = useState(false);
  const { recent, remember, clear } = useRecentSearches();
  const search = useAwarenessSearch(submitted);
  const input = useRef<TextInputInstance>(null);
  const scroll = useRef<ScrollViewInstance>(null);

  useEffect(() => {
    if (topTick) scroll.current?.scrollTo({ y: 0, animated: true });
  }, [topTick]);

  const leaveInput = () => {
    input.current?.blur();
    Keyboard.dismiss();
  };
  const submit = (q: string) => {
    const term = q.trim();
    if (!term) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
    setText(term);
    setSubmitted(term);
    setFilter('all');
    remember(term);
    setSuggesting(false);
    leaveInput();
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const cancel = () => {
    void Haptics.selectionAsync().catch(() => undefined);
    setSuggesting(false);
    setText(submitted);
    leaveInput();
  };
  const reset = () => {
    void Haptics.selectionAsync().catch(() => undefined);
    setText('');
    setSubmitted('');
    setFilter('all');
  };
  const refresh = async () => {
    setRefreshing(true);
    await qc.invalidateQueries({ queryKey: awarenessKeys.all });
    setRefreshing(false);
  };
  const openNews = (a: Article) => router.push({ pathname: '/news/[slug]', params: { slug: a.slug } });
  const popular = (home.data?.popular ?? []).map((p) => p.title);

  let body: React.ReactNode;
  if (suggesting) {
    body = <Suggestions text={text} recent={recent} popular={popular} onPick={submit} onClearRecent={clear} />;
  } else if (submitted) {
    const r = search.data;
    body = search.isError ? (
      <ErrorState error={search.error} onRetry={() => void search.refetch()} />
    ) : search.isLoading || !r ? (
      <View style={{ gap: 16 }}>
        <Skeleton width="60%" height={30} />
        <Skeleton height={16} />
        <Skeleton width="85%" height={16} />
        <Skeleton height={290} radius={28} style={{ marginTop: 12 }} />
        <ListSkeleton />
      </View>
    ) : r.matched ? (
      <View style={{ gap: 18 }}>
        {topicHasContent(r.topic) ? <FilterChips value={filter} onChange={setFilter} /> : null}
        <TopicResults key={r.topic.slug} topic={r.topic} filter={filter} />
      </View>
    ) : (
      <NoMatch query={r.query} suggestions={r.suggestions} onPick={submit} />
    );
  } else {
    body = home.isError ? (
      <ErrorState error={home.error} onRetry={() => void home.refetch()} />
    ) : home.isLoading || !home.data ? (
      <View style={{ gap: 16 }}>
        <Skeleton width={190} height={22} />
        <Skeleton height={290} radius={28} />
        <ListSkeleton />
      </View>
    ) : (
      <Browse h={home.data} onNews={openNews} />
    );
  }

  return (
    <View style={{ width, flex: 1 }}>
      <View style={{ paddingTop: topInset + 12, paddingHorizontal: 20, paddingBottom: 6, flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <Animated.View layout={LinearTransition.duration(180).reduceMotion(ReduceMotion.System)} style={{ flex: 1 }}>
          <SearchBar
            ref={input}
            value={text}
            onChange={setText}
            onSubmit={() => submit(text)}
            onClear={reset}
            focused={focused}
            onFocus={() => {
              setFocused(true);
              setSuggesting(true);
            }}
            onBlur={() => setFocused(false)}
          />
        </Animated.View>
        {suggesting ? (
          <Animated.View entering={FadeIn.duration(160).reduceMotion(ReduceMotion.System)} exiting={FadeOut.duration(120).reduceMotion(ReduceMotion.System)}>
            <Pressable accessibilityRole="button" accessibilityLabel="Cancel search" hitSlop={10} onPress={cancel}>
              <Text style={{ fontSize: 15, lineHeight: 20, fontFamily: t.font.family.medium, color: INK.title }}>Cancel</Text>
            </Pressable>
          </Animated.View>
        ) : null}
      </View>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: 16, paddingHorizontal: 20, paddingBottom: 150 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={t.colors.primaryText} />}
      >
        {body}
        {!submitted && !suggesting ? <Text style={{ marginTop: 34, marginHorizontal: 2, fontSize: 13, lineHeight: 19, color: INK.meta }}>{AWARENESS_NOTICE}</Text> : null}
      </ScrollView>
    </View>
  );
}
