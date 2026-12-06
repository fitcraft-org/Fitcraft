import { LIFE_STORY_THEME_LABEL, LIFE_STORY_THEMES, type LifeStoryCard, type LifeStoryTheme } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { RefreshControl, ScrollView, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { INK, Section } from '@/components/activity/Parts';
import { ACCENT } from '@/components/frost/Matte';
import { Chip, ChipRow } from '@/components/market/Parts';
import { MyStoryRow, StoryHero, StoryList } from '@/components/real-stories/Parts';
import { EmptyState, Enter, ErrorState, InlineMessage, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { refreshLifeStories, useLifeStories, useLifeStoriesHome, useMyLifeStory } from '@/features/life-stories/queries';
import { flattenPages } from '@/features/social/queries';
import { ApiError } from '@/lib/api';

type ThemeKey = LifeStoryTheme | 'all';

const isOffline = (e: unknown) => e instanceof ApiError && e.isNetwork;

/** A story row while it loads: the cover and three lines. It fades out as the rows it stands for fade in. */
function RowsLoading({ count = 3, label = 'Loading stories' }: { count?: number; label?: string }) {
  return (
    <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel={label} style={{ gap: 24, paddingVertical: 12 }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <Skeleton width={64} height={80} radius={16} />
          <View style={{ flex: 1, gap: 8 }}>
            <Skeleton width="78%" height={16} radius={6} />
            <Skeleton width="48%" height={13} radius={6} />
            <Skeleton width="64%" height={13} radius={6} />
          </View>
        </View>
      ))}
    </SkeletonOut>
  );
}

/**
 * CONTRACT WITH THE EXPLORE SHELL (`app/(app)/(tabs)/explore.tsx`):
 * - `header` (title, buttons, segment) renders first inside this section's own scroll, 32 above the content.
 * - `scrollToTopKey` goes up each time the Explore tab is tapped again; on a change other than 0, scroll to the top.
 * - This section owns its list, pull to refresh, paging and every state, on a transparent background.
 *
 * Explore › Real stories: Story of the week, the themes, stories like
 * yours, your own story's status, then more stories as you scroll.
 */
