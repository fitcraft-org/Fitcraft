import type {
  InsightDetail,
  InsightFeedback,
  IntelDomain,
  IntelPermissions,
  Moment,
  PlanItem,
  PlanItemKind,
  PlanItemState,
  PlanPreview,
  Pulse,
  SleepLog,
  SleepLogInput,
} from '@fitcraft/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/lib/api';

/**
 * FitCraft Intelligence on the app: the Profile Pulse, the insight behind it,
 * your plan, sleep logs, featured moments and what Intelligence may read.
 */
export const intelKeys = {
  all: ['intelligence'] as const,
  pulse: ['intelligence', 'pulse'] as const,
  insight: (id: string) => ['intelligence', 'insight', id] as const,
  plan: ['intelligence', 'plan'] as const,
  permissions: ['intelligence', 'permissions'] as const,
  sleep: (days: number) => ['sleep', days] as const,
  sleepAll: ['sleep'] as const,
};

/** The one observation for Profile. Errors become the UNAVAILABLE state in the card. */
export function usePulse(enabled = true) {
  return useQuery({ queryKey: intelKeys.pulse, queryFn: () => api.get<Pulse>('/intelligence/pulse'), enabled, staleTime: 5 * 60_000, retry: 1 });
}

export function useInsight(id: string | null | undefined) {
  return useQuery({ queryKey: intelKeys.insight(id ?? ''), queryFn: () => api.get<InsightDetail>(`/intelligence/insights/${id}`), enabled: !!id });
}

export function useInsightFeedback(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (kind: InsightFeedback) => api.post(`/intelligence/insights/${id}/feedback`, { kind }),
    onSuccess: (_d, kind) => {
      qc.setQueryData<InsightDetail>(intelKeys.insight(id), (c) => (c ? { ...c, myFeedback: kind } : c));
      // A dismissed or unhelpful insight makes room for the next one.
      if (kind === 'dismissed' || kind === 'not_useful') void qc.invalidateQueries({ queryKey: intelKeys.pulse });
    },
  });
}

/** Privacy-safe usage events: what was seen and opened, never health values. */
export function logIntelEvent(kind: 'pulse_view' | 'pulse_open' | 'action', insightId?: string | null) {
  void api.post('/intelligence/events', { kind, insightId: insightId ?? undefined }).catch(() => undefined);
}

// ---------------------------------------------------------------- plan

export function usePlan() {
  return useQuery({ queryKey: intelKeys.plan, queryFn: () => api.get<PlanItem[]>('/intelligence/plan') });
}

export function usePlanPreview() {
  return useMutation({ mutationFn: (input: { insightId?: string; kind?: PlanItemKind }) => api.post<PlanPreview>('/intelligence/plan/preview', input) });
}

export function useAcceptPlan() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { sourceInsightId?: string | null; items: PlanPreview['items'] }) =>
      api.post<PlanItem[]>('/intelligence/plan', {
        sourceInsightId: input.sourceInsightId ?? null,
        items: input.items.map((i) => ({ kind: i.kind, title: i.title, detail: i.detail, localDate: i.localDate, minutes: i.minutes })),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: intelKeys.plan }),
  });
}

export function usePatchPlanItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<{ state: PlanItemState; title: string; localDate: string; minutes: number | null }> }) =>
      api.patch<PlanItem>(`/intelligence/plan/${id}`, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: intelKeys.plan });
      const before = qc.getQueryData<PlanItem[]>(intelKeys.plan);
      qc.setQueryData<PlanItem[]>(intelKeys.plan, (list) => list?.map((p) => (p.id === id ? { ...p, ...patch } : p)));
      return { before };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(intelKeys.plan, ctx?.before),
    onSettled: () => void qc.invalidateQueries({ queryKey: intelKeys.plan }),
  });
}

// ---------------------------------------------------------------- permissions

export function useIntelPermissions() {
  return useQuery({ queryKey: intelKeys.permissions, queryFn: () => api.get<IntelPermissions>('/intelligence/permissions') });
}

export function useUpdateIntelPermissions() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (domains: Partial<Record<IntelDomain, boolean>>) => api.patch<IntelPermissions>('/intelligence/permissions', { domains }),
    onMutate: async (domains) => {
      await qc.cancelQueries({ queryKey: intelKeys.permissions });
      const before = qc.getQueryData<IntelPermissions>(intelKeys.permissions);
      qc.setQueryData<IntelPermissions>(intelKeys.permissions, (p) => (p ? { ...p, domains: { ...p.domains, ...domains } } : p));
      return { before };
    },
    onError: (_e, _v, ctx) => qc.setQueryData(intelKeys.permissions, ctx?.before),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: intelKeys.permissions });
      void qc.invalidateQueries({ queryKey: intelKeys.pulse });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

export function useDeleteIntelHistory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.delete('/intelligence/history'),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: intelKeys.all });
      void qc.invalidateQueries({ queryKey: ['ai'] });
    },
  });
}

// ---------------------------------------------------------------- sleep

export function useSleep(days = 14) {
  return useQuery({ queryKey: intelKeys.sleep(days), queryFn: () => api.get<SleepLog[]>('/sleep', { days }) });
}

export function useLogSleep() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: SleepLogInput) => api.post<SleepLog>('/sleep', input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: intelKeys.sleepAll });
      void qc.invalidateQueries({ queryKey: intelKeys.pulse });
    },
  });
}

export function useDeleteSleep() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/sleep/${id}`),
    onSuccess: () => void qc.invalidateQueries({ queryKey: intelKeys.sleepAll }),
  });
}

// ---------------------------------------------------------------- moments

export function useSetMoments() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (postIds: string[]) => api.patch<Moment[]>('/me/moments', { postIds }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['user'] }),
  });
}
