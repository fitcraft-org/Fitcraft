import type { CreatePactInput, PactDetail, PactSummary } from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';

const keys = {
  all: ['pacts'] as const,
  one: (id: string) => ['pacts', id] as const,
};

export function usePacts() {
  return useQuery({ queryKey: keys.all, queryFn: () => api.get<PactSummary[]>('/pacts') });
}

export function usePact(id: string) {
  return useQuery({ queryKey: keys.one(id), queryFn: () => api.get<PactDetail>(`/pacts/${id}`) });
}

function useRefresh() {
  const qc = useQueryClient();
  return (p?: PactDetail) => {
    if (p) qc.setQueryData(keys.one(p.id), p);
    void qc.invalidateQueries({ queryKey: keys.all });
  };
}

export function useCreatePact() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (input: CreatePactInput) => api.post<PactDetail>('/pacts', input), onSuccess: refresh });
}

export function useJoinPact() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (code: string) => api.post<PactDetail>('/pacts/join', { code }), onSuccess: refresh });
}

export function useNudge(pactId: string) {
  return useMutation({ mutationFn: (userId: string) => api.post<void>(`/pacts/${pactId}/nudge/${userId}`) });
}

export function useLeavePact() {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (id: string) => api.post<void>(`/pacts/${id}/leave`), onSuccess: () => refresh() });
}
