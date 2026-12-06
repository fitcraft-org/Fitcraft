import type {
  Activity,
  Comment,
  CreateCommentInput,
  CreatePostInput,
  Notification,
  Page,
  Post,
  PublicProfile,
  ReportInput,
  UserSummary,
} from '@fitcraft/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type Query, type QueryClient } from '@tanstack/react-query';

import { updateReelEverywhere } from '@/features/reels/queries';
import { api } from '@/lib/api';
import { qk } from '@/lib/queryClient';

const PAGE = 20;

function pageQuery<T>(path: string) {
  return ({ pageParam }: { pageParam: string | null }) => api.get<Page<T>>(path, { cursor: pageParam ?? undefined, limit: PAGE });
}

export function flattenPages<T>(data: InfiniteData<Page<T>> | undefined): T[] {
  return data?.pages.flatMap((p) => p.items) ?? [];
}

// ---------------------------------------------------------------- feed & posts

export type FeedTab = 'for_you' | 'following' | 'clubs';

/**
 * The home feed. The app shows one feed, `for_you`: your circle first, then suggested
 * public posts (each marked `suggested`). Each tab is cached under the shared `feed`
 * key, so invalidating the feed refreshes every tab.
 */
export function useFeed(tab: FeedTab = 'for_you') {
  return useInfiniteQuery({
    queryKey: [...qk.feed, tab],
    queryFn: ({ pageParam }: { pageParam: string | null }) => api.get<Page<Post>>('/feed', { cursor: pageParam ?? undefined, limit: PAGE, tab }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useClubPosts(slug: string) {
  return useInfiniteQuery({
    queryKey: qk.clubPosts(slug),
    queryFn: pageQuery<Post>(`/clubs/${slug}/posts`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function usePost(id: string) {
  return useQuery({ queryKey: qk.post(id), queryFn: () => api.get<Post>(`/posts/${id}`) });
}

/** Paged post lists: home feed tabs, club feeds and profile posts (`nk.userPosts` in network.ts). */
const isPostList = (q: Query) =>
  q.queryKey[0] === 'feed' || ((q.queryKey[0] === 'club' || q.queryKey[0] === 'network') && q.queryKey[2] === 'posts');

/** Apply a change to a post wherever it is cached (feed pages, club feeds, profile posts, detail). */
function updatePostEverywhere(qc: QueryClient, id: string, fn: (p: Post) => Post) {
  qc.setQueriesData<InfiniteData<Page<Post>>>({ predicate: isPostList }, (data) =>
    data
      ? { ...data, pages: data.pages.map((pg) => ({ ...pg, items: pg.items.map((p) => (p.id === id ? fn(p) : p)) })) }
      : data,
  );
  qc.setQueryData<Post>(qk.post(id), (p) => (p ? fn(p) : p));
}

/** Taking a challenge puts the viewer in it, so every cached post carrying it shows that. */
function markChallengeTaken(qc: QueryClient, challengeId: string) {
  const mark = (p: Post): Post =>
    p.challenge?.id === challengeId && !p.challenge.hasTaken ? { ...p, challenge: { ...p.challenge, hasTaken: true } } : p;
  qc.setQueriesData<InfiniteData<Page<Post>>>({ predicate: isPostList }, (data) =>
    data ? { ...data, pages: data.pages.map((pg) => ({ ...pg, items: pg.items.map(mark) })) } : data,
  );
  // Post detail is ['post', id]; longer keys under it hold comments.
  qc.setQueriesData<Post>({ predicate: (q) => q.queryKey[0] === 'post' && q.queryKey.length === 2 }, (p) => (p ? mark(p) : p));
}

function removePostEverywhere(qc: QueryClient, id: string) {
  qc.setQueriesData<InfiniteData<Page<Post>>>({ predicate: isPostList }, (data) =>
    data ? { ...data, pages: data.pages.map((pg) => ({ ...pg, items: pg.items.filter((p) => p.id !== id) })) } : data,
  );
  qc.removeQueries({ queryKey: qk.post(id) });
}

export function useToggleKudos() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ post }: { post: Post }) =>
      post.hasKudos
        ? api.delete<{ kudosCount: number; hasKudos: boolean }>(`/posts/${post.id}/kudos`)
        : api.post<{ kudosCount: number; hasKudos: boolean }>(`/posts/${post.id}/kudos`),
    // Optimistic: flip immediately, roll back on failure.
    onMutate: async ({ post }) => {
      await qc.cancelQueries({ queryKey: qk.feed });
      const delta = post.hasKudos ? -1 : 1;
      updatePostEverywhere(qc, post.id, (p) => ({
        ...p,
        hasKudos: !post.hasKudos,
        kudosCount: Math.max(0, p.kudosCount + delta),
      }));
      // A reel liked from the Feed shows the same like in the reel player.
      if (post.type === 'reel') updateReelEverywhere(qc, post.id, (r) => ({ ...r, hasKudos: !post.hasKudos, kudosCount: Math.max(0, (r.kudosCount ?? 0) + delta) }));
      return { previous: post };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) {
        const prev = ctx.previous;
        updatePostEverywhere(qc, prev.id, (p) => ({ ...p, hasKudos: prev.hasKudos, kudosCount: prev.kudosCount }));
        if (prev.type === 'reel') updateReelEverywhere(qc, prev.id, (r) => ({ ...r, hasKudos: prev.hasKudos, kudosCount: prev.kudosCount }));
      }
    },
    onSuccess: (res, { post }) => {
      updatePostEverywhere(qc, post.id, (p) => ({ ...p, hasKudos: res.hasKudos, kudosCount: res.kudosCount }));
      if (post.type === 'reel') updateReelEverywhere(qc, post.id, (r) => ({ ...r, hasKudos: res.hasKudos, kudosCount: res.kudosCount }));
    },
  });
}

/** Cheer (the party popper): a toggle like kudos, with its own count. */
export function useToggleCheer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ post }: { post: Post }) =>
      post.hasCheered
        ? api.delete<{ cheerCount: number; hasCheered: boolean }>(`/posts/${post.id}/cheer`)
        : api.post<{ cheerCount: number; hasCheered: boolean }>(`/posts/${post.id}/cheer`),
    // Optimistic: flip immediately, roll back on failure.
    onMutate: async ({ post }) => {
      await qc.cancelQueries({ queryKey: qk.feed });
      updatePostEverywhere(qc, post.id, (p) => ({
        ...p,
        hasCheered: !post.hasCheered,
        cheerCount: Math.max(0, p.cheerCount + (post.hasCheered ? -1 : 1)),
      }));
      return { previous: post };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.previous) {
        const prev = ctx.previous;
        updatePostEverywhere(qc, prev.id, (p) => ({ ...p, hasCheered: prev.hasCheered, cheerCount: prev.cheerCount }));
      }
    },
    onSuccess: (res, { post }) => {
      updatePostEverywhere(qc, post.id, (p) => ({ ...p, hasCheered: res.hasCheered, cheerCount: res.cheerCount }));
    },
  });
}

