import type { Reel } from '@fitcraft/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, View, useWindowDimensions } from 'react-native';

import { font } from '@fitcraft/ui-tokens';

import { INK } from '@/components/activity/Parts';
import { FrostPage } from '@/components/frost/FrostPage';
import { LiquidButton } from '@/components/frost/Liquid';
import { NeuButton } from '@/components/frost/Matte';
import { CollectionNameSheet, reelCount } from '@/components/reels/Collections';
import { chunk, ReelTile, TileSkeletons } from '@/components/reels/Parts';
import { ActionMenu, EmptyState, Enter, ErrorState, SkeletonOut, Text } from '@/components/ui';
import { useUnits } from '@/features/me/queries';
import { useDetailLevel } from '@/features/profile/detail';
import { useDeleteCollection, useReelCollections, useReelFeed, useRenameCollection } from '@/features/reels/queries';
import { flattenPages } from '@/features/social/queries';
import { ApiError, errorMessage } from '@/lib/api';

const GAP = 12;

/**
 * One list of saved reels: "All saved" (`/reels/collection/all`) or one of
 * your collections, as a grid of posters. A collection can be renamed or
 * deleted here (its reels stay in All saved). Tapping a reel plays this list.
 */
export default function ReelCollectionScreen() {
  const router = useRouter();
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const all = !rawId || rawId === 'all';
  const id = all ? null : rawId;
  const units = useUnits();
  const simple = useDetailLevel() === 'simple';
  const { width } = useWindowDimensions();
  const columns = simple ? 1 : 2;
  const inner = Math.min(width, 600) - 40;
  const tileW = columns === 1 ? inner : Math.floor((inner - GAP) / 2);

  const q = useReelFeed('saved', { collection: id });
  const collections = useReelCollections({ enabled: !all });
  const rename = useRenameCollection();
  const remove = useDeleteCollection();
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);

  const collection = id ? (collections.data ?? []).find((c) => c.id === id) : undefined;
  const missing = !all && collections.isSuccess && !collection;
  const name = all ? 'All saved' : (collection?.name ?? 'Collection');
  const items = flattenPages(q.data);
  const rows = chunk(items, columns);
  const offline = q.error instanceof ApiError && q.error.isNetwork;

  const open = (r: Reel) => router.push({ pathname: '/reels/[id]', params: id ? { id: r.id, feed: 'saved', collection: id } : { id: r.id, feed: 'saved' } });

  const confirmDelete = () =>
    Alert.alert(`Delete “${name}”?`, 'The collection goes, but its reels stay in All saved.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          id &&
          remove.mutate(id, {
            onSuccess: () => (router.canGoBack() ? router.back() : router.replace('/explore')),
            onError: (e) => Alert.alert('Couldn’t delete the collection', errorMessage(e)),
          }),
      },
    ]);

  let body: React.ReactNode;
  if (missing) {
    body = <EmptyState icon="bookmark" title="This collection was deleted" body="Its reels are still in All saved." action={{ label: 'Open All saved', onPress: () => router.replace('/reels/collection/all') }} />;
  } else if (q.isLoading) {
    body = (
      <SkeletonOut>
        <TileSkeletons columns={columns} width={tileW} />
      </SkeletonOut>
    );
  } else if (q.isError && !items.length) {
    body = <ErrorState error={q.error} onRetry={() => void q.refetch()} title={offline ? 'Reels need a connection' : 'Couldn’t load your saved reels'} />;
  } else if (!items.length) {
    body = <EmptyState icon="bookmark" title="Nothing here yet" body={all ? 'Tap Save on a reel to keep it here.' : `In a reel, tap Save and choose ${name}.`} />;
  } else {
    body = (
      <View style={{ gap: simple ? 24 : GAP }}>
        {rows.map((row, i) => (
          <Enter key={row.map((r) => r.id).join(':')} index={Math.min(i + 1, 9)} style={{ flexDirection: 'row', gap: GAP }}>
            {row.map((r) => (
              <ReelTile key={r.id} reel={r} width={tileW} aspect={columns === 1 ? 4 / 5 : 9 / 16} units={units} onPress={() => open(r)} />
            ))}
          </Enter>
        ))}
        {q.hasNextPage ? (
          <NeuButton label={q.isFetchingNextPage ? 'Loading…' : 'Show more'} disabled={q.isFetchingNextPage} onPress={() => void q.fetchNextPage()} style={{ alignSelf: 'center', marginTop: 12 }} />
        ) : null}
        {q.isFetchNextPageError ? <ErrorState error={q.error} onRetry={() => void q.fetchNextPage()} title="Couldn’t load more" /> : null}
      </View>
    );
  }

  return (
    <FrostPage
      scene="explore"
      title={name}
      titleIcon="bookmark"
      fallback="/explore"
      onRefresh={() => Promise.all([q.refetch(), all ? null : collections.refetch()])}
      right={!all && collection ? <LiquidButton size={44} icon="more" accessibilityLabel="Collection options" onPress={() => setMenu(true)} /> : undefined}
      contentStyle={{ gap: 24 }}
    >
      <Enter>
        <Text style={{ marginHorizontal: 2, fontFamily: font.family.meta, fontSize: 14, lineHeight: 20, color: INK.muted, fontVariant: ['tabular-nums'] }}>
          {[collection ? reelCount(collection.count) : null, 'Only you can see your saved reels'].filter(Boolean).join(' · ')}
        </Text>
      </Enter>
      {body}

      <ActionMenu
        visible={menu}
        onClose={() => setMenu(false)}
        actions={[
          { label: 'Rename', icon: 'edit', onPress: () => setRenaming(true) },
          { label: 'Delete collection', icon: 'trash', destructive: true, onPress: confirmDelete },
        ]}
      />
      {renaming && collection ? (
        <CollectionNameSheet
          title="Rename collection"
          initial={collection.name}
          action="Save name"
          pending={rename.isPending}
          error={rename.error}
          onSubmit={(n) => rename.mutate({ id: collection.id, name: n }, { onSuccess: () => setRenaming(false) })}
          onClose={() => {
            rename.reset();
            setRenaming(false);
          }}
        />
      ) : null}
    </FrostPage>
  );
}
