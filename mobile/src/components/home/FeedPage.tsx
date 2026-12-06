import type { Post } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import Animated, { runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { FROST, SmokedGlass, VitalFill } from '@/components/frost/Materials';
import { Icon, type IconName } from '@/components/Icon';
import { OutboxBanner } from '@/components/OutboxBanner';
import { PostCard } from '@/components/PostCard';
import { Enter, ErrorState, PressableScale, Text } from '@/components/ui';
import { useStartSession } from '@/features/record/useStartSession';
import { flattenPages, useFeed } from '@/features/social/queries';
import { useTheme } from '@/theme';

import { FeedSuggestion, PostSkeleton, type SuggestionKind } from './FeedParts';
import { MeHub } from './MeHub';

type Row =
  | { kind: 'top'; key: string }
  | { kind: 'state'; key: string }
  | { kind: 'post'; key: string; post: Post; index: number }
  | { kind: 'suggest'; key: string; suggest: SuggestionKind };

/** Side margin for everything in the Feed except posts, which run edge to edge. */
const GUTTER = 16;
/** Space between posts and rails. */
const GAP = 26;

/**
 * At most two suggestion rails, never next to each other: people you may know
 * after the fifth post (or after the last, in a short feed), then live
 * marathons or clubs after the fourteenth.
 */
function feedRows(posts: readonly Post[]): Row[] {
  const out: Row[] = [];
  const first = Math.min(5, posts.length);
  posts.forEach((post, i) => {
    out.push({ kind: 'post', key: post.id, post, index: i });
    if (i + 1 === first) out.push({ kind: 'suggest', key: 's-people', suggest: 'people' });
    if (i + 1 === 14) out.push({ kind: 'suggest', key: 's-later', suggest: 'later' });
  });
  return out;
}

/** A new member's first day: three small steps instead of an empty feed. */
function FirstDay() {
  const t = useTheme();
  const router = useRouter();
  const start = useStartSession();
  const steps: { icon: IconName; title: string; body: string; onPress: () => void }[] = [
    { icon: 'walk', title: 'Take a first walk', body: 'Ten easy minutes. FitCraft records it for you.', onPress: () => start('walk') },
    { icon: 'users', title: 'Join a 40-day club', body: 'Small daily tasks with people on the same day as you.', onPress: () => router.navigate('/clubs') },
    { icon: 'food', title: 'Log a meal', body: 'Snap it or search it. FitCraft counts what is in it.', onPress: () => router.push('/track') },
  ];
  return (
    <View style={{ gap: t.space[3] }}>
      <View style={{ gap: 4, paddingHorizontal: 4 }}>
        <Text variant="smallStrong" style={{ color: '#A3AEBD' }}>
          Your first day
        </Text>
        <Text variant="title" style={{ fontSize: 26, lineHeight: 30 }}>
          Three small steps
        </Text>
      </View>
      {steps.map((s, i) => (
        <Enter key={s.title} index={i}>
          <PressableScale accessibilityRole="button" accessibilityLabel={`${s.title}. ${s.body}`} onPress={s.onPress} scaleTo={0.98}>
            <SmokedGlass radius={24} style={styles.step}>
              {i === 0 ? (
                <VitalFill radius={22} style={styles.stepIcon}>
                  <Icon name={s.icon} size={22} color={FROST.ink} filled />
                </VitalFill>
              ) : (
                <View style={[styles.stepIcon, { borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.07)' }]}>
                  <Icon name={s.icon} size={22} color={t.colors.text} />
                </View>
              )}
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="bodyStrong">{s.title}</Text>
                <Text variant="small" tone="muted">
                  {s.body}
                </Text>
              </View>
              <Icon name="chevronRight" size={18} color={t.colors.textSubtle} />
            </SmokedGlass>
          </PressableScale>
        </Enter>
      ))}
    </View>
  );
}

/** The loading skeleton, fading out over the first posts as they come in. */
function SkeletonFade({ top, width, onDone }: { top: number; width: number; onDone: () => void }) {
  const o = useSharedValue(1);
  useEffect(() => {
    o.set(withTiming(0, { duration: 280 }, () => runOnJS(onDone)()));
    // Whatever happens to the animation, the overlay never outlives it.
    const id = setTimeout(onDone, 600);
    return () => clearTimeout(id);
  }, [o, onDone]);
  const style = useAnimatedStyle(() => ({ opacity: o.get() }));
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, top, width }, style]}>
      <PostSkeleton count={2} />
    </Animated.View>
  );
}

/**
 * Feed: one feed. Stories and people moving now at the top, then posts from
 * people you follow, your clubs and verified experts, then suggested public
 * posts (marked "Suggested for you"), with at most two suggestion rails.
 */