/**
 * Take the challenge a post carries: joins it (no-op if already in) and counts
 * toward "joined from this post". There is no undo here; leaving is the
 * challenge's own business.
 */
export function useTakeChallenge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ post }: { post: Post }) => api.post<{ takenCount: number; hasTaken: boolean }>(`/posts/${post.id}/challenge`),
    onMutate: async ({ post }) => {
      await qc.cancelQueries({ queryKey: qk.feed });
      // Only count the tap if the viewer was not already in (the server does the same) and the challenge is still open.
      if (post.challenge?.open && !post.challenge.hasTaken) {
        updatePostEverywhere(qc, post.id, (p) =>
          p.challenge ? { ...p, challenge: { ...p.challenge, hasTaken: true, takenCount: p.challenge.takenCount + 1 } } : p,
        );
      }
      return { previous: post };
    },
    onError: (_e, _v, ctx) => {
      const prev = ctx?.previous.challenge;
      if (ctx && prev) {
        updatePostEverywhere(qc, ctx.previous.id, (p) =>
          p.challenge ? { ...p, challenge: { ...p.challenge, hasTaken: prev.hasTaken, takenCount: prev.takenCount } } : p,
        );
      }
    },
    onSuccess: (res, { post }) => {
      updatePostEverywhere(qc, post.id, (p) => (p.challenge ? { ...p, challenge: { ...p.challenge, takenCount: res.takenCount, hasTaken: res.hasTaken } } : p));
      if (res.hasTaken && post.challenge) markChallengeTaken(qc, post.challenge.id);
      // The challenge screens (list, detail, board) now include the viewer.
      void qc.invalidateQueries({ queryKey: qk.challenges });
      void qc.invalidateQueries({ queryKey: ['challenge'] });
    },
  });
}

