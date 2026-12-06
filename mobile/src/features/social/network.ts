import type { Board, ClubMember, FollowEntry, FollowRequest, Me, Page, Post, PublicProfile, SuggestedPerson, UserSummary } from '@fitcraft/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { uploadPhoto, type MediaKind } from '@/lib/media';
import { qk } from '@/lib/queryClient';

import type { ImagePickerAsset } from 'expo-image-picker';

const PAGE = 30;

function pageQuery<T>(path: string) {
  return ({ pageParam }: { pageParam: string | null }) => api.get<Page<T>>(path, { cursor: pageParam ?? undefined, limit: PAGE });
}

export const nk = {
  followers: (id: string) => ['network', id, 'followers'] as const,
  following: (id: string) => ['network', id, 'following'] as const,
  requests: ['network', 'requests'] as const,
  userPosts: (id: string) => ['network', id, 'posts'] as const,
  blocks: ['network', 'blocks'] as const,
  suggested: ['network', 'suggested'] as const,
  clubMembers: (slug: string) => ['club', slug, 'members'] as const,
  clubBoard: (slug: string) => ['club', slug, 'board'] as const,
  challengeBoard: (slug: string) => ['challenge', slug, 'board'] as const,
};

/** Followers or following of a member. Private profiles return 403 `private_profile` to non-followers. */
export function useConnections(userId: string | undefined, kind: 'followers' | 'following') {
  return useInfiniteQuery({
    queryKey: kind === 'followers' ? nk.followers(userId ?? '') : nk.following(userId ?? ''),
    queryFn: pageQuery<FollowEntry>(`/users/${userId}/${kind}`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: !!userId,
  });
}

export function useUserPosts(userId: string | undefined, enabled = true) {
  return useInfiniteQuery({
    queryKey: nk.userPosts(userId ?? ''),
    queryFn: pageQuery<Post>(`/users/${userId}/posts`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled: !!userId && enabled,
  });
}

export function useFollowRequests() {
  return useInfiniteQuery({
    queryKey: nk.requests,
    queryFn: pageQuery<FollowRequest>('/me/follow-requests'),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useAnswerFollowRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, accept }: { userId: string; accept: boolean }) =>
      accept ? api.post<void>(`/me/follow-requests/${userId}/accept`) : api.delete<void>(`/me/follow-requests/${userId}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: nk.requests });
      void qc.invalidateQueries({ queryKey: ['network'] });
      void qc.invalidateQueries({ queryKey: ['user'] });
      void qc.invalidateQueries({ queryKey: qk.notifications });
    },
  });
}

export function useRemoveFollower() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.delete<void>(`/me/followers/${userId}`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['network'] });
      void qc.invalidateQueries({ queryKey: ['user'] });
    },
  });
}

/** Follow or unfollow from a list row (profile screens use `useFollow`). */
export function useFollowToggle() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ userId, follow }: { userId: string; follow: boolean }) => {
      if (!follow) {
        await api.delete<void>(`/users/${userId}/follow`);
        return 'none' as const;
      }
      return (await api.post<{ status: 'pending' | 'following' }>(`/users/${userId}/follow`)).status;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['network'] });
      void qc.invalidateQueries({ queryKey: ['user'] });
      void qc.invalidateQueries({ queryKey: ['club'] });
      void qc.invalidateQueries({ queryKey: qk.feed });
    },
  });
}

export function useSuggestedPeople(limit = 12) {
  return useQuery({ queryKey: nk.suggested, queryFn: () => api.get<SuggestedPerson[]>('/people/suggested', { limit }), staleTime: 60_000 });
}

export function useBlocks() {
  return useQuery({ queryKey: nk.blocks, queryFn: () => api.get<UserSummary[]>('/me/blocks') });
}

export function useUnblock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId: string) => api.delete<void>(`/users/${userId}/block`),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: nk.blocks });
      void qc.invalidateQueries({ queryKey: qk.feed });
    },
  });
}

export function useClubMembers(slug: string) {
  return useInfiniteQuery({
    queryKey: nk.clubMembers(slug),
    queryFn: pageQuery<ClubMember>(`/clubs/${slug}/members`),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useClubBoard(slug: string) {
  return useQuery({ queryKey: nk.clubBoard(slug), queryFn: () => api.get<Board>(`/clubs/${slug}/board`) });
}

export function useChallengeBoard(slug: string, enabled = true) {
  return useQuery({ queryKey: nk.challengeBoard(slug), queryFn: () => api.get<Board>(`/challenges/${slug}/board`), enabled });
}

/**
 * Upload a new avatar or cover photo and save it on the profile. Passing
 * `null` removes the current photo.
 */
export function useSetProfilePhoto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ kind, asset, userId }: { kind: Extract<MediaKind, 'avatar' | 'cover'>; asset: ImagePickerAsset | null; userId: string }) => {
      const key = asset ? await uploadPhoto(asset, kind, userId) : null;
      return api.patch<Me>('/me', kind === 'avatar' ? { avatarKey: key } : { coverKey: key });
    },
    onSuccess: (me) => {
      qc.setQueryData(qk.me, me);
      qc.setQueryData<PublicProfile>(qk.user(me.handle), (p) => (p ? { ...p, avatarUrl: me.avatarUrl, coverUrl: me.coverUrl } : p));
      void qc.invalidateQueries({ queryKey: ['user'] });
      void qc.invalidateQueries({ queryKey: qk.feed });
    },
  });
}
