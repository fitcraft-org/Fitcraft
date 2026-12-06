import type {
  KindWordInput,
  LifeStoriesHome,
  LifeStoriesPage,
  LifeStory,
  LifeStoryCandidates,
  LifeStoryCard,
  LifeStoryKindWord,
  LifeStoryInsights,
  LifeStoryTheme,
  LifeStoryUpdate,
  LifeStoryUpdateInput,
  Page,
  PublicProfile,
  RemovedFiles,
  SaveLifeStoryInput,
  ShapedLifeStory,
  ShapeLifeStoryInput,
  TranslatedLifeStory,
  TranslateInput,
  UpdateLifeStoryInput,
} from '@fitcraft/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';

import { api, ApiError } from '@/lib/api';
import { qk } from '@/lib/queryClient';

import { removeOwnFiles } from './files';

/**
 * Real stories (`LifeStory` in code, "Real stories" in the app): long-form,
 * permanent stories of how FitCraft changed someone's life. Every key starts
 * with `life-stories`, away from the 24-hour `stories`.
 */
export const lifeStoryKeys = {
  all: ['life-stories'] as const,
  home: ['life-stories', 'home'] as const,
  list: (theme: LifeStoryTheme | null) => ['life-stories', 'list', theme ?? 'all'] as const,
  mine: ['life-stories', 'mine'] as const,
  candidates: ['life-stories', 'milestones'] as const,
  story: (id: string) => ['life-stories', 'story', id] as const,
  kindWords: (id: string) => ['life-stories', 'kind-words', id] as const,
  byUser: (userId: string) => ['life-stories', 'user', userId] as const,
  insights: (id: string) => ['life-stories', 'insights', id] as const,
  /** Keyed by the story's last edit too, so an edited story is translated afresh. */
  translation: (id: string, language: string, version: string) => ['life-stories', 'translation', id, language, version] as const,
};

/** Retry once for a dropped connection or a server hiccup; never for a refusal or "not available". */
const retryOnce = (count: number, e: unknown) => count < 1 && e instanceof ApiError && (e.status === 0 || (e.status >= 500 && e.status !== 503));

/** Pull to refresh on Explore › Real stories: everything about stories, in one go. */
export function refreshLifeStories(qc: QueryClient) {
  return qc.invalidateQueries({ queryKey: lifeStoryKeys.all });
}

export function useLifeStoriesHome(enabled = true) {
  return useQuery({ queryKey: lifeStoryKeys.home, queryFn: () => api.get<LifeStoriesHome>('/life-stories/home'), enabled });
}

/** Published stories for Everyone, newest first; one theme or all of them. */
export function useLifeStories(theme: LifeStoryTheme | null, enabled = true) {
  return useInfiniteQuery({
    queryKey: lifeStoryKeys.list(theme),
    queryFn: ({ pageParam }: { pageParam: string | null }) => api.get<LifeStoriesPage>('/life-stories', { theme: theme ?? undefined, cursor: pageParam ?? undefined, limit: 20 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
    enabled,
  });
}

export function useLifeStory(id: string) {
  return useQuery({ queryKey: lifeStoryKeys.story(id), queryFn: () => api.get<LifeStory>(`/life-stories/${id}`), enabled: !!id });
}

/** Your own story (any state), or null before you start one. */
export function useMyLifeStory(enabled = true) {
  return useQuery({ queryKey: lifeStoryKeys.mine, queryFn: async () => (await api.get<LifeStory | null>('/life-stories/mine')) ?? null, enabled });
}

/** What the composer offers: milestones from your history and the things that helped. */
export function useLifeStoryCandidates(enabled = true) {
  return useQuery({ queryKey: lifeStoryKeys.candidates, queryFn: () => api.get<LifeStoryCandidates>('/life-stories/milestones'), enabled, staleTime: 5 * 60_000 });
}

/** A member's published story that you may read, for their profile; null when there is none. */
export function useUserLifeStory(userId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: lifeStoryKeys.byUser(userId ?? ''),
    queryFn: async () => (await api.get<LifeStoryCard | null>(`/users/${userId}/life-story`)) ?? null,
    enabled: !!userId && enabled,
    // A profile without a story is common; a missing route is not worth retrying.
    retry: false,
  });
}

