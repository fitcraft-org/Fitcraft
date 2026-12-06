import type { Activity, ActivityStreams, CreateActivityInput, Page, Visibility } from '@fitcraft/shared';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { qk } from '@/lib/queryClient';

export function useActivity(id: string) {
  return useQuery({ queryKey: qk.activity(id), queryFn: () => api.get<Activity>(`/activities/${id}`) });
}

/** Chart samples; only fetched for activities with a recorded track. */
export function useActivityStreams(id: string, enabled: boolean) {
  return useQuery({ queryKey: [...qk.activity(id), 'streams'], queryFn: () => api.get<ActivityStreams>(`/activities/${id}/streams`), enabled, staleTime: Infinity });
}

export function useMyActivities() {
  return useInfiniteQuery({
    queryKey: qk.myActivities,
    queryFn: ({ pageParam }) => api.get<Page<Activity>>('/activities', { cursor: pageParam ?? undefined, limit: 20 }),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });
}

export interface ActivityPatch {
  title?: string;
  description?: string;
  visibility?: Visibility;
  hideMap?: boolean;
  perceivedEffort?: number;
}

/** Invalidate everything that summarises activities. */
export function invalidateActivitySummaries(qc: ReturnType<typeof useQueryClient>) {
  void qc.invalidateQueries({ queryKey: qk.myActivities });
  void qc.invalidateQueries({ queryKey: qk.journey });
  void qc.invalidateQueries({ queryKey: ['day'] });
  void qc.invalidateQueries({ queryKey: qk.feed });
  void qc.invalidateQueries({ queryKey: ['enrolment'] });
  void qc.invalidateQueries({ queryKey: qk.challenges });
}

export function useUpdateActivity(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: ActivityPatch) => api.patch<Activity>(`/activities/${id}`, patch),
    onSuccess: (a) => {
      qc.setQueryData(qk.activity(id), a);
      invalidateActivitySummaries(qc);
    },
  });
}

export function useDeleteActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/activities/${id}`),
    onSuccess: (_r, id) => {
      qc.removeQueries({ queryKey: qk.activity(id) });
      invalidateActivitySummaries(qc);
    },
  });
}

/** Direct create (used for small manual entries; GPS uploads go through the outbox). */
export function useCreateActivity() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateActivityInput) => api.post<Activity>('/activities', input),
    onSuccess: (a) => {
      qc.setQueryData(qk.activity(a.id), a);
      invalidateActivitySummaries(qc);
    },
  });
}
