import type { Activity, CompleteSessionInput, Experience, SessionDetail, SessionSummary } from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { invalidateActivitySummaries } from '@/features/activities/queries';
import { api } from '@/lib/api';
import { qk } from '@/lib/queryClient';

export interface SessionFilters {
  kind: 'gym' | 'yoga';
  level?: Experience;
  maxMinutes?: number;
  equipment?: 'none';
}

export function useSessions(filters: SessionFilters) {
  return useQuery({
    queryKey: qk.sessions(filters),
    queryFn: () =>
      api.get<SessionSummary[]>('/sessions', {
        kind: filters.kind,
        level: filters.level,
        maxMinutes: filters.maxMinutes,
        equipment: filters.equipment,
      }),
  });
}

export function useSession(id: string) {
  return useQuery({ queryKey: qk.session(id), queryFn: () => api.get<SessionDetail>(`/sessions/${id}`) });
}

export function useCompleteSession(sessionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CompleteSessionInput) => api.post<Activity>(`/sessions/${sessionId}/complete`, input),
    onSuccess: (a) => {
      qc.setQueryData(qk.activity(a.id), a);
      invalidateActivitySummaries(qc);
    },
  });
}