export function StoriesTab({ header, scrollToTopKey }: { header: ReactElement; scrollToTopKey: number }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const qc = useQueryClient();
  const scroll = useRef<ScrollViewInstance>(null);
  const [theme, setTheme] = useState<ThemeKey>('all');
  const [refreshing, setRefreshing] = useState(false);
  const home = useLifeStoriesHome();
  const list = useLifeStories(theme === 'all' ? null : theme);
  // Read from the cache only (no request): your story may have been Story of the week before this one.
  const myCached = useMyLifeStory(false).data;

  useEffect(() => {
    if (scrollToTopKey) scroll.current?.scrollTo({ y: 0, animated: true });
  }, [scrollToTopKey]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshLifeStories(qc);
    } finally {
      setRefreshing(false);
    }
  };

  // Paging: load the next page as the end comes into view.
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (layoutMeasurement.height + contentOffset.y < contentSize.height - 600) return;
    if (list.hasNextPage && !list.isFetchingNextPage && !list.isError) void list.fetchNextPage();
  };

  const h = home.data;
  const open = (s: LifeStoryCard) => router.push(`/real-stories/${s.id}`);
  const all = flattenPages(list.data);
  const forYouIds = useMemo(() => new Set([...(h?.forYou.items.map((s) => s.id) ?? []), h?.featured?.id].filter(Boolean)), [h]);
  const more = theme === 'all' ? all.filter((s) => !forYouIds.has(s.id)) : all;
  const label = theme === 'all' ? null : LIFE_STORY_THEME_LABEL[theme];
  const startWriting = () => router.push('/real-stories/write');

  const chips = (
    <ChipRow label="Themes">
      <Chip label="All" on={theme === 'all'} onPress={() => setTheme('all')} />
      {LIFE_STORY_THEMES.map((k) => (
        <Chip key={k} label={LIFE_STORY_THEME_LABEL[k]} on={theme === k} onPress={() => setTheme(k)} />
      ))}
    </ChipRow>
  );

  const yourStory = h ? (
    <Enter index={2}>
      <Section title="Your story" style={{ gap: 4 }}>
        <MyStoryRow m={h.mine} featured={!!h.mine.storyId && (h.featured?.id === h.mine.storyId || (myCached?.id === h.mine.storyId && !!myCached?.featured))} />
      </Section>
    </Enter>
  ) : null;

  // The next page on its way: one more row in the shape of a story.
  const paging = list.isFetchingNextPage ? <RowsLoading count={1} label="Loading more stories" /> : null;

  const body = () => {
    if (home.isLoading) {
      return (
        <SkeletonOut accessible accessibilityRole="progressbar" accessibilityLabel="Loading real stories" style={{ gap: 32 }}>
          <Skeleton height={Math.round((width - 40) * 1.25)} radius={32} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {[64, 96, 110].map((w) => (
              <Skeleton key={w} width={w} height={40} radius={20} />
            ))}
          </View>
          <View style={{ gap: 6 }}>
            <Skeleton width="52%" height={20} radius={8} />
            <RowsLoading />
          </View>
        </SkeletonOut>
      );
    }
    if (!h) {
      return (
        <ErrorState
          error={home.error}
          onRetry={() => void home.refetch()}
          title={isOffline(home.error) ? 'Real stories need a connection' : "Couldn't load real stories"}
        />
      );
    }

    const nothing = !h.featured && !h.forYou.items.length && !all.length && !list.isLoading;

    return (
      <>
        {home.isError ? <InlineMessage tone="info" icon="info" text={isOffline(home.error) ? "You're offline. These are the stories from your last visit." : "Couldn't refresh. These are the stories from your last visit."} /> : null}

        {h.featured ? (
          <Enter>
            <StoryHero s={h.featured} onPress={() => open(h.featured!)} />
          </Enter>
        ) : null}

        {chips}

        {theme === 'all' ? (
          nothing ? (
            <>
              <EmptyState
                icon="book"
                title="The first stories are being written."
                body="Yours could be one of them."
                action={h.mine.state === 'none' ? { label: h.mine.eligible ? 'Start writing' : 'Share your story', onPress: startWriting } : undefined}
              />
              {h.mine.state !== 'none' ? yourStory : null}
            </>
          ) : (
            <>
              {h.forYou.items.length ? (
                <Enter index={1}>
                  <Section title="Stories like yours" style={{ gap: 4 }}>
                    {h.forYou.reason ? <Text style={{ marginHorizontal: 2, marginBottom: 4, fontSize: 14, lineHeight: 20, color: INK.muted }}>{h.forYou.reason}</Text> : null}
                    <StoryList items={h.forYou.items} onOpen={open} />
                  </Section>
                </Enter>
              ) : null}
              {yourStory}
              {list.isLoading ? (
                <RowsLoading count={2} />
              ) : list.isError && !all.length ? (
                <ErrorState error={list.error} onRetry={() => void list.refetch()} title="Couldn't load more stories" />
              ) : more.length ? (
                <Enter index={3}>
                  <Section title="More real stories" style={{ gap: 4 }}>
                    <StoryList items={more} onOpen={open} />
                    {paging}
                  </Section>
                </Enter>
              ) : null}
            </>
          )
        ) : (
          <>
            {list.isLoading ? (
              <RowsLoading />
            ) : list.isError && !all.length ? (
              <ErrorState error={list.error} onRetry={() => void list.refetch()} title={isOffline(list.error) ? 'Real stories need a connection' : "Couldn't load these stories"} />
            ) : all.length ? (
              <Enter key={theme} index={1}>
                <Section title={label ?? 'Stories'} style={{ gap: 4 }}>
                  <StoryList items={all} onOpen={open} />
                  {paging}
                </Section>
              </Enter>
            ) : (
              <EmptyState icon="book" title={`No ${(label ?? '').toLowerCase()} stories yet.`} body="Yours could be the first." action={h.mine.state === 'none' ? { label: 'Share your story', onPress: startWriting } : undefined} />
            )}
            {yourStory}
          </>
        )}
      </>
    );
  };

  return (
    <ScrollView
      ref={scroll}
      showsVerticalScrollIndicator={false}
      onScroll={onScroll}
      scrollEventThrottle={100}
      contentContainerStyle={{ paddingTop: insets.top + 18, paddingHorizontal: 20, paddingBottom: 150, gap: 32 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={ACCENT.ink} progressViewOffset={insets.top} />}
    >
      {header}
      {body()}
    </ScrollView>
  );
}

export default StoriesTab;
