import type {
  CollectionInput,
  CreateReelInput,
  ExploreSearchResult,
  Page,
  Post,
  Reel,
  ReelCollection,
  ReelExploreState,
  ReelFeed,
  ReelHideInput,
  ReelInsights,
  ReelViewInput,
  RemovedFiles,
  SaveReelInput,
  SaveReelResult,
  UpdateReelInput,
} from '@fitcraft/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type Query, type QueryClient } from '@tanstack/react-query';

import { useMe, useMeData } from '@/features/me/queries';
import { api, ApiError } from '@/lib/api';
import { removeStoredFiles } from '@/lib/media';
import { qk } from '@/lib/queryClient';

const PAGE = 18;

/** "For you" has no topic; everything else is a `ReelFeed`. */
export type ReelFeedKey = ReelFeed | 'for_you';

/**
 * Where a list of reels comes from: an Explore feed (a saved list may name a
 * collection), or the expert form checks posted on one reel.
 */
export type ReelSource = { feed: ReelFeedKey; collection?: string | null } | { repliesOf: string };

export const reelKeys = {
  all: ['reels'] as const,
  /** Every list of reels sits under this key: feeds, saved collections and form-check replies. */
  feeds: ['reels', 'feed'] as const,
  feed: (feed: ReelFeedKey, collection?: string | null) => (collection ? (['reels', 'feed', feed, collection] as const) : (['reels', 'feed', feed] as const)),
  replies: (id: string) => ['reels', 'feed', 'replies', id] as const,
  peek: (feed: ReelFeedKey) => ['reels', 'peek', feed] as const,
  featured: ['reels', 'featured'] as const,
  detail: (id: string) => ['reels', 'detail', id] as const,
  collections: ['reels', 'collections'] as const,
  insights: (id: string) => ['reels', 'insights', id] as const,
};

// ---------------------------------------------------------------- cache helpers

type Pages = InfiniteData<Page<Reel>>;

const isPostList = (q: Query) => q.queryKey[0] === 'feed' || ((q.queryKey[0] === 'club' || q.queryKey[0] === 'network') && q.queryKey[2] === 'posts');
const isSearch = (q: Query) => q.queryKey[0] === 'search';
const hasReels = (d: unknown): d is ExploreSearchResult => !!d && typeof d === 'object' && Array.isArray((d as ExploreSearchResult).reels);

/** A reel we already hold (a detail, the hero, a list page or a search result). */
export function findCachedReel(qc: QueryClient, id: string): Reel | undefined {
  const detail = qc.getQueryData<Reel>(reelKeys.detail(id));
  if (detail) return detail;
  const featured = qc.getQueryData<Reel | null>(reelKeys.featured);
  if (featured?.id === id) return featured;
  for (const [, data] of qc.getQueriesData<Pages>({ queryKey: reelKeys.feeds })) {
    const hit = data?.pages?.flatMap((p) => p.items).find((r) => r.id === id);
    if (hit) return hit;
  }
  for (const [, data] of qc.getQueriesData<unknown>({ predicate: isSearch })) {
    const hit = hasReels(data) ? data.reels.find((r) => r.id === id) : undefined;
    if (hit) return hit;
  }
  return undefined;
}

/** Apply a change to every cached reel (lists, the hero, details and search results). */
function mapCachedReels(qc: QueryClient, map: (r: Reel) => Reel) {
  qc.setQueriesData<Pages>({ queryKey: reelKeys.feeds }, (d) => (d?.pages ? { ...d, pages: d.pages.map((pg) => ({ ...pg, items: pg.items.map(map) })) } : d));
  qc.setQueriesData<Page<Reel>>({ queryKey: ['reels', 'peek'] }, (d) => (d?.items ? { ...d, items: d.items.map(map) } : d));
  qc.setQueryData<Reel | null>(reelKeys.featured, (r) => (r ? map(r) : r));
  qc.setQueriesData<Reel>({ queryKey: ['reels', 'detail'] }, (r) => (r ? map(r) : r));
  qc.setQueriesData<unknown>({ predicate: isSearch }, (d: unknown) => (hasReels(d) ? { ...d, reels: d.reels.map(map) } : d));
}

