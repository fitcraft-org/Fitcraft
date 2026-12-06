import type { CreateStoryInput, Story, StoryGroup, UserSummary } from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';

const key = ['stories'] as const;

/** Active stories, one group per person (yours first, then unseen). Refreshed every minute. */
export function useStories() {
  return useQuery({ queryKey: key, queryFn: () => api.get<StoryGroup[]>('/stories'), refetchInterval: 60_000, staleTime: 20_000 });
}

export function useCreateStory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateStoryInput) => api.post<Story>('/stories', input),
    onSuccess: () => void qc.invalidateQueries({ queryKey: key }),
  });
}

/** Marks a story seen. The row's rings are refreshed when the viewer closes. */
export function useViewStory() {
  return useMutation({ mutationFn: (id: string) => api.post<void>(`/stories/${id}/view`) });
}

export function useDeleteStory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/stories/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: key }),
  });
}

export function useStoryViewers(id: string | null) {
  return useQuery({
    queryKey: ['stories', 'viewers', id],
    queryFn: () => api.get<{ count: number; viewers: UserSummary[] }>(`/stories/${id}/viewers`),
    enabled: !!id,
  });
}

/**
 * Gradient presets for text stories (and the activity story card), all from
 * the one colour family: the blue accent, its deeper shade, grey and graphite.
 * The keys are the stored background names, so they stay as they are.
 */
export const STORY_GRADIENTS: Record<string, [string, string, string]> = {
  bloom: ['#8DBBFF', '#6F96D4', '#5C80B8'],
  dusk: ['#1C1E23', '#2A2D34', '#5C80B8'],
  mint: ['#2A2D34', '#4A525E', '#8B97A8'],
  sunrise: ['#5C80B8', '#8B97A8', '#C9D6E8'],
};

/** What each stored background looks like now, for screen readers. */
export const STORY_GRADIENT_NAMES: Record<string, string> = { bloom: 'Blue', dusk: 'Graphite and blue', mint: 'Grey', sunrise: 'Silver' };
