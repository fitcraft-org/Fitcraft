import { REEL_TOPICS, type Reel } from '@fitcraft/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { FlatList, RefreshControl, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { ACCENT, NeuButton, TONE } from '@/components/frost/Matte';
import { Icon } from '@/components/Icon';
import { Chip, ChipRow } from '@/components/market/Parts';
import { reelCount, SavedCollections } from '@/components/reels/Collections';
import { chunk, ReelTile, TileSkeletons } from '@/components/reels/Parts';
import { ReelHero } from '@/components/reels/ReelHero';
import { EmptyState, Enter, ErrorState, Skeleton, SkeletonOut, Text } from '@/components/ui';
import { useUnits } from '@/features/me/queries';
import { useDetailLevel } from '@/features/profile/detail';
import { emptyTitle, topicLabel } from '@/features/reels/format';
import { reelKeys, useFeaturedReel, useHasSavedReels, useLatestSavedReel, useReelFeed, type ReelFeedKey } from '@/features/reels/queries';
import { flattenPages } from '@/features/social/queries';
import { ApiError } from '@/lib/api';

/**
 * CONTRACT WITH THE EXPLORE SHELL (`app/(app)/(tabs)/explore.tsx`, owned by the shell agent):
 * - `header`: Explore's title, its line, the Search and + buttons and the Reels | Real stories
 *   segment. Rendered first inside this section's own list, so it scrolls with the page, 32 above the content.
 * - `scrollToTopKey`: starts at 0 and goes up by one each time the Explore tab is tapped again (and when
 *   the section is switched from a link). On a change other than 0, the list scrolls to the top.
 * - This section owns its list, pull to refresh, infinite scroll and every state. The background stays
 *   transparent: the shell draws the `explore` canvas and the soft fade under the status bar.
 */

const GAP = 12;

/** The quiet end of the list: nothing more today, and a way to add your own. */
function UpToDate({ onShare }: { onShare: () => void }) {
  return (
    <View style={styles.end} accessible accessibilityLabel="You're up to date. New picks tomorrow.">
      <View style={styles.endMark}>
        <Icon name="check" size={20} color={TONE.reward.ink} />
      </View>
      <View style={{ alignItems: 'center', gap: 4 }}>
        <Text accessibilityRole="header" style={{ fontFamily: font.family.semibold, fontSize: 17, lineHeight: 22, color: INK.title }}>
          You&apos;re up to date
        </Text>
        <Text style={{ fontFamily: font.family.regular, fontSize: 14, lineHeight: 19, color: INK.muted }}>New picks tomorrow</Text>
      </View>
      <NeuButton label="Share a reel" icon="reel" onPress={onShare} style={{ marginTop: 6 }} />
    </View>
  );
}

/**
 * Explore › Reels: topic chips, the hero reel and a grid of posters (two
 * columns, or one larger column in Simple). Tapping a reel opens the
 * full-screen player, which carries on through the same feed.
 */