/** The author's profile, for the follow pill in the reader (shares the profile cache). */
export function useStoryAuthor(handle: string | null) {
  return useQuery({ queryKey: qk.user(handle ?? ''), queryFn: () => api.get<PublicProfile>(`/users/${encodeURIComponent(handle ?? '')}`), enabled: !!handle, retry: false });
}

/** Kind words sent to your story (only the author can read them). */
export function useKindWords(id: string, enabled = true) {
  return useQuery({
    queryKey: lifeStoryKeys.kindWords(id),
    queryFn: async () => {
      const r = await api.get<LifeStoryKindWord[] | Page<LifeStoryKindWord>>(`/life-stories/${id}/kind-words`);
      return Array.isArray(r) ? r : (r?.items ?? []);
    },
    enabled: !!id && enabled,
  });
}

/** How your story is doing: reads by day in your time zone, helped, inspired, kind words and one plain sentence. Author only. */
export function useLifeStoryInsights(id: string, enabled = true) {
  return useQuery({
    queryKey: lifeStoryKeys.insights(id),
    queryFn: () => api.get<LifeStoryInsights>(`/life-stories/${id}/insights`),
    enabled: !!id && enabled,
    retry: retryOnce,
  });
}

/**
 * A story in another language, made by AI on request and cached by the
 * server. Runs only once the reader asks (`language` set). 503 when AI is off.
 */
export function useLifeStoryTranslation(story: { id: string; updatedAt: string } | null | undefined, language: string | null) {
  return useQuery({
    queryKey: lifeStoryKeys.translation(story?.id ?? '', language ?? '', story?.updatedAt ?? ''),
    queryFn: () => api.post<TranslatedLifeStory>(`/life-stories/${story!.id}/translate`, { language: language! } satisfies TranslateInput),
    enabled: !!story?.id && !!language,
    staleTime: Infinity,
    gcTime: 30 * 60_000,
    retry: retryOnce,
  });
}

// ---------------------------------------------------------------- writing

/** Seed every cache that shows your story, so screens agree without a refetch. */
function storeMine(qc: QueryClient, story: LifeStory) {
  qc.setQueryData(lifeStoryKeys.mine, story);
  qc.setQueryData(lifeStoryKeys.story(story.id), story);
}

export function useCreateLifeStory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<SaveLifeStoryInput>) => api.post<LifeStory>('/life-stories', input),
    onSuccess: (story) => {
      if (story?.id) storeMine(qc, story);
      void qc.invalidateQueries({ queryKey: lifeStoryKeys.home });
    },
  });
}

export function useSaveLifeStory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateLifeStoryInput }) => api.patch<LifeStory>(`/life-stories/${id}`, input),
    onSuccess: (story) => {
      if (story?.id) storeMine(qc, story);
    },
  });
}

export function useSubmitLifeStory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.post<LifeStory>(`/life-stories/${id}/submit`),
    onSuccess: (story) => {
      if (story?.id) storeMine(qc, story);
      void qc.invalidateQueries({ queryKey: lifeStoryKeys.all });
    },
  });
}

/** Deletes your story, then its photos in Storage (the server lists them; only your own folder is touched). */
export function useDeleteLifeStory(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete<RemovedFiles | undefined>(`/life-stories/${id}`),
    onSuccess: (r, id) => {
      void removeOwnFiles(r?.files, userId);
      qc.setQueryData(lifeStoryKeys.mine, null);
      qc.removeQueries({ queryKey: lifeStoryKeys.story(id) });
      qc.removeQueries({ queryKey: lifeStoryKeys.insights(id) });
      void qc.invalidateQueries({ queryKey: lifeStoryKeys.all });
    },
  });
}