/** Apply a change to a reel wherever it is cached, and (with `post`) to the same post in the Feed and on profiles. */
export function updateReelEverywhere(qc: QueryClient, id: string, fn: (r: Reel) => Reel, post?: (p: Post) => Post) {
  mapCachedReels(qc, (r) => (r.id === id ? fn(r) : r));
  if (post) {
    const pmap = (p: Post) => (p.id === id ? post(p) : p);
    qc.setQueriesData<InfiniteData<Page<Post>>>({ predicate: isPostList }, (d) => (d?.pages ? { ...d, pages: d.pages.map((pg) => ({ ...pg, items: pg.items.map(pmap) })) } : d));
    qc.setQueryData<Post>(qk.post(id), (p) => (p ? post(p) : p));
  }
}

/** Take reels out of Explore's lists (Not interested, Hide this person, deleted). */
function removeReels(qc: QueryClient, drop: (r: Reel) => boolean) {
  qc.setQueriesData<Pages>({ queryKey: reelKeys.feeds }, (d) => (d?.pages ? { ...d, pages: d.pages.map((pg) => ({ ...pg, items: pg.items.filter((r) => !drop(r)) })) } : d));
  qc.setQueriesData<Page<Reel>>({ queryKey: ['reels', 'peek'] }, (d) => (d?.items ? { ...d, items: d.items.filter((r) => !drop(r)) } : d));
  qc.setQueryData<Reel | null>(reelKeys.featured, (r) => (r && drop(r) ? null : r));
  qc.setQueriesData<unknown>({ predicate: isSearch }, (d: unknown) => (hasReels(d) ? { ...d, reels: d.reels.filter((r) => !drop(r)) } : d));
}

// ---------------------------------------------------------------- queries

/**
 * A list of reels from a stable cursor: For you (no topic), one topic, your
 * saved reels (optionally one collection), or the form checks on a reel.
 */
export function useReelList(source: ReelSource, { frozen = false, enabled = true }: { frozen?: boolean; enabled?: boolean } = {}) {
  const repliesOf = 'repliesOf' in source ? source.repliesOf : null;
  const feed = 'feed' in source ? source.feed : 'for_you';
  const collection = 'feed' in source ? (source.collection ?? null) : null;
  return useInfiniteQuery({
    // The player keeps the order it opened with: no refetch (and no reshuffle) while you watch.
    refetchOnWindowFocus: !frozen,
    refetchOnMount: !frozen,
    enabled,
    queryKey: repliesOf ? reelKeys.replies(repliesOf) : reelKeys.feed(feed, collection),
    queryFn: async ({ pageParam }: { pageParam: string | null }): Promise<Page<Reel>> => {
      if (repliesOf) {
        try {
          return await api.get<Page<Reel>>(`/reels/${repliesOf}/replies`, { cursor: pageParam ?? undefined, limit: PAGE });
        } catch (e) {
          // No replies to show (the reel is gone, or the server doesn't have form checks yet).
          if (e instanceof ApiError && e.status === 404) return { items: [], nextCursor: null };
          throw e;
        }
      }
      return api.get<Page<Reel>>('/reels', {
        topic: feed === 'for_you' ? undefined : feed,
        collection: feed === 'saved' && collection ? collection : undefined,
        cursor: pageParam ?? undefined,
        limit: PAGE,
      });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Explore's reels: For you (no topic), one topic, or your saved reels. */
export function useReelFeed(feed: ReelFeedKey = 'for_you', { frozen = false, collection = null }: { frozen?: boolean; collection?: string | null } = {}) {
  return useReelList({ feed, collection }, { frozen });
}

/** The hero: the best recent reel, or nothing. A missing endpoint counts as nothing. */
export function useFeaturedReel() {
  return useQuery({
    queryKey: reelKeys.featured,
    queryFn: async () => {
      try {
        return (await api.get<Reel | null>('/reels/featured')) ?? null;
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
  });
}

async function savedPeek(): Promise<Page<Reel>> {
  try {
    return await api.get<Page<Reel>>('/reels', { topic: 'saved', limit: 1 });
  } catch {
    return { items: [], nextCursor: null };
  }
}

/** Whether you have saved any reels (the Saved chip only shows when you have). */
export function useHasSavedReels() {
  return useQuery({ queryKey: reelKeys.peek('saved'), queryFn: savedPeek, select: (p) => p.items.length > 0 });
}

/** Your latest saved reel, for the cover of "All saved". */
export function useLatestSavedReel() {
  return useQuery({ queryKey: reelKeys.peek('saved'), queryFn: savedPeek, select: (p) => p.items[0] ?? null });
}

/** One reel. Starts from whatever the cache already holds, so the player opens at once. */
export function useReel(id: string, { enabled = true }: { enabled?: boolean } = {}) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: reelKeys.detail(id),
    queryFn: () => api.get<Reel>(`/reels/${id}`),
    placeholderData: () => findCachedReel(qc, id),
    enabled: !!id && enabled,
  });
}

/** How your own reel is doing: totals, 14 days of views and one plain sentence. */
export function useReelInsights(id: string) {
  return useQuery({ queryKey: reelKeys.insights(id), queryFn: () => api.get<ReelInsights>(`/reels/${id}/insights`), enabled: !!id, staleTime: 60_000 });
}

/**
 * Whether your own reel is in Explore yet, for its tile on your profile: from
 * the post when the server includes it, else from a reel we already hold.
 * Null for other people's reels and for reels not shared with Everyone.
 */
export function useOwnReelExploreState(post: Post): ReelExploreState | null {
  const qc = useQueryClient();
  const meId = useMe().data?.id;
  if (!post.video || !meId || post.author.id !== meId || post.visibility !== 'everyone') return null;
  const fromPost = (post.video as { exploreState?: ReelExploreState | null }).exploreState;
  if (fromPost !== undefined) return fromPost;
  return findCachedReel(qc, post.id)?.exploreState ?? null;
}

// ---------------------------------------------------------------- collections

function asCollections(d: unknown): ReelCollection[] {
  if (Array.isArray(d)) return d as ReelCollection[];
  const items = (d as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? (items as ReelCollection[]) : [];
}

/** Your collections of saved reels, most recently changed first. */
export function useReelCollections({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: reelKeys.collections,
    queryFn: async () => {
      try {
        return asCollections(await api.get<unknown>('/me/collections'));
      } catch (e) {
        // A server without collections yet: just "All saved".
        if (e instanceof ApiError && e.status === 404) return [];
        throw e;
      }
    },
    enabled,
  });
}

export function useCreateCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CollectionInput) => api.post<ReelCollection>('/me/collections', input),
    onSuccess: (c) => {
      qc.setQueryData<ReelCollection[]>(reelKeys.collections, (list) => [c, ...(list ?? []).filter((x) => x.id !== c.id)]);
    },
  });
}