export function ReelsTab({ header, scrollToTopKey }: { header: ReactElement; scrollToTopKey: number }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const units = useUnits();
  const simple = useDetailLevel() === 'simple';
  const { width } = useWindowDimensions();
  const columns = simple ? 1 : 2;
  const inner = Math.min(width, 600) - 40;
  const tileW = columns === 1 ? inner : Math.floor((inner - GAP) / 2);

  const [feed, setFeed] = useState<ReelFeedKey>('for_you');
  const q = useReelFeed(feed);
  const featured = useFeaturedReel();
  const saved = useHasSavedReels();
  const latestSaved = useLatestSavedReel();
  const qc = useQueryClient();
  const [refreshing, setRefreshing] = useState(false);
  const list = useRef<FlatList<Reel[]>>(null);

  useEffect(() => {
    if (scrollToTopKey) list.current?.scrollToOffset({ offset: 0, animated: true });
  }, [scrollToTopKey]);

  const showSaved = !!saved.data || feed === 'saved';
  // Saved shows your collections (All saved first); each opens its own list.
  const savedView = feed === 'saved';
  const hero = feed === 'for_you' ? (featured.data ?? null) : null;
  const items = flattenPages(q.data).filter((r) => r.id !== hero?.id);
  const rows = chunk(items, columns);
  const offline = q.error instanceof ApiError && q.error.isNetwork;
  const allBody = savedView && q.isSuccess ? (items.length ? (q.hasNextPage ? 'Every reel you save' : reelCount(items.length)) : 'Nothing saved yet') : null;

  const open = (r: Reel) => router.push({ pathname: '/reels/[id]', params: feed === 'for_you' ? { id: r.id } : { id: r.id, feed } });
  const openCollection = (id: string | null) => router.push({ pathname: '/reels/collection/[id]', params: { id: id ?? 'all' } });
  const share = () => router.push('/reels/new');

  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        q.refetch(),
        feed === 'for_you' ? featured.refetch() : null,
        saved.refetch(),
        savedView ? qc.invalidateQueries({ queryKey: reelKeys.collections }) : null,
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  const chips: { key: ReelFeedKey; label: string }[] = [
    { key: 'for_you', label: 'For you' },
    ...REEL_TOPICS.map((t) => ({ key: t as ReelFeedKey, label: topicLabel(t) })),
    ...(showSaved ? [{ key: 'saved' as ReelFeedKey, label: 'Saved' }] : []),
  ];

  const listHeader = (
    <View>
      <View style={{ marginBottom: 32 }}>{header}</View>
      <ChipRow label="Reel topics">
        {chips.map((c) => (
          <Chip key={c.key} label={c.label} on={feed === c.key} onPress={() => setFeed(c.key)} />
        ))}
      </ChipRow>
      {hero ? (
        <Enter style={{ marginTop: 20 }}>
          <ReelHero reel={hero} width={inner} units={units} onPress={() => open(hero)} />
        </Enter>
      ) : feed === 'for_you' && featured.isLoading ? (
        <SkeletonOut style={{ marginTop: 20 }}>
          <Skeleton height={Math.round(inner * 1.25)} radius={32} />
        </SkeletonOut>
      ) : null}
      <View style={{ height: hero || (feed === 'for_you' && featured.isLoading) ? 32 : 20 }} />
    </View>
  );

  let empty: ReactElement | null = null;
  if (savedView) empty = <SavedCollections allCover={latestSaved.data?.video.posterUrl} allBody={allBody} onOpen={openCollection} />;
  else if (q.isLoading)
    empty = (
      <SkeletonOut>
        <TileSkeletons columns={columns} width={tileW} />
      </SkeletonOut>
    );
  else if (q.isError) empty = <ErrorState error={q.error} onRetry={() => void q.refetch()} title={offline ? 'Reels need a connection' : "Couldn't load reels"} />;
  else if (hero) empty = <UpToDate onShare={share} />;
  else empty = <EmptyState icon="reel" title={emptyTitle(feed)} body="Be the first." action={{ label: 'Share a reel', onPress: share }} />;

  return (
    <FlatList
      ref={list}
      data={!savedView && items.length ? rows : []}
      keyExtractor={(row) => row.map((r) => r.id).join(':')}
      renderItem={({ item: row, index }) => (
        // The first rows rise in as the grid arrives (or a topic is chosen); rows further down appear as they scroll in.
        <Enter index={Math.min(index + 1, 9)} style={{ flexDirection: 'row', gap: GAP, marginTop: index ? (simple ? 24 : GAP) : 0 }}>
          {row.map((r) => (
            <ReelTile key={r.id} reel={r} width={tileW} aspect={columns === 1 ? 4 / 5 : 9 / 16} units={units} onPress={() => open(r)} />
          ))}
        </Enter>
      )}
      ListHeaderComponent={listHeader}
      ListEmptyComponent={empty}
      ListFooterComponent={
        savedView || !items.length ? undefined : q.isFetchingNextPage ? (
          // One more row of posters, in the grid's own shape, while the next page loads.
          <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading more reels" style={{ flexDirection: 'row', gap: GAP, marginTop: simple ? 24 : GAP }}>
            {Array.from({ length: columns }, (_, c) => (
              <Skeleton key={c} width={tileW} height={Math.round(tileW / (columns === 1 ? 4 / 5 : 9 / 16))} radius={22} />
            ))}
          </View>
        ) : q.isFetchNextPageError ? (
          <View style={{ marginTop: 20 }}>
            <ErrorState error={q.error} onRetry={() => void q.fetchNextPage()} title={offline ? 'Reels need a connection' : "Couldn't load more reels"} />
          </View>
        ) : !q.hasNextPage ? (
          <UpToDate onShare={share} />
        ) : undefined
      }
      onEndReached={() => {
        if (!savedView && q.hasNextPage && !q.isFetchingNextPage && !q.isFetchNextPageError) void q.fetchNextPage();
      }}
      onEndReachedThreshold={0.6}
      initialNumToRender={4}
      maxToRenderPerBatch={4}
      windowSize={7}
      showsVerticalScrollIndicator={false}
      style={{ backgroundColor: 'transparent' }}
      contentContainerStyle={{ paddingTop: insets.top + 18, paddingHorizontal: 20, paddingBottom: 150 }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={ACCENT.ink} progressViewOffset={insets.top} />}
    />
  );
}

const styles = StyleSheet.create({
  end: { alignItems: 'center', gap: 12, marginTop: 36, paddingTop: 28, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)' },
  endMark: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: TONE.reward.soft },
});