export function FeedPage({ width, topInset, topTick }: { width: number; topInset: number; topTick: number }) {
  const t = useTheme();
  const qc = useQueryClient();
  const reduce = useReducedMotion();
  const feed = useFeed('for_you');
  const posts = useMemo(() => flattenPages(feed.data), [feed.data]);
  const list = useRef<FlatList<Row>>(null);
  const offset = useRef(0);
  const topId = useRef<string | null>(null);
  const [newPosts, setNewPosts] = useState(false);
  const [topH, setTopH] = useState(0);

  // Loading → loaded: the skeleton fades out as the posts fade in (no hard swap).
  const loading = feed.isLoading;
  const [wasLoading, setWasLoading] = useState(loading);
  const [fading, setFading] = useState(false);
  if (wasLoading !== loading) {
    setWasLoading(loading);
    if (!loading && !reduce && posts.length) setFading(true);
  }
  const endFade = useCallback(() => setFading(false), []);

  // Tapping the Feed icon while on Feed scrolls back to the top.
  useEffect(() => {
    if (topTick) list.current?.scrollToOffset({ offset: 0, animated: true });
  }, [topTick]);

  // When a refresh brings new posts while you're further down, offer a "New posts" pill.
  const first = posts[0]?.id ?? null;
  useEffect(() => {
    if (first && topId.current && first !== topId.current && offset.current > 400) {
      const id = setTimeout(() => setNewPosts(true), 0);
      topId.current = first;
      return () => clearTimeout(id);
    }
    topId.current = first;
  }, [first]);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [{ kind: 'top', key: 'top' }];
    if (feed.isLoading || feed.isError || posts.length === 0) {
      out.push({ kind: 'state', key: 'state' });
      // A new member's first day: the three steps include a club, so the one rail is people.
      if (!feed.isLoading && !feed.isError) out.push({ kind: 'suggest', key: 's-people', suggest: 'people' });
      return out;
    }
    return out.concat(feedRows(posts));
  }, [posts, feed.isLoading, feed.isError]);

  const renderItem = ({ item }: { item: Row }) => {
    switch (item.kind) {
      case 'top':
        return (
          <View onLayout={(e) => setTopH(Math.round(e.nativeEvent.layout.height))} style={{ gap: 18, paddingHorizontal: GUTTER }}>
            <MeHub />
            <OutboxBanner />
          </View>
        );
      case 'state':
        return feed.isLoading ? (
          <PostSkeleton count={2} />
        ) : (
          <View style={{ paddingHorizontal: GUTTER }}>{feed.isError ? <ErrorState error={feed.error} onRetry={() => void feed.refetch()} title="Couldn't load your feed" /> : <FirstDay />}</View>
        );
      case 'suggest':
        return (
          <View style={{ paddingHorizontal: GUTTER }}>
            <FeedSuggestion kind={item.suggest} />
          </View>
        );
      case 'post':
        // Posts run edge to edge: photos and reels use the full width of the screen.
        return (
          <Enter index={item.index}>
            <PostCard post={item.post} bleed width={width} />
          </Enter>
        );
    }
  };

  return (
    <View style={{ width, flex: 1 }}>
      <FlatList
        ref={list}
        data={rows}
        keyExtractor={(r) => `${r.kind}-${r.key}`}
        renderItem={renderItem}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: topInset, paddingBottom: 150, gap: GAP }}
        onScroll={(e) => {
          offset.current = e.nativeEvent.contentOffset.y;
          if (newPosts && offset.current < 200) setNewPosts(false);
        }}
        scrollEventThrottle={64}
        onEndReachedThreshold={0.6}
        onEndReached={() => {
          if (feed.hasNextPage && !feed.isFetchingNextPage && !feed.isError) void feed.fetchNextPage();
        }}
        ListFooterComponent={
          feed.isFetchingNextPage ? (
            // The next page on its way: one more post in the feed's own shape (not a spinner).
            <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading more posts">
              <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <PostSkeleton count={1} />
              </View>
            </View>
          ) : undefined
        }
        refreshControl={
          <RefreshControl
            refreshing={feed.isRefetching && !feed.isFetchingNextPage}
            onRefresh={() => {
              setNewPosts(false);
              void feed.refetch();
              void qc.invalidateQueries({ queryKey: ['live'] });
              void qc.invalidateQueries({ queryKey: ['stories'] });
              void qc.invalidateQueries({ queryKey: ['notifications'] });
            }}
            tintColor={t.colors.primaryText}
            progressViewOffset={topInset}
          />
        }
      />
      {fading ? <SkeletonFade top={topInset + topH + GAP} width={width} onDone={endFade} /> : null}
      {newPosts ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel="New posts. Scroll to top"
          onPress={() => {
            setNewPosts(false);
            list.current?.scrollToOffset({ offset: 0, animated: true });
          }}
          style={[styles.newPill, { top: topInset + 8 }]}
        >
          <VitalFill radius={18} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, height: 36 }}>
            <View style={{ transform: [{ rotate: '180deg' }] }}>
              <Icon name="chevronDown" size={14} color={FROST.ink} />
            </View>
            <Text variant="smallStrong" style={{ color: FROST.ink }}>
              New posts
            </Text>
          </VitalFill>
        </PressableScale>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14 },
  stepIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  newPill: { position: 'absolute', alignSelf: 'center', zIndex: 20 },
});