/** Unpublish: the story stays yours, visible to you only. */
export function useUnpublishLifeStory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.patch<LifeStory>(`/life-stories/${id}`, { visibility: 'only_me' } satisfies UpdateLifeStoryInput),
    onSuccess: (story) => {
      if (story?.id) storeMine(qc, story);
      void qc.invalidateQueries({ queryKey: lifeStoryKeys.all });
    },
  });
}

// ---------------------------------------------------------------- updates ("6 months later")

/** Puts an update into every cache that shows your story. */
function withUpdates(qc: QueryClient, storyId: string, fn: (u: LifeStoryUpdate[]) => LifeStoryUpdate[]) {
  const patch = (s: LifeStory | null | undefined) => (s && s.id === storyId ? { ...s, updates: fn(s.updates ?? []) } : s);
  qc.setQueryData<LifeStory | null>(lifeStoryKeys.mine, patch);
  qc.setQueryData<LifeStory>(lifeStoryKeys.story(storyId), (s) => patch(s) ?? undefined);
}

/** Adds an update to your published story. Everyone stories are read by our team first; the reply says which. */
export function useAddLifeStoryUpdate(storyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: LifeStoryUpdateInput) => api.post<LifeStoryUpdate>(`/life-stories/${storyId}/updates`, input),
    onSuccess: (u) => {
      if (u?.id) withUpdates(qc, storyId, (list) => [...list.filter((x) => x.id !== u.id), u]);
      void qc.invalidateQueries({ queryKey: lifeStoryKeys.mine });
      void qc.invalidateQueries({ queryKey: lifeStoryKeys.story(storyId) });
    },
  });
}

/** Deletes one of your updates; it leaves the screen at once and comes back if the server refuses. */
export function useDeleteLifeStoryUpdate(storyId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (updateId: string) => api.delete(`/life-stories/${storyId}/updates/${updateId}`),
    onMutate: async (updateId) => {
      await qc.cancelQueries({ queryKey: lifeStoryKeys.mine });
      const prevMine = qc.getQueryData<LifeStory | null>(lifeStoryKeys.mine);
      const prevStory = qc.getQueryData<LifeStory>(lifeStoryKeys.story(storyId));
      withUpdates(qc, storyId, (list) => list.filter((x) => x.id !== updateId));
      return { prevMine, prevStory };
    },
    onError: (_e, _id, ctx) => {
      if (ctx?.prevMine !== undefined) qc.setQueryData(lifeStoryKeys.mine, ctx.prevMine);
      if (ctx?.prevStory) qc.setQueryData(lifeStoryKeys.story(storyId), ctx.prevStory);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: lifeStoryKeys.story(storyId) });
    },
  });
}

/** "Help me shape this": suggestions only; the composer applies what the author picks. 503 when writing help is off. */
export function useShapeLifeStory() {
  return useMutation({ mutationFn: (input: ShapeLifeStoryInput) => api.post<ShapedLifeStory>('/life-stories/shape', input) });
}

// ---------------------------------------------------------------- reading

/** "This helped me": a private toggle (no public count), updated at once and settled by the server. */
export function useHelpedToggle(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => (on ? api.post<unknown>(`/life-stories/${id}/helped`) : api.delete(`/life-stories/${id}/helped`)),
    onMutate: async (on) => {
      await qc.cancelQueries({ queryKey: lifeStoryKeys.story(id) });
      const prev = qc.getQueryData<LifeStory>(lifeStoryKeys.story(id));
      if (prev) qc.setQueryData<LifeStory>(lifeStoryKeys.story(id), { ...prev, hasHelped: on });
      return { prev };
    },
    onError: (_e, _on, ctx) => {
      if (ctx?.prev) qc.setQueryData(lifeStoryKeys.story(id), ctx.prev);
    },
  });
}

/** Records one read (the server counts each reader once). Failures stay silent. */
export function useRecordRead(id: string) {
  return useMutation({ mutationFn: () => api.post<unknown>(`/life-stories/${id}/read`) });
}

export function useSendKindWord(id: string) {
  return useMutation({ mutationFn: (input: KindWordInput) => api.post<unknown>(`/life-stories/${id}/kind-words`, input) });
}