export function useCreatePost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePostInput) => api.post<Post>('/posts', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.feed });
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'club' && q.queryKey[2] === 'posts' });
    },
  });
}

export function useEditPost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => api.patch<Post>(`/posts/${id}`, { body }),
    onSuccess: (post) => updatePostEverywhere(qc, post.id, () => post),
  });
}

export function useDeletePost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/posts/${id}`),
    onSuccess: (_r, id) => removePostEverywhere(qc, id),
  });
}

export function useComments(postId: string) {
  return useInfiniteQuery({
    queryKey: qk.comments(postId),
    queryFn: pageQuery<Comment>(`/posts/${postId}/comments`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useAddComment(postId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCommentInput) => api.post<Comment>(`/posts/${postId}/comments`, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.comments(postId) });
      updatePostEverywhere(qc, postId, (p) => ({ ...p, commentCount: p.commentCount + 1 }));
    },
  });
}

export function useDeleteComment(postId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (commentId: string) => api.delete(`/comments/${commentId}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.comments(postId) });
      updatePostEverywhere(qc, postId, (p) => ({ ...p, commentCount: Math.max(0, p.commentCount - 1) }));
    },
  });
}

export function useReport() {
  return useMutation({ mutationFn: (input: ReportInput) => api.post<void>('/reports', input) });
}

// ---------------------------------------------------------------- notifications

export function useNotifications() {
  return useInfiniteQuery({
    queryKey: qk.notifications,
    queryFn: pageQuery<Notification>('/notifications'),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids?: string[]) => api.post<void>('/notifications/read', { ids }),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.notifications }),
  });
}

// ---------------------------------------------------------------- users

export function useUserProfile(handle: string) {
  return useQuery({ queryKey: qk.user(handle), queryFn: () => api.get<PublicProfile>(`/users/${encodeURIComponent(handle)}`) });
}

export function useUserActivities(userId: string | undefined, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: qk.userActivities(userId ?? ''),
    queryFn: pageQuery<Activity>(`/users/${userId}/activities`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: !!userId && enabled,
  });
}

export function useFollow(handle: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, follow }: { userId: string; follow: boolean }): Promise<'pending' | 'following' | 'none'> => {
      if (!follow) {
        await api.delete<void>(`/users/${userId}/follow`);
        return 'none';
      }
      const res = await api.post<{ status: 'pending' | 'following' }>(`/users/${userId}/follow`);
      return res.status;
    },
    onSuccess: (status) => {
      qc.setQueryData<PublicProfile>(qk.user(handle), (p) =>
        p
          ? {
              ...p,
              followStatus: status,
              followerCount: Math.max(
                0,
                p.followerCount + (status === 'following' && p.followStatus !== 'following' ? 1 : status === 'none' && p.followStatus === 'following' ? -1 : 0),
              ),
            }
          : p,
      );
      void qc.invalidateQueries({ queryKey: qk.user(handle) });
      void qc.invalidateQueries({ queryKey: qk.feed });
    },
  });
}

export function useBlock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.post<void>(`/users/${userId}/block`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.feed });
      void qc.invalidateQueries({ queryKey: ['user'] });
    },
  });
}

/** People search for the Community hub (server requires at least 2 characters). */
export function useUserSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ['users', 'search', term] as const,
    queryFn: () => api.get<UserSummary[]>('/search/users', { q: term }),
    enabled: term.length >= 2,
    staleTime: 30_000,
  });
}