export function useRenameCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.patch<ReelCollection | undefined>(`/me/collections/${id}`, { name } satisfies CollectionInput),
    onSuccess: (res, { id, name }) => {
      qc.setQueryData<ReelCollection[]>(reelKeys.collections, (list) => list?.map((c) => (c.id === id ? { ...c, ...(res && typeof res === 'object' ? res : null), name: res?.name ?? name } : c)));
    },
  });
}

export function useDeleteCollection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/me/collections/${id}`),
    onSuccess: (_r, id) => {
      qc.setQueryData<ReelCollection[]>(reelKeys.collections, (list) => list?.filter((c) => c.id !== id));
      mapCachedReels(qc, (r) => (r.collectionIds?.includes(id) ? { ...r, collectionIds: r.collectionIds.filter((x) => x !== id) } : r));
      qc.removeQueries({ queryKey: reelKeys.feed('saved', id) });
    },
  });
}

// ---------------------------------------------------------------- mutations

/**
 * Like (the heart): the post's kudos, counted for everyone as on any post.
 * Optimistic in every reel list and in the Feed and profile posts.
 */
export function useToggleReelKudos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ reel }: { reel: Reel }) =>
      reel.hasKudos
        ? api.delete<{ kudosCount: number; hasKudos: boolean }>(`/posts/${reel.id}/kudos`)
        : api.post<{ kudosCount: number; hasKudos: boolean }>(`/posts/${reel.id}/kudos`),
    // Optimistic: flip at once, roll back on failure.
    onMutate: async ({ reel }) => {
      await qc.cancelQueries({ queryKey: reelKeys.all });
      const on = !reel.hasKudos;
      const delta = on ? 1 : -1;
      updateReelEverywhere(
        qc,
        reel.id,
        (r) => ({ ...r, hasKudos: on, kudosCount: Math.max(0, (r.kudosCount ?? 0) + delta) }),
        (p) => ({ ...p, hasKudos: on, kudosCount: Math.max(0, p.kudosCount + delta) }),
      );
      return { previous: reel };
    },
    onError: (_e, _v, ctx) => {
      const prev = ctx?.previous;
      if (!prev) return;
      updateReelEverywhere(
        qc,
        prev.id,
        (r) => ({ ...r, hasKudos: prev.hasKudos, kudosCount: prev.kudosCount }),
        (p) => ({ ...p, hasKudos: prev.hasKudos, kudosCount: Math.max(0, p.kudosCount + (prev.hasKudos ? 1 : -1)) }),
      );
    },
    onSuccess: (res, { reel }) => {
      updateReelEverywhere(
        qc,
        reel.id,
        (r) => ({ ...r, hasKudos: res.hasKudos, kudosCount: res.kudosCount }),
        (p) => ({ ...p, hasKudos: res.hasKudos, kudosCount: res.kudosCount }),
      );
    },
  });
}

/** Cheer (the party popper). Counts are the creator's alone; everyone else only sees their own cheer. */
export function useToggleReelCheer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ reel }: { reel: Reel }) =>
      reel.hasCheered
        ? api.delete<{ cheerCount: number; hasCheered: boolean }>(`/posts/${reel.id}/cheer`)
        : api.post<{ cheerCount: number; hasCheered: boolean }>(`/posts/${reel.id}/cheer`),
    // Optimistic: flip at once, roll back on failure.
    onMutate: async ({ reel }) => {
      await qc.cancelQueries({ queryKey: reelKeys.all });
      const on = !reel.hasCheered;
      const delta = on ? 1 : -1;
      updateReelEverywhere(
        qc,
        reel.id,
        (r) => ({ ...r, hasCheered: on, cheerCount: r.cheerCount == null ? null : Math.max(0, r.cheerCount + delta) }),
        (p) => ({ ...p, hasCheered: on, cheerCount: Math.max(0, p.cheerCount + delta) }),
      );
      return { previous: reel };
    },
    onError: (_e, _v, ctx) => {
      const prev = ctx?.previous;
      if (!prev) return;
      updateReelEverywhere(
        qc,
        prev.id,
        (r) => ({ ...r, hasCheered: prev.hasCheered, cheerCount: prev.cheerCount }),
        (p) => ({ ...p, hasCheered: prev.hasCheered, cheerCount: Math.max(0, p.cheerCount + (prev.hasCheered ? 1 : -1)) }),
      );
    },
    onSuccess: (res, { reel }) => {
      updateReelEverywhere(
        qc,
        reel.id,
        (r) => ({ ...r, hasCheered: res.hasCheered, cheerCount: r.isMine ? res.cheerCount : null }),
        (p) => ({ ...p, hasCheered: res.hasCheered, cheerCount: res.cheerCount }),
      );
    },
  });
}

const isSaveResult = (d: unknown): d is SaveReelResult => !!d && typeof d === 'object' && typeof (d as SaveReelResult).isSaved === 'boolean' && Array.isArray((d as SaveReelResult).collectionIds);

function afterSaveChange(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: reelKeys.feed('saved') });
  void qc.invalidateQueries({ queryKey: reelKeys.peek('saved') });
  void qc.invalidateQueries({ queryKey: reelKeys.collections });
}

/** Saves run one after another, so quick taps in "Save to" land in order. */
const SAVE_SCOPE = { id: 'reels.save' };

/**
 * Save a reel: to "All saved" alone (no `collectionIds`), or with
 * `collectionIds` naming exactly which of your collections hold it.
 */
export function useSaveReel() {
  const qc = useQueryClient();
  return useMutation({
    scope: SAVE_SCOPE,
    mutationFn: ({ reel, collectionIds }: { reel: Reel; collectionIds?: string[] }) =>
      api.post<SaveReelResult | undefined>(`/reels/${reel.id}/save`, collectionIds ? ({ collectionIds } satisfies SaveReelInput) : undefined),
    onMutate: async ({ reel, collectionIds }) => {
      await qc.cancelQueries({ queryKey: reelKeys.all });
      updateReelEverywhere(qc, reel.id, (r) => ({ ...r, isSaved: true, collectionIds: collectionIds ?? r.collectionIds ?? [] }));
      // The Saved chip appears with your first save.
      if (!reel.isSaved) qc.setQueryData<Page<Reel>>(reelKeys.peek('saved'), (d) => (d && !d.items.length ? { ...d, items: [reel] } : d));
      return { previous: reel };
    },
    onError: (_e, _v, ctx) => {
      const prev = ctx?.previous;
      if (prev) updateReelEverywhere(qc, prev.id, (r) => ({ ...r, isSaved: prev.isSaved, collectionIds: prev.collectionIds ?? [] }));
    },
    onSuccess: (res, { reel }) => {
      if (isSaveResult(res)) updateReelEverywhere(qc, reel.id, (r) => ({ ...r, isSaved: res.isSaved, collectionIds: res.collectionIds }));
    },
    onSettled: () => afterSaveChange(qc),
  });
}

/** Remove a reel from "All saved" and from every collection. */
export function useUnsaveReel() {
  const qc = useQueryClient();
  return useMutation({
    scope: SAVE_SCOPE,
    mutationFn: ({ reel }: { reel: Reel }) => api.delete<SaveReelResult | undefined>(`/reels/${reel.id}/save`),
    onMutate: async ({ reel }) => {
      await qc.cancelQueries({ queryKey: reelKeys.all });
      updateReelEverywhere(qc, reel.id, (r) => ({ ...r, isSaved: false, collectionIds: [] }));
      return { previous: reel };
    },
    onError: (_e, _v, ctx) => {
      const prev = ctx?.previous;
      if (prev) updateReelEverywhere(qc, prev.id, (r) => ({ ...r, isSaved: prev.isSaved, collectionIds: prev.collectionIds ?? [] }));
    },
    onSettled: () => afterSaveChange(qc),
  });
}

/** "Not interested" (one reel) or "Hide this person" (their reels on Explore). */
export function useHideReel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ reel, scope }: { reel: Reel; scope: ReelHideInput['scope'] }) => api.post<void>(`/reels/${reel.id}/hide`, { scope } satisfies ReelHideInput),
    onSuccess: (_r, { reel, scope }) => removeReels(qc, (r) => (scope === 'author' ? r.author.id === reel.author.id : r.id === reel.id)),
  });
}

export function useUpdateReel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateReelInput }) => api.patch<Reel>(`/reels/${id}`, input),
    onSuccess: (reel) => {
      updateReelEverywhere(qc, reel.id, () => reel, (p) => ({ ...p, body: reel.caption, visibility: reel.visibility }));
      qc.setQueryData(reelKeys.detail(reel.id), reel);
    },
  });
}

/**
 * Delete your reel. The server lists the stored files (video and poster) and
 * the app deletes them with your own session; a file left behind is harmless.
 */
export function useDeleteReel() {
  const qc = useQueryClient();
  const me = useMeData();
  return useMutation({
    mutationFn: (id: string) => api.delete<RemovedFiles | undefined>(`/reels/${id}`),
    onSuccess: (res, id) => {
      if (res && Array.isArray(res.files)) void removeStoredFiles(res.files, me.id);
      removeReels(qc, (r) => r.id === id);
      qc.removeQueries({ queryKey: reelKeys.detail(id) });
      qc.removeQueries({ queryKey: reelKeys.insights(id) });
      qc.setQueriesData<InfiniteData<Page<Post>>>({ predicate: isPostList }, (d) => (d?.pages ? { ...d, pages: d.pages.map((pg) => ({ ...pg, items: pg.items.filter((p) => p.id !== id) })) } : d));
      qc.removeQueries({ queryKey: qk.post(id) });
      // A deleted form check no longer counts on the reel it answered.
      void qc.invalidateQueries({ queryKey: ['reels', 'feed', 'replies'] });
      void qc.invalidateQueries({ queryKey: reelKeys.collections });
    },
  });
}

export function useCreateReel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateReelInput) => api.post<Reel>('/reels', input),
    onSuccess: (reel, input) => {
      qc.setQueryData(reelKeys.detail(reel.id), reel);
      if (input.replyTo) {
        const original = input.replyTo;
        updateReelEverywhere(qc, original, (r) => ({ ...r, formCheckCount: r.formCheckCount + 1 }));
        void qc.invalidateQueries({ queryKey: reelKeys.replies(original) });
      }
      void qc.invalidateQueries({ queryKey: reelKeys.feeds });
      void qc.invalidateQueries({ queryKey: qk.feed });
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'network' && q.queryKey[2] === 'posts' });
    },
  });
}

/** Comments on a reel are post comments; keep the reel's own count in step. */
export function bumpReelComments(qc: QueryClient, id: string, delta: number) {
  updateReelEverywhere(qc, id, (r) => ({ ...r, commentCount: Math.max(0, r.commentCount + delta) }));
}

/** Records a view (after about 3 s) and again when the reel is left. Never blocks or retries. */
export function sendReelView(id: string, input: ReelViewInput) {
  void api.post<void>(`/reels/${id}/view`, input).catch(() => undefined);
}
